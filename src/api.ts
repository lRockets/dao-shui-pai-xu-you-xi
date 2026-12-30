export type ProgressData = {
  level: number;
  maxLevel: number;
  wins: number;
  boardJson: string | null;
};

const STORAGE_KEY = "ws-game-progress-v1";

const DEFAULT_PROGRESS: ProgressData = {
  level: 1,
  maxLevel: 1,
  wins: 0,
  boardJson: null,
};

export const api = {
  async getProgress(_args: Record<string, never> = {}): Promise<ProgressData> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return DEFAULT_PROGRESS;
      const parsed = JSON.parse(raw) as Partial<ProgressData>;
      return {
        level: typeof parsed.level === "number" && parsed.level >= 1 ? parsed.level : 1,
        maxLevel: typeof parsed.maxLevel === "number" && parsed.maxLevel >= 1 ? parsed.maxLevel : 1,
        wins: typeof parsed.wins === "number" && parsed.wins >= 0 ? parsed.wins : 0,
        boardJson: typeof parsed.boardJson === "string" ? parsed.boardJson : null,
      };
    } catch {
      return DEFAULT_PROGRESS;
    }
  },

  async saveProgress(args: ProgressData): Promise<{ ok: boolean }> {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(args));
      return { ok: true };
    } catch {
      return { ok: false };
    }
  },

  async resetProgress(_args: Record<string, never> = {}): Promise<{ ok: boolean }> {
    try {
      localStorage.removeItem(STORAGE_KEY);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  },
};
