import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { OneScreen, SafeAreaTopScrim } from "./space-shim";
import { api } from "./api";
import { copyCoreSource, downloadSourceZip } from "./sourceDownload";

/* ---------------- game model ---------------- */

type Unit = { c: number; r: boolean }; // color index, revealed?
type Bottle = Unit[];
const CAP = 4;

const COLORS = [
  { name: "红色", main: "#ef3b47", light: "#ff7a82", dark: "#c81e2b" },
  { name: "橙色", main: "#ff8a1e", light: "#ffb35c", dark: "#e06a00" },
  { name: "黄色", main: "#ffd21f", light: "#ffe66e", dark: "#eab308" },
  { name: "绿色", main: "#17c964", light: "#5ee08f", dark: "#0d9b4a" },
  { name: "青色", main: "#19b8e6", light: "#63d4f5", dark: "#0b8fc0" },
  { name: "蓝色", main: "#3b6fe0", light: "#7398f0", dark: "#254fae" },
  { name: "紫色", main: "#8b3fd9", light: "#b47ae8", dark: "#6525a8" },
  { name: "粉色", main: "#f45aa5", light: "#ff93c4", dark: "#d12f7f" },
  { name: "棕色", main: "#a05c2c", light: "#c4814a", dark: "#7a421c" },
  { name: "灰蓝色", main: "#7d8aa5", light: "#a7b4cc", dark: "#57657f" },
];

function colorCountForLevel(level: number): number {
  return Math.min(3 + Math.floor((level - 1) / 2), COLORS.length);
}

function topRun(b: Bottle): { color: number; count: number } | null {
  const top = b[b.length - 1];
  if (!top) return null;
  let count = 0;
  for (let i = b.length - 1; i >= 0; i--) {
    if (b[i]?.c === top.c) count++;
    else break;
  }
  return { color: top.c, count };
}

function isComplete(b: Bottle): boolean {
  return b.length === CAP && b.every((u) => u.c === b[0]?.c);
}

function isWon(bottles: Bottle[]): boolean {
  return bottles.every((b) => b.length === 0 || isComplete(b));
}

function canPour(from: Bottle, to: Bottle): boolean {
  const run = topRun(from);
  if (!run || to.length >= CAP) return false;
  const destTop = to[to.length - 1];
  return !destTop || destTop.c === run.color;
}

function clone(bottles: Bottle[]): Bottle[] {
  return bottles.map((b) => b.map((u) => ({ ...u })));
}

/** BFS solver used to guarantee every dealt level is solvable. */
function isSolvable(start: number[][]): boolean {
  const key = (bs: number[][]) => bs.map((b) => b.join(",")).sort().join("|");
  const won = (bs: number[][]) =>
    bs.every((b) => b.length === 0 || (b.length === CAP && b.every((c) => c === b[0])));
  if (won(start)) return true;
  const seen = new Set([key(start)]);
  let frontier = [start];
  let nodes = 0;
  while (frontier.length > 0) {
    const next: number[][][] = [];
    for (const bs of frontier) {
      if (++nodes > 300000) return false;
      for (let i = 0; i < bs.length; i++) {
        const src = bs[i];
        if (!src || src.length === 0) continue;
        if (src.length === CAP && src.every((c) => c === src[0])) continue;
        const top = src[src.length - 1];
        let run = 0;
        for (let k = src.length - 1; k >= 0 && src[k] === top; k--) run++;
        const srcSingle = run === src.length;
        let emptyUsed = false;
        for (let j = 0; j < bs.length; j++) {
          if (j === i) continue;
          const dst = bs[j];
          if (!dst || dst.length >= CAP) continue;
          if (dst.length === 0) {
            if (srcSingle || emptyUsed) continue;
            emptyUsed = true;
          } else if (dst[dst.length - 1] !== top) continue;
          const amt = Math.min(run, CAP - dst.length);
          const nb = bs.map((b) => [...b]);
          const nSrc = nb[i];
          const nDst = nb[j];
          if (!nSrc || !nDst) continue;
          for (let k = 0; k < amt; k++) {
            const u = nSrc.pop();
            if (u !== undefined) nDst.push(u);
          }
          if (won(nb)) return true;
          const kk = key(nb);
          if (!seen.has(kk)) { seen.add(kk); next.push(nb); }
        }
      }
    }
    frontier = next;
  }
  return false;
}

/**
 * Deal full bottles of shuffled colors plus two empties (like the reference
 * game), rejecting deals that start solved or can't be solved. Only each
 * bottle's top run is revealed; deeper layers stay hidden ("?").
 */
