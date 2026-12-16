import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { isIP } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { chromium, request } from "@playwright/test";

import { localLink } from "./ui/links.mjs";
import { executable } from "./paths.mjs";

export async function startCore(outbound, onLoss) {
  const auth = {
    username: "iceport",
    password: randomBytes(24).toString("hex"),
  };
  const child = spawn(executable, [], {
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
    env:
      process.platform === "win32"
        ? { SystemRoot: process.env.SystemRoot }
        : {},
  });
  let active = false;
  child.once("exit", () => {
    if (active) onLoss();
  });
  child.stdin.on("error", () => {});
  const reader = createInterface({ input: child.stdout });
  const stop = () => {
    active = false;
    child.stdin.end();
    if (child.exitCode === null) child.kill();
  };
  const signal = AbortSignal.timeout(8000);
  try {
    const ready = Promise.race([
      once(reader, "line", { signal }),
      once(child, "exit", { signal }).then(() => {
        throw Error("启动失败");
      }),
    ]);
    child.stdin.write(`${JSON.stringify(outbound)}\n${JSON.stringify(auth)}\n`);
    const [line] = await ready;
    const port = Number(line);
    if (
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      child.exitCode !== null
    )
      throw Error("无端口");
    active = true;
    return { proxy: { server: `http://127.0.0.1:${port}`, ...auth }, stop };
  } catch {
    stop();
    throw Error("IceCore 启动失败，请检查内核和节点格式");
  } finally {
    reader.close();
  }
}

export async function verifyIP(proxy, node) {
  if (!node.expectedIP) return;
  const client = await request.newContext({ proxy });
  try {
    const response = await client.get(node.check, {
      timeout: 6500,
      maxRedirects: 0,
    });
    const ip = (await response.text()).trim();
    if (!response.ok() || !isIP(ip) || ip !== node.expectedIP) throw Error();
  } catch {
    throw Error("未能确认预期出口 IP，已阻止继续使用");
  } finally {
    await client.dispose();
  }
}

export async function openWindow(dir, p, proxy, options = {}) {
  const args = [`--window-size=${p.width},${p.height}`];
  if (proxy)
    args.push(
      "--disable-quic",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--proxy-bypass-list=<-loopback>",
    );
  const context = await chromium.launchPersistentContext(join(dir, p.id), {
    channel: options.channel || "msedge",
    headless: !!options.headless,
    viewport: null,
    locale: p.locale,
    timezoneId: p.zone,
    args,
    proxy: proxy ? { ...proxy, bypass: "<-loopback>" } : undefined,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
    env: browserEnv(),
    timeout: 25000,
  });
  return context;
}
function browserEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("ICEPORT_")) delete env[k];
  return env;
}
export function pageLinks(ctx) {
  return [
    ...new Set(
      ctx
        .pages()
        .map((p) => localLink(p.url()))
        .filter(Boolean),
    ),
  ].slice(0, 60);
}
