// Explicit integration test. Runs a separate Compose project on a loopback port.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "@playwright/test";

import { base } from "../paths.mjs";
import { profileBody, request } from "../server/test/helpers.mjs";

test("Linux NAS integrates private browsing, IceCore, AI and file transfer", async (t) => {
  const root = resolve(tmpdir());
  const cwd = mkdtempSync(join(root, "iceport-cloud-"));
  const project = `iceport-test-${randomUUID().slice(0, 8)}`;
  const free = createServer();
  free.listen(0, "127.0.0.1");
  await once(free, "listening");
  const port = free.address().port;
  await new Promise((r) => free.close(r));
  const admin = randomBytes(32).toString("hex");
  const user = randomBytes(32).toString("hex");
  const ai = randomBytes(32).toString("hex");
  const env = {
    ...process.env,
    ICEPORT_BIND: "127.0.0.1",
    ICEPORT_PORT: String(port),
    ICEPORT_UID: String(process.getuid?.() || 1000),
    ICEPORT_GID: String(process.getgid?.() || 1000),
    ICEPORT_ADMIN_TOKEN: admin,
    ICEPORT_TOKEN: user,
    ICEPORT_AI_TOKEN: ai,
    ICEPORT_MAX_BROWSERS: "2",
    ICEPORT_IDLE_MINUTES: "15",
    ICEPORT_BROWSER_MEMORY: "3g",
  };
  const compose = (...args) =>
    execFileSync(
      "docker",
      [
        "compose",
        "-p",
        project,
        "-f",
        "compose.yaml",
        "-f",
        "compose.cloud.yaml",
        ...args,
      ],
      { cwd, env, stdio: "inherit", windowsHide: true },
    );
  let browser;
  let started = false;
  t.after(async () => {
    await browser?.close();
    if (started) compose("down", "-v", "--rmi", "all");
    if (dirname(cwd) === root && cwd.startsWith(join(root, "iceport-cloud-")))
      rmSync(cwd, { recursive: true, force: true });
  });
  execFileSync(
    "tar",
    ["-xf", join(base, "../.output/iceport/IcePort-NAS.tar.gz")],
    { cwd },
  );
  for (const d of ["data", "browsers"]) {
    mkdirSync(join(cwd, d), { mode: 0o700 });
    if (process.getuid?.() === 0)
      execFileSync("chown", ["1000:1000", join(cwd, d)]);
  }
  started = true;
  compose("up", "--build", "-d", "--wait", "--wait-timeout", "65");
  const url = `http://127.0.0.1:${port}`;
  const api = async (
    path,
    body,
    code = 200,
    token = admin,
    method = body ? "POST" : "GET",
  ) => {
    const r = await request(url, `/v1/${path}`, { method, body, token });
    assert.equal(r.status, code, r.body.error);
    return r.body;
  };
  const create = (name, group, node = "") =>
    api(
      `profiles/${randomUUID()}`,
      profileBody({ name, group, node }),
      201,
      admin,
      "PUT",
    );
  const main = await create("个人工作区", "日常");
  const other = await create("资料阅读", "研究");
  const local = await create("本机独立窗口", "工作", "办公室");
  const shared = await create("协作配置", "工作");
  const egress = await create("绑定出口验证", "测试", "NAS 验证节点");
  const prefix = (p) => `profiles/${p.id}/`;
  await api(`${prefix(shared)}policy`, { shared: true });
  for (const [profile, status, token] of [
    [local, 409, admin],
    [shared, 423, admin],
    [other, 403, user],
  ]) {
    const path = prefix(profile);
    const { lease } = await api(
      `${path}acquire`,
      { device: "测试设备", rev: 1 },
      200,
      token,
    );
    await api(`${path}desktop`, { lease }, status, token);
    if (token === user) await api(`${path}desktop`, { lease }, 409, admin);
    await api(`${path}release`, { lease }, 200, token);
  }
  assert.equal((await api("profiles", undefined, 200, user)).cloud, false);
  const cmd = (body, status = 200, token = ai) =>
    api("command", body, status, token);
  assert.equal((await cmd({ op: "list" })).profiles.length, 5);
  const clientEnv = { ...env, ICEPORT_NAS_URL: url };
  const cliOutput = execFileSync(
    process.execPath,
    [join(cwd, "nas-client.mjs"), "list"],
    { env: clientEnv, encoding: "utf8", windowsHide: true, timeout: 10000 },
  );
  assert.ok(JSON.parse(cliOutput).profiles.some(({ id }) => id === egress.id));
  const mcp = new Client({ name: "nas-integration-test", version: "1.0.0" });
  try {
    await mcp.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(base, "client.mjs"), "mcp"],
        env: clientEnv,
      }),
    );
    const { tools } = await mcp.listTools();
    assert.deepEqual(
      tools.map(({ name }) => name).sort(),
      [
        "iceport_list",
        "iceport_save",
        "iceport_start",
        "iceport_status",
        "iceport_stop",
      ],
    );
    const result = await mcp.callTool({ name: "iceport_status", arguments: {} });
    assert.ok(!result.isError);
    assert.deepEqual(JSON.parse(result.content[0].text).running, []);
  } finally {
    await mcp.close();
  }
  await cmd({ op: "list" }, 401, user);
  await cmd({ op: "start", id: main.id, rev: 1 }, 403);
  await cmd({ op: "save", id: main.id, profile: profileBody() }, 403);
  await cmd({ op: "desktop", id: main.id }, 400);
  await api(`${prefix(egress)}automation`, {
    enabled: true,
    page: "https://iceport.invalid/approved",
  });
  writeFileSync(
    join(cwd, "browsers", "test-upstream.cjs"),
    `
    const {createServer}=require('http');
    const {appendFileSync}=require('fs');
    const server=createServer((req,res)=>{
      appendFileSync('/tmp/iceport-requests',req.url+'\\n');
      res.writeHead(200,{'content-type':'text/html'});
      res.end('<html><body style="background:#60c060"><h1>IceCore egress</h1><a href="/download" style="position:absolute;left:160px;top:200px;width:150px;height:50px;display:block">Save fixture</a></body></html>');
    });
    server.on('connect',(req,socket)=>{
      appendFileSync('/tmp/iceport-requests',req.url+'\\n');
      if(req.url==='iceport-proxied.invalid:80'){
        socket.write('HTTP/1.1 200 Connection Established\\r\\n\\r\\n');
        socket.once('data',data=>{
          appendFileSync('/tmp/iceport-requests',data.toString());
          const attachment=data.toString().startsWith('GET /download ');
          const body=attachment?'downloaded by Firefox':'<html><body style="background:#60c060"><h1>IceCore egress</h1></body></html>';
          socket.end('HTTP/1.1 200 OK\\r\\nContent-Type: '+(attachment?'application/octet-stream\\r\\nContent-Disposition: attachment; filename="fixture.txt"':'text/html')+'\\r\\nConnection: close\\r\\nContent-Length: '+Buffer.byteLength(body)+'\\r\\n\\r\\n'+body);
        });
      }else socket.end('HTTP/1.1 502 Bad Gateway\\r\\nConnection: close\\r\\n\\r\\n');
    });
    server.listen(54321,'127.0.0.1',()=>appendFileSync('/tmp/iceport-requests','READY\\n'));
  `,
  );
  compose("exec", "-d", "browser", "node", "/browsers/test-upstream.cjs");
  await new Promise((r) => setTimeout(r, 800));
  const assertProxy = (path) => {
    compose(
      "exec",
      "-T",
      "browser",
      "node",
      "-e",
      "const data=require('fs').readFileSync('/tmp/iceport-requests','utf8');if(!data.includes(process.argv[1]))process.exit(1)",
      path,
    );
  };
  const nodeItem = {
    name: "NAS 验证节点",
    outbound: { type: "http", server: "127.0.0.1", port: 54321 },
    expectedIP: "192.0.2.22",
    check: "https://ip-check.iceport.invalid/",
  };
  await api("nodes", { op: "save", item: nodeItem });
  assertProxy("READY");
  const mismatch = await cmd({ op: "start", id: egress.id, rev: 1 }, 409);
  assert.match(mismatch.error, /IP 核验/);
  assertProxy("ip-check.iceport.invalid:443");
  await api("nodes", {
    op: "save",
    item: { ...nodeItem, expectedIP: "", check: "" },
  });
  await cmd({ op: "start", id: egress.id, rev: 1 });
  assert.equal((await cmd({ op: "status" })).running[0].automation, true);
  await cmd({ op: "stop", id: egress.id });
  browser = await chromium.launch({
    channel:
      process.env.ICEPORT_TEST_EDGE || process.platform === "win32"
        ? "msedge"
        : "chromium",
    headless: true,
  });
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 1480, height: 960 },
  });
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.fill("[name=key]", admin);
  await page.click("#signin button");
  const open = async () => {
    await page
      .locator(`article[data-id="${main.id}"] [data-action=desktop]`)
      .click();
    await connected();
  };
  const connected = async () => {
    await page.waitForSelector("#desktop");
    await page.waitForFunction(
      () => document.getElementById("state").textContent === "已连接",
    );
    await page.waitForFunction(
      () => document.querySelector("#screen canvas")?.width === 1280,
    );
  };
  const capture = async (suffix) => {
    if (process.env.ICEPORT_SCREENSHOTS)
      await page.screenshot({
        path: join(base, `../.preview/iceport-cloud${suffix}.png`),
      });
  };
  await page.locator("article [data-action=desktop]").first().waitFor();
  await capture("-manager");
  await api("system/browser", { limit: 1, idle: 7 }, 403, user, "PUT");
  await api("system/browser", { limit: 3, idle: 7 }, 409, admin, "PUT");
  await page.click("#settings");
  await page.fill("#limits [name=limit]", "1");
  await page.fill("#limits [name=idle]", "7");
  await page.click("#limits button");
  await page.getByText(/0 \/ 1 运行中/).waitFor();
  assert.equal((await api("system")).runtime.idle, 7);
  await open();
  const path = prefix(main);
  await api(`${path}acquire`, { device: "另一设备", rev: 1 }, 423);
  await page.click("#fileCenter");
  const file = {
    name: "联调文件.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("NAS transfer test"),
  };
  await page.setInputFiles("#sendFile input", file);
  await page.click("#sendFile button");
  await page.getByText(file.name, { exact: true }).waitFor();
  const downloaded = page.waitForEvent("download");
  await page.click("[data-get-file]");
  const result = await downloaded;
  assert.equal(result.suggestedFilename(), file.name);
  assert.equal(
    readFileSync(await result.path(), "utf8"),
    file.buffer.toString(),
  );
  await page.click("#close");
  await page.waitForTimeout(3000);
  const canvas = page.locator("#screen canvas");
  await canvas.click();
  await page.keyboard.press("Control+l");
  await page.keyboard.type("about:robots", { delay: 60 });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);
  await capture("");
  const frame = () =>
    canvas.evaluate(
      (el) =>
        el
          .getContext("2d")
          .getImageData(180, 220, 900, 500)
          .data.filter((n, i) => i % 4 !== 3 && n < 140).length,
    );
  const dark = await frame();
  assert.ok(
    dark > 1000 && dark < 100000,
    "Expected visible built-in Firefox content",
  );
  await page.click("#retry");
  await connected();
  await page.click("#leave");
  await page.waitForSelector("#desktop", { state: "hidden" });
  await page.getByText("继续使用", { exact: true }).first().waitFor();
  assert.equal((await api("system")).runtime.running.length, 1);
  await open();
  await page.waitForTimeout(1400);
  assert.ok(
    Math.abs((await frame()) - dark) < 3000,
    "Expected same page after resume",
  );
  await page.click("#fileCenter");
  await page.getByText("联调文件.txt", { exact: true }).waitFor();
  await page.click("[data-delete-file]");
  await page.click("#deleteFile");
  await page.getByText("当前没有分区文件。").waitFor();
  await page.click("#close");
  await api(`${path}unlock`, {});
  await page.waitForSelector("#screen canvas", { state: "detached" });
  await page.click("#leave");
  await page.waitForSelector("#desktop", { state: "hidden" });
  await open();
  await page.click("#shutdown");
  await page.click("#confirmStop");
  await page.waitForSelector("#desktop", { state: "hidden" });
  assert.equal((await api("system")).runtime.running.length, 0);
  assert.equal((await api("system")).leases, 0);
  await cmd({ op: "start", id: egress.id, rev: 1 });
  await page.click("#refresh");
  await page
    .locator(`article[data-id="${egress.id}"] [data-action=desktop]`)
    .click();
  await connected();
  await page.waitForTimeout(2500);
  await canvas.click();
  await page.keyboard.press("Control+l");
  await page.keyboard.type("http://iceport-proxied.invalid/through-core", {
    delay: 45,
  });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);
  assertProxy("iceport-proxied.invalid");
  assertProxy("/through-core");
  const desktopEnv = [
    "exec",
    "-T",
    "-e",
    "DISPLAY=:30",
    "-e",
    "XAUTHORITY=/tmp/auth-30",
    "browser",
  ];
  compose(...desktopEnv, "xdotool", "key", "ctrl+l", "ctrl+a");
  compose(
    ...desktopEnv,
    "xdotool",
    "type",
    "--clearmodifiers",
    "http://iceport-proxied.invalid/download",
  );
  compose(...desktopEnv, "xdotool", "key", "Return");
  await page.waitForTimeout(1500);
  await page.click("#fileCenter");
  assertProxy("GET /download HTTP/1.1");
  await page.getByText("fixture.txt", { exact: true }).waitFor();
  const fetched = page.waitForEvent("download");
  await page.locator("[data-get-file]").first().click();
  assert.equal(
    readFileSync(await (await fetched).path(), "utf8"),
    "downloaded by Firefox",
  );
  if (process.env.ICEPORT_SCREENSHOTS)
    await page.screenshot({
      path: join(base, "../.preview/iceport-nas-files.png"),
    });
  await page.click("#close");
  await page.click("#leave");
  await page.waitForSelector("#desktop", { state: "hidden" });
  await cmd({ op: "stop", id: egress.id }, 409);
  compose("exec", "-T", "browser", "pkill", "-x", "iceport-egress");
  let remaining;
  for (let i = 0; i < 20; i++) {
    remaining = (await cmd({ op: "status" })).running;
    if (!remaining.length) break;
    await page.waitForTimeout(400);
  }
  assert.deepEqual(remaining, []);
  compose("restart", "browser");
  let status;
  for (let i = 0; i < 25; i++) {
    status = (await api("system")).runtime;
    if (!status.offline) break;
    await page.waitForTimeout(400);
  }
  assert.equal(status.limit, 1);
  assert.equal(status.idle, 7);
  assert.deepEqual(errors, []);
});