function generateLevel(level: number): Bottle[] {
  const n = colorCountForLevel(level);
  for (let attempt = 0; attempt < 100; attempt++) {
    const units: number[] = [];
    for (let c = 0; c < n; c++) for (let k = 0; k < CAP; k++) units.push(c);
    for (let i = units.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const a = units[i];
      const b = units[j];
      if (a !== undefined && b !== undefined) { units[i] = b; units[j] = a; }
    }
    const dealt: number[][] = [];
    for (let c = 0; c < n; c++) dealt.push(units.slice(c * CAP, c * CAP + CAP));
    if (dealt.some((b) => b.every((c) => c === b[0]))) continue;
    dealt.push([], []);
    if (!isSolvable(dealt)) continue;
    const bottles: Bottle[] = dealt.map((b) => b.map((c) => ({ c, r: false })));
    for (const b of bottles) revealTop(b);
    // Shuffle positions so the empties aren't always last.
    for (let i = bottles.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const a = bottles[i];
      const b = bottles[j];
      if (a && b) { bottles[i] = b; bottles[j] = a; }
    }
    return bottles;
  }
  const bottles: Bottle[] = [];
  for (let c = 0; c < n; c++) bottles.push(Array.from({ length: CAP }, () => ({ c, r: true })));
  bottles.push([], []);
  return bottles;
}

function revealTop(b: Bottle): boolean {
  const run = topRun(b);
  if (!run) return false;
  let changed = false;
  for (let i = b.length - run.count; i < b.length; i++) {
    const u = b[i];
    if (u && !u.r) { u.r = true; changed = true; }
  }
  return changed;
}

type Snapshot = { bottles: Bottle[]; moves: number; extraUsed: boolean };
type SavedBoard = {
  level: number;
  bottles: Bottle[];
  initial: Bottle[];
  moves: number;
  extraUsed: boolean;
  elapsed: number;
};

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/* ---------------- sound ---------------- */

function useSound(enabled: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  return useCallback(
    (kind: "select" | "pour" | "error" | "win" | "complete") => {
      if (!enabled) return;
      try {
        ctxRef.current ??= new AudioContext();
        const ctx = ctxRef.current;
        if (ctx.state === "suspended") void ctx.resume();
        const notes: Record<string, number[]> = {
          select: [660],
          pour: [420, 560, 720],
          error: [180, 150],
          complete: [784, 988],
          win: [523, 659, 784, 1047],
        };
        (notes[kind] ?? []).forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.value = freq;
          const t = ctx.currentTime + i * 0.09;
          gain.gain.setValueAtTime(0.12, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
          osc.connect(gain).connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.24);
        });
      } catch {
        /* audio unavailable */
      }
    },
    [enabled],
  );
}

/* ---------------- app ---------------- */

