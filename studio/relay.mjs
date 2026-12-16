import { readFileSync } from "node:fs";
import { join } from "node:path";

import { home } from "./paths.mjs";
import { command } from "./request.mjs";

// sendNativeMessage starts a fresh host for exactly one frame.
function reply(data) {
  const payload = Buffer.from(JSON.stringify(data));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(payload.length);
  process.stdout.write(Buffer.concat([size, payload]));
}
let frame = Buffer.alloc(0);
for await (const chunk of process.stdin) {
  frame = Buffer.concat([frame, chunk]);
  if (frame.length >= 4) {
    const length = frame.readUInt32LE(0);
    if (length > 65536) {
      reply({ error: "请求超过上限" });
      break;
    }
    if (frame.length >= length + 4) {
      try {
        const body = JSON.parse(frame.subarray(4, length + 4));
        reply(
          await command(body, readFileSync(join(home, "desktop.key"), "utf8")),
        );
      } catch {
        reply({ error: "连接不到本机服务，请启动 pnpm ice:desk" });
      }
      break;
    }
  }
}
