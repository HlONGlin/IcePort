import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { base } from "../paths.mjs";

test("local HTTP, native framing, CLI and MCP share authorization and profile revisions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ice-http-"));
  const free = createServer();
  free.listen(0, "127.0.0.1");
  await once(free, "listening");
  const port = free.address().port;
  await new Promise((resolve) => free.close(resolve));
  const key = randomBytes(32).toString("hex");
  const env = {
    ...process.env,
    ICEPORT_HOME: dir,
    ICEPORT_SERVER: "",
    ICEPORT_REMOTE_TOKEN: "",
    ICEPORT_DESK_PORT: String(port),
    ICEPORT_AI_TOKEN: key,
  };
  const child = spawn(process.execPath, [join(base, "desk.mjs")], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const client = new Client({ name: "test", version: "1.0.0" });
  const script = join(base, "client.mjs");
  try {
    const ready = createInterface({ input: child.stdout });
    await Promise.race([
      once(ready, "line"),
      once(child, "exit").then(() => {
        throw Error("service exited");
      }),
    ]);
    const api = (data, auth = key, headers = {}) =>
      fetch(`http://127.0.0.1:${port}/v1/command`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth}`,
          ...headers,
        },
        body: JSON.stringify(data),
      });
    assert.equal((await api({ op: "list" }, "invalid")).status, 401);
    assert.equal(
      (await api({ op: "list" }, key, { Origin: "https://example.com" }))
        .status,
      403,
    );
    assert.equal((await api({ op: "config" })).status, 403);
    assert.equal((await api({ op: "unlock" })).status, 403);
    const {
      value: { id },
    } = await (await api({ op: "save", profile: { name: "本机测试" } })).json();
    const invoke = (args, input) =>
      execFileSync(process.execPath, args, {
        env,
        input,
        windowsHide: true,
        timeout: 10000,
      });
    const { value } = JSON.parse(invoke([script, "list"]));
    assert.equal(value.profiles[0].id, id);
    const msg = Buffer.from(JSON.stringify({ op: "config" }));
    const len = Buffer.alloc(4);
    len.writeUInt32LE(msg.length);
    const frame = invoke([join(base, "relay.mjs")], Buffer.concat([len, msg]));
    assert.equal(frame.readUInt32LE(0), frame.length - 4);
    assert.equal(JSON.parse(frame.subarray(4)).value.ai, true);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [script, "mcp"],
      env,
    });
    await client.connect(transport);
    assert.equal((await client.listTools()).tools.length, 4);
    const reply = await client.callTool({
      name: "iceport_list",
      arguments: {},
    });
    assert.equal(JSON.parse(reply.content[0].text).value.profiles[0].id, id);
  } finally {
    await client.close();
    if (child.exitCode === null) {
      const done = once(child, "exit");
      child.kill();
      await done;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
