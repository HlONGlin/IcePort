import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "@playwright/test";

import { base, origin as unpackedOrigin } from "../paths.mjs";
import { localLink, nasRoot } from "../ui/links.mjs";

test("NAS shortcuts accept only HTTP(S) roots", () => {
  for (const value of [
    "http://nas.example:47652",
    "http://192.168.1.2:8080",
    "http://[::1]:47652",
    "https://nas.example",
    "http://localhost",
  ])
    assert.equal(nasRoot(`${value}/`), value);
  for (const value of [
    "https://x@nas.example",
    "http://a:b@host",
    "https://host/path",
    "https://host/..",
    "http://host?",
    "https://host#",
    "javascript:void(0)",
    "file:///",
    "http://host:65536",
    "http://host:0",
  ])
    assert.throws(() => nasRoot(value));
});
test("page transfer accepts ordinary HTTP(S) and removes parameters and fragments", () => {
  for (const url of [
    "file:///test",
    "edge://settings",
    "javascript:void(0)",
    "https://a:b@example.com",
    "not-url",
    "https://example.com/%6fauth/authorize",
  ])
    assert.equal(localLink(url), null);
  assert.equal(
    localLink("https://example.com/news?x=1#image"),
    "https://example.com/news",
  );
});
test("MV3 manager, popup and sidebar share actual containers and hand off a page", async (t) => {
  const store = process.env.ICEPORT_TEST_STORE === "1";
  const dir = join(
    base,
    store
      ? "../.output/iceport-store/chrome-mv3"
      : "../.output/iceport/chrome-mv3",
  );
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end("<title>IcePort test</title><h1>Local demo</h1>");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const context = await chromium.launchPersistentContext("", {
    headless: true,
    channel: process.env.ICEPORT_TEST_EDGE ? "msedge" : "chromium",
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  t.after(() => context.close());
  const errors = [];
  context.on("weberror", (ev) => errors.push(ev.error().message));
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker", { timeout: 8000 }));
  const origin = worker.url().split("/").slice(0, 3).join("/");
  if (!store) assert.equal(origin, unpackedOrigin);
  const p = await context.newPage();
  p.setDefaultTimeout(6000);
  const click = (op) => p.locator(`[data-do=${op}]`).first().click();
  await p.goto(`${origin}/iceport/app.html`);
  await click("new");
  await p.fill("[name=name]", "主工作区");
  await p.click("[type=submit]");
  await p.waitForSelector("tbody tr");
  const id = await p.locator("tbody .entry").getAttribute("data-id");
  const website = `http://127.0.0.1:${server.address().port}/demo`;
  const tab = await p.evaluate(
    async ({ id, website }) => {
      const { facet } = await import(new URL("./data.js", location.href).href);
      await facet("setDomainRule", {
        domain: "127.0.0.1",
        action: "always",
        containerId: id,
      });
      return facet("openInContainer", `${website}?foo=bar#section`, id);
    },
    { id, website },
  );
  await p.bringToFront();
  await p.reload();
  await p.waitForSelector("[data-do=stop]");
  await p.locator("tbody .entry").click();
  await click("transfer");
  await p.waitForSelector("#destination");
  assert.equal(await p.locator("#destination").innerText(), website);
  const newPage = context.waitForEvent("page");
  await p.click("#modal [type=submit]");
  const plain = await newPage;
  await plain.waitForURL(website, { timeout: 6000 });
  await plain.locator("h1").waitFor({ timeout: 5000 });
  const assignments = await p.evaluate(async (tab) => {
    const { facet } = await import(new URL("./data.js", location.href).href);
    const tabs = await chrome.tabs.query({});
    return [
      await facet("getTabContainer", tab),
      await facet("getTabContainer", tabs.find((x) => x.active).id),
    ];
  }, tab);
  assert.deepEqual(assignments, [id, null]);
  await p.bringToFront();
  for (const key of ["popup", "panel"]) {
    await p.setViewportSize({ width: 400, height: 640 });
    await p.goto(`${origin}/iceport/app.html?${key}`);
    await p.waitForSelector(".card .entry");
    assert.match(await p.innerText(".card"), /主工作区/);
  }
  await p.setViewportSize({ width: 1380, height: 860 });
  await p.goto(`${origin}/iceport/app.html`);
  for (const key of [
    "groups",
    "nodes",
    "data",
    "locks",
    "ai",
    "logs",
    "settings",
    "home",
  ]) {
    await p.click(`[data-do=nav][data-id=${key}]`);
    await p.waitForSelector("body:not(.busy)");
  }
  await p.click("[data-do=nav][data-id=data]");
  // Remove the transfer test's automatic routing before testing a plain NAS tab.
  await p.evaluate(async () => {
    const { facet } = await import(new URL("./data.js", location.href).href);
    await facet("removeDomainRule", "127.0.0.1");
  });
  await click("nasConfig");
  await p.fill("[name=nas]", website);
  await p.click("#modal [type=submit]");
  await p
    .locator("#err")
    .getByText(/根地址/)
    .waitFor();
  await p.fill("[name=nas]", "http://nas.example:47652");
  p.once("dialog", (dialog) => dialog.dismiss());
  await p.click("#modal [type=submit]");
  await p
    .locator("#err")
    .getByText(/已取消/)
    .waitFor();
  assert.equal(
    await p.evaluate(
      async () =>
        (await chrome.storage.local.get("iceportNasUrl")).iceportNasUrl,
    ),
    undefined,
  );
  await p.fill("[name=nas]", new URL(website).origin);
  const opened = context.waitForEvent("page", { timeout: 7000 });
  await p.click("#modal [type=submit]");
  await (
    await opened
  ).waitForURL(`${new URL(website).origin}/`, { timeout: 6000 });
  assert.deepEqual(errors, []);
});
