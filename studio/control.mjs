import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { isIP } from "node:net";
import { hostname } from "node:os";
import { join } from "node:path";

import {
  id as validId,
  label,
  MAX_HOLDERS,
  MAX_PROFILES,
  profile as validate,
  RequestError,
  validToken,
} from "./server/validation.mjs";
import { openWindow, pageLinks, startCore, verifyIP } from "./engine.mjs";

const secret = () => randomBytes(32).toString("hex");
const check = (ok, text, status = 400) => {
  if (!ok) throw new RequestError(status, text);
};
const defaults = {
  group: "",
  node: "",
  locale: "zh-CN",
  zone: "Asia/Shanghai",
  width: 1440,
  height: 900,
  rev: 0,
};

function origin(value) {
  check(typeof value === "string" && URL.canParse(value), "服务地址格式无效");
  const u = new URL(value);
  check(
    !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/" &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" && u.hostname === "127.0.0.1")),
    "只支持 HTTPS 根地址或 http://127.0.0.1 端口",
  );
  return u.origin;
}
function nodeInfo(item) {
  check(
    item && typeof item.alias === "string" && item.alias,
    "节点别名不能为空",
  );
  validate({ ...defaults, name: "验证", node: item.alias });
  check(
    item.outbound &&
      ["http", "socks5", "shadowsocks", "trojan", "vmess", "vless"].includes(
        item.outbound.type,
      ),
    "请选择支持的 IceCore 出站格式",
  );
  check(
    typeof item.outbound.server === "string" &&
      !!item.outbound.server &&
      Number.isInteger(item.outbound.port) &&
      item.outbound.port > 0 &&
      item.outbound.port <= 65535,
    "节点主机或端口无效",
  );
  if (item.expectedIP) {
    check(
      typeof item.expectedIP === "string" &&
        isIP(item.expectedIP) &&
        typeof item.check === "string" &&
        URL.canParse(item.check),
      "固定 IP 需要有效地址与 HTTPS 检测网址",
    );
    const u = new URL(item.check);
    check(
      u.protocol === "https:" && !u.username && !u.password && !u.hash,
      "检测地址须使用 HTTPS",
    );
  }
  return {
    alias: item.alias,
    expectedIP: item.expectedIP || "",
    type: item.outbound.type,
  };
}
function save(file, data) {
  const temp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(data, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
  renameSync(temp, file);
}
export class Control {
  constructor(home, options = {}) {
    this.home = home;
    mkdirSync(home, { recursive: true, mode: 0o700 });
    this.options = options;
    this.device =
      options.device ||
      `设备-${createHash("sha256")
        .update(hostname())
        .update("\0")
        .update(home)
        .digest("hex")
        .slice(0, 10)}`;
    this.running = new Map();
    this.events = [];
    this.nodeFile = join(home, "nodes.json");
    this.nodes = existsSync(this.nodeFile)
      ? JSON.parse(readFileSync(this.nodeFile, "utf8"))
      : [];
    this.nodes.forEach(nodeInfo);
    check(
      new Set(this.nodes.map((n) => n.alias)).size === this.nodes.length,
      "nodes.json 中有重复别名",
    );
    this.chain = Promise.resolve();
  }

  async init() {
    if (this.options.server) {
      this.endpoint = {
        url: origin(this.options.server),
        token: this.options.token,
        local: false,
      };
      check(
        validToken(this.endpoint.token),
        "请设置有效的 ICEPORT_REMOTE_TOKEN",
      );
    } else {
      const { startServer } = await import("./server/main.mjs");
      const adminToken = secret();
      this.local = await startServer({
        port: 0,
        data: join(this.home, "metadata"),
        token: secret(),
        adminToken,
      });
      this.endpoint = {
        url: `http://127.0.0.1:${this.local.address().port}`,
        token: adminToken,
        local: true,
      };
      this.defaultEndpoint = this.endpoint;
    }
    this.monitor = setInterval(() => {
      for (const run of this.running.values()) this.tick(run);
    }, this.options.interval || 15000);
    this.monitor.unref();
    return this;
  }

  async api(path, body, method, endpoint = this.endpoint) {
    let response;
    let data;
    try {
      response = await fetch(`${endpoint.url}/v1/${path}`, {
        method: method || (body ? "POST" : "GET"),
        headers: {
          Authorization: `Bearer ${endpoint.token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(5500),
      });
      data = await response.json();
    } catch {
      throw new RequestError(503, "无法连接分区服务，请检查服务端地址和网络");
    }
    check(
      response.ok,
      typeof data?.error === "string" ? data.error : "分区服务请求失败",
      response.status,
    );
    return data;
  }

  async catalog(endpoint = this.endpoint) {
    const reply = await this.api("profiles", null, null, endpoint);
    check(
      Array.isArray(reply.profiles) && reply.profiles.length <= MAX_PROFILES,
      "分区列表无效",
    );
    const profiles = reply.profiles.map((raw) => {
      const {
        id,
        name,
        group,
        node,
        locale,
        zone,
        width,
        height,
        rev,
        holders,
        shared,
      } = raw;
      validId(id);
      const fields = { name, group, node, locale, zone, width, height, rev };
      validate(fields);
      check(
        Array.isArray(holders) &&
          holders.length <= MAX_HOLDERS &&
          typeof shared === "boolean",
        "锁定状态无效",
      );
      for (const h of holders) {
        label(h.device, "device");
        check(Number.isSafeInteger(h.expiresAt), "锁定时间无效");
      }
      const r = this.running.get(id);
      return {
        id,
        ...fields,
        shared: !!shared,
        holders: holders.map((h) => ({
          device: String(h.device),
          expiresAt: Number(h.expiresAt),
        })),
        active: r?.actor || "",
        verified: r?.verified || null,
      };
    });
    return { profiles, admin: reply.admin === true };
  }

  event(id, action) {
    this.events.unshift({ at: Date.now(), id, device: this.device, action });
    this.events = this.events.slice(0, 100);
  }

  async tick(run) {
    if (run.checking || run.ending || run.starting) return;
    run.checking = true;
    try {
      const result = await this.api(`profiles/${run.id}/renew`, {
        lease: run.lease,
      });
      if (run.ending) return;
      this.arm(run, result.expiresAt);
      if (run.node?.expectedIP) {
        await verifyIP(run.core.proxy, run.node);
        run.verified = Date.now();
      }
    } catch (e) {
      await this.end(run, `检查未通过，已停止 · ${e.message}`);
    } finally {
      run.checking = false;
    }
  }

  arm(run, expiresAt) {
    clearTimeout(run.timer);
    const remaining = expiresAt - Date.now() - 4000;
    check(
      Number.isFinite(remaining) && remaining > 0,
      "服务端时间异常或租约已过期",
    );
    run.timer = setTimeout(
      () => void this.end(run, "锁已到期"),
      Math.min(remaining, 86000),
    );
    run.timer.unref();
  }

  async start(id, actor, rev) {
    check(!this.running.has(id), "本机已在使用此分区", 423);
    const p = (await this.catalog()).profiles.find((row) => row.id === id);
    check(p, "分区不存在", 404);
    check(p.rev === rev, "配置版本已变更，请先刷新", 409);
    const node = this.nodes.find((item) => item.alias === p.node);
    check(!p.node || node, "本机未配置该节点，已阻止启动");
    const { lease, expiresAt } = await this.api(`profiles/${id}/acquire`, {
      rev,
      device: `${this.device}-${actor}`,
    });
    const run = { id, lease, node, actor, starting: true };
    this.running.set(id, run);
    try {
      this.arm(run, expiresAt);
      if (node) {
        run.core = await startCore(
          node.outbound,
          () => void this.end(run, "IceCore 已退出"),
        );
        await verifyIP(run.core.proxy, node);
        if (node.expectedIP) run.verified = Date.now();
      }
      check(!run.ending, "启动已取消");
      const scope = this.endpoint.local
        ? "local"
        : createHash("sha256").update(this.endpoint.url).digest("hex");
      const ctx = await openWindow(
        join(this.home, "profiles", scope),
        p,
        run.core?.proxy,
        this.options,
      ).catch(() => {
        throw new RequestError(
          503,
          "无法启动独立窗口，请检查 Edge 安装及目录占用",
        );
      });
      if (run.ending) {
        await ctx.close();
        throw new RequestError(409, "启动已取消");
      }
      run.ctx = ctx;
      ctx.once("close", () => void this.end(run, "窗口已关闭"));
      run.starting = false;
      const renewed = await this.api(`profiles/${id}/renew`, { lease });
      check(!run.ending, "窗口已关闭");
      this.arm(run, renewed.expiresAt);
      this.event(id, `启动 · ${actor}`);
      return { id, active: actor };
    } catch (e) {
      await this.end(run, "启动中止");
      throw e;
    }
  }

  end(run, reason) {
    if (run.ending) return run.ending;
    run.ending = Promise.resolve().then(async () => {
      clearTimeout(run.timer);
      run.core?.stop();
      await run.ctx?.close().catch(() => {});
      try {
        await this.api(`profiles/${run.id}/release`, { lease: run.lease });
      } catch {
        this.event(run.id, "释放未确认，等待服务端回收");
      }
      this.running.delete(run.id);
      this.event(run.id, reason);
    });
    return run.ending;
  }

  dispatch(command, actor = "edge") {
    const task = this.chain.then(() => this.handle(command, actor));
    this.chain = task.catch(() => {});
    return task;
  }

  async handle(command, actor) {
    check(command && typeof command === "object", "请求格式错误");
    const { op, id } = command;
    if (actor === "ai")
      check(
        ["list", "start", "stop", "save"].includes(op),
        "此操作需使用本机管理台",
        403,
      );
    if (op === "snapshot") {
      const config = await this.handle({ op: "config" }, actor);
      try {
        return { config, ...(await this.catalog()) };
      } catch (err) {
        return {
          config,
          profiles: [],
          admin: false,
          error: err instanceof RequestError ? err.message : "读取分区配置失败",
        };
      }
    }
    if (op === "config")
      return {
        server: this.endpoint.local ? "" : this.endpoint.url,
        device: this.device,
        nodes: this.nodes.map(nodeInfo),
        ai: !!this.options.ai,
        events: this.events,
        canLocal: !!this.defaultEndpoint,
      };
    if (op === "connect") {
      check(!this.running.size, "先停止全部独立窗口");
      const next = command.server
        ? { url: origin(command.server), token: command.token, local: false }
        : this.defaultEndpoint;
      check(next && validToken(next.token), "需要有效令牌或本机服务");
      await this.catalog(next);
      this.endpoint = next;
      this.events = [];
      return { connected: true };
    }
    if (op === "addNode") {
      const item = command.item;
      nodeInfo(item);
      check(
        !this.nodes.some((n) => n.alias === item.alias),
        "别名重复，请使用新的节点名",
      );
      const test = await startCore(item.outbound, () => {});
      try {
        await verifyIP(test.proxy, item);
      } finally {
        test.stop();
      }
      const nodes = [...this.nodes, item];
      save(this.nodeFile, nodes);
      this.nodes = nodes;
      return nodeInfo(item);
    }
    if (op === "removeNode") {
      const { alias } = command;
      check(
        this.nodes.some((n) => n.alias === alias),
        "节点不存在",
      );
      check(
        ![...this.running.values()].some((run) => run.node?.alias === alias),
        "请先停止正在使用该节点的窗口",
        423,
      );
      check(
        !(await this.catalog()).profiles.some((p) => p.node === alias),
        "请先修改绑定该节点的分区",
        423,
      );
      const next = this.nodes.filter((n) => n.alias !== alias);
      save(this.nodeFile, next);
      this.nodes = next;
      return { removed: true };
    }
    if (op === "logs") return this.api("logs");
    if (op === "list") {
      const state = await this.catalog();
      return actor === "ai" ? { profiles: state.profiles } : state;
    }
    if (op === "save") {
      const key = id || randomUUID();
      validId(key);
      const data = id ? command.profile : { ...defaults, ...command.profile };
      validate(data);
      check(
        !data.node || this.nodes.some((n) => n.alias === data.node),
        "本机尚未配置该出口",
      );
      check(
        (id && data.rev > 0) || (!id && data.rev === 0),
        "请提供当前版本号",
      );
      await this.api(`profiles/${key}`, data, "PUT");
      this.event(key, `保存配置 · ${actor}`);
      return { id: key };
    }
    validId(id);
    if (op === "start") {
      if (command.server !== undefined)
        check(
          !this.endpoint.local && command.server === this.endpoint.url,
          "分区服务已切换，请重新确认",
          409,
        );
      return this.start(id, actor, command.rev);
    }
    const run = this.running.get(id);
    if (op === "stop") {
      check(run, "该分区未在本机运行", 409);
      check(
        actor === "edge" || run.actor === actor,
        "AI 只能停止自己启动的分区",
        403,
      );
      await this.end(run, `停止 · ${actor}`);
      return { stopped: true };
    }
    if (op === "links") {
      check(run?.ctx && !run.ending, "请先启动独立分区");
      return { links: pageLinks(run.ctx) };
    }
    if (op === "unlock" || op === "policy") {
      const data = await this.api(
        `profiles/${id}/${op}`,
        op === "unlock" ? {} : { shared: command.shared },
      );
      if (op === "unlock" && run) await this.end(run, "管理员解除占用");
      return data;
    }
    throw new RequestError(400, "未知操作");
  }

  async close() {
    clearInterval(this.monitor);
    await this.chain;
    await Promise.all(
      [...this.running.values()].map((r) => this.end(r, "服务已停止")),
    );
    if (this.local) await new Promise((resolve) => this.local.close(resolve));
  }
}
