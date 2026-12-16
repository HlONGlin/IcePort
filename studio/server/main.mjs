import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import { isIP } from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  bool,
  fields,
  id,
  integer,
  label,
  LEASE_MS,
  MAX_BODY_BYTES,
  MAX_HOLDERS,
  MAX_LOGS,
  MAX_PROFILES,
  profile as validateProfile,
  PROFILE_FIELDS,
  RequestError,
  validLease,
  validToken,
} from "./validation.mjs";

const HOST = "127.0.0.1";
const STATE_VERSION = 1;
const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

function json(value) {
  return JSON.stringify(value);
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function leaseHash(value) {
  return sha256(`iceport-lease\0${value}`);
}

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function initialState() {
  return { version: STATE_VERSION, profiles: [], leases: [], logs: [] };
}

function statePayload(state) {
  return json({
    version: STATE_VERSION,
    profiles: state.profiles,
    leases: state.leases,
    logs: state.logs,
  });
}

function envelopeFor(state) {
  const payload = statePayload(state);
  return {
    version: STATE_VERSION,
    checksum: sha256(payload),
    state: JSON.parse(payload),
  };
}

function isValidState(value) {
  if (
    value === null ||
    typeof value !== "object" ||
    value.version !== STATE_VERSION ||
    typeof value.checksum !== "string" ||
    value.state === null ||
    typeof value.state !== "object"
  )
    return false;
  const state = value.state;
  if (
    value.checksum !== sha256(json(state)) ||
    state.version !== STATE_VERSION ||
    !Array.isArray(state.profiles) ||
    !Array.isArray(state.leases) ||
    !Array.isArray(state.logs)
  )
    return false;
  return (
    state.profiles.length <= MAX_PROFILES &&
    state.leases.length <= MAX_PROFILES * MAX_HOLDERS &&
    state.logs.length <= MAX_LOGS
  );
}

async function readStateFile(file) {
  let raw;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const value = JSON.parse(raw);
  if (!isValidState(value)) throw Error("数据文件校验失败，请先检查备份");
  return value.state;
}

async function loadState(data) {
  const current = await readStateFile(path.join(data, "state.json"));
  if (current) return current;
  const backup = await readStateFile(path.join(data, "state.json.bak"));
  return backup || initialState();
}

async function fsyncDirectory(data) {
  try {
    const handle = await fs.open(data, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Windows does not allow opening a directory as an fsync-able file.
  }
}

async function atomicWriteState(data, state) {
  const current = path.join(data, "state.json");
  const backup = path.join(data, "state.json.bak");
  const temp = path.join(
    data,
    `.state.${process.pid}.${crypto.randomBytes(8).toString("hex")}.tmp`,
  );
  const backupTemp = `${temp}.bak`;
  try {
    const handle = await fs.open(temp, "wx", 0o600);
    try {
      await handle.writeFile(Buffer.from(json(envelopeFor(state)), "utf8"));
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Never remove the committed state before its replacement is durable.
    try {
      await fs.copyFile(current, backupTemp);
      await fs.rename(backupTemp, backup);
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
    await fs.rename(temp, current);
    await fsyncDirectory(data);
  } finally {
    await Promise.all(
      [temp, backupTemp].map((file) =>
        fs.rm(file, { force: true }).catch(() => {}),
      ),
    );
  }
}

async function acquireDirectoryLock(data) {
  const file = path.join(data, ".lock");
  if (process.platform === "linux") {
    // Container PIDs can be reused on restart. Hold a kernel-managed file
    // lock for the lifetime of this writer. The JSON format stays unchanged.
    if (
      await fs.stat(file).catch((e) => {
        if (e.code !== "ENOENT") throw e;
        return null;
      })
    )
      throw new RequestError(
        409,
        "存在旧版 .lock，请先停止旧服务并检查数据目录",
      );
    const { DatabaseSync } = await import("node:sqlite");
    const owner = new DatabaseSync(path.join(data, ".writer.sqlite"));
    try {
      owner.exec("BEGIN IMMEDIATE");
    } catch (error) {
      owner.close();
      if (error.errcode === 5)
        throw new RequestError(409, "数据目录已被其他进程占用");
      throw error;
    }
    return () => owner.close();
  }
  const contents = json({
    pid: process.pid,
    host: os.hostname(),
    nonce: crypto.randomUUID(),
  });
  const conflict = () =>
    new RequestError(409, "数据目录已被其他进程占用或锁文件异常");
  async function claim() {
    const handle = await fs.open(file, "wx", 0o600);
    try {
      await handle.writeFile(contents, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  try {
    await claim();
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const old = await fs.readFile(file, "utf8");
    let owner;
    try {
      owner = JSON.parse(old);
    } catch {
      throw conflict();
    }
    if (
      owner?.host !== os.hostname() ||
      !Number.isSafeInteger(owner.pid) ||
      owner.pid <= 0
    )
      throw conflict();
    try {
      process.kill(owner.pid, 0);
      throw conflict();
    } catch (probe) {
      if (probe.code !== "ESRCH") throw conflict();
    }
    // Serialize stale lock recovery and re-check ownership before removing it.
    const guard = `${file}.reclaim`;
    const handle = await fs.open(guard, "wx", 0o600).catch(() => {
      throw conflict();
    });
    try {
      if ((await fs.readFile(file, "utf8")) !== old) throw conflict();
      await fs.rm(file);
      await claim();
    } finally {
      await handle.close();
      await fs.rm(guard);
    }
  }
  return async () => {
    try {
      if ((await fs.readFile(file, "utf8")) === contents) await fs.rm(file);
    } catch {
      // A stale lock will be checked against the process at next launch.
    }
  };
}

function parsePort(value) {
  const port =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RequestError(400, "端口必须是 0 到 65535 之间的整数");
  }
  return port;
}

function configuration(options) {
  const host = options.host ?? HOST;
  if (!isIP(host)) throw new RequestError(400, "监听地址必须是 IP 地址");
  const token = options.token ?? process.env.ICEPORT_TOKEN;
  const adminToken = options.adminToken ?? process.env.ICEPORT_ADMIN_TOKEN;
  if (token === adminToken || !validToken(token) || !validToken(adminToken)) {
    throw new RequestError(
      500,
      "必须配置各不相同且至少 32 字符的 ICEPORT_TOKEN 和 ICEPORT_ADMIN_TOKEN",
    );
  }
  const aiToken =
    options.aiToken ??
    (options.cloud ? process.env.ICEPORT_AI_TOKEN : undefined) ??
    "";
  if (
    aiToken &&
    (!validToken(aiToken) || aiToken === token || aiToken === adminToken)
  )
    throw new RequestError(500, "NAS AI 令牌须独立设置且至少为 32 字符");
  const data = path.resolve(
    options.data ??
      process.env.ICEPORT_DATA ??
      path.join(process.cwd(), ".iceport-data"),
  );
  return {
    host,
    web: options.web === true,
    port: parsePort(options.port ?? process.env.ICEPORT_PORT ?? 47652),
    data,
    token,
    adminToken,
    aiToken,
  };
}

function authenticate(req, token, adminToken) {
  const value = req.headers.authorization;
  if (typeof value !== "string" || !value.startsWith("Bearer ")) {
    throw new RequestError(401, "请提供 Bearer 访问密钥");
  }
  const presented = value.slice(7);
  const admin = safeEqual(presented, adminToken);
  if (!admin && !safeEqual(presented, token))
    throw new RequestError(401, "访问密钥无效");
  return { admin };
}

async function readBody(req, max = MAX_BODY_BYTES) {
  const length = Number(req.headers["content-length"]);
  if (Number.isFinite(length) && length > max)
    throw new RequestError(413, "请求体过大");
  req.setEncoding("utf8");
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body, "utf8") > max)
      throw new RequestError(413, "请求体过大");
  }
  if (body === "") return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new RequestError(400, "请求体必须是有效 JSON");
  }
}

function send(res, status, value) {
  const text = json(value);
  res.writeHead(status, {
    ...JSON_HEADERS,
    "content-length": Buffer.byteLength(text),
  });
  res.end(text);
}

function profileById(state, profileId) {
  return state.profiles.find((item) => item.id === profileId);
}

function activeLeases(state, profileId, now = Date.now()) {
  return state.leases.filter(
    (lease) => lease.id === profileId && lease.expiresAt > now,
  );
}

function publicProfile(state, item, now = Date.now()) {
  return {
    id: item.id,
    name: item.name,
    group: item.group,
    node: item.node,
    locale: item.locale,
    zone: item.zone,
    width: item.width,
    height: item.height,
    rev: item.rev,
    shared: Boolean(item.shared),
    holders: activeLeases(state, item.id, now).map((lease) => ({
      device: lease.device,
      expiresAt: lease.expiresAt,
    })),
  };
}

function addLog(state, action, profileId = "", device = "") {
  state.logs.push({ at: Date.now(), action, id: profileId, device });
  if (state.logs.length > MAX_LOGS)
    state.logs.splice(0, state.logs.length - MAX_LOGS);
}

function expireLeases(state, now = Date.now()) {
  const expired = state.leases.filter((lease) => lease.expiresAt <= now);
  if (expired.length === 0) return false;
  state.leases = state.leases.filter((lease) => lease.expiresAt > now);
  for (const lease of expired) addLog(state, "expire", lease.id, lease.device);
  return true;
}

function findLease(state, value) {
  const hash = leaseHash(value);
  return state.leases.find((lease) => safeEqual(lease.hash, hash));
}

function pathParts(requestUrl) {
  let pathname;
  try {
    pathname = new URL(requestUrl, "http://127.0.0.1").pathname;
  } catch {
    throw new RequestError(400, "请求路径无效");
  }
  return pathname
    .split("/")
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        throw new RequestError(400, "请求路径无效");
      }
    });
}

