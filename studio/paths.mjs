import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const base = fileURLToPath(new URL(".", import.meta.url));
export const home = resolve(
  process.env.ICEPORT_HOME || join(homedir(), ".iceport"),
);
export const deskPort = Number(process.env.ICEPORT_DESK_PORT || 47651);
export const deskURL = `http://127.0.0.1:${deskPort}`;
export const origin = "chrome-extension://opjklnjipmggipfjooamgbicgobojbpk";
export const host = "com.iceport.studio";
export const executable = join(
  base,
  "native/build",
  process.platform === "win32" ? "iceport-egress.exe" : "iceport-egress",
);
