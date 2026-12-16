import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { base, host, origin } from "./paths.mjs";

if (process.platform !== "win32") throw Error("此注册脚本仅用于 Windows Edge");
const folder = join(base, "native/build");
const binary = join(folder, "iceport-host.exe");
const manifest = join(folder, "iceport-host.json");
const key = `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${host}`;
const reg = (...args) =>
  execFileSync("reg.exe", args, {
    encoding: "utf8",
    windowsHide: true,
    stdio: "pipe",
  });
// reg.exe outputs the ANSI code page on some Chinese Windows installations.
const current = execFileSync(
  "powershell.exe",
  [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.iceport.studio','','')",
  ],
  { encoding: "utf8", windowsHide: true },
).trim();
if (current && current !== manifest)
  throw Error("已有其他位置的 IcePort 注册，未覆盖");
if (process.argv.includes("--remove")) {
  if (current) reg("delete", key, "/ve", "/f");
  console.log("已取消当前用户的 Edge 主机注册");
} else {
  if (!existsSync(binary)) throw Error("请先运行 pnpm ice:native");
  writeFileSync(
    join(folder, "host.txt"),
    [`${origin}/`, process.execPath, join(base, "relay.mjs")].join("\n"),
  );
  writeFileSync(
    manifest,
    JSON.stringify({
      name: host,
      description: "IcePort desktop connector",
      path: binary,
      type: "stdio",
      allowed_origins: [`${origin}/`],
    }),
  );
  reg("add", key, "/ve", "/t", "REG_SZ", "/d", manifest, "/f");
  console.log("已注册当前用户的 Edge 主机。卸载用 pnpm ice:uninstall");
}
