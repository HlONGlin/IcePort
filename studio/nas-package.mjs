import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { base } from "./paths.mjs";

const source = join(base, "server");
const out = resolve(base, "../.output/iceport");
mkdirSync(out, { recursive: true });
const files = [
  "setup.sh",
  ".env.example",
  "compose.yaml",
  "compose.cloud.yaml",
  "cloud/.dockerignore",
  "cloud/Dockerfile",
  "cloud/Dockerfile.web",
  "cloud/worker.mjs",
  "cloud/nodes.mjs",
  "cloud/files.mjs",
  "cloud/autoconfig.js",
  "cloud/iceport.cfg",
  "nas-client.mjs",
  "cloud/openbox.xml",
  "cloud/policies.json",
  "cloud/gateway.mjs",
  "cloud/package.json",
  "cloud/package-lock.json",
  "main.mjs",
  "validation.mjs",
  "web/app.css",
  "web/index.html",
  "web/app.js",
  "web/icon.svg",
  "README.md",
  "NAS.md",
];
if (readFileSync(join(source, "setup.sh")).includes(13))
  throw Error("setup.sh 必须使用 LF 换行");
const core = process.env.ICECORE_DIR;
if (!core || !existsSync(join(core, "src", "lib.rs")))
  throw Error(
    "请设置 ICECORE_DIR 指向独立 IceCore 源码目录，以生成完整 NAS 部署包",
  );
function listFiles(dir, prefix) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = `${prefix}/${entry.name}`;
    return entry.isDirectory()
      ? listFiles(join(dir, entry.name), file)
      : [file];
  });
}

const staging = mkdtempSync(join(tmpdir(), "iceport-package-"));
try {
  for (const file of files) {
    const target = join(staging, file);
    mkdirSync(resolve(target, ".."), { recursive: true });
    copyFileSync(join(source, file), target);
  }
  const context = join(staging, "cloud", "core");
  mkdirSync(join(context, "icecore"), { recursive: true });
  copyFileSync(
    join(core, "Cargo.toml"),
    join(context, "icecore", "Cargo.toml"),
  );
  cpSync(join(core, "src"), join(context, "icecore", "src"), {
    recursive: true,
  });
  for (const file of readdirSync(core).filter((name) =>
    /^license(?:[.-].+)?$/i.test(name),
  ))
    copyFileSync(join(core, file), join(context, "icecore", file));
  for (const file of ["main.rs", "Cargo.lock"])
    copyFileSync(join(base, "native", file), join(context, file));
  const manifest = readFileSync(join(base, "native", "Cargo.toml.in"), "utf8")
    .replace('path = "../main.rs"', 'path = "main.rs"')
    .replace("__ICECORE__", '"icecore"');
  writeFileSync(join(context, "Cargo.toml"), manifest);
  files.push(...listFiles(context, "cloud/core"));
  for (const suffix of process.platform === "win32"
    ? ["zip", "tar.gz"]
    : ["tar.gz"]) {
    const name = `IcePort-NAS.${suffix}`;
    const file = join(out, name);
    const run = (...args) =>
      execFileSync(process.platform === "win32" ? "tar.exe" : "tar", args, {
        cwd: staging,
        windowsHide: true,
      });
    run(...(suffix === "zip" ? ["-a", "-cf"] : ["-czf"]), file, ...files);
    const contents = run("-tf", file).toString().trim().split(/\r?\n/);
    if (
      contents.length !== files.length ||
      !files.every((f) => contents.includes(f))
    )
      throw Error("打包文件列表不匹配");
    const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
    writeFileSync(`${file}.sha256`, `${hash}  ${name}\n`);
    console.log(file, hash);
  }
} finally {
  rmSync(staging, { recursive: true, force: true });
}
