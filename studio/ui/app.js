import {
  desktop,
  facet,
  fetchState,
  handoffLinks,
  openLocal,
  openManager,
  stopLight,
} from "./data.js";
import {
  $,
  art,
  btn,
  empty,
  esc as e,
  field,
  heading,
  icon,
  input,
  line,
  logo,
  notify,
  panel,
  select,
  tile,
} from "./design.js";
import { nasRoot } from "./links.mjs";

const popup = location.search === "?popup";
const quick = popup || location.search === "?panel";
document.documentElement.classList.toggle("quick", quick);
document.documentElement.classList.toggle("popup", popup);
const modal = $("#modal");
const menu = [
  ["home", "分区管理", "layers"],
  ["groups", "分组管理", "folder"],
  ["nodes", "出口节点", "globe"],
  ["data", "数据中心", "db"],
  ["locks", "设备与锁", "lock"],
  ["ai", "AI 控制台", "bot"],
  ["logs", "操作日志", "log"],
  ["settings", "系统设置", "settings"],
];
let view = "home";
let state;
let query = "";
let group = "";
let mode = "";
let filter = "all";
let grid = false;
let logs = [];
let busy = false;
let revision = 0;
let nasAddress =
  (await chrome.storage.local.get("iceportNasUrl")).iceportNasUrl || "";
const activeWindow = await chrome.windows.getCurrent();
const normal = () => !quick && innerWidth > 760;
const badge = (p) => (p.active ? "running" : p.locked ? "locked" : "idle");
const auditNames = new Map(
  Object.entries({
    create: "创建分区",
    update: "更新配置",
    acquire: "获得使用权",
    renew: "续租",
    release: "归还使用权",
    unlock: "强制解锁",
    policy: "修改共享策略",
    expire: "租约到期",
    desktop: "连接 NAS 浏览器",
    stop: "停止 NAS 浏览器",
  }),
);
const escapeTime = (x) =>
  e(new Date(x).toLocaleString("zh-CN", { hour12: false }));