function mutationQueue() {
  let tail = Promise.resolve();
  return (work) => {
    const next = tail.then(work, work);
    tail = next.catch(() => {});
    return next;
  };
}

const assets = new Map([
  ["/", ["index.html", "text/html"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/app.css", ["app.css", "text/css"]],
  ["/icon.svg", ["icon.svg", "image/svg+xml"]],
]);
async function serveWeb(req, res, cloud) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const pathname = req.url.split("?")[0];
  if (pathname === "/healthz") {
    send(res, 200, { ok: true });
    return true;
  }
  if (cloud && pathname === "/rfb.js") {
    const bytes = await fs.readFile(new URL("./cloud/rfb.js", import.meta.url));
    res.writeHead(200, {
      "Content-Type": "text/javascript",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    });
    res.end(bytes);
    return true;
  }
  const asset = assets.get(pathname);
  if (!asset) return false;
  const [file, type] = asset;
  const bytes = await fs.readFile(new URL(`./web/${file}`, import.meta.url));
  res.writeHead(200, {
    "Content-Type": `${type}; charset=utf-8`,
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
  });
  if (file === "index.html" && process.env.ICEPORT_EXTENSION_ID)
    res.end(
      bytes
        .toString()
        .replace(
          "opjklnjipmggipfjooamgbicgobojbpk",
          process.env.ICEPORT_EXTENSION_ID,
        ),
    );
  else res.end(bytes);
  return true;
}

export async function startServer(options = {}) {
  if (
    process.env.ICEPORT_EXTENSION_ID &&
    !/^[a-p]{32}$/.test(process.env.ICEPORT_EXTENSION_ID)
  )
    throw Error("ICEPORT_EXTENSION_ID 无效");
  const config = configuration(options);
  const makeCloud =
    config.web && options.cloud
      ? (await import("./cloud/gateway.mjs")).gateway
      : null;
  await fs.mkdir(config.data, { recursive: true, mode: 0o700 });
  const releaseLock = await acquireDirectoryLock(config.data);
  let state;
  try {
    state = await loadState(config.data);
  } catch (error) {
    await releaseLock();
    throw error;
  }
  const queue = mutationQueue();
  let closed = false;
  let saved = structuredClone(state);
  const cloud = makeCloud?.(
    ({ id: profileId, hash }) =>
      !closed &&
      saved.leases.some(
        (l) =>
          l.admin === true &&
          l.id === profileId &&
          l.hash === hash &&
          l.expiresAt > Date.now(),
      ) &&
      profileById(saved, profileId)?.shared === false,
  );
  const persist = async () => {
    try {
      await atomicWriteState(config.data, state);
      saved = structuredClone(state);
      cloud?.expire();
    } catch (err) {
      state = structuredClone(saved);
      throw err;
    }
  };
  const expireAndPersist = async () => {
    if (expireLeases(state)) await persist();
  };
  const timer = setInterval(() => {
    cloud?.expire();
    queue(expireAndPersist).catch(() => {});
  }, 1000);
  timer.unref();

  async function saveProfile(profileId, body, device = "") {
    validateProfile(body);
    const previous = profileById(state, profileId);
    if (body.rev !== (previous?.rev ?? 0))
      throw new RequestError(409, "分区版本冲突");
    if (previous) {
      if (activeLeases(state, profileId).length)
        throw new RequestError(423, "分区正在被占用");
      for (const field of PROFILE_FIELDS)
        if (field !== "rev") previous[field] = body[field];
      previous.rev += 1;
    } else {
      if (state.profiles.length >= MAX_PROFILES)
        throw new RequestError(413, "分区数量已达上限");
      state.profiles.push({ id: profileId, ...body, rev: 1, shared: false });
    }
    addLog(state, previous ? "update" : "create", profileId, device);
    await persist();
    return {
      status: previous ? 200 : 201,
      profile: publicProfile(state, profileById(state, profileId)),
    };
  }

  async function aiCommand(body) {
    if (!cloud) throw new RequestError(503, "NAS 浏览器服务未启用");
    const op = body?.op;
    if (op === "list" || op === "status") {
      fields(body, ["op"]);
      if (op === "status") return cloud.status();
      return {
        profiles: saved.profiles.map((p) => ({
          ...publicProfile(saved, p),
          automation: p.automation === true,
        })),
      };
    }
    if (op === "save") {
      fields(
        body,
        body.id === undefined ? ["op", "profile"] : ["op", "id", "profile"],
      );
      const profileId = body.id ?? crypto.randomUUID();
      id(profileId);
      return queue(async () => {
        const old = profileById(state, profileId);
        if (old && !old.automation)
          throw new RequestError(403, "管理员尚未授权此分区");
        if (old && old.node !== body.profile?.node)
          throw new RequestError(403, "AI 无权更改出口绑定");
        const result = await saveProfile(profileId, body.profile, "NAS AI");
        return { profile: result.profile };
      });
    }
    if (op !== "start" && op !== "stop")
      throw new RequestError(400, "AI 操作无效");
    fields(body, op === "start" ? ["op", "id", "rev"] : ["op", "id"]);
    id(body.id);
    const hash = crypto.randomBytes(32).toString("hex");
    const profile = await queue(async () => {
      await expireAndPersist();
      const row = profileById(state, body.id);
      if (!row) throw new RequestError(404, "分区不存在");
      if (row.shared || !row.automation)
        throw new RequestError(403, "此分区须由管理员单独授权");
      if (op === "start" && body.rev !== row.rev)
        throw new RequestError(409, "分区版本冲突");
      if (activeLeases(state, row.id).length)
        throw new RequestError(423, "分区正在被占用");
      state.leases.push({
        id: row.id,
        hash,
        device: "NAS AI",
        expiresAt: Date.now() + LEASE_MS,
      });
      await persist();
      return structuredClone(row);
    });
    let success = false;
    try {
      if (op === "start") await cloud.launch(profile);
      else await cloud.stopAutomation(profile.id);
      success = true;
      return { id: profile.id, [op === "start" ? "started" : "stopped"]: true };
    } finally {
      await queue(async () => {
        state.leases = state.leases.filter((l) => l.hash !== hash);
        addLog(state, success ? `ai-${op}` : "ai-failed", profile.id, "NAS AI");
        await persist();
      });
    }
  }

  const handler = async (req, res) => {
    try {
      if (config.web && (await serveWeb(req, res, cloud))) return;
      if (req.method === "POST" && req.url === "/v1/command") {
        if (
          !config.aiToken ||
          !safeEqual(
            req.headers.authorization || "",
            `Bearer ${config.aiToken}`,
          )
        )
          throw new RequestError(401, "请提供 NAS AI 令牌");
        send(res, 200, await aiCommand(await readBody(req)));
        return;
      }
      const identity = authenticate(req, config.token, config.adminToken);
      const parts = pathParts(req.url);
      const method = req.method ?? "";
      if (
        parts.length === 4 &&
        parts[0] === "v1" &&
        parts[1] === "profiles" &&
        parts[3] === "files" &&
        ["GET", "PUT", "DELETE"].includes(method)
      ) {
        if (!identity.admin)
          throw new RequestError(403, "仅私人管理员可传输文件");
        if (!cloud) throw new RequestError(503, "NAS 浏览器服务未启用");
        const value = req.headers["x-iceport-lease"];
        id(parts[2]);
        if (!validLease(value))
          throw new RequestError(409, "请先连接分区浏览器");
        await cloud.transfer(
          req,
          res,
          parts[2],
          leaseHash(value),
          new URL(req.url, "http://localhost").searchParams.get("name"),
        );
        return;
      }
      const catalog = method === "POST" && req.url === "/v1/catalog";
      if (catalog && !identity.admin)
        throw new RequestError(403, "批量导入需要管理员权限");
      const body =
        method === "PUT" || method === "POST"
          ? await readBody(req, catalog ? 1024 * 1024 : MAX_BODY_BYTES)
          : null;
      if (method === "GET" && req.url === "/v1/system") {
        if (!identity.admin) throw new RequestError(403, "需要管理员权限");
        const storage = await fs.statfs(config.data);
        const runtime = cloud
          ? await cloud.status().catch(() => ({ offline: true }))
          : null;
        send(res, 200, {
          runtime,
          platform: process.platform,
          uptime: Math.floor(process.uptime()),
          profiles: saved.profiles.length,
          leases: saved.leases.filter((l) => l.expiresAt > Date.now()).length,
          free: storage.bavail * storage.bsize,
          total: storage.blocks * storage.bsize,
        });
        return;
      }
      if (method === "PUT" && req.url === "/v1/system/browser") {
        if (!identity.admin) throw new RequestError(403, "需要管理员权限");
        if (!cloud) throw new RequestError(503, "NAS 浏览器尚未启用");
        fields(body, ["limit", "idle"]);
        integer(body.limit, "limit", 1, 8);
        integer(body.idle, "idle", 1, 1440);
        const changed = await cloud.settings(body);
        await queue(async () => {
          addLog(state, "settings", "", "NAS");
          await persist();
        });
        send(res, 200, changed);
        return;
      }
      if (req.url === "/v1/nodes" && ["GET", "POST"].includes(method)) {
        if (!identity.admin)
          throw new RequestError(403, "只有管理员可管理 NAS 出口");
        if (!cloud) throw new RequestError(503, "NAS 浏览器服务未启用");
        const result = await cloud.nodes(
          method === "GET" ? { op: "list" } : body,
        );
        if (method === "POST")
          await queue(async () => {
            addLog(state, "nodes", "", "NAS");
            await persist();
          });
        send(res, 200, result);
        return;
      }
      let deferred;
      await queue(async () => {
        await expireAndPersist();
        if (catalog) {
          fields(body, ["format", "profiles"]);
          if (
            body.format !== "iceport-catalog-v1" ||
            !Array.isArray(body.profiles) ||
            !body.profiles.length
          )
            throw new RequestError(400, "请选择非空的 IcePort 配置备份");
          if (state.profiles.length + body.profiles.length > MAX_PROFILES)
            throw new RequestError(413, "导入后分区数量超过 512 个");
          const keys = PROFILE_FIELDS.filter((k) => k !== "rev");
          const rows = body.profiles.map((row) => {
            fields(row, keys);
            validateProfile({ ...row, rev: 0 });
            return { ...row, id: crypto.randomUUID(), rev: 1, shared: false };
          });
          state.profiles.push(...rows);
          for (const row of rows) addLog(state, "create", row.id, "批量导入");
          await persist();
          send(res, 201, { count: rows.length });
          return;
        }
        if (
          method === "GET" &&
          parts.length === 2 &&
          parts[0] === "v1" &&
          parts[1] === "profiles"
        ) {
          send(res, 200, {
            profiles: state.profiles.map((item) => ({
              ...publicProfile(state, item),
              ...(identity.admin && cloud
                ? {
                    automation: item.automation === true,
                    automationPage: item.automationPage || "",
                  }
                : {}),
            })),
            admin: identity.admin,
            cloud: !!cloud && identity.admin,
            ai: !!cloud && !!config.aiToken && identity.admin,
          });
          return;
        }
        if (
          method === "GET" &&
          parts.length === 2 &&
          parts[0] === "v1" &&
          parts[1] === "logs"
        ) {
          if (!identity.admin)
            throw new RequestError(403, "只有管理员可读取审计日志");
          send(res, 200, { logs: state.logs });
          return;
        }
        if (
          parts[0] !== "v1" ||
          parts[1] !== "profiles" ||
          parts.length < 3 ||
          parts.length > 4
        ) {
          throw new RequestError(404, "路由不存在");
        }
        const profileId = parts[2];
        id(profileId);
        const item = profileById(state, profileId);
        if (
          method === "POST" &&
          parts.length === 4 &&
          ["desktop", "stop"].includes(parts[3])
        ) {
          if (!identity.admin)
            throw new RequestError(403, "只有私人管理员可以操作 NAS 浏览器");
          if (!cloud) throw new RequestError(503, "请先在 NAS 启用浏览器容器");
          if (!item) throw new RequestError(404, "分区不存在");
          if (parts[3] === "stop") {
            fields(body, []);
            deferred = async () => {
              await cloud.stop(profileId);
              return { stopped: true };
            };
          } else {
            fields(body, ["lease"]);
            if (!validLease(body.lease))
              throw new RequestError(400, "使用权格式无效");
            const lease = findLease(state, body.lease);
            if (
              !lease?.admin ||
              lease.id !== profileId ||
              lease.expiresAt <= Date.now()
            )
              throw new RequestError(409, "当前使用权已失效");
            if (item.shared)
              throw new RequestError(423, "请先关闭共享，再使用私人浏览器");
            const profile = structuredClone(item);
            deferred = () => cloud.start(profile, lease.hash);
          }
          return;
        }
        if (
          method === "POST" &&
          parts.length === 4 &&
          ["unlock", "policy", "automation"].includes(parts[3])
        ) {
          if (!identity.admin) throw new RequestError(403, "需要管理员权限");
          if (!item) throw new RequestError(404, "分区不存在");
          const leases = activeLeases(state, profileId);
          if (parts[3] === "automation") {
            fields(body, ["enabled", "page"]);
            bool(body.enabled, "enabled");
            if (typeof body.page !== "string" || body.page.length > 1024)
              throw new RequestError(400, "启动页格式无效");
            if (body.page) {
              const page = URL.canParse(body.page) ? new URL(body.page) : null;
              if (
                page?.protocol !== "https:" ||
                page.username ||
                page.password ||
                page.search ||
                page.hash
              )
                throw new RequestError(
                  400,
                  "AI 启动页须为不含凭据、参数和片段的 HTTPS 地址",
                );
            }
            if (!cloud) throw new RequestError(503, "NAS 浏览器服务未启用");
            if (leases.length) throw new RequestError(423, "请先归还分区");
            if (body.enabled && item.shared)
              throw new RequestError(423, "请先切换到独占模式");
            item.automation = body.enabled;
            item.automationPage = body.enabled ? body.page : "";
            addLog(state, "automation", profileId);
          } else if (parts[3] === "policy") {
            fields(body, ["shared"]);
            bool(body.shared, "shared");
            if (!body.shared && leases.length > 1)
              throw new RequestError(423, "请先停止其他设备的调用");
            item.shared = body.shared;
            if (item.shared) {
              item.automation = false;
              item.automationPage = "";
            }
            addLog(state, "policy", profileId);
          } else {
            fields(body, []);
            state.leases = state.leases.filter((l) => l.id !== profileId);
            for (const lease of leases)
              addLog(state, "unlock", profileId, lease.device);
            if (!leases.length) addLog(state, "unlock", profileId);
          }
          await persist();
          send(res, 200, publicProfile(state, item));
          return;
        }
        if (method === "PUT" && parts.length === 3) {
          const result = await saveProfile(profileId, body);
          send(res, result.status, result.profile);
          return;
        }
        if (method === "POST" && parts.length === 4 && parts[3] === "acquire") {
          if (!item) throw new RequestError(404, "分区不存在");
          fields(body, ["device", "rev"]);
          label(body.device, "device");
          integer(body.rev, "rev");
          if (body.rev !== item.rev)
            throw new RequestError(409, "分区版本冲突");
          const leases = activeLeases(state, profileId);
          if (leases.some((lease) => lease.device === body.device))
            throw new RequestError(409, "该设备已持有租约");
          if (
            (!item.shared && leases.length > 0) ||
            leases.length >= MAX_HOLDERS
          )
            throw new RequestError(423, "分区已被占用");
          const lease = crypto.randomBytes(32).toString("base64url");
          const expiresAt = Date.now() + LEASE_MS;
          state.leases.push({
            id: profileId,
            hash: leaseHash(lease),
            ...(cloud && identity.admin ? { admin: true } : {}),
            device: body.device,
            expiresAt,
          });
          addLog(state, "acquire", profileId, body.device);
          await persist();
          send(res, 200, { lease, expiresAt });
          return;
        }
        if (
          method === "POST" &&
          parts.length === 4 &&
          (parts[3] === "renew" || parts[3] === "release")
        ) {
          fields(body, ["lease"]);
          if (!validLease(body.lease))
            throw new RequestError(400, "租约格式无效");
          const lease = findLease(state, body.lease);
          if (!lease || lease.id !== profileId || lease.expiresAt <= Date.now())
            throw new RequestError(409, "租约无效或已过期");
          if (parts[3] === "renew") {
            lease.expiresAt = Date.now() + LEASE_MS;
            addLog(state, "renew", profileId, lease.device);
            await persist();
            send(res, 200, { expiresAt: lease.expiresAt });
          } else {
            state.leases = state.leases.filter(
              (candidate) => candidate !== lease,
            );
            addLog(state, "release", profileId, lease.device);
            await persist();
            send(res, 200, { ok: true });
          }
          return;
        }
        throw new RequestError(404, "路由不存在");
      });
      if (deferred) {
        const result = await deferred();
        await queue(async () => {
          addLog(state, parts[3], parts[2], "NAS");
          await persist();
        });
        send(res, 200, result);
      }
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 500;
      const message =
        error instanceof RequestError ? error.message : "服务器内部错误";
      if (!res.headersSent) send(res, status, { error: message });
      else res.destroy();
    }
  };

  const server = http.createServer(handler);
  cloud?.attach(server);
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  const close = server.close.bind(server);
  server.close = (callback) => {
    if (closed) return close(callback);
    closed = true;
    cloud?.close();
    clearInterval(timer);
    return close((error) => {
      queue(() => Promise.resolve())
        .then(releaseLock, releaseLock)
        .then(() => {
          if (callback) callback(error);
        });
    });
  };
  try {
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen({ host: config.host, port: config.port });
    });
  } catch (error) {
    clearInterval(timer);
    cloud?.close();
    await releaseLock();
    throw error;
  }
  return server;
}

const isCli =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCli) {
  startServer({
    host: process.env.ICEPORT_HOST || HOST,
    web: true,
    cloud: process.env.ICEPORT_CLOUD === "1",
  })
    .then((server) => {
      process.once("SIGINT", () => server.close());
      process.once("SIGTERM", () => server.close());
      const address = server.address();
      process.stdout.write(
        `IcePort server listening on ${typeof address === "object" && address ? `${address.address}:${address.port}` : address}\n`,
      );
    })
    .catch((error) => {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    });
}

export { HOST };
