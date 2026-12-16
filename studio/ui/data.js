import { localLink } from "./links.mjs";

export async function facet(method, ...args) {
  const reply = await chrome.runtime.sendMessage({
    type: "facet/api",
    method,
    args,
  });
  if (!reply?.ok) throw Error(reply?.error || "扩展后台没有响应");
  return reply.value;
}
export async function desktop(op, args = {}) {
  let reply;
  try {
    reply = await chrome.runtime.sendNativeMessage("com.iceport.studio", {
      op,
      ...args,
    });
  } catch {
    throw Error("未连接本机服务。安装连接器并启动服务后，请点击刷新。");
  }
  if (!reply || reply.error) throw Error(reply?.error || "本机服务未返回数据");
  return reply.value;
}
export async function fetchState() {
  const [light, other, data] = await Promise.all([
    facet("listContainers"),
    facet("getOtherCopies"),
    desktop("snapshot").catch(() => ({
      config: null,
      profiles: [],
      admin: false,
    })),
  ]);
  const { config, error = "" } = data;
  const items = [
    ...light.map((p) => ({
      ...p,
      light: true,
      group: "轻量分区",
      active: p.tabCount > 0,
      holders: [],
    })),
    ...data.profiles,
  ].map((p, created) => ({
    ...p,
    light: !!p.light,
    created,
    locked: !p.shared && !p.active && !!p.holders.length,
  }));
  return { items, admin: data.admin, other, config, error };
}
export async function handoffLinks(p) {
  if (!p.light)
    return (await desktop("links", { id: p.id })).links
      .map(localLink)
      .filter(Boolean);
  const assignments = await facet("listTabs");
  const ids = new Set(
    assignments.filter((t) => t.containerId === p.id).map((t) => t.tabId),
  );
  const tabs = await chrome.tabs.query({ windowType: "normal" });
  return [
    ...new Set(
      tabs
        .filter((t) => ids.has(t.id) && !t.incognito)
        .map((t) => localLink(t.url))
        .filter(Boolean),
    ),
  ];
}
export async function openLocal(address) {
  if (
    chrome.extension.inIncognitoContext ||
    !address ||
    localLink(address) !== address
  )
    throw Error("请在普通 Edge 窗口中选择可转移的网页");
  // Fresh blank tab, without an opener. Deliberately place it outside any
  // container before the first navigation, even if a domain rule exists.
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  try {
    if (tab.incognito) throw Error("不能从隐私窗口转移");
    await facet("assignTab", tab.id, null);
    await chrome.tabs.update(tab.id, { url: address, active: true });
  } catch (e) {
    await chrome.tabs.remove(tab.id).catch(() => {});
    throw e;
  }
}
export async function stopLight(p) {
  const list = (await facet("listTabs")).filter((t) => t.containerId === p.id);
  for (const t of list) {
    if ((await facet("getTabContainer", t.tabId)) === p.id)
      await chrome.tabs.remove(t.tabId);
  }
}
export async function openManager() {
  const url = chrome.runtime.getURL("iceport/app.html");
  const [tab] = await chrome.tabs.query({ url });
  if (!tab) return chrome.tabs.create({ url });
  await chrome.windows.update(tab.windowId, { focused: true });
  return chrome.tabs.update(tab.id, { active: true });
}
