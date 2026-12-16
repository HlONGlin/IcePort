import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const execute = promisify(execFile);
const file = "/browsers/.nodes.json";
const types = new Set([
  "http",
  "socks5",
  "shadowsocks",
  "trojan",
  "vmess",
  "vless",
]);
const alias = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]{0,63}$/u;

export function nodeConfig(item) {
  const { name, outbound, expectedIP, check } = item ?? {};
  if (
    typeof name !== "string" ||
    !alias.test(name) ||
    name !== name.trim() ||
    isIP(name)
  )
    throw Error("请输入有效的出口别名");
  if (
    !types.has(outbound?.type) ||
    typeof outbound.server !== "string" ||
    !outbound.server.trim() ||
    !Number.isInteger(outbound.port) ||
    outbound.port < 1 ||
    outbound.port > 65535 ||
    outbound.dialer_proxy != null
  )
    throw Error("请选择支持的单一 IceCore 出站，填写服务器和端口");
  if (typeof expectedIP !== "string" || typeof check !== "string")
    throw Error("请核对 IP 检测配置");
  if (expectedIP || check) {
    const target = URL.canParse(check) ? new URL(check) : null;
    if (
      !isIP(expectedIP) ||
      target?.protocol !== "https:" ||
      target.username ||
      target.password ||
      target.hash
    )
      throw Error("请同时填写预期 IP 和 HTTPS 检测网址");
  }
  return { name, outbound, expectedIP, check };
}

export async function readNodes() {
  try {
    return JSON.parse(await readFile(file, "utf8")).map(nodeConfig);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw Error("NAS 出口配置文件无法读取");
  }
}

export async function writeNodes(nodes) {
  const temp = `${file}.${randomBytes(12).toString("hex")}`;
  try {
    await writeFile(temp, JSON.stringify(nodes, null, 2), {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

export function publicNode(node) {
  return {
    name: node.name,
    type: node.outbound.type,
    expectedIP: node.expectedIP,
  };
}

export async function corePort(child, node) {
  const lines = createInterface({ input: child.stdout });
  const signal = AbortSignal.timeout(8000);
  child.stdin.on("error", () => {});
  try {
    const ready = Promise.race([
      once(lines, "line", { signal }),
      once(child, "exit", { signal }).then(() => {
        throw Error("IceCore 拒绝该出站配置");
      }),
      once(child, "error", { signal }).then(() => {
        throw Error("IceCore 无法执行");
      }),
    ]);
    child.stdin.write(
      `${JSON.stringify(node.outbound)}\n${JSON.stringify({
        username: "unused",
        password: "unused",
      })}\n`,
    );
    const [line] = await ready;
    const port = Number(line);
    if (
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      child.exitCode !== null ||
      child.signalCode !== null
    )
      throw Error("IceCore 启动失败");
    return port;
  } finally {
    lines.close();
    child.stdout.resume();
  }
}

function canonicalIP(ip) {
  return isIP(ip) === 6 ? new URL(`http://[${ip}]`).hostname : ip;
}

export async function verifyIP(port, node) {
  if (!node.expectedIP) return;
  try {
    const { stdout } = await execute(
      "/usr/bin/curl",
      [
        "--disable",
        "--silent",
        "--fail",
        "--noproxy",
        "",
        "--proxy",
        `http://127.0.0.1:${port}`,
        "--max-time",
        "6",
        "--max-filesize",
        "128",
        "--proto",
        "=https",
        "--",
        node.check,
      ],
      { env: {}, maxBuffer: 1024 },
    );
    const ip = stdout.trim();
    if (!isIP(ip) || canonicalIP(ip) !== canonicalIP(node.expectedIP))
      throw Error();
  } catch {
    throw Error("出口 IP 核验失败，已停止该浏览器");
  }
}
