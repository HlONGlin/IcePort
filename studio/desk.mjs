import { randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

import { RequestError, validToken } from "./server/validation.mjs";
import { Control } from "./control.mjs";
import { deskPort, deskURL, home } from "./paths.mjs";

const edgeKey = randomBytes(32).toString("hex");
const aiKey = process.env.ICEPORT_AI_TOKEN;
if (aiKey && !validToken(aiKey))
  throw Error("ICEPORT_AI_TOKEN 令牌至少需要 32 个字符");
function authorized(header, token) {
  if (!token || typeof header !== "string") return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${token}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
let ready = false;
const control = new Control(home, {
  server: process.env.ICEPORT_SERVER,
  token: process.env.ICEPORT_REMOTE_TOKEN,
  ai: !!aiKey,
  channel: process.env.ICEPORT_BROWSER === "chromium" ? "chromium" : "msedge",
  headless: process.env.ICEPORT_HEADLESS === "1",
});
const server = createServer(async (req, res) => {
  function reply(status, body) {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(JSON.stringify(body));
  }
  try {
    if (!ready) return reply(503, { error: "服务未就绪" });
    if (
      req.headers.host !== `127.0.0.1:${deskPort}` ||
      req.headers.origin ||
      req.headers["sec-fetch-site"]
    )
      return reply(403, { error: "仅支持本机客户端" });
    if (
      req.method !== "POST" ||
      req.url !== "/v1/command" ||
      req.headers["content-type"] !== "application/json"
    )
      return reply(400, { error: "需要 JSON 命令" });
    const actor = authorized(req.headers.authorization, edgeKey)
      ? "edge"
      : authorized(req.headers.authorization, aiKey)
        ? "ai"
        : null;
    if (!actor) return reply(401, { error: "请检查授权或启用 AI 接口" });
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > 65536) return reply(413, { error: "请求超过 64 KiB" });
      chunks.push(chunk);
    }
    let command;
    try {
      command = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      return reply(400, { error: "无效的 JSON" });
    }
    const value = await control.dispatch(command, actor);
    return reply(200, { value });
  } catch (error) {
    return reply(error instanceof RequestError ? error.status : 500, {
      error:
        error instanceof RequestError ||
        error.message.startsWith("IceCore") ||
        error.message.startsWith("未能确认")
          ? error.message
          : "操作失败，请检查本机配置",
    });
  }
});
server.requestTimeout = 10000;
server.headersTimeout = 8000;
server.listen(deskPort, "127.0.0.1");
await once(server, "listening");
try {
  await control.init();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, "desktop.key"), edgeKey, { mode: 0o600 });
  ready = true;
  console.log(
    "IcePort 本机服务已启动",
    deskURL,
    "· AI",
    aiKey ? "开启" : "关闭",
  );
} catch (e) {
  server.close();
  await control.close();
  throw e;
}
async function shutdown() {
  if (!ready) return;
  ready = false;
  server.close();
  await control.close();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
