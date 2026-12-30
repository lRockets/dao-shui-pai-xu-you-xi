// 打包并下载本游戏的源码（设置 → 下载游戏源码）。
// 源码文件由 scripts/embed-source.mjs 嵌入 sourceBundle.ts（构建工具不支持
// text import 源码文件，会把入口模块吞掉）。改了源码后要重新运行该脚本，
// 否则下载到的还是上一次嵌入的版本。

import { SOURCE_FILES } from "./sourceBundle";

const README = `# 倒水排序游戏 · 源码

这是 Muse 里「倒水排序游戏」Space 的完整源码，打包下载于游戏内
「设置 → 下载游戏源码」，和你正在玩的版本一模一样。

## 目录结构

- \`client/src/App.tsx\` —— 游戏本体（几乎全部逻辑都在这一个文件里）：
  关卡生成（随机发牌 + BFS 求解器保证每关有解）、倒水规则、隐藏层揭晓、
  撤回 / 打乱 / 增加瓶子、选关、音效与震动、过关结算。
- \`client/src/theme.css\` —— 全局样式与动画（摇晃、弹出、五彩纸屑、揭晓翻转）。
- \`client/src/main.tsx\` / \`client/index.html\` —— 页面入口。
- \`client/src/api.ts\` —— 前端调用后端接口的类型化客户端。
- \`client/src/sourceDownload.ts\` —— 本文件所在的「下载源码」功能本身。
- \`server/src/actions.ts\` —— 后端接口：读取 / 保存 / 重置游戏进度。
- \`server/src/schema.ts\` + \`drizzle/*.sql\` —— 进度存档的数据库表结构。
- \`package.json\` / \`space.json\` / \`tsconfig*.json\` —— 工程配置。

## 技术栈

React 19 + TypeScript + Tailwind CSS 4，前后端通过 Muse 的
\`@hatch/space-sdk\` 通信，进度存在 SQLite 里。

## 想脱离 Muse 单独运行 / 移植到自己的 App？

游戏逻辑本身不依赖后端，只有两处需要替换：

1. 存档：把 \`App.tsx\` 里 \`api.getProgress / saveProgress / resetProgress\`
   换成本地存储（网页用 \`localStorage\`，App 用 AsyncStorage / SharedPreferences），
   存的内容就是关卡号、最高关卡、过关次数和当前棋盘 JSON。
2. 平台组件：\`@hatch/space-sdk/client\` 里的 \`OneScreen\`、\`SafeAreaTopScrim\`
   和 \`spaceQueryClient\` 是 Muse 平台提供的。独立运行时删掉
   \`SafeAreaTopScrim\`，用普通 flex 布局替代 \`OneScreen\`，
   \`@tanstack/react-query\` 换成自己的 QueryClient 即可；
   甚至可以去掉 react-query，存档改用 useEffect + localStorage。

其余代码（瓶子渲染、倒水动画、关卡生成与求解器）可以直接搬走用。

## 改了代码后

游戏内下载的 zip 来自 \`client/src/sourceBundle.ts\` 里嵌入的源码副本。
改了任何源码文件后，运行 \`node scripts/embed-source.mjs\` 重新嵌入，
下载到的才会是最新版。
`;

type SourceFile = { name: string; content: string };

const ROOT = "dao-shui-pai-xu-you-xi";

function sourceFiles(): SourceFile[] {
  const files: SourceFile[] = [{ name: `${ROOT}/README.md`, content: README }];
  for (const [path, content] of Object.entries(SOURCE_FILES)) {
    files.push({ name: `${ROOT}/${path}`, content });
  }
  // sourceBundle.ts 是生成文件，zip 里现场合成一份等价的，保证工程完整可运行。
  files.push({
    name: `${ROOT}/client/src/sourceBundle.ts`,
    content:
      "// 自动生成，勿手改。由 scripts/embed-source.mjs 把源码文件原样嵌入，\n" +
      "// 供游戏内「设置 → 下载游戏源码」打包。改了源码后重新运行该脚本。\n\n" +
      `export const SOURCE_FILES: Record<string, string> = ${JSON.stringify(SOURCE_FILES, null, 2)};\n`,
  });
  return files;
}

/* ---------------- minimal ZIP writer (stored, no compression) ---------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (CRC_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(files: SourceFile[]): Blob {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((Math.floor(now.getSeconds() / 2)) & 0x1f);
  const dosDate =
    (((Math.max(now.getFullYear(), 1980) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); // local file header signature
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 filename flag
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true); // central directory signature
    dir.setUint16(4, 20, true); // version made by
    dir.setUint16(6, 20, true); // version needed
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(10, 0, true);
    dir.setUint16(12, dosTime, true);
    dir.setUint16(14, dosDate, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, data.length, true);
    dir.setUint32(24, data.length, true);
    dir.setUint16(28, nameBytes.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), nameBytes);

    offset += 30 + nameBytes.length + data.length;
  }

  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); // end of central directory
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[], {
    type: "application/zip",
  });
}

/* ---------------- public actions ---------------- */

export async function downloadSourceZip(): Promise<void> {
  const blob = makeZip(sourceFiles());
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${ROOT}-source.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyCoreSource(): Promise<boolean> {
  const text = SOURCE_FILES["client/src/App.tsx"] ?? "";
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
