import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { chromium } from "@playwright/test";

import { base, host, origin } from "../paths.mjs";
import { startServer } from "../server/main.mjs";
import {
  ADMIN_TOKEN,
  closeServer,
  createProfile,
  request,
  USER_TOKEN,
} from "../server/test/helpers.mjs";

// Opt in after registering this checkout's native host. Only use a temporary workspace.
test("Windows Edge MV3 communicates through the registered host and runs an independent window", async () => {
  const dir = join(base, "../.output/iceport/chrome-mv3");
  const free = createServer();
  free.listen(0, "127.0.0.1");
  await once(free, "listening");
  const port = free.address().port;
  await new Promise((resolve) => free.close(resolve));
  const home = mkdtempSync(join(tmpdir(), "ice-native-"));
  const env = {
    ...process.env,
    ICEPORT_HOME: home,
    ICEPORT_SERVER: "",
    ICEPORT_REMOTE_TOKEN: "",
    ICEPORT_AI_TOKEN: "",
    ICEPORT_DESK_PORT: String(port),
    ICEPORT_HEADLESS: "1",
    ICEPORT_BROWSER: "msedge",
  };
  const child = spawn(process.execPath, [join(base, "desk.mjs")], {
    env,
    stdio: ["ignore", "pipe", "inherit"],
    windowsHide: true,
  });
  let context;
  let nas;
  try {
    const ready = createInterface({ input: child.stdout });
    await Promise.race([
      once(ready, "line"),
      once(child, "exit").then(() => {
        throw Error("startup");
      }),
    ]);
    context = await chromium.launchPersistentContext("", {
      env,
      channel: "msedge",
      headless: true,
      viewport: { width: 1440, height: 900 },
      args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
    });
    const worker =
      context.serviceWorkers()[0] ||
      (await context.waitForEvent("serviceworker", { timeout: 9000 }));
    assert.ok(worker.url().startsWith(origin));
    const p = await context.newPage();
    p.setDefaultTimeout(8000);
    await p.goto(`${origin}/iceport/app.html`);
    const info = await p.evaluate(
      (host) => chrome.runtime.sendNativeMessage(host, { op: "config" }),
      host,
    );
    assert.ok(!info.error, info.error);
    assert.ok(
      info.value.device.endsWith(
        createHash("sha256")
          .update(hostname())
          .update("\0")
          .update(home)
          .digest("hex")
          .slice(0, 10),
      ),
    );
    const wait = () => p.waitForSelector("body:not(.busy) main .title");
    const click = async (sel) => {
      await p.locator(sel).first().click();
      await wait();
    };
    const create = async (name, team) => {
      await click('[data-do="new"]');
      if (team) {
        await p.selectOption("[name=kind]", "desk");
        await p.fill("[name=team]", team);
      }
      await p.fill("[name=name]", name);
      await click("[type=submit]");
      await p.waitForSelector("dialog", { state: "hidden" });
    };
    await create("日常工作");
    await create("产品资料库", "产品设计");
    await click("tbody tr:nth-child(2) [data-do=start]");
    await p.waitForSelector("tbody [data-do=stop]");
    await create("海外站点预览", "质量测试");
    await create("设计评审", "产品设计");
    await create("个人阅读");
    await p.selectOption("[name=mode]", "desk");
    assert.equal(await p.locator("tbody tr").count(), 3);
    await p.selectOption("[name=mode]", "");
    if (process.env.ICEPORT_SCREENSHOTS) {
      await p.mouse.move(0, 0);
      await p.locator("#toast").waitFor({ state: "hidden" });
      await p.screenshot({ path: join(base, "../.preview/iceport-edge.png") });
      const q = await context.newPage();
      await q.setViewportSize({ width: 380, height: 830 });
      await q.goto(`${origin}/iceport/app.html?panel`);
      await q.waitForSelector(".card");
      await q.screenshot({
        path: join(base, "../.preview/iceport-panel.png"),
        fullPage: true,
      });
      await q.close();
    }
    await click("tbody [data-do=stop]");
    await p.waitForSelector("tbody [data-do=stop]", { state: "detached" });
    await click("tbody tr:nth-child(3) .entry");
    await click("[data-do=edit]");
    await p.fill("[name=name]", "更新名称");
    await click("[type=submit]");
    assert.match(await p.innerText("tbody"), /更新名称/);
    await click("tbody tr:nth-child(3) .entry");
    const downloaded = p.waitForEvent("download");
    await click("[data-do=exportProfile]");
    const file = await (await downloaded).path();
    await click("[data-do=import]");
    await p.setInputFiles("[name=file]", file);
    await click("[type=submit]");
    assert.equal(
      await p.locator(".entry").filter({ hasText: "更新名称" }).count(),
      2,
    );
    await click("[data-do=panel]");
    await p.waitForTimeout(350);
    assert.doesNotMatch(
      await p.innerText("body"),
      /sidePanel|user gesture|not supported/i,
    );
    nas = await startServer({
      port: 0,
      web: true,
      data: join(home, "nas"),
      token: USER_TOKEN,
      adminToken: ADMIN_TOKEN,
    });
    const url = `http://127.0.0.1:${nas.address().port}`;
    const id = "3a2b2c2d-3e3f-4a4b-8c8d-9e9f0a0b0c0d";
    await createProfile(url, id, { node: "" });
    const web = await context.newPage();
    web.setDefaultTimeout(6000);
    await web.goto(url);
    await web.fill("[name=key]", USER_TOKEN);
    await web.click("#signin button");
    const next = context.waitForEvent("page", { timeout: 8000 });
    await web.click("article a");
    const launch = await next;
    launch.setDefaultTimeout(7000);
    await launch.getByText(/本机当前未连接该 NAS/).waitFor();
    const native = (command) =>
      p.evaluate(
        ({ host, command }) => chrome.runtime.sendNativeMessage(host, command),
        { host, command },
      );
    assert.deepEqual(
      (await native({ op: "connect", server: url, token: USER_TOKEN })).value,
      { connected: true },
    );
    await launch.click("#again");
    await launch.waitForSelector("#start");
    const holders = async () =>
      (await request(url, "/v1/profiles")).body.profiles[0].holders.length;
    assert.equal(await holders(), 0);
    await launch.click("#start");
    await launch.getByText(/已启动。在管理台/).waitFor();
    assert.equal(await holders(), 1);
    assert.deepEqual((await native({ op: "stop", id })).value, {
      stopped: true,
    });
    assert.equal(await holders(), 0);
  } finally {
    await context?.close();
    if (nas) await closeServer(nas);
    if (child.exitCode === null) {
      const done = once(child, "exit");
      child.kill();
      await done;
    }
    rmSync(home, { force: true, recursive: true, maxRetries: 6 });
  }
});
