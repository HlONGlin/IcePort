import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function nasCommand(data, key) {
  const endpoint = process.env.ICEPORT_NAS_URL;
  if (!endpoint || !URL.canParse(endpoint))
    throw Error("请设置 ICEPORT_NAS_URL");
  const url = new URL(endpoint);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    (url.protocol === "http:" && url.hostname !== "127.0.0.1") ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error("NAS 地址须为 HTTPS 根地址或本机 SSH 转发地址");
  const response = await fetch(new URL("/v1/command", url), {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    redirect: "error",
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(30000),
  });
  return response.json();
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const key = process.env.ICEPORT_AI_TOKEN;
  if (!key) throw Error("请设置 NAS 的 ICEPORT_AI_TOKEN");
  const [op, id, arg] = process.argv.slice(2);
  if (!["list", "status", "start", "stop", "save"].includes(op))
    throw Error(
      "用法 list | status | start ID REV | stop ID | save ID或- JSON",
    );
  const result = await nasCommand(
    {
      op,
      id: id === "-" ? undefined : id,
      ...(op === "start" ? { rev: Number(arg) } : {}),
      ...(op === "save" ? { profile: JSON.parse(arg) } : {}),
    },
    key,
  );
  if (result.error) process.exitCode = 1;
  console.log(JSON.stringify(result, null, 2));
}
