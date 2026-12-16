import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

import { files } from "./files.mjs";
// This process has only the browser data volume and a private IPC volume.
// No manager credentials or API data are passed to the desktop.
import {
  corePort,
  nodeConfig,
  publicNode,
  readNodes,
  verifyIP,
  writeNodes,
} from "./nodes.mjs";

const manager = "/ipc/manager";
let limit = Number(process.env.ICEPORT_MAX_BROWSERS || 2);
let idle = Number(process.env.ICEPORT_IDLE_MINUTES || 15);
if (
  !Number.isInteger(limit) ||
  limit < 1 ||
  limit > 8 ||
  !Number.isInteger(idle) ||
  idle < 1 ||
  idle > 1440
)
  throw Error("浏览器上限须为 1 至 8，保留时间须为 1 至 1440 分钟");
const maximum = limit;
const prefsFile = "/browsers/.settings.json";
const validSettings = (p) =>
  Number.isInteger(p?.limit) &&
  p.limit >= 1 &&
  p.limit <= 8 &&
  Number.isInteger(p.idle) &&
  p.idle >= 1 &&
  p.idle <= 1440;
try {
  const settings = JSON.parse(await readFile(prefsFile, "utf8"));
  if (!validSettings(settings)) throw Error("浏览器设置文件无效");
  limit = Math.min(maximum, settings.limit);
  idle = settings.idle;
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const active = new Map();
let shuttingDown = false;
let queue = Promise.resolve();
function serial(job) {
  const result = queue.then(job);
  queue = result.catch(() => {});
  return result;
}
async function terminate(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  const ended = once(child, "exit").catch(() => {});
  child.kill("SIGTERM");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 5500);
  await ended;
  clearTimeout(timeout);
}
async function stop(run) {
  if (!run || active.get(run.id) !== run) return;
  run.closing = true;
  await terminate(run.browser);
  await terminate(run.core);
  await Promise.all([terminate(run.wm), terminate(run.x), terminate(run.bus)]);
  await rm(run.socket, { force: true });
  active.delete(run.id);
}
function launch(run, name, args) {
  const c = spawn(name, args, { env: run.env, stdio: "ignore" });
  const cleanup = () => {
    run.failed = true;
    if (!run.closing) void serial(() => stop(run));
  };
  c.on("error", cleanup);
  c.once("exit", cleanup);
  return c;
}
async function start(p) {
  const prev = active.get(p.id);
  if (p.automation && prev && !prev.automation)
    return { error: "当前窗口由管理员使用" };
  if (prev && prev.rev === p.rev && !prev.failed && !prev.closing) {
    if (!p.automation) prev.automation = false;
    if (prev.node?.expectedIP) {
      try {
        await verifyIP(prev.proxyPort, prev.node);
      } catch (error) {
        await stop(prev);
        return { error: error.message };
      }
    }
    prev.last = Date.now();
    return { socket: prev.socket };
  }
  if (prev) await stop(prev);
  if (active.size >= limit)
    return { error: "已达到 NAS 运行上限，请先停止一个浏览器" };
  let display = 30;
  const used = new Set(Array.from(active.values(), (r) => r.display));
  while (used.has(display)) display++;
  const home = `/browsers/${p.id}`;
  const profile = `${home}/firefox`;
  const socket = `/ipc/screen-${randomBytes(16).toString("hex")}`;
  const run = {
    id: p.id,
    rev: p.rev,
    automation: p.automation === true,
    display,
    socket,
    last: Date.now(),
    env: {
      DISPLAY: `:${display}`,
      HOME: home,
      PATH: "/usr/bin:/bin",
      LANG: "C.UTF-8",
      TZ: p.zone,
      XDG_RUNTIME_DIR: `/tmp/ice-${display}`,
      XAUTHORITY: `/tmp/auth-${display}`,
      ICEPORT_FILE_DIR: `${home}/files`,
      ICEPORT_PROXY_PORT: "",
    },
  };
  active.set(run.id, run);
  try {
    await mkdir(profile, { recursive: true, mode: 0o700 });
    await mkdir(run.env.XDG_RUNTIME_DIR, { recursive: true, mode: 0o700 });
    await mkdir(run.env.ICEPORT_FILE_DIR, { recursive: true, mode: 0o700 });
    if (p.node) {
      const node = (await readNodes()).find((n) => n.name === p.node);
      if (!node) throw Error("NAS 找不到绑定的出口，已阻止直连");
      run.node = node;
      run.core = spawn("/usr/local/bin/iceport-egress", ["--loopback-browser"], {
        env: {},
        stdio: ["pipe", "pipe", "ignore"],
      });
      const lost = () => {
        run.failed = true;
        if (!run.closing) void serial(() => stop(run));
      };
      run.core.once("exit", lost);
      run.core.on("error", lost);
      run.proxyPort = await corePort(run.core, node);
      await verifyIP(run.proxyPort, node);
      run.env.ICEPORT_PROXY_PORT = String(run.proxyPort);
    }
    const prefs = {
      "browser.startup.homepage": "about:blank",
      "browser.startup.page": 3,
      "browser.shell.checkDefaultBrowser": false,
      "browser.newtabpage.enabled": false,
      "browser.aboutwelcome.enabled": false,
      "browser.tabs.warnOnClose": false,
      "browser.warnOnQuitShortcut": false,
      "browser.sessionstore.resume_from_crash": true,
      "intl.accept_languages": `${p.locale},${p.locale.split("-")[0]}`,
      "intl.locale.requested": p.locale,
    };
    await writeFile(
      `${profile}/user.js`,
      Object.entries(prefs)
        .map(
          ([k, v]) => `user_pref(${JSON.stringify(k)},${JSON.stringify(v)});`,
        )
        .join("\n"),
      { mode: 0o600 },
    );
    const auth = spawn(
      "xauth",
      ["add", run.env.DISPLAY, ".", randomBytes(16).toString("hex")],
      { env: run.env, stdio: "ignore" },
    );
    if ((await once(auth, "exit"))[0] !== 0) throw Error("xauth");
    run.env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${run.env.XDG_RUNTIME_DIR}/bus`;
    run.bus = launch(run, "dbus-daemon", [
      "--session",
      "--nofork",
      `--address=${run.env.DBUS_SESSION_BUS_ADDRESS}`,
    ]);
    run.x = launch(run, "Xtigervnc", [
      run.env.DISPLAY,
      "-geometry",
      `${p.width}x${p.height}`,
      "-depth",
      "24",
      "-nolisten",
      "tcp",
      "-auth",
      run.env.XAUTHORITY,
      "-rfbport",
      "-1",
      "-rfbunixpath",
      socket,
      "-rfbunixmode",
      "0600",
      "-localhost",
      "-SecurityTypes",
      "None",
      "-AlwaysShared=0",
      "-NeverShared=1",
      "-AcceptSetDesktopSize=0",
      "-SendCutText=0",
      "-AcceptCutText=0",
      "-desktop",
      "IcePort",
    ]);
    for (let i = 0; i < 60 && !run.failed; i++) {
      if (await stat(socket).catch(() => null)) break;
      await delay(70);
    }
    await chmod(socket, 0o600);
    run.wm = launch(run, "openbox", [
      "--config-file",
      "/opt/iceport/openbox.xml",
    ]);
    run.browser = launch(run, "firefox-esr", [
      "--no-remote",
      "--profile",
      profile,
      ...(p.automation && p.automationPage
        ? ["--new-tab", p.automationPage]
        : []),
    ]);
    await delay(500);
    if (run.failed) throw Error("desktop");
    return { socket };
  } catch (error) {
    await stop(run);
    console.error("浏览器启动失败", error.code || error.message);
    return {
      error:
        p.node &&
        !run.browser &&
        !["xauth", "desktop"].includes(error.message) &&
        !error.code
          ? error.message
          : "浏览器启动失败，请检查挂载权限、内存和容器日志",
    };
  }
}
async function command(op, p) {
  if (shuttingDown) return { error: "服务正在停止" };
  if (op === "/settings") {
    if (!validSettings(p) || p.limit > maximum)
      return { error: "请在部署上限范围内设置并发数和保留时间" };
    if (active.size > p.limit) return { error: "请先停止多余的浏览器" };
    const temp = `${prefsFile}.${randomBytes(8).toString("hex")}`;
    try {
      await writeFile(temp, JSON.stringify({ limit: p.limit, idle: p.idle }), {
        flag: "wx",
        mode: 0o600,
      });
      await rename(temp, prefsFile);
    } finally {
      await rm(temp, { force: true });
    }
    limit = p.limit;
    idle = p.idle;
    return { limit, idle };
  }
  if (op === "/nodes") {
    const nodes = await readNodes();
    if (p?.op === "list") return { nodes: nodes.map(publicNode) };
    const incoming = p?.op === "save" ? nodeConfig(p.item) : null;
    const name = incoming?.name ?? p?.name;
    if (!name || !["save", "remove"].includes(p.op))
      return { error: "无效出口操作" };
    if (Array.from(active.values()).some((r) => r.node?.name === name))
      return { error: "请先停止绑定此出口的浏览器" };
    const next = nodes.filter((n) => n.name !== name);
    if (incoming) next.push(incoming);
    if (next.length > 128) return { error: "NAS 最多保存 128 个出口" };
    await writeNodes(next);
    return { nodes: next.map(publicNode) };
  }
  if (typeof p?.id !== "string" || !/^[0-9a-f-]{36}$/.test(p.id))
    return { error: "无效编号" };
  const run = active.get(p.id);
  if (op === "/stop") {
    if (p.automation && run && !run.automation)
      return { error: "当前窗口由管理员使用" };
    await stop(run);
    return { ok: true };
  }
  if (op === "/ping") {
    if (run && !run.closing && run.socket === p.socket) {
      run.last = Date.now();
      return { ok: true };
    }
    return { ok: false };
  }
  if (
    op !== "/start" ||
    typeof p.node !== "string" ||
    p.node.length > 64 ||
    !Number.isInteger(p.width) ||
    p.width < 800 ||
    p.width > 3840 ||
    !Number.isInteger(p.height) ||
    p.height < 600 ||
    p.height > 2160 ||
    typeof p.zone !== "string" ||
    typeof p.locale !== "string" ||
    !Number.isSafeInteger(p.rev)
  )
    return { error: "浏览器配置无效" };
  return start(p);
}
const server = createServer(async (req, res) => {
  function reply(data) {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  }
  let transfer = false;
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/files") {
      transfer = true;
      const run = active.get(url.searchParams.get("id"));
      if (
        !run ||
        run.closing ||
        run.failed ||
        run.socket !== url.searchParams.get("socket")
      )
        throw Error("请先连接分区浏览器");
      await files(req, res, run, url.searchParams);
      return;
    }
    if (req.url === "/status" && req.method === "GET") {
      reply({
        maximum,
        limit,
        idle,
        running: Array.from(active.values(), (r) => ({
          id: r.id,
          rev: r.rev,
          automation: r.automation,
          stopping: !!r.closing,
        })),
      });
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 65536) throw Error();
    }
    reply(await serial(() => command(req.url, JSON.parse(body))));
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (transfer) {
      res.writeHead(error.code === "ENOENT" ? 404 : 409, {
        "content-type": "application/json",
      });
      res.end(
        JSON.stringify({
          error:
            error.code === "EEXIST"
              ? "同名文件已存在"
              : error.code
                ? "文件不可用"
                : error.message,
        }),
      );
      return;
    }
    if (error.code === "EEXIST") reply({ error: "同名文件已存在" });
    else if (error.code) reply({ error: "文件或浏览器请求失败" });
    else reply({ error: error.message });
  }
});
const isIdle = (run) => Date.now() - run.last > idle * 60000;
let lastCheck = 0;
const timer = setInterval(() => {
  if (Date.now() - lastCheck > 120000) {
    lastCheck = Date.now();
    for (const run of active.values()) {
      if (run.node?.expectedIP && run.proxyPort && !run.closing)
        verifyIP(run.proxyPort, run.node).catch(() => serial(() => stop(run)));
    }
  }
  for (const run of active.values()) {
    if (isIdle(run)) void serial(() => isIdle(run) && stop(run));
  }
}, 5000);
await rm(manager, { force: true });
server.listen(manager);
await once(server, "listening");
await chmod(manager, 0o600);
async function shutdown() {
  shuttingDown = true;
  clearInterval(timer);
  server.close();
  await serial(() => Promise.all(Array.from(active.values(), stop)));
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