function title(p) {
  return `<button type="button" class="entry" data-do="details" data-id="${e(p.id)}">${tile(p)}<span><b>${e(p.name)}</b><small>${p.light ? "轻量分区" : "独立窗口"} · ${e(p.id.slice(0, 7))}</small></span></button>`;
}
function status(p) {
  const k = badge(p);
  const text = p.light
    ? p.active
      ? `${p.tabCount} 个标签页`
      : "空闲"
    : p.active
      ? p.active === "ai"
        ? "AI 使用中"
        : "本机运行中"
      : p.locked
        ? "已被占用"
        : p.shared
          ? "允许共享"
          : "空闲";
  return `<span class="status ${k}">${p.locked ? icon("lock") : '<i class="dot"></i>'}${text}</span>`;
}
function route(p) {
  const n = state.config?.nodes.find((v) => v.alias === p.node);
  return p.node
    ? `<div class="row node">${icon("lock")}<span class="clip wraptext">${e(p.node)}</span></div><small class="sub mono">${e(n?.expectedIP || (n ? "节点绑定" : "本机缺少节点"))}</small>`
    : `<span class="secondary">${p.light ? "随当前 Edge" : "系统网络"}</span>`;
}
function actions(p) {
  const go = p.locked
    ? btn("details", "查看", "lock", "btn", p.id)
    : p.active
      ? btn("stop", "停止", "stop", "btn stop", p.id)
      : btn(
          "start",
          p.light && p.savedCount ? "恢复" : "启动",
          "play",
          "btn launch",
          p.id,
        );
  return `<div class="row actions">${go}${btn("details", "", "more", "icon", p.id, `管理 ${p.name}`)}</div>`;
}
function itemList() {
  const items = state.items.filter(
    (p) =>
      (filter === "all" || badge(p) === filter) &&
      (!group || p.group === group) &&
      (!mode || p.light === (mode === "light")) &&
      [p.name, p.group, p.node, p.id]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (!items.length)
    return empty(
      state.items.length
        ? `未找到匹配分区 &nbsp;${btn("reset", "清除筛选", "", "link")}`
        : `从第一个分区开始<br><br>${btn(
            "new",
            "新建分区",
            "plus",
            "btn primary",
          )}`,
    );
  if (!normal() || grid)
    return `<div class="cards">${items.map((p) => `<section class="card"><div class="row spread">${title(p)}${actions(p)}</div><div class="row spread cardline"><div class="grow">${route(p)}</div>${status(p)}</div>${p.active ? `<div class="row spread cardline">${p.light ? btn("another", "新标签页", "plus", "link", p.id) : `<small>${e(p.group)}</small>`}${btn("transfer", "转至本机 Edge", "device", "link", p.id)}</div>` : ""}</section>`).join("")}</div>`;
  return `<div class="scroll tablebox"><table><thead><tr><th>分区名称</th><th class="colgroup">分组</th><th>运行环境</th><th>出口节点 / IP</th><th>数据状态</th><th>操作</th></tr></thead><tbody>${items.map((p) => `<tr><td>${title(p)}</td><td class="colgroup"><span class="tag clip">${e(p.group || "未分组")}</span></td><td>${p.light ? "当前 Edge" : `${p.width} × ${p.height}`}<small class="sub clip">${p.light ? "标签页隔离" : e(`${p.locale} · ${p.zone}`)}</small></td><td>${route(p)}</td><td>${status(p)}<small class="sub clip">${e(p.light ? (p.savedCount ? `已保存 ${p.savedCount} 页` : "本机保存") : p.holders.map((h) => h.device).join("、") || (p.shared ? "共享" : "独占"))}</small></td><td>${actions(p)}</td></tr>`).join("")}</tbody></table></div>`;
}
function stats() {
  return [
    ["all", "全部分区", "layers", "#2964f6"],
    ["running", "本机运行", "activity", "#07a77b"],
    ["locked", "他人锁定", "lock", "#e79a21"],
    ["idle", "可启动", "circle", "#7788a0"],
  ]
    .map(
      ([k, text, sym, c]) =>
        `<button class="stat" aria-pressed="${filter === k}" data-do="filter" data-id="${k}" style="--tone:${c}"><span>${icon(sym)}${text}</span><strong>${state.items.filter((p) => k === "all" || badge(p) === k).length}</strong></button>`,
    )
    .join("");
}
const groupNames = () => [
  ...new Set(state.items.map((p) => p.group).filter(Boolean)),
];
function home() {
  return `${heading(
    "分区管理",
    (quick
      ? btn("nas", "NAS", "globe", "btn", "", "打开 NAS 管理台")
      : btn("import", "导入", "upload")) +
      btn("new", "新建分区", "plus", "btn primary"),
  )}<section class="banner"><div class="art">${art}</div><div class="stats">${stats()}</div></section>
 <section class="panel"><div class="row tools"><label class="search">${icon("search")}<input id="search" placeholder="搜索名称、编号或节点" aria-label="搜索分区" value="${e(query)}"><kbd>/</kbd></label>
 ${select(
   "mode",
   [
     ["", "全部类型"],
     ["light", "轻量分区"],
     ["desk", "独立窗口"],
   ],
   mode,
   "类型筛选",
 )}
 ${select("group", [["", "全部分组"], ...groupNames()], group, "分组筛选")}
 <div class="grow hideSmall"></div>${btn("refresh", "", "refresh", "icon", "", "刷新列表")}${quick ? "" : `<span class="sep"></span><div class="segment">${btn("list", "", "list", grid ? "" : "active", "", "列表视图")}${btn("grid", "", "grid", grid ? "active" : "", "", "卡片视图")}</div>`}</div><div id="results">${itemList()}</div></section>`;
}
function page() {
  const c = state.config;
  const desk = state.items.filter((p) => !p.light);
  const offline = panel(
    "启用独立窗口",
    `<p class="help">需安装本机连接器，当前扩展 ID <code>${chrome.runtime.id}</code>。运行 <code>pnpm ice:install</code> 后启动 <code>pnpm ice:desk</code>。轻量分区可直接使用。</p>${btn(
      "reconnect",
      "授权并重新连接",
      "refresh",
    )}`,
  );
  switch (view) {
    case "home":
      return home();
    case "groups":
      return `<div class="content-grid">${
        groupNames()
          .map((g) =>
            panel(
              e(g),
              line(
                `${state.items.filter((p) => p.group === g).length} 个分区`,
                btn("group", "打开分组", "right", "btn", g),
              ),
            ),
          )
          .join("") || panel("创建分组", "在新建或编辑独立窗口时填写分组名称。")
      }</div>`;
    case "nodes":
      return c
        ? panel(
            "IceCore · 本机节点",
            `<div class="notice">节点密钥仅保存在这台设备。可设置预期公网 IP 与 HTTPS 检测地址，核验失败时停止独立窗口。</div>${c.nodes.map((n) => line(`<b>${e(n.alias)}</b><div class="help">${e(n.type)} · ${e(n.expectedIP || "未启用 IP 核验")}</div>`, btn("bind", "绑定分区", "lock", "btn", n.alias) + btn("removeNode", "", "close", "icon", n.alias, "删除本机节点"))).join("")}<div class="cardline">${btn("node", "添加节点", "plus", "btn primary")}</div>`,
          )
        : offline;
    case "locks":
      return c
        ? panel(
            "独立窗口使用权",
            `<p class="notice">启动需取得服务端使用权。停止后归还，服务异常时自动停止。${
              state.admin ? "管理员可以修改共享策略。" : "仅管理员可以解锁。"
            }</p>${
              desk
                .map((p) =>
                  line(
                    title(p),
                    `<div>${status(p)}<div class="sub wraptext">${e(p.holders.map((h) => h.device).join("、"))}</div></div>${btn("details", "查看策略", "lock", "btn", p.id)}`,
                  ),
                )
                .join("") || empty("暂无独立窗口")
            }`,
          )
        : offline;
    case "data":
      return `<div class="stack">${panel("NAS 网页管理台", line(`<b>${e(nasAddress || c?.server || "设置 NAS 地址")}</b><p class="help">可单独使用网页和 NAS 私人浏览器。扩展只记住根地址，令牌在网页中输入。</p>`, btn("nasConfig", "设置地址", "settings") + btn("nas", "打开管理台", "globe", "btn primary")))}${
        c
          ? panel(
              "配置同步",
              line(
                `<b>${e(c.server || "本机独立存储")}</b><p class="help">同步独立分区的名称、分组、环境、出口别名、版本和占用状态。网页数据及节点密钥留在本机。切换服务不会自动上传已有配置。</p>`,
                btn("connect", "切换服务", "settings"),
              ),
            )
          : offline
      }${panel(
        "独立分区",
        desk
          .map((p) => line(title(p), `<small>v${p.rev}</small>${actions(p)}`))
          .join("") || empty("暂无独立分区"),
      )}${panel(
        "轻量分区",
        `<p class="help">轻量分区仅存放在当前 Edge 配置内。可从原扩展设置中管理分区和域名规则。</p>${btn(
          "advanced",
          "原扩展设置",
          "settings",
        )}`,
      )}</div>`;
    case "ai":
      return `<div class="content-grid">${panel("独立窗口接口", `<div class="stack"><b>${c?.ai ? "已启用" : "未启用"}</b><p class="help">由启动本机服务时的 ICEPORT_AI_TOKEN 控制。支持列出、创建、调整、启动和停止独立分区。AI 遵守独占锁，无权解锁或停止手动启动的分区。</p><pre>POST /v1/command\n{"op":"list"}\n\npnpm ice:cli list\nnode studio/client.mjs mcp</pre>${btn("copy", "复制 MCP 配置模板", "copy")}</div>`)}
 ${panel("轻量分区 · 原扩展桥接", `<p class="help">原桥接适用于 macOS 和 Linux。在 Windows 上，请使用独立窗口接口。</p>${btn("advanced", "查看桥接设置", "settings")}`)}</div>`;
    case "logs":
      return panel(
        "独立窗口操作记录",
        logs
          .map((l) =>
            line(
              `<b>${e(auditNames.get(l.action) || l.action)}</b> · ${e(l.device || "分区服务")}<small class="sub">${e(state.items.find((p) => p.id === l.id)?.name || l.id)}</small>`,
              `<small>${escapeTime(l.at)}</small>`,
            ),
          )
          .join("") || empty("暂无记录"),
      );
    case "settings":
      return panel(
        "工作区设置",
        line("本机连接器", c ? e(c.device) : "未连接") +
          line("分区服务", btn("nav", "查看数据中心", "db", "btn", "data")) +
          line(
            "独占与共享策略",
            btn("nav", "管理锁定", "lock", "btn", "locks"),
          ) +
          line(
            "标签组、恢复和域名规则",
            btn("advanced", "原扩展设置", "settings"),
          ) +
          line("旧版分区工具", btn("legacy", "打开原弹窗", "layers")),
      );
  }
}
function draw() {
  const c = state.config;
  const name = menu.find((m) => m[0] === view)[1];
  const nav = ([k, t, s]) =>
    `<button class="${k === view ? "on " : ""}${k === "settings" ? "sidebtn" : ""}" data-do="nav" data-id="${k}" title="${t}">${icon(s)}<span>${t}</span></button>`;
  const brand = `<button class="brand" data-do="manager">${logo}<span>IcePort</span>${quick ? "" : "<small>STUDIO</small>"}</button>`;
  const connected = c
    ? state.error
      ? "同步服务异常"
      : c.server
        ? "已连接服务端"
        : "本机服务在线"
    : "轻量模式";
  if (!quick)
    $("aside").innerHTML = `${brand}<nav>${[
      ["工作空间", 0, 3],
      ["数据与协作", 3, 5],
      ["开发工具", 5, 7],
    ]
      .map(
        ([label, a, b]) =>
          `<section><div class="navlabel">${label}</div>${menu.slice(a, b).map(nav).join("")}</section>`,
      )
      .join(
        "",
      )}</nav><div class="sidefoot"><button class="server" data-do="nav" data-id="data"><div class="row"><span class="dot ${state.error ? "bad" : "good"}"></span><span>${connected}</span></div><small>${e(c?.device || "独立窗口尚未连接")}</small></button>${nav(menu[7])}</div>`;
  $("header").innerHTML = quick
    ? `${
        brand
      }<div class="row">${popup ? btn("panel", "侧边栏", "panel", "link") : btn("legacy", "", "layers", "icon", "", "原分区弹窗")}${btn("manager", "管理台", "grid", "link")}</div>`
    : `<div class="row">${btn("menu", "", "panel", "icon", "", "展开或收起导航")}<div class="row crumb"><span class="sep"></span>Edge 工作区 ${icon("right")}<b>${name}</b></div></div><div class="row">${btn("refresh", connected, "refresh", "demo")}<span class="sep"></span>${btn("panel", "侧边栏", "panel", "device")}${btn("advanced", "", "settings", "icon", "", "原扩展设置")}</div>`;
  $("main").innerHTML =
    (state.other.length
      ? '<div class="alert">检测到另一个 SplitSession，请避免多个版本同时运行。</div>'
      : "") +
    (state.error
      ? `<div class="alert">${e(state.error)} · 独立分区已暂停加载</div>`
      : "") +
    (view !== "home" ? heading(name) : "") +
    page() +
    (quick
      ? `<div class="row spread statusLine">${btn("legacy", "原分区工具", "layers", "link")}<span class="service" style="margin:0">${connected}</span>${btn("advanced", "设置", "settings", "link")}</div>`
      : "");
}
function reset() {
  query = group = mode = "";
  filter = "all";
}
async function refresh(silent = false) {
  const seq = ++revision;
  const snapshot = await fetchState();
  const recent =
    view === "logs" && snapshot.config
      ? await desktop("logs").catch(() => ({ logs: [] }))
      : null;
  if (recent)
    logs = [...snapshot.config.events, ...recent.logs]
      .sort((a, b) => b.at - a.at)
      .slice(0, 200);
  if (
    seq !== revision ||
    (silent &&
      (busy ||
        modal.open ||
        document.activeElement.matches("input,select,textarea")))
  )
    return;
  if (
    silent &&
    state &&
    JSON.stringify(state) === JSON.stringify(snapshot) &&
    !recent
  )
    return;
  state = snapshot;
  if (group && !groupNames().includes(group)) group = "";
  draw();
}
function error(err) {
  if (modal.open) $("#err").textContent = err.message;
  else notify(err.message);
}
async function task(fn) {
  if (busy) return;
  busy = true;
  document.body.classList.add("busy");
  try {
    await fn();
  } catch (err) {
    error(err);
  } finally {
    busy = false;
    document.body.classList.remove("busy");
  }
}
function show(name, body, label, submit, drawer = false) {
  modal.className = drawer ? "drawer" : "";
  modal.innerHTML = `<form><div class="row spread dialogTop"><h2>${e(name)}</h2>${btn("close", "", "close", "icon", "", "关闭")}</div><div class="dialogBody stack">${body}<div id="err" role="alert"></div></div>${label ? `<div class="dialogFoot row">${btn("close", "取消")}<button type="submit" class="btn primary">${e(label)}</button></div>` : ""}</form>`;
  modal.querySelector("form").onsubmit = (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (submit)
      task(async () => {
        const message = await submit(data);
        modal.close();
        await refresh();
        if (message) notify(message);
      });
  };
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  modal.querySelector("[name=name]")?.focus();
}

function editor(p, node) {
  const c = state.config;
  const isLight = p ? p.light : !node;
  const modes = [
    ["light", "轻量分区 · 当前 Edge"],
    ...(c && !state.error ? [["desk", "独立窗口 · 本机目录"]] : []),
  ];
  const nodes = [
    ["", "系统网络"],
    ...(c?.nodes || []).map((n) => [
      n.alias,
      `${n.alias} · ${n.expectedIP || n.type}`,
    ]),
  ];
  if (p?.node && !nodes.some((n) => n[0] === p.node))
    nodes.push([p.node, `${p.node} · 本机缺失`]);
  const dimensions = (name, value, min, max) =>
    `<input type="number" required min="${min}" max="${max}" name="${name}" value="${value}">`;
  show(
    p ? "编辑分区" : "新建分区",
    `${p ? "" : field("分区类型", select("kind", modes, isLight ? "light" : "desk", "分区类型"))}
 ${field("分区名称", input("name", p?.name || "", "例如，研发工作区"))}
 <div id="lightFields" class="stack" ${isLight ? "" : "hidden"}>${field(
   "标签组颜色",
   select(
     "color",
     [
       ["blue", "蓝色"],
       ["turquoise", "青色"],
       ["green", "绿色"],
       ["yellow", "黄色"],
       ["orange", "橙色"],
       ["red", "红色"],
       ["pink", "粉色"],
       ["purple", "紫色"],
     ],
     p?.color || "blue",
     "标签组颜色",
   ),
 )}
 <div class="notice">轻量分区使用本机 Edge 标签页，网络跟随当前配置。${!c ? "使用独立窗口需先安装并启动本机服务。" : ""}</div></div>
 <div id="deskFields" class="stack" ${isLight ? "hidden" : ""}>
 ${field(
   "分组",
   `<input name="team" maxlength="64" list="groups" placeholder="可选" value="${e(
     p?.group || "",
   )}"><datalist id="groups">${groupNames()
     .map((n) => `<option value="${e(n)}"></option>`)
     .join("")}</datalist>`,
 )}
 <div class="fields">${field("语言", input("locale", p?.locale || "zh-CN"))}${field("时区", input("zone", p?.zone || "Asia/Shanghai"))}
 ${field("窗口宽度", dimensions("width", p?.width || 1440, 800, 3840))}${field("窗口高度", dimensions("height", p?.height || 900, 600, 2160))}</div>
 ${field("出口绑定", select("node", nodes, node || p?.node || "", "出口绑定"))}
 <div class="notice">浏览器数据保存在本机独立目录。新分区默认独占。可在设备与锁中管理共享。</div></div>`,
    p ? "保存" : "创建分区",
    async (data) => {
      const name = data.name.trim();
      if (!name) throw Error("请填写分区名称");
      if ((data.kind || (isLight ? "light" : "desk")) === "light") {
        const change = { name, color: data.color };
        if (p) await facet("updateContainer", p.id, change);
        else await facet("createContainer", change);
      } else {
        const profile = {
          name,
          group: data.team.trim(),
          locale: data.locale.trim(),
          zone: data.zone.trim(),
          width: Number(data.width),
          height: Number(data.height),
          node: data.node,
          rev: p?.rev || 0,
        };
        await desktop("save", { id: p?.id, profile });
      }
      reset();
      return "分区已保存";
    },
    true,
  );
  modal.querySelector("[name=kind]")?.addEventListener("change", (ev) => {
    $("#lightFields").hidden = ev.target.value !== "light";
    $("#deskFields").hidden = ev.target.value === "light";
  });
}
function details(p) {
  const light = p.light;
  const info = light
    ? line("运行位置", "当前 Edge") +
      line("已保存标签页", p.savedCount) +
      btn("another", "打开新标签页", "plus", "btn", p.id)
    : line("分组", e(p.group || "未分组")) +
      line("窗口", `${p.width} × ${p.height}`) +
      line("语言与时区", e(`${p.locale} · ${p.zone}`)) +
      line("网络", route(p)) +
      (p.verified ? line("最近核验 IP", escapeTime(p.verified)) : "") +
      line("使用权", p.shared ? "允许共享" : "单人独占") +
      p.holders
        .map((h) =>
          line(e(h.device), `<small>租期至 ${escapeTime(h.expiresAt)}</small>`),
        )
        .join("");
  const admin = !light && state.admin;
  show(
    "分区详情",
    `<div class="row spread">${title(p)}${status(p)}</div><div class="chunk wraptext">${info}</div>
 ${p.active ? btn("transfer", "转至本机 Edge", "device", "btn primary", p.id) : ""}
 ${light || (!p.active && !p.holders.length) ? btn("edit", "编辑分区", "pen", "btn", p.id) : ""}
 ${!light && !p.holders.length && !p.active ? btn("exportProfile", "导出独立分区配置", "db", "btn", p.id) : ""}
 ${admin ? btn("policy", p.shared ? "恢复独占" : "允许多人共享", "users", "btn", p.id) : ""}
 ${admin && p.holders.length ? btn("unlock", "强制解除全部占用", "unlock", "btn danger", p.id) : ""}
 ${light && !p.active ? btn("delete", "删除轻量分区", "close", "btn danger", p.id) : ""}`,
    null,
    null,
    true,
  );
}
async function transfer(p) {
  const links = await handoffLinks(p);
  if (!links.length)
    throw Error("没有可转移的普通网页，请先打开一个 HTTP 或 HTTPS 页面");
  show(
    "转至本机 Edge",
    `<div class="notice">在当前 Edge 普通配置中打开新标签页，保留来源页面。目标页使用本机已有数据，不复制登录状态、表单或站点存储。</div>
 ${field("选择来源页面", select("address", links, links[0], "来源页面"))}
 <div><h3>将要打开的地址</h3><p class="wraptext help" id="destination">${e(links[0])}</p></div>
 <small>已移除查询参数和片段。请核对路径中没有私人信息，目标页可能需要重新登录。</small>`,
    "在本机打开",
    async ({ address }) => {
      if (
        !links.includes(address) ||
        !(await handoffLinks(p)).includes(address)
      )
        throw Error("来源网页已变化，请重新选择");
      await openLocal(address);
      return "已在普通标签页打开";
    },
  );
  modal.querySelector("select").onchange = (ev) =>
    ($("#destination").textContent = ev.target.value);
}
function nodeForm() {
  show(
    "添加 IceCore 节点",
    `${field("节点别名", input("alias", "", "例如，办公网络"))}
 ${field("IceCore 单个出站 JSON", '<textarea rows="6" required name="outbound" class="mono" maxlength="16000" placeholder=\'{"type":"http","server":"127.0.0.1","port":8080}\'></textarea>')}
 ${field("预期公网 IP（可选）", '<input name="expectedIP" placeholder="不填则只绑定节点">')}
 ${field("IP 检测地址（设置预期 IP 时必填）", '<input type="url" name="check" placeholder="返回纯文本 IP 的可信 HTTPS 地址">')}
 <p class="notice">出站配置只写入本机 nodes.json。开启 IP 核验后，每次启动和运行期间都会经节点访问此地址，核验失败将停止窗口。</p>`,
    "校验并保存",
    async (data) => {
      let outbound;
      try {
        outbound = JSON.parse(data.outbound);
      } catch {
        throw Error("出站 JSON 格式无效");
      }
      await desktop("addNode", {
        item: { ...data, alias: data.alias.trim(), outbound },
      });
      return "已保存本机节点";
    },
  );
}
function connect() {
  const c = state.config;
  show(
    "切换分区服务",
    `<div class="notice">仅切换当前本机服务进程，重启后恢复启动配置。操作会影响本机所有连接者。请先停止独立窗口。</div>
 ${field("服务端根地址", `<input name="server" type="url" placeholder="https://sync.example.com" value="${e(c.server)}">`)}
 ${field("访问令牌", '<input name="token" type="password" autocomplete="off" placeholder="仅本次使用">')}
 ${c.canLocal ? "<small>清空地址和令牌即可切回本机服务。</small>" : ""}`,
    "验证并连接",
    async (data) => {
      await desktop("connect", data);
      return "服务已切换";
    },
  );
}
function hideMenu() {
  document.body.classList.remove("open");
  $(".mask").hidden = true;
}
async function act(op, id) {
  const p = state?.items.find((v) => v.id === id);
  switch (op) {
    case "nas":
    case "nasConfig": {
      const initial = nasAddress || state.config?.server || "";
      const root = (value) => {
        let raw = String(value).trim();
        if (raw && !/^[a-z][a-z0-9+.-]*:\/\//i.test(raw))
          raw = (/^(localhost|\d{1,3}(\.\d{1,3}){3}|[^./:]+)(:\d+)?(\/|$)/i.test(raw) ? "http://" : "https://") + raw;
        const address = nasRoot(raw);
        const url = new URL(address);
        if (
          url.protocol === "http:" &&
          !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
          // eslint-disable-next-line no-alert -- require confirmation before opening an insecure origin
          !window.confirm(
            `${
              address
            } 使用未加密的 HTTP，网页内容可能被篡改。请勿输入令牌或登录凭据。建议改用 HTTPS 或 SSH 转发。仍要打开？`,
          )
        )
          throw Error("已取消，地址未更改");
        return address;
      };
      if (op === "nas" && initial) {
        await chrome.tabs.create({ url: root(initial) });
        if (popup) window.close();
        return;
      }
      show(
        "NAS 网页管理台",
        `${field("管理台根地址", `<input name="nas" type="url" placeholder="192.168.1.10:8080 或 https://iceport.example.com" value="${e(initial)}">`)}<small>仅保存 HTTP 或 HTTPS 根地址。远程登录请用 HTTPS。清空可移除快捷地址，本机同步设置保持不变。</small>`,
        "保存并打开",
        async (data) => {
          const address = data.nas ? root(data.nas) : "";
          await chrome.storage.local.set({ iceportNasUrl: address });
          nasAddress = address;
          if (address) await chrome.tabs.create({ url: address });
          return address ? "已保存管理台地址" : "已移除快捷地址";
        },
      );
      return;
    }
    case "manager":
      await openManager();
      if (popup) window.close();
      return;
    case "panel":
      await chrome.sidePanel.open({ windowId: activeWindow.id });
      if (popup) window.close();
      return;
    case "legacy":
      await chrome.windows.create({
        url: chrome.runtime.getURL("popup.html"),
        type: "popup",
        width: 450,
        height: 650,
      });
      return;
    case "advanced":
      await chrome.tabs.create({ url: chrome.runtime.getURL("options.html") });
      return;
    case "menu":
      if (innerWidth >= 1100) document.body.classList.toggle("fold");
      else $(".mask").hidden = !document.body.classList.toggle("open");
      return;
    case "nav":
      view = id;
      reset();
      hideMenu();
      draw();
      window.scrollTo(0, 0);
      await refresh();
      return;
    case "close":
      modal.close();
      return;
    case "reset":
      reset();
      draw();
      return;
    case "grid":
    case "list":
      grid = op === "grid";
      draw();
      return;
    case "filter":
      filter = id;
      draw();
      return;
    case "group":
      reset();
      group = id;
      view = "home";
      draw();
      return;
    case "new":
      editor();
      return;
    case "edit":
      editor(p);
      return;
    case "details":
      details(p);
      return;
    case "transfer":
      await transfer(p);
      return;
    case "delete":
      show(
        "删除分区？",
        `永久移除「${e(p.name)}」及其本机数据，无法撤销。`,
        "确认删除",
        async () => {
          await facet("deleteContainer", p.id);
          return "已删除";
        },
      );
      return;
    case "another":
    case "start":
      if (!p.light) await desktop("start", { id, rev: p.rev });
      else if (op === "start" && p.savedCount) await facet("openSavedTabs", id);
      else await facet("newTabInContainer", id);
      break;
    case "stop":
      if (p.light) {
        show(
          "停止轻量分区",
          `将关闭「${e(p.name)}」的所有标签页，请先保存未提交的内容。`,
          "确认关闭",
          async () => {
            await stopLight(p);
            return "已关闭标签页";
          },
        );
        return;
      }
      await desktop("stop", { id });
      break;
    case "policy":
    case "unlock":
      show(
        "确认修改使用权",
        op === "unlock"
          ? "所有持有者将失去使用权，其他设备会在下次续租时停止。"
          : p.shared
            ? "恢复单人独占。多人使用中需先解除占用。"
            : "此后其他设备可以同时使用该分区的配置。",
        "确认",
        async () => {
          await desktop(op, { id, shared: !p.shared });
          return "使用权已更新";
        },
      );
      return;
    case "connect":
      connect();
      return;
    case "node":
      nodeForm();
      return;
    case "removeNode":
      show(
        "删除本机节点",
        `将从本机移除「${e(id)}」及其连接配置。请确认其他服务中没有分区依赖这个别名。此操作无法撤销。`,
        "删除",
        async () => {
          await desktop("removeNode", { alias: id });
          return "已删除本机节点";
        },
      );
      return;
    case "exportProfile": {
      if (p.light || p.active || p.holders.length) throw Error("请先停止分区");
      const { name, group: team, node, locale, zone, width, height } = p;
      const payload = {
        format: "iceport-profile-v1",
        profile: { name, group: team, node, locale, zone, width, height },
      };
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(payload, null, 2)], {
          type: "application/json",
        }),
      );
      link.download = `iceport-${p.id}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      modal.close();
      notify("已导出配置，不含网页数据、密钥或使用权");
      return;
    }
    case "bind": {
      const available = state.items.filter(
        (x) => !x.light && !x.active && !x.holders.length,
      );
      if (!available.length) {
        editor(null, id);
        return;
      }
      show(
        `绑定 ${id}`,
        field(
          "选择空闲独立分区",
          select(
            "target",
            available.map((x) => [x.id, x.name]),
            "",
            "可用分区",
          ),
        ),
        "绑定",
        async ({ target }) => {
          const {
            name,
            group: team,
            locale,
            zone,
            width,
            height,
            rev,
          } = available.find((x) => x.id === target);
          await desktop("save", {
            id: target,
            profile: {
              name,
              group: team,
              locale,
              zone,
              width,
              height,
              rev,
              node: id,
            },
          });
          return "已绑定出口";
        },
      );
      return;
    }
    case "copy":
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            mcpServers: {
              iceport: {
                command: "node",
                args: ["<项目绝对路径>/studio/client.mjs", "mcp"],
                env: { ICEPORT_AI_TOKEN: "<本机 AI 令牌>" },
              },
            },
          },
          null,
          2,
        ),
      );
      notify("已复制模板，使用前请替换路径和令牌");
      return;
    case "import":
      show(
        "导入分区配置",
        '<p class="help">支持 IcePort 独立分区配置和 SplitSession 轻量配置。独立分区将另存为新的独占分区。请选择不含站点数据和历史标签的文件。</p><input required name="file" type="file" accept=".json">',
        "导入",
        async ({ file }) => {
          if (file.size > 1024 * 1024) throw Error("配置文件超过 1 MiB");
          const data = JSON.parse(await file.text());
          if (data.jars || data.tabs)
            throw Error("请导出不含站点数据和标签页的文件");
          if (data.format === "iceport-profile-v1") {
            if (!state.config || state.error) throw Error("请先连接分区服务");
            const keys = [
              "name",
              "group",
              "node",
              "locale",
              "zone",
              "width",
              "height",
            ];
            if (
              !data.profile ||
              Object.keys(data).length !== 2 ||
              Object.keys(data.profile).length !== keys.length ||
              !keys.every((k) => Object.hasOwn(data.profile, k))
            )
              throw Error("独立分区配置无效");
            await desktop("save", { profile: { ...data.profile, rev: 0 } });
          } else await facet("importData", data);
          reset();
          return "配置已导入";
        },
      );
      return;
    case "refresh":
      break;
    case "reconnect":
      if (
        !state.config &&
        chrome.runtime
          .getManifest()
          .optional_permissions?.includes("nativeMessaging")
      )
        await chrome.permissions.request({ permissions: ["nativeMessaging"] });
      break;
    default:
      return;
  }
  modal.close();
  await refresh();
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-do]");
  if (b) task(() => act(b.dataset.do, b.dataset.id));
});
document.addEventListener("input", (ev) => {
  if (ev.target.id === "search") {
    query = ev.target.value;
    $("#results").innerHTML = itemList();
  }
});
$(".shell").addEventListener("change", (ev) => {
  if (ev.target.name === "group") group = ev.target.value;
  if (ev.target.name === "mode") mode = ev.target.value;
  if ($("#results")) $("#results").innerHTML = itemList();
});
document.addEventListener("keydown", (ev) => {
  if (
    ev.key === "/" &&
    !modal.open &&
    $("#search") &&
    !ev.target.matches("input,select,textarea")
  ) {
    ev.preventDefault();
    $("#search").focus();
  }
  if (ev.key === "Escape") hideMenu();
});
modal.addEventListener("close", () => {
  if (!modal.open) modal.replaceChildren();
});
matchMedia("(max-width:760px)").addEventListener("change", () => {
  if (state) draw();
});
matchMedia("(min-width:1100px)").addEventListener("change", hideMenu);
$("main").innerHTML = '<p class="notice">正在加载本机分区…</p>';
async function sync() {
  if (!busy && !document.hidden && !modal.open)
    try {
      await refresh(true);
    } catch (err) {
      error(err);
    }
}
document.addEventListener("visibilitychange", sync);
if (!popup) setInterval(sync, 12000);
let pending;
function scheduleSync() {
  clearTimeout(pending);
  pending = setTimeout(sync, 350);
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.containers) scheduleSync();
});
chrome.tabs.onRemoved.addListener(scheduleSync);
chrome.tabs.onCreated.addListener(scheduleSync);
await refresh().catch((err) => {
  $("main").innerHTML = panel(
    "暂时无法加载",
    e(err.message) + btn("refresh", "重试", "refresh"),
  );
});
