import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "@playwright/test";

import { base } from "../paths.mjs";
import { startServer } from "../server/main.mjs";
import {
  ADMIN_TOKEN,
  closeServer,
  request,
  USER_TOKEN,
} from "../server/test/helpers.mjs";

async function start(t, web) {
  const data = await mkdtemp(join(tmpdir(), "ice-nas-"));
  const server = await startServer({
    data,
    port: 0,
    web,
    token: USER_TOKEN,
    adminToken: ADMIN_TOKEN,
  });
  t.after(async () => {
    await closeServer(server);
    await rm(data, { recursive: true, force: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}
test("embedded server remains private, NAS publishes only the UI and health check", async (t) => {
  const local = await start(t, false);
  assert.equal((await fetch(local)).status, 401);
  const url = await start(t, true);
  assert.equal((await fetch(url)).status, 200);
  assert.deepEqual(await (await fetch(`${url}/healthz`)).json(), { ok: true });
  for (const path of [
    "/v1/profiles",
    "/state.json",
    "/main.mjs",
    "/.env",
    "/v1/logs",
  ]) {
    assert.equal((await fetch(url + path)).status, 401);
  }
  assert.equal((await request(url, "/state.json")).status, 404);
});
test("NAS web clients can edit, reserve, release, import, share and revoke a profile", async (t) => {
  const url = await start(t, true);
  const browser = await chromium.launch({
    channel: process.env.ICEPORT_TEST_EDGE ? "msedge" : "chromium",
    headless: true,
  });
  try {
    const unsafe = await browser.newPage();
    await unsafe.route("http://nas.example:47652/**", async (r) => {
      const res = await fetch(url + new URL(r.request().url()).pathname);
      await r.fulfill({
        body: Buffer.from(await res.arrayBuffer()),
        contentType: res.headers.get("content-type"),
      });
    });
    await unsafe.goto("http://nas.example:47652/");
    assert.ok(await unsafe.locator("#warning").isVisible());
    assert.ok(await unsafe.locator("#signin [name=key]").isDisabled());
    await unsafe.close();
    const errors = [];
    const login = async (token, width) => {
      const p = await browser.newPage({ viewport: { width, height: 900 } });
      p.setDefaultTimeout(5000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(url);
      await p.fill("[name=key]", token);
      await p.click("#signin button");
      await p.waitForSelector("#workspace");
      return p;
    };
    const a = await login(ADMIN_TOKEN, 1440);
    const create = async (name, group) => {
      await a.click("#create");
      await a.fill("[name=name]", name);
      await a.fill("[name=group]", group);
      await a.click("#editor button");
      await a.waitForSelector("#dialog", { state: "hidden" });
      await a.getByText(name, { exact: true }).waitFor();
    };
    await create("产品工作台", "设计组");
    const b = await login(USER_TOKEN, 385);
    assert.equal(await b.isVisible("#logs"), false);
    await b.click("[data-action=acquire]");
    await b.waitForSelector("[data-action=export]");
    assert.equal(await b.isVisible("[data-action=unlock]"), false);
    const download = b.waitForEvent("download");
    await b.click("[data-action=export]");
    const file = await (await download).path();
    await a.click("#refresh");
    await a.waitForSelector(".taken");
    const id = await a.locator("article").getAttribute("data-id");
    assert.equal(
      (
        await request(url, `/v1/profiles/${id}/acquire`, {
          method: "POST",
          body: { device: "other", rev: 1 },
        })
      ).status,
      423,
    );
    await b.click("#content [data-action=release]");
    await b.waitForSelector("[data-action=acquire]");
    await a.click("#refresh");
    await a.waitForSelector("[data-action=acquire]");
    const details = () =>
      a.locator("article").first().locator("[data-action=details]").click();
    await details();
    await a.click("[data-action=edit]");
    await a.fill("[name=name]", "日常工作");
    await a.click("#editor button");
    await a.getByText("日常工作", { exact: true }).waitFor();
    await a.setInputFiles("#file", file);
    await a.click("#editor button");
    await a.getByText("产品工作台", { exact: true }).waitFor();
    await details();
    await a.click("[data-action=policy]");
    await a.click("#confirm");
    await a.getByText("可共享", { exact: true }).waitFor();
    await b.click("#refresh");
    await b.getByText("可共享", { exact: true }).waitFor();
    await b.locator("[data-action=acquire]").first().click();
    await b.waitForSelector("[data-action=export]");
    await a.locator("[data-action=acquire]").first().click();
    await a.click("[data-action=unlock]");
    await a.click("#confirm");
    await a.waitForSelector("#dialog", { state: "hidden" });
    await b.click("#close");
    await b.click("#refresh");
    await b.waitForSelector(".mine", { state: "detached" });
    assert.equal(
      await b.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await a.click("#logs");
    await a
      .getByText(/强制解锁/)
      .first()
      .waitFor();
    await a.click("#close");
    if (process.env.ICEPORT_SCREENSHOTS) {
      await create("海外站点预览", "质量测试");
      await create("客户资料库", "产品组");
      await b.click("#refresh");
      await b.getByText("海外站点预览", { exact: true }).waitFor();
      await b.locator("[data-action=acquire]").nth(1).click();
      await b.waitForSelector("[data-action=export]");
      await b.click("#close");
      await a.click("#refresh");
      await a.waitForSelector(".taken");
      await a.locator("[data-action=acquire]").first().click();
      await a.click("#close");
      await a.locator("#message").waitFor({ state: "hidden" });
      await a.mouse.move(0, 0);
      await a.screenshot({ path: join(base, "../.preview/iceport-nas.png") });
      await b.screenshot({
        path: join(base, "../.preview/iceport-mobile.png"),
        fullPage: true,
      });
    }
    const backup = a.waitForEvent("download");
    await a.click("#backup");
    const catalog = await (await backup).path();
    const before = await a.locator("article").count();
    await a.setInputFiles("#file", catalog);
    await a.click("#restore");
    await a.waitForFunction(
      (n) => document.querySelectorAll("article").length === 2 * n,
      before,
    );
    await b.click("#logout");
    await b.waitForSelector("#login");
    await a.click("#logout");
    await a.waitForSelector("#login");
    assert.equal(
      (await request(url, "/v1/profiles")).body.profiles.flatMap(
        (p) => p.holders,
      ).length,
      0,
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
