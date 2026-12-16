import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { connect } from "node:net";
import { pipeline } from "node:stream/promises";
import { createWebSocketStream, WebSocketServer } from "ws";

import { RequestError } from "../validation.mjs";

function worker(op, body) {
  return new Promise((resolve, reject) => {
    const failure = () =>
      reject(
        new RequestError(503, "浏览器服务未就绪，请检查 NAS 容器和共享目录"),
      );
    const call = request(
      {
        socketPath: "/ipc/manager",
        method: body ? "POST" : "GET",
        path: `/${op}`,
        signal: AbortSignal.timeout(op === "start" ? 26000 : 14000),
        agent: false,
      },
      (res) => {
        let input = "";
        res.setEncoding("utf8");
        res.on("error", failure);
        res.on("data", (part) => {
          input += part;
        });
        res.on("end", () => {
          try {
            const data = JSON.parse(input);
            if (data.error) reject(new RequestError(409, data.error));
            else resolve(data);
          } catch {
            failure();
          }
        });
      },
    );
    call.on("error", failure);
    call.end(body ? JSON.stringify(body) : undefined);
  });
}

export function gateway(valid) {
  const tickets = new Map();
  const streams = new Map();
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 1024 * 1024,
    handleProtocols: () => "iceport",
  });
  function revoke(id) {
    for (const [k, v] of tickets) if (v.id === id) tickets.delete(k);
    const connection = streams.get(id);
    if (connection) {
      streams.delete(id);
      connection.transfers.abort();
      connection.ws.terminate();
      connection.peer.destroy();
    }
  }
  function expire() {
    for (const [t, v] of tickets)
      if (v.deadline <= Date.now() || !valid(v)) tickets.delete(t);
    for (const v of streams.values()) if (!valid(v)) revoke(v.id);
  }
  const timer = setInterval(() => {
    expire();
    for (const v of streams.values()) {
      if (!v.alive) {
        revoke(v.id);
        continue;
      }
      v.alive = false;
      v.ws.ping();
      worker("ping", { id: v.id, socket: v.socket })
        .then((res) => {
          if (!res.ok && streams.get(v.id) === v) revoke(v.id);
        })
        .catch(() => {
          if (streams.get(v.id) === v) revoke(v.id);
        });
    }
  }, 15000);
  timer.unref();
  return {
    expire,
    revoke,
    status: () => worker("status"),
    nodes: (body) => worker("nodes", body),
    async launch(item) {
      await worker("start", { ...item, automation: true });
    },
    async stopAutomation(id) {
      await worker("stop", { id, automation: true });
    },
    settings: (body) => worker("settings", body),
    async stop(id) {
      revoke(id);
      await worker("stop", { id });
    },
    async start(item, hash) {
      const { id } = item;
      const { socket } = await worker("start", { ...item, automation: false });
      if (!/^\/ipc\/screen-[a-f0-9]{32}$/.test(socket))
        throw new RequestError(503, "浏览器通道不可用");
      const ticket = randomBytes(32).toString("hex");
      const data = { id, hash, socket, deadline: Date.now() + 30000 };
      if (!valid(data)) throw new RequestError(409, "请重新申请使用权");
      revoke(id);
      tickets.set(ticket, data);
      return { ticket };
    },
    async transfer(req, res, id, hash, filename) {
      const connection = streams.get(id);
      if (!connection || connection.hash !== hash || !valid(connection))
        throw new RequestError(409, "请先连接分区浏览器");
      const headers = {};
      if (req.method === "PUT") {
        const length = Number(req.headers["content-length"]);
        if (
          !Number.isSafeInteger(length) ||
          length < 0 ||
          length > 32 * 1024 * 1024
        )
          throw new RequestError(413, "上传文件必须小于或等于 32 MiB");
        headers["content-length"] = String(length);
      }
      const query = new URLSearchParams({ id, socket: connection.socket });
      if (filename !== null) query.set("name", filename);
      await new Promise((resolve, reject) => {
        const unavailable = () =>
          reject(new RequestError(503, "文件传输已中断"));
        const call = request(
          {
            socketPath: "/ipc/manager",
            method: req.method,
            path: `/files?${query}`,
            headers,
            signal: AbortSignal.any([
              connection.transfers.signal,
              AbortSignal.timeout(120000),
            ]),
            agent: false,
          },
          (response) => {
            const forwarded = {
              "cache-control": "no-store",
              "x-content-type-options": "nosniff",
            };
            for (const k of [
              "content-type",
              "content-length",
              "content-disposition",
            ]) {
              if (response.headers[k]) forwarded[k] = response.headers[k];
            }
            res.writeHead(response.statusCode, forwarded);
            pipeline(response, res).then(resolve, unavailable);
          },
        );
        call.on("error", unavailable);
        res.once("close", () => call.destroy());
        if (req.method === "PUT") req.pipe(call);
        else call.end();
      });
    },
    attach(server) {
      server.on("upgrade", (req, socket, head) => {
        socket.on("error", () => socket.destroy());
        const match = /^iceport,\s*([a-f0-9]{64})$/.exec(
          req.headers["sec-websocket-protocol"] || "",
        );
        const data = match && tickets.get(match[1]);
        const origin = req.headers.origin;
        if (
          req.url !== "/desktop" ||
          !data ||
          data.deadline <= Date.now() ||
          !valid(data) ||
          !origin ||
          !URL.canParse(origin) ||
          new URL(origin).host !== req.headers.host ||
          !(
            origin.startsWith("https://") ||
            new URL(origin).hostname === "127.0.0.1" ||
            new URL(origin).hostname === "localhost"
          )
        ) {
          socket.destroy();
          return;
        }
        tickets.delete(match[1]);
        wss.handleUpgrade(req, socket, head, (ws) => {
          const peer = connect(data.socket);
          const run = {
            ...data,
            ws,
            peer,
            alive: true,
            transfers: new AbortController(),
          };
          streams.set(run.id, run);
          const clean = () => {
            if (streams.get(run.id) === run) revoke(run.id);
          };
          const bridge = createWebSocketStream(ws);
          ws.on("pong", () => {
            run.alive = true;
          });
          for (const stream of [bridge, peer, ws]) {
            stream.on("error", clean);
            stream.on("close", clean);
          }
          bridge.pipe(peer).pipe(bridge);
        });
      });
    },
    close() {
      clearInterval(timer);
      tickets.clear();
      for (const id of streams.keys()) revoke(id);
      wss.close();
    },
  };
}