export function App() {
  const progress = useQuery({ queryKey: ["progress"], queryFn: () => api.getProgress({}) });
  const save = useMutation({ mutationFn: (args: Parameters<typeof api.saveProgress>[0]) => api.saveProgress(args), onError: () => {} });
  const reset = useMutation({ mutationFn: () => api.resetProgress({}), onError: () => {} });

  const [level, setLevel] = useState(1);
  const [maxLevel, setMaxLevel] = useState(1);
  const [wins, setWins] = useState(0);
  const [bottles, setBottles] = useState<Bottle[]>(() => generateLevel(1));
  const [initial, setInitial] = useState<Bottle[]>(() => clone(bottles));
  const [selected, setSelected] = useState<number | null>(null);
  const [moves, setMoves] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [extraUsed, setExtraUsed] = useState(false);
  const [won, setWon] = useState(false);
  const [pouring, setPouring] = useState<{ from: number; dx: number; dy: number; dir: number; color: number; streamX: number; streamTop: number; streamH: number } | null>(null);
  const [shakeIdx, setShakeIdx] = useState<number | null>(null);
  const [justRevealed, setJustRevealed] = useState<number[]>([]);
  const [toast, setToast] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showLevels, setShowLevels] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [sourceNote, setSourceNote] = useState("");
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem("ws-sound") !== "off");
  const [vibrateOn, setVibrateOn] = useState(() => localStorage.getItem("ws-vibrate") !== "off");

  const initialized = useRef(false);
  const bottleRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const boardWrapRef = useRef<HTMLDivElement | null>(null);
  const [boardSize, setBoardSize] = useState({ w: 0, h: 0 });

  /* measure the board area so bottles scale to fit instead of overflowing */
  useEffect(() => {
    const el = boardWrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setBoardSize({ w: rect.width, h: rect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const playSound = useSound(soundOn);
  const buzz = useCallback((ms: number) => { if (vibrateOn) navigator.vibrate?.(ms); }, [vibrateOn]);

  /* load saved progress once */
  useEffect(() => {
    if (initialized.current || !progress.data) return;
    initialized.current = true;
    const d = progress.data;
    setMaxLevel(Math.max(d.maxLevel, d.level));
    setWins(d.wins);
    let restored = false;
    if (d.boardJson) {
      try {
        const saved = JSON.parse(d.boardJson) as SavedBoard;
        if (saved.level === d.level && Array.isArray(saved.bottles) && saved.bottles.length > 0) {
          setLevel(saved.level);
          setBottles(saved.bottles);
          setInitial(saved.initial);
          setMoves(saved.moves);
          setExtraUsed(saved.extraUsed);
          setElapsed(saved.elapsed);
          restored = true;
        }
      } catch { /* fall through to fresh level */ }
    }
    if (!restored) {
      setLevel(d.level);
      const fresh = generateLevel(d.level);
      setBottles(fresh);
      setInitial(clone(fresh));
    }
  }, [progress.data]);

  /* persist (debounced) */
  const saveRef = useRef(save.mutate);
  saveRef.current = save.mutate;
  useEffect(() => {
    if (!initialized.current) return;
    const t = setTimeout(() => {
      const board: SavedBoard = { level, bottles, initial, moves, extraUsed, elapsed };
      saveRef.current({
        level,
        maxLevel,
        wins,
        boardJson: won ? null : JSON.stringify(board),
      });
    }, 600);
    return () => clearTimeout(t);
  }, [level, maxLevel, wins, bottles, initial, moves, extraUsed, elapsed, won]);

  /* timer */
  useEffect(() => {
    if (moves === 0 || won) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [moves, won]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 1800);
    return () => clearTimeout(t);
  }, [toast]);

  const startLevel = useCallback((lv: number) => {
    const fresh = generateLevel(lv);
    setLevel(lv);
    setMaxLevel((m) => Math.max(m, lv));
    setBottles(fresh);
    setInitial(clone(fresh));
    setSelected(null);
    setMoves(0);
    setElapsed(0);
    setHistory([]);
    setExtraUsed(false);
    setWon(false);
    setPouring(null);
    setShowLevels(false);
  }, []);

  const pushHistory = useCallback(() => {
    setHistory((h) => [...h.slice(-199), { bottles: clone(bottles), moves, extraUsed }]);
  }, [bottles, moves, extraUsed]);

  const commitPour = useCallback((fromIdx: number, toIdx: number) => {
    const next = clone(bottles);
    const from = next[fromIdx];
    const to = next[toIdx];
    if (!from || !to) return;
    const run = topRun(from);
    if (!run) return;
    const amount = Math.min(run.count, CAP - to.length);
    for (let i = 0; i < amount; i++) {
      const unit = from.pop();
      if (unit) { unit.r = true; to.push(unit); }
    }
    const revealed: number[] = [];
    if (revealTop(from)) revealed.push(fromIdx);
    if (revealTop(to)) revealed.push(toIdx);
    setJustRevealed(revealed);
    setTimeout(() => setJustRevealed([]), 500);
    setBottles(next);
    setMoves((m) => m + 1);
    if (isComplete(to)) { playSound("complete"); buzz(30); }
    if (isWon(next)) {
      setWon(true);
      setWins((w) => w + 1);
      setMaxLevel((m) => Math.max(m, level + 1));
      playSound("win");
      buzz(120);
    }
  }, [bottles, level, playSound, buzz]);

  const handleBottle = (idx: number) => {
    if (pouring || won) return;
    const bottle = bottles[idx];
    if (!bottle) return;
    if (selected === null) {
      if (bottle.length === 0) { setToast("这是个空瓶子，先点一个有水的瓶子"); return; }
      if (isComplete(bottle)) { setToast("这一瓶已经凑满啦 ✓"); return; }
      setSelected(idx);
      playSound("select");
      buzz(10);
      return;
    }
    if (selected === idx) { setSelected(null); return; }
    const from = bottles[selected];
    if (!from) { setSelected(null); return; }
    if (!canPour(from, bottle)) {
      setShakeIdx(idx);
      setTimeout(() => setShakeIdx(null), 600);
      playSound("error");
      buzz(40);
      if (bottle.length >= CAP) setToast("这个瓶子已经满了");
      else if (bottle.length > 0) setToast("只能倒到空瓶，或最上面颜色相同的瓶子里");
      if (bottle.length > 0 && !isComplete(bottle)) setSelected(idx);
      return;
    }
    // animate the source bottle over the target, then commit
    const fromEl = bottleRefs.current[selected];
    const toEl = bottleRefs.current[idx];
    const run = topRun(from);
    pushHistory();
    if (fromEl && toEl && run) {
      const fr = fromEl.getBoundingClientRect();
      const tr = toEl.getBoundingClientRect();
      const dx = tr.left + tr.width / 2 - (fr.left + fr.width / 2);
      const dy = tr.top - fr.top - fr.height * 0.62;
      setPouring({
        from: selected,
        dx,
        dy,
        dir: dx >= 0 ? 1 : -1,
        color: run.color,
        streamX: tr.left + tr.width / 2,
        streamTop: tr.top - fr.height * 0.34,
        streamH: fr.height * 0.34,
      });
      playSound("pour");
      buzz(15);
      const fromIdx = selected;
      setSelected(null);
      setTimeout(() => {
        commitPour(fromIdx, idx);
        setPouring(null);
      }, 460);
    } else {
      setSelected(null);
      commitPour(selected, idx);
    }
  };

  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev || pouring) return;
    setHistory((h) => h.slice(0, -1));
    setBottles(clone(prev.bottles));
    setMoves(prev.moves);
    setExtraUsed(prev.extraUsed);
    setSelected(null);
    setWon(false);
    playSound("select");
  };

  const shuffle = () => {
    if (pouring) return;
    const fresh = generateLevel(level);
    setBottles(fresh);
    setInitial(clone(fresh));
    setSelected(null);
    setHistory([]);
    setExtraUsed(false);
    setWon(false);
    setToast("已打乱，换个局面重新来");
    playSound("pour");
  };

  const restart = () => {
    if (pouring) return;
    setBottles(clone(initial));
    setSelected(null);
    setMoves(0);
    setElapsed(0);
    setHistory([]);
    setExtraUsed(false);
    setWon(false);
    setShowSettings(false);
    setToast("本关重开");
  };

  const addBottle = () => {
    if (extraUsed || pouring || won) return;
    pushHistory();
    setBottles((b) => [...b, []]);
    setExtraUsed(true);
    setToast("多了一个空瓶子，好好利用");
    playSound("complete");
  };

  const completedCount = bottles.filter(isComplete).length;
  const totalColors = colorCountForLevel(level);
  // Pick the column count + bottle scale that best fits the measured board
  // area: portrait phones keep 3–4 columns, landscape/foldables spread into
  // more columns and fewer rows, late levels with 13 bottles shrink to fit.
  // Natural bottle cell is ~78 wide × ~170 tall (incl. padding + stagger).
  const defaultCols = bottles.length <= 6 ? 3 : 4;
  let cols = defaultCols;
  let boardScale = 1;
  if (boardSize.h > 0 && boardSize.w > 0) {
    const boardCapW = boardSize.w >= 1024 ? 640 : boardSize.w >= 640 ? 560 : 440;
    const effW = Math.min(boardSize.w, boardCapW);
    let bestScore = -Infinity;
    for (let c = 2; c <= Math.min(7, bottles.length); c++) {
      const r = Math.ceil(bottles.length / c);
      const s = Math.min(1.3, effW / (c * 78), boardSize.h / (r * 170));
      const score = s - 0.04 * Math.abs(c - defaultCols);
      if (score > bestScore) { bestScore = score; cols = c; boardScale = s; }
    }
    boardScale = Math.max(0.3, boardScale);
  }
  const stars = moves <= totalColors * 5 ? 3 : moves <= totalColors * 8 ? 2 : 1;

  const confetti = useMemo(
    () => won
      ? Array.from({ length: 60 }, (_, i) => ({
          left: Math.random() * 100,
          delay: Math.random() * 1.2,
          dur: 2.2 + Math.random() * 1.6,
          color: COLORS[i % COLORS.length]?.main ?? "#ffd94d",
          round: i % 3 === 0,
        }))
      : [],
    [won],
  );

  return (
    <div className="relative mx-auto flex h-full w-full max-w-[560px] flex-col overflow-hidden pl-safe pr-safe text-[var(--text)] sm:max-w-[640px] lg:max-w-[720px]"
      style={{ background: "radial-gradient(120% 70% at 50% 0%, #2c357a 0%, #1d2357 55%, #141941 100%)" }}>
      <SafeAreaTopScrim backgroundColor="#2c357a" />
      {/* dotted backdrop */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.13]"
        style={{ backgroundImage: "radial-gradient(circle, #8fa0ff 1.2px, transparent 1.3px)", backgroundSize: "26px 26px" }} />

      <OneScreen className="relative">
        {/* ---- shelf header ---- */}
        <header className="relative px-3 pt-safe">
          <div className="flex items-start justify-between pt-2">
            <button type="button" aria-label="设置" onClick={() => setShowSettings(true)}
              className="flex w-14 flex-col items-center gap-0.5 rounded-2xl py-1 text-[#ffd9a0] active:scale-95">
              <GearIcon />
              <span className="text-xs font-bold">设置</span>
            </button>

            <button type="button" aria-label={`第 ${level} 关，点开选关`} onClick={() => setShowLevels(true)}
              className="mt-1 max-w-full rounded-full px-4 py-2 text-center text-xl font-black leading-tight tracking-wide text-[#5b3a00] shadow-[0_4px_0_#a35b1d,0_8px_16px_rgba(0,0,0,0.35)] active:translate-y-0.5 sm:px-6 [@media(max-height:560px)]:py-1 [@media(max-height:560px)]:text-base"
              style={{ background: "linear-gradient(180deg,#f2b26b,#dd8a3e)", border: "3px solid #b96a32" }}>
              ✦ 第 {level} 关 ✦
            </button>

            <button type="button" aria-label="玩法说明" onClick={() => setShowHelp(true)}
              className="flex w-14 flex-col items-center gap-0.5 rounded-2xl py-1 text-[#ffd9a0] active:scale-95">
              <span className="flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-[#ffd9a0] text-lg font-black">?</span>
              <span className="text-xs font-bold">玩法</span>
            </button>
          </div>

          {/* shelf with cups & bags (hidden on short/landscape screens) */}
          <div className="relative mx-1 mt-1 [@media(max-height:560px)]:hidden">
            <div className="flex items-end justify-around px-4">
              <ShelfCup sleeve="#17c964" fruit="🍈" label="蜜瓜杯" />
              <ShelfCup sleeve="#8b3fd9" fruit="🍇" label="葡萄杯" lid />
              <ShelfBag />
              <ShelfBag />
            </div>
            <div className="h-4 rounded-md shadow-[0_6px_10px_rgba(0,0,0,0.4)]"
              style={{ background: "linear-gradient(180deg,#e09a55 0%,#c97a38 45%,#a35b1d 100%)" }} />
            <div className="mx-6 flex justify-between">
              <div className="h-3 w-3 rounded-b bg-[#8a4d16]" />
              <div className="h-3 w-3 rounded-b bg-[#8a4d16]" />
            </div>
          </div>

          {/* stats */}
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 text-sm font-bold text-[#cdd6ff]">
            <span className="whitespace-nowrap">步数 <span className="text-white tabular-nums">{moves}</span></span>
            <span aria-hidden>·</span>
            <span className="whitespace-nowrap">用时 <span className="text-white tabular-nums">{fmtTime(elapsed)}</span></span>
            <span aria-hidden>·</span>
            <span className="whitespace-nowrap">已凑满 <span className="text-[#5ee08f] tabular-nums">{completedCount}/{totalColors}</span></span>
            <button type="button" aria-label="重开本关" onClick={restart}
              className="ml-1 flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-base active:scale-90">↻</button>
          </div>
          <p className="mt-0.5 min-h-5 text-center text-[13px] font-medium leading-snug text-[#93a2e8]" role="status">
            {toast || (selected !== null ? "再点一个瓶子，把水倒过去" : moves === 0 ? "点一个瓶子，再点另一个瓶子倒水；把同色凑满一瓶就过关" : "")}
          </p>
        </header>

        {/* ---- board ---- */}
        <OneScreen.Fill>
          <div ref={boardWrapRef} className="h-full overflow-y-auto px-3 py-1">
            <div className="flex min-h-full items-center justify-center">
            <div className="flex w-full max-w-[440px] flex-wrap justify-center sm:max-w-[560px] lg:max-w-[640px]">
              {bottles.map((bottle, i) => (
                <div key={i} className="flex cursor-pointer justify-center" onClick={() => handleBottle(i)} style={{ width: `${100 / cols}%`, padding: `${Math.max(3, 7 * boardScale)}px 0` }}>
                  <div style={{ transform: (i % cols) % 2 === 1 ? `translateY(${12 * boardScale}px)` : undefined }}>
                    <BottleView
                      bottle={bottle}
                      index={i}
                      scale={boardScale}
                      selected={selected === i}
                      shaking={shakeIdx === i}
                      revealed={justRevealed.includes(i)}
                      pouring={pouring?.from === i ? pouring : null}
                      dimmed={pouring !== null && pouring.from !== i}
                      refCb={(el) => { bottleRefs.current[i] = el; }}
                      onClick={(e) => { e.stopPropagation(); handleBottle(i); }}
                    />
                  </div>
                </div>
              ))}
            </div>
            </div>
          </div>
        </OneScreen.Fill>

        {/* ---- bottom controls ---- */}
        <footer className="relative px-4 pb-safe">
          <div className="mx-auto grid max-w-[440px] grid-cols-3 gap-3 pb-4 pt-1 sm:max-w-[520px] [@media(max-height:560px)]:pb-2">
            <ControlButton label="打乱" icon="🔀" onClick={shuffle} />
            <ControlButton label="撤回" icon="↩" onClick={undo} disabled={history.length === 0} />
            <ControlButton label="增加瓶子" icon="＋🍶" onClick={addBottle} disabled={extraUsed} badge={extraUsed ? undefined : "1"} />
          </div>
        </footer>
      </OneScreen>

      {/* pour stream */}
      {pouring && (
        <div className="pointer-events-none fixed z-40 w-[7px] rounded-full"
          style={{
            left: pouring.streamX - 3.5,
            top: pouring.streamTop,
            height: pouring.streamH,
            background: `linear-gradient(180deg, ${COLORS[pouring.color]?.light}, ${COLORS[pouring.color]?.main})`,
            opacity: 0.9,
          }} />
      )}

      {/* confetti */}
      {won && confetti.map((c, i) => (
        <div key={i} className="pointer-events-none fixed top-0 z-40 h-3 w-2"
          style={{
            left: `${c.left}%`,
            background: c.color,
            borderRadius: c.round ? "50%" : 2,
            animation: `confetti-fall ${c.dur}s ease-in ${c.delay}s both`,
          }} />
      ))}

      {/* win overlay */}
      {won && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/55 p-6">
          <div className="anim-pop max-h-[calc(100dvh-48px)] w-full max-w-[340px] overflow-y-auto rounded-[28px] bg-[#fff7e8] p-6 text-center text-[#4a3200] shadow-2xl">
            <div className="text-4xl" aria-hidden>{"⭐".repeat(stars)}{"☆".repeat(3 - stars)}</div>
            <h2 className="mt-2 text-3xl font-black">第 {level} 关通过！</h2>
            <p className="mt-2 text-sm font-medium text-[#8a6d3b]">
              用了 {moves} 步 · {fmtTime(elapsed)} · 累计过关 {wins} 次
            </p>
            <button type="button" onClick={() => startLevel(level + 1)}
              className="mt-5 w-full rounded-full py-3.5 text-lg font-black text-[#5b3a00] shadow-[0_4px_0_#d9a400] active:translate-y-0.5"
              style={{ background: "linear-gradient(180deg,#ffe066,#ffd21f)" }}>
              下一关 →
            </button>
            <button type="button" onClick={() => startLevel(level)}
              className="mt-3 w-full rounded-full bg-[#f0e2c4] py-3 font-bold text-[#7a5a1e] active:scale-[0.98]">
              再玩一次本关
            </button>
          </div>
        </div>
      )}

      {/* level picker */}
      {showLevels && (
        <Modal title="选关" onClose={() => setShowLevels(false)}>
          <div className="grid max-h-[50vh] grid-cols-5 gap-2 overflow-y-auto p-1">
            {Array.from({ length: maxLevel }, (_, i) => i + 1).map((lv) => (
              <button key={lv} type="button" aria-label={`第 ${lv} 关`} onClick={() => startLevel(lv)}
                className={`rounded-2xl py-3 text-base font-black tabular-nums active:scale-95 ${
                  lv === level ? "bg-[#ffd21f] text-[#5b3a00] shadow-[0_3px_0_#d9a400]" : "bg-white/10 text-white"
                }`}>
                {lv}
              </button>
            ))}
          </div>
          <p className="mt-3 text-center text-xs text-[#93a2e8]">关卡越往后颜色越多；过关后自动解锁下一关</p>
        </Modal>
      )}

      {/* help */}
      {showHelp && (
        <Modal title="怎么玩" onClose={() => setShowHelp(false)}>
          <ul className="space-y-2.5 text-[15px] leading-relaxed text-[#e6ebff]">
            <li>👆 点一个瓶子把它拿起来，再点另一个瓶子倒水。</li>
            <li>💧 水只能倒进<b>空瓶</b>，或最上面一层<b>颜色相同</b>的瓶子；一次会倒完顶部同色的水（装不下就倒一部分）。</li>
            <li>❓ 瓶子下层是隐藏的，上面倒空后才会揭晓——先想好再倒。</li>
            <li>✅ 每个瓶子装满同一种颜色（或空着），就算过关。</li>
            <li>🧰 卡住了可以用「撤回」退一步、「增加瓶子」多拿一个空瓶（每关一次），或者「打乱」换个局面。</li>
          </ul>
        </Modal>
      )}

      {/* settings */}
      {showSettings && (
        <Modal title="设置" onClose={() => { setShowSettings(false); setConfirmReset(false); }}>
          <div className="space-y-2">
            <ToggleRow label="音效" value={soundOn} onChange={(v) => { setSoundOn(v); localStorage.setItem("ws-sound", v ? "on" : "off"); }} />
            <ToggleRow label="震动" value={vibrateOn} onChange={(v) => { setVibrateOn(v); localStorage.setItem("ws-vibrate", v ? "on" : "off"); }} />
            <button type="button" onClick={restart} className="w-full rounded-2xl bg-white/10 py-3 font-bold active:scale-[0.98]">↻ 重开本关</button>
            <div className="rounded-2xl bg-white/10 p-3">
              <button type="button" aria-label="下载游戏源码"
                onClick={() => { setSourceNote("正在打包源码…"); void downloadSourceZip().then(() => setSourceNote("已开始下载 zip，解压后先看 README.md")).catch(() => setSourceNote("打包失败，试试下面的复制核心代码")); }}
                className="w-full rounded-xl py-3 font-black text-[#5b3a00] shadow-[0_3px_0_#d9a400] active:translate-y-0.5"
                style={{ background: "linear-gradient(180deg,#ffe066,#ffd21f)" }}>
                ⬇ 下载游戏源码（zip）
              </button>
              <button type="button" aria-label="复制核心代码 App.tsx"
                onClick={() => { void copyCoreSource().then((ok) => setSourceNote(ok ? "核心代码 App.tsx 已复制，粘贴到编辑器就能看" : "复制失败，试试上面的下载 zip")); }}
                className="mt-2 w-full rounded-xl bg-white/10 py-2.5 text-sm font-bold active:scale-[0.98]">
                复制核心代码 App.tsx
              </button>
              <p className="mt-2 text-center text-xs leading-relaxed text-[#aab2e8]" role="status">
                {sourceNote || "zip 里是完整工程：游戏本体、样式、后端存档接口和说明文档"}
              </p>
            </div>
            {!confirmReset ? (
              <button type="button" onClick={() => setConfirmReset(true)} className="w-full rounded-2xl bg-white/10 py-3 font-bold text-[#ff93a0] active:scale-[0.98]">重置全部进度</button>
            ) : (
              <button type="button" onClick={() => {
                reset.mutate();
                setWins(0);
                setMaxLevel(1);
                setShowSettings(false);
                setConfirmReset(false);
                startLevel(1);
              }} className="w-full rounded-2xl bg-[#ef3b47] py-3 font-black text-white active:scale-[0.98]">
                确认重置？关卡回到第 1 关
              </button>
            )}
            <p className="pt-1 text-center text-xs text-[#93a2e8]">进度会自动保存，下次打开接着玩</p>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------- pieces ---------------- */

function BottleView(props: {
  bottle: Bottle;
  index: number;
  scale: number;
  selected: boolean;
  shaking: boolean;
  revealed: boolean;
  pouring: { dx: number; dy: number; dir: number } | null;
  dimmed: boolean;
  refCb: (el: HTMLButtonElement | null) => void;
  onClick: (e: React.MouseEvent) => void;
}) {
  const { bottle, scale, selected, shaking, revealed, pouring, dimmed } = props;
  const bottleW = Math.round(62 * scale);
  const bodyH = Math.round(118 * scale);
  const complete = isComplete(bottle);
  const run = topRun(bottle);
  const desc = bottle.length === 0
    ? "空瓶"
    : complete
      ? `${COLORS[bottle[0]?.c ?? 0]?.name}已凑满`
      : `最上面是${COLORS[run?.color ?? 0]?.name}，共 ${bottle.length} 层`;

  // merge adjacent revealed same-color units into one liquid block
  type Seg = { key: string; color: number | null; count: number; bottom: number };
  const segs: Seg[] = [];
  bottle.forEach((u, i) => {
    const last = segs[segs.length - 1];
    if (u.r && last && last.color === u.c) last.count++;
    else segs.push({ key: `${i}-${u.r ? u.c : "h"}`, color: u.r ? u.c : null, count: 1, bottom: i });
  });

  const transform = pouring
    ? `translate(${pouring.dx}px, ${pouring.dy}px) rotate(${pouring.dir * 58}deg)`
    : selected
      ? `translateY(${-14 * scale}px) scale(1.05)`
      : undefined;

  return (
    <button
      type="button"
      ref={props.refCb}
      aria-label={`瓶子 ${props.index + 1}，${desc}`}
      aria-pressed={selected}
      onClick={props.onClick}
      className={`relative block outline-none transition-transform duration-300 ease-out ${shaking ? "anim-shake" : ""}`}
      style={{
        width: bottleW,
        transform,
        zIndex: pouring ? 30 : selected ? 20 : 1,
        opacity: dimmed ? 0.85 : 1,
        filter: selected ? "drop-shadow(0 10px 14px rgba(0,0,0,0.45))" : "drop-shadow(0 5px 6px rgba(0,0,0,0.35))",
      }}
    >
      {/* neck */}
      <div className="mx-auto w-[54%] rounded-t-md border-[3px] border-b-0 border-white/60 bg-white/10" style={{ height: Math.max(7, 13 * scale) }} />
      <div className="mx-auto -mt-[3px] h-[5px] w-[66%] rounded-full bg-white/50" />
      {/* body */}
      <div className={`relative overflow-hidden rounded-b-[20px] rounded-t-[10px] border-[3px] bg-white/[0.07] ${complete ? "border-[#5ee08f]" : selected ? "border-[#ffd94d]" : "border-white/55"}`} style={{ height: bodyH }}>
        {segs.map((seg, si) => {
          const isTop = si === segs.length - 1;
          const col = seg.color !== null ? COLORS[seg.color] : null;
          return (
            <div key={seg.key}
              className={`absolute left-0 right-0 ${revealed && isTop ? "anim-reveal" : ""}`}
              style={{
                bottom: `${seg.bottom * 25}%`,
                height: `${seg.count * 25}%`,
                background: col
                  ? `linear-gradient(90deg, ${col.dark} 0%, ${col.main} 28%, ${col.light} 50%, ${col.main} 74%, ${col.dark} 100%)`
                  : "linear-gradient(90deg,#23232b,#3a3a46 50%,#23232b)",
                transition: "height 0.35s ease, bottom 0.35s ease",
              }}>
              {isTop && col && (
                <div className="absolute left-[6%] right-[6%] top-0 h-[9px] rounded-[50%]"
                  style={{ background: col.light, opacity: 0.85 }} />
              )}
              {!col && (
                <span className="flex h-full items-center justify-center font-black text-white/85" style={{ fontSize: Math.max(11, 15 * scale) }}>?</span>
              )}
            </div>
          );
        })}
        {/* glass shine */}
        <div className="pointer-events-none absolute bottom-2 left-[7px] top-2 w-[7px] rounded-full bg-white/25" />
        {complete && (
          <div className="anim-pop absolute inset-0 flex items-center justify-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#17c964] shadow-lg ring-4 ring-white/70">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 12.5 L9.5 18 L20 6" />
              </svg>
            </span>
          </div>
        )}
      </div>
      {/* ground shadow */}
      <div className="mx-auto mt-1 h-[7px] w-[80%] rounded-[50%] bg-black/35 blur-[2px]" />
    </button>
  );
}

function ControlButton(props: { label: string; icon: string; onClick: () => void; disabled?: boolean; badge?: string }) {
  return (
    <button type="button" aria-label={props.label} onClick={props.onClick} disabled={props.disabled}
      className="relative flex flex-col items-center gap-0.5 rounded-[20px] px-1 py-2.5 font-black text-[#5b3a00] shadow-[0_4px_0_#d9a400,0_8px_14px_rgba(0,0,0,0.3)] transition active:translate-y-0.5 disabled:opacity-40 disabled:shadow-none [@media(max-height:560px)]:py-1.5"
      style={{ background: "linear-gradient(180deg,#ffe066,#ffd21f)" }}>
      <span className="text-xl leading-none [@media(max-height:560px)]:text-base" aria-hidden>{props.icon}</span>
      <span className="text-center text-sm leading-tight">{props.label}</span>
      {props.badge && (
        <span className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#ef3b47] text-xs font-black text-white ring-2 ring-white">
          {props.badge}
        </span>
      )}
    </button>
  );
}

function Modal(props: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/55 p-5" onClick={props.onClose}>
      <div className="anim-pop max-h-[calc(100dvh-40px)] w-full max-w-[360px] overflow-y-auto rounded-[26px] bg-[#262e6b] p-5 shadow-2xl ring-1 ring-white/15"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-black">{props.title}</h2>
          <button type="button" aria-label="关闭" onClick={props.onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-lg font-bold active:scale-90">✕</button>
        </div>
        {props.children}
      </div>
    </div>
  );
}

function ToggleRow(props: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={props.value} aria-label={props.label}
      onClick={() => props.onChange(!props.value)}
      className="flex w-full items-center justify-between rounded-2xl bg-white/10 px-4 py-3 font-bold active:scale-[0.98]">
      <span>{props.label}</span>
      <span className={`relative h-7 w-12 rounded-full transition-colors ${props.value ? "bg-[#17c964]" : "bg-white/25"}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${props.value ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor" aria-hidden>
      <path d="M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
    </svg>
  );
}

function ShelfCup(props: { sleeve: string; fruit: string; label: string; lid?: boolean }) {
  return (
    <div className="flex flex-col items-center" role="img" aria-label={props.label}>
      {props.lid && <div className="h-2 w-8 rounded-t-full bg-white/85" />}
      <div className="relative h-11 w-10 overflow-hidden bg-white/25"
        style={{ clipPath: "polygon(0 0, 100% 0, 88% 100%, 12% 100%)" }}>
        <div className="absolute inset-x-0 bottom-0 h-[78%] bg-[#f3e2c7]" />
        <div className="absolute inset-x-0 top-[30%] flex h-[38%] items-center justify-center text-sm" style={{ background: props.sleeve }}>
          <span aria-hidden>{props.fruit}</span>
        </div>
      </div>
    </div>
  );
}

function ShelfBag() {
  return (
    <div className="flex flex-col items-center" aria-hidden>
      <div className="h-3 w-6 rounded-t-full border-[3px] border-b-0 border-[#c9cede]" />
      <div className="flex h-10 w-11 items-center justify-center rounded-b-md bg-gradient-to-b from-[#e8ebf2] to-[#b9c0d4] shadow">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#8b93ad] text-[11px] text-white">★</span>
      </div>
    </div>
  );
}
