import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { Control } from "../control.mjs";
import { startServer } from "../server/main.mjs";

const token = () => randomBytes(32).toString("hex");
const settings = {
  headless: true,
  channel: process.env.ICEPORT_TEST_EDGE ? "msedge" : "chromium",
};
function tmp(t) {
  const path = mkdtempSync(join(tmpdir(), "ice-control-"));
  t.after(() => rmSync(path, { recursive: true, force: true, maxRetries: 6 }));
  return path;
}
test("desktop default store is durable and keeps credentials and sessions out of metadata", async (t) => {
  const dir = tmp(t);
  const c = await new Control(dir, settings).init();
  let id;
  try {
    await assert.rejects(
      c.dispatch({ op: "save", profile: { name: "example", cookies: [] } }),
    );
    await assert.rejects(
      c.dispatch({
        op: "connect",
        server: "http://example.invalid",
        token: token(),
      }),
    );
    await assert.rejects(
      c.dispatch({
        op: "addNode",
        item: { alias: "Blank", outbound: { type: "direct" } },
      }),
    );
    await assert.rejects(
      c.dispatch({ op: "save", profile: { name: "test", node: "missing" } }),
    );
    ({ id } = await c.dispatch({
      op: "save",
      profile: { name: "设计工作区" },
    }));
    await assert.rejects(
      c.dispatch(
        { op: "save", id, profile: { name: "遗漏其他字段", rev: 1 } },
        "ai",
      ),
      { status: 400 },
    );
    await assert.rejects(c.dispatch({ op: "snapshot" }, "ai"), { status: 403 });
    const item = {
      alias: "测试出口",
      outbound: { type: "http", server: "127.0.0.1", port: 8080 },
    };
    await c.dispatch({ op: "addNode", item });
    const binding = await c.dispatch({
      op: "save",
      profile: { name: "绑定", node: item.alias },
    });
    await assert.rejects(c.dispatch({ op: "removeNode", alias: item.alias }), {
      status: 423,
    });
    await c.dispatch({
      op: "save",
      id: binding.id,
      profile: {
        name: "解绑",
        group: "",
        width: 1100,
        height: 780,
        locale: "zh-CN",
        zone: "Asia/Shanghai",
        node: "",
        rev: 1,
      },
    });
    await c.dispatch({ op: "removeNode", alias: item.alias });
    const config = await c.dispatch({ op: "config" });
    assert.deepEqual(config.nodes, []);
    assert.equal(config.server, "");
    assert.equal(config.token, undefined);
  } finally {
    await c.close();
  }
  const next = await new Control(dir, settings).init();
  try {
    assert.equal((await next.catalog()).profiles[0].id, id);
  } finally {
    await next.close();
  }
});
test("two independent clients and AI obey the same leases, including revocation and server loss", async (t) => {
  const dir = tmp(t);
  const adminToken = token();
  const userToken = token();
  const server = await startServer({
    port: 0,
    data: join(dir, "meta"),
    adminToken,
    token: userToken,
  });
  const params = {
    ...settings,
    server: `http://127.0.0.1:${server.address().port}`,
  };
  const a = await new Control(join(dir, "a"), {
    ...params,
    device: "a",
    token: adminToken,
  }).init();
  const b = await new Control(join(dir, "b"), {
    ...params,
    device: "b",
    token: userToken,
  }).init();
  try {
    const { id } = await a.dispatch({
      op: "save",
      profile: { name: "测试分区", group: "预览" },
    });
    const metadata = async () =>
      (await a.catalog()).profiles.find((p) => p.id === id);
    const start = async () => ({
      op: "start",
      id,
      rev: (await metadata()).rev,
    });
    const command = await start();
    await a.dispatch(command);
    assert.equal((await metadata()).holders.length, 1);
    const tab = a.running.get(id).ctx.pages()[0];
    await tab.route("https://example.test/**", (route) =>
      route.fulfill({ body: "local test" }),
    );
    await tab.goto("https://example.test/read?filter=local#part");
    assert.deepEqual(await a.dispatch({ op: "links", id }), {
      links: ["https://example.test/read"],
    });
    await assert.rejects(a.dispatch({ op: "links", id }, "ai"), {
      status: 403,
    });
    await assert.rejects(b.dispatch(command, "ai"), { status: 423 });
    await assert.rejects(a.dispatch({ op: "stop", id }, "ai"), { status: 403 });
    await assert.rejects(a.dispatch({ op: "unlock", id }, "ai"), {
      status: 403,
    });
    await assert.rejects(b.dispatch({ op: "unlock", id }), { status: 403 });
    await a.dispatch({ op: "policy", id, shared: true });
    await b.dispatch(await start(), "ai");
    assert.equal((await metadata()).holders.length, 2);
    await assert.rejects(a.dispatch({ op: "policy", id, shared: false }), {
      status: 423,
    });
    await a.dispatch({ op: "unlock", id });
    await b.tick(b.running.get(id));
    assert.equal(a.running.size + b.running.size, 0);
    await a.dispatch({ op: "policy", id, shared: false });
    await b.dispatch(await start(), "ai");
    await b.dispatch({ op: "stop", id }, "ai");
    assert.equal((await metadata()).holders.length, 0);
    await a.dispatch(await start());
    await new Promise((resolve) => server.close(resolve));
    await a.tick(a.running.get(id));
    assert.equal(a.running.size, 0);
  } finally {
    await Promise.all([a.close(), b.close()]);
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
});
