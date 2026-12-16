import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const build = join(root, "studio/native/build");
const core = process.env.ICECORE_DIR;
if (!core || !existsSync(join(core, "Cargo.toml")))
  throw Error("请设置 ICECORE_DIR 指向包含 Cargo.toml 的 icecore 目录");
mkdirSync(build, { recursive: true });
const template = readFileSync(join(build, "../Cargo.toml.in"), "utf8");
writeFileSync(
  join(build, "Cargo.toml"),
  template.replace("__ICECORE__", () => JSON.stringify(resolve(core))),
);
copyFileSync(join(build, "../Cargo.lock"), join(build, "Cargo.lock"));
console.log("IceCore", resolve(core));
// Windows NASM may fail on non-ASCII output paths.
const target =
  process.env.STUDIO_TARGET_DIR ||
  join(
    tmpdir(),
    `split-build-${createHash("sha256")
      .update(root)
      .digest("hex")
      .slice(0, 12)}`,
  );
execFileSync("cargo", ["build", "--locked", "--target-dir", target], {
  cwd: build,
  stdio: "inherit",
  env: {
    ...process.env,
    CARGO_PROFILE_DEV_DEBUG: "0",
    ...(process.platform === "win32"
      ? { CL: `${process.env.CL || ""} /utf-8` }
      : {}),
  },
});
const exe = process.platform === "win32" ? "iceport-egress.exe" : "iceport-egress";
copyFileSync(join(target, "debug", exe), join(build, exe));
if (process.platform === "win32")
  execFileSync(
    "rustc",
    ["--edition", "2021", "../host.rs", "-o", "iceport-host.exe"],
    { cwd: build, stdio: "inherit" },
  );
