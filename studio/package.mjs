import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { base } from "./paths.mjs";

if (process.platform !== "win32")
  throw Error("此打包命令使用 Windows 自带的 tar.exe");
await import("./build.mjs");
const out = resolve(base, "../.output/iceport");
const dir = join(out, "chrome-mv3");
const archive = join(out, "IcePort-Edge.zip");
const files = readdirSync(dir).filter((f) => f !== "_metadata");
execFileSync("tar.exe", ["-a", "-cf", archive, "-C", dir, ...files], {
  windowsHide: true,
});
const manifest = execFileSync("tar.exe", ["-xOf", archive, "manifest.json"], {
  windowsHide: true,
});
if (!readFileSync(join(dir, "manifest.json")).equals(manifest))
  throw Error("清单校验失败");
const hash = createHash("sha256").update(readFileSync(archive)).digest("hex");
writeFileSync(`${archive}.sha256`, `${hash}  IcePort-Edge.zip\n`);
console.log(archive, hash);
