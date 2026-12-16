import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { base } from "./paths.mjs";

if (process.platform !== "win32")
  throw Error("此打包命令使用 Windows 自带的 tar.exe");
await import("./build.mjs");
const store = process.argv.includes("--edge-store");
const out = resolve(
  base,
  store ? "../.output/iceport-store" : "../.output/iceport",
);
const dir = join(out, "chrome-mv3");
const filename = store ? "IcePort-Store.zip" : "IcePort-Edge.zip";
const archive = join(out, filename);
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
writeFileSync(`${archive}.sha256`, `${hash}  ${filename}\n`);
console.log(archive, hash);
