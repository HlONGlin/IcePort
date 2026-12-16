import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openWindow, pageLinks, startCore, verifyIP } from "../engine.mjs";

async function mock(t, handler) {
  const s = createServer(handler);
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return s;
}
test("IceCore only accepts a concrete outbound", async () => {
  for (const type of ["direct", "fallback", "selector", "reject"])
    await assert.rejects(
      startCore({ type }, () => {}),
      /IceCore/,
    );
});
test("Edge routes the test page through the selected IceCore instance and never retries directly", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "ice-route-"));
  let ctx;
  t.after(async () => {
    await ctx?.close();
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  });
  let direct = 0;
  const target = await mock(t, (req, res) => {
    direct++;
    res.end("DIRECT");
  });
  const url = `http://127.0.0.1:${target.address().port}/test`;
  const upstream = await mock(t, (_, res) => {
    res.writeHead(404);
    res.end();
  });
  const connections = [];
  upstream.on("connect", (req, socket) => {
    connections.push(req.url);
    socket.on("error", () => {});
    if (req.url !== `127.0.0.1:${target.address().port}`) {
      socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
      return;
    }
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    socket.once("data", (request) => {
      const body = request.toString().startsWith("GET /ip ")
        ? "192.0.2.9"
        : "PINNED";
      socket.end(
        `HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`,
      );
    });
  });
  const core = await startCore(
    { type: "http", server: "127.0.0.1", port: upstream.address().port },
    () => {},
  );
  t.after(() => core.stop());
  ctx = await openWindow(
    tmp,
    {
      id: randomUUID(),
      locale: "zh-CN",
      zone: "Asia/Shanghai",
      width: 1280,
      height: 800,
    },
    core.proxy,
    {
      headless: true,
      channel: process.env.ICEPORT_TEST_EDGE ? "msedge" : "chromium",
    },
  );
  const p = ctx.pages()[0];
  await p.goto(`${url}?abc=1#section`, { timeout: 10000 });
  assert.equal(await p.innerText("body"), "PINNED");
  assert.deepEqual(pageLinks(ctx), [url]);
  assert.equal(direct, 0);
  assert.ok(connections.includes(`127.0.0.1:${target.address().port}`));
  await verifyIP(core.proxy, {
    expectedIP: "192.0.2.9",
    check: new URL("/ip", url).href,
  });
  await assert.rejects(
    verifyIP(core.proxy, {
      expectedIP: "192.0.2.8",
      check: new URL("/ip", url).href,
    }),
    /未能确认/,
  );
  core.stop();
  await assert.rejects(p.goto(`${url}/next`, { timeout: 7000 }));
  assert.equal(direct, 0);
});
