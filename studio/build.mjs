import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const store = process.argv.includes("--edge-store");
const folder = store ? ".output/iceport-store" : ".output/iceport";
const out = join(root, folder, "chrome-mv3");
// Isolated edition. Keep WXT's original popup as an advanced tool.
execFileSync(
  process.execPath,
  [join(root, "node_modules/wxt/bin/wxt.mjs"), "build"],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      FACET_LOCALE: "zh",
      FACET_EDITION: store ? "store" : "full",
      FACET_TEST_GRANT_NM: "",
      FACET_OUT_DIR: folder,
      FACET_TEST_KEY: "",
      FACET_TEST_COPY_IDS: "",
    },
  },
);
mkdirSync(join(out, "iceport"), { recursive: true });
for (const name of readdirSync(join(root, "studio/ui")))
  copyFileSync(join(root, "studio/ui", name), join(out, "iceport", name));
copyFileSync(join(root, "LICENSE"), join(out, "LICENSE"));
const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
Object.assign(manifest, {
  key: readFileSync(join(root, "studio/edge-key.pub"), "utf8").trim(),
  name: "IcePort Studio · 分区管理",
  short_name: "IcePort",
  description:
    "管理本机轻量分区、独立窗口和协作锁，支持将选定页面在普通标签页中打开。",
  side_panel: { default_path: "iceport/app.html?panel" },
  action: {
    ...manifest.action,
    default_title: "IcePort 分区",
    default_popup: "iceport/app.html?popup",
  },
  options_ui: { open_in_tab: true, page: "iceport/app.html" },
  permissions: [...manifest.permissions, "sidePanel"],
  web_accessible_resources: [
    ...(manifest.web_accessible_resources || []),
    {
      resources: ["iceport/launch.html"],
      matches: ["https://*/*", "http://127.0.0.1/*"],
    },
  ],
});
if (store) {
  delete manifest.key;
  delete manifest.externally_connectable;
  if (
    manifest.permissions.some((p) =>
      ["debugger", "nativeMessaging"].includes(p),
    ) ||
    !manifest.optional_permissions?.includes("nativeMessaging")
  )
    throw Error("商店权限异常");
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
const b = await chromium.launch();
try {
  const svg = readFileSync(join(out, "iceport/icon.svg"), "utf8");
  for (const [size, path] of Object.entries(
    store ? { ...manifest.icons, 300: "../logo.png" } : manifest.icons,
  )) {
    const page = await b.newPage({ viewport: { width: +size, height: +size } });
    await page.setContent(
      `<style>body{margin:0}svg{width:100%;height:100%}</style>${svg}`,
    );
    await page.screenshot({ path: join(out, path), omitBackground: true });
    await page.close();
  }
} finally {
  await b.close();
}
console.log("IcePort →", out);
