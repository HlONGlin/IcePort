import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { base, executable } from "./paths.mjs";

if (process.platform !== "win32") throw Error("一键启动适用于 Windows Edge");
if (!existsSync(join(base, "../node_modules/@playwright/test")))
  throw Error("请先在项目根目录运行 pnpm install --frozen-lockfile");
const dir = resolve(base, "../.output/iceport/chrome-mv3");
if (
  !existsSync(join(dir, "iceport/app.html")) ||
  !existsSync(join(dir, "manifest.json"))
)
  await import("./build.mjs");
if (
  !existsSync(join(base, "native/build/iceport-host.exe")) ||
  !existsSync(executable)
)
  await import("./native-build.mjs");
await import("./register.mjs");
console.log(
  "请在 Edge 的 edge://extensions/ 中开启开发人员模式，加载以下解压缩目录",
);
console.log(dir);
console.log("使用独立窗口时保持此窗口开启。退出前先保存工作，再按 Ctrl+C。");
await import("./desk.mjs");
