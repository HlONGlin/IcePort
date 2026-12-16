const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const uuid = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.*)$/, "$1-$2-$3-$4-$5");
};
const ext =
  `chrome-extension://${document.documentElement.dataset.extension}/iceport/launch.html`;
const actions = new Map(
  Object.entries({
    create: "创建",
    update: "更新配置",
    policy: "修改共享策略",
    unlock: "强制解锁",
    acquire: "调用",
    release: "归还",
    expire: "到期",
    renew: "续租",
    settings: "调整浏览器设置",
    nodes: "修改 NAS 出口",
    automation: "修改 AI 授权",
    "ai-start": "AI 启动分区",
    "ai-stop": "AI 停止分区",
    "ai-failed": "AI 操作失败",
    desktop: "连接浏览器",
    stop: "停止浏览器",
  }),
);
const fields = ["name", "group", "locale", "zone", "width", "height", "node"];
const leases = new Map();
let key = "";
let device = "";
let profiles = [];
let admin = false;
let filter = "all";
let busy = false;
let timer;
let session = 0;
let selected;
let renewing = false;
let runtime = null;
let cloud = false;
let ai = false;
let nodes = [];
let remote = null;
let retryTimer;
let retryCount = 0;
let desktopLib;
const available = (p) =>
  cloud && (!p.node || nodes.some((n) => n.name === p.node)) && !p.shared;
const running = (p) => runtime?.running?.some((v) => v.id === p.id);
const remoteButton = (p) =>
  available(p)
    ? button("desktop", running(p) ? "继续使用" : "云端打开", "primary")
    : "";
$("host").textContent = location.host;
$("warning").hidden = window.isSecureContext;
if (!window.isSecureContext) {
  $("signin").elements.key.disabled = true;
  $("signin").querySelector("button").disabled = true;
}
$("signin").elements.device.value = `网页-${uuid().slice(0, 6)}`;
function notice(text) {
  clearTimeout(timer);
  $("message").textContent = text;
  $("message").hidden = false;
  timer = setTimeout(() => {
    $("message").hidden = true;
  }, 4800);
}
function fail(error) {
  if (error.name === "AbortError") return;
  const text =
    error.name === "TimeoutError"
      ? "连接超时，请刷新确认最新状态"
      : error.message;
  if ($("dialog").open) {
    $("formError").hidden = false;
    $("formError").textContent = text;
  } else notice(text);
}
function close() {
  $("dialog").close();
  $("content").replaceChildren();
  selected = null;
}
function show(title, html, id) {
  $("title").textContent = title;
  $("content").innerHTML = html;
  $("formError").hidden = true;
  selected = id;
  if (!$("dialog").open) $("dialog").showModal();
}
$("close").onclick = close;
$("dialog").oncancel = () => {
  close();
};
async function task(fn) {
  if (busy) {
    notice("正在处理，请稍候再试");
    return;
  }
  busy = true;
  $("workspace").setAttribute("aria-busy", "true");
  $("formError").hidden = true;
  try {
    await fn();
  } catch (e) {
    fail(e);
  } finally {
    busy = false;
    $("workspace").removeAttribute("aria-busy");
  }
}
async function api(path, body, method, keepalive = false) {
  const current = session;
  const res = await fetch(`/v1/${path}`, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    keepalive,
    signal: keepalive
      ? undefined
      : AbortSignal.timeout(
          path.endsWith("/desktop") || path.endsWith("/stop") ? 29000 : 8500,
        ),
  });
  const result = await res.json();
  if (current !== session) throw new DOMException("过期操作", "AbortError");
  if (!res.ok) {
    if (res.status === 401) reset();
    throw Object.assign(Error(result.error || "操作失败"), {
      status: res.status,
    });
  }
  return result;
}
function reset() {
  leaveScreen();
  runtime = null;
  cloud = false;
  ai = false;
  nodes = [];
  $("group").value = "";
  session++;
  key = "";
  device = "";
  profiles = [];
  leases.clear();
  admin = false;
  filter = "all";
  close();
  $("items").replaceChildren();
  $("role").textContent = "";
  $("query").value = "";
  $("workspace").hidden = true;
  $("logout").hidden = true;
  $("login").hidden = false;
  $("signin").elements.key.value = "";
}
const state = (p) =>
  leases.has(p.id) ? "mine" : p.holders.length && !p.shared ? "taken" : "free";
const button = (op, text, css = "") =>
  `<button data-action="${op}" class="${css}">${text}</button>`;
function draw() {
  const query = $("query").value.toLowerCase().trim();
  const group = $("group").value;
  const groups = [
    ...new Set(profiles.map((p) => p.group).filter(Boolean)),
  ].sort();
  $("group").innerHTML =
    `<option value="">全部分组</option>${groups.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join("")}`;
  if (groups.includes(group)) $("group").value = group;
  const visible = profiles.filter(
    (p) =>
      (!$("group").value || p.group === $("group").value) &&
      (filter === "all" || state(p) === filter) &&
      [p.name, p.group, p.node, p.id].join(" ").toLowerCase().includes(query),
  );
  $("filters").innerHTML = [
    ["all", "全部"],
    ["mine", "我的调用"],
    ["free", "可用"],
    ["taken", "已占用"],
  ]
    .map(
      ([k, t]) =>
        `<button data-filter="${k}" aria-pressed="${filter === k}">${t} ${profiles.filter((p) => k === "all" || state(p) === k).length}</button>`,
    )
    .join("");
  $("items").innerHTML = visible.length
    ? `<div class="record head"><span>分区 / 分组</span><span>运行环境</span><span>出口别名</span><span>使用状态</span><span>操作</span></div>${visible
        .map((p) => {
          const s = state(p);
          const label =
            s === "mine"
              ? "本页调用中"
              : s === "taken"
                ? "已被占用"
                : p.shared
                  ? "可共享"
                  : "可调用";
          const launch =
            location.protocol !== "https:" && location.hostname !== "127.0.0.1"
              ? ""
              : `<a href="${ext}#${new URLSearchParams({ server: location.origin, id: p.id, rev: p.rev })}" target="_blank" rel="noopener noreferrer" title="需要本机 IcePort 扩展和已连接的服务">在 Edge 打开</a>`;
          return `<article class="record" data-id="${esc(p.id)}">
 <div class="row"><span class="avatar">${esc(Array.from(p.name)[0])}</span><div><div class="name">${esc(p.name)}</div><small>${esc(p.group || "未分组")} · v${p.rev}</small></div></div>
 <div>${p.width} × ${p.height}<small>${esc(p.locale)} · ${esc(p.zone)}</small></div>
 <div>${esc(p.node || "系统网络")}</div>
 <div><span class="status ${s}">${label}</span><small>${esc(p.holders.map((h) => h.device).join("、") || (p.shared ? "共享模式" : "单人独占"))}</small></div>
 <div class="buttons">${s === "free" ? (available(p) ? remoteButton(p) + launch : button("acquire", "网页调用", "primary") + launch) : s === "mine" ? remoteButton(p) + button("release", "归还", "primary") : ""}${button("details", "详情")}</div></article>`;
        })
        .join("")}`
    : `<div class="empty">${profiles.length ? "没有符合条件的分区" : "还没有分区。可以新建分区，或导入 IcePort 配置文件。"}</div>`;
}
function forget(id) {
  leases.delete(id);
  if (remote?.p.id === id) {
    leaveScreen();
    if (!busy) draw();
  }
  if (selected === id) close();
}
async function refresh() {
  try {
    const result = await api("profiles");
    profiles = result.profiles;
    admin = result.admin;
    cloud = result.cloud && admin;
    ai = result.ai;
    if (cloud) {
      const [status, egress] = await Promise.all([
        api("system").catch(() => null),
        api("nodes").catch(() => null),
      ]);
      if (!key) return;
      runtime = status?.runtime;
      nodes = egress?.nodes ?? [];
    }
    $("cloudState").textContent = cloud
      ? runtime?.running
        ? `NAS 浏览器 · ${runtime.running.length} / ${runtime.limit} 运行中`
        : "浏览器服务离线"
      : "分区管理";
    $("system").hidden = !admin;
    $("settings").hidden = !cloud || !runtime?.running;
    $("backup").hidden = !admin;
    $("hint").textContent = cloud
      ? "云端打开使用 NAS 的私人浏览器。暂离会释放使用权，保留窗口一段时间。绑定出口的分区需在 NAS 配置同名 IceCore 节点。"
      : "网页调用会占用配置并自动续租。启动独立窗口前请先归还网页使用权，并在本机 Edge 扩展中连接同一服务。";
    const client = device;
    for (const id of leases.keys()) {
      if (
        !profiles
          .find((p) => p.id === id)
          ?.holders.some((h) => h.device === client)
      ) {
        forget(id);
        notice("分区使用权已失效，请重新调用");
      }
    }
    $("role").textContent = admin ? "管理员" : "普通用户";
    $("logs").hidden = !admin;
    $("stamp").textContent =
      `已同步 · ${new Date().toLocaleTimeString("zh-CN")}`;
    draw();
  } catch (e) {
    $("stamp").textContent = "同步失败 · 当前为上次记录";
    throw e;
  }
}
$("signin").onsubmit = (ev) => {
  ev.preventDefault();
  if (!window.isSecureContext) return;
  task(async () => {
    const form = ev.target.elements;
    key = form.key.value.trim();
    form.key.value = "";
    device = `${form.device.value.trim()}-${uuid().slice(0, 6)}`;
    try {
      await refresh();
    } catch (e) {
      reset();
      throw e;
    }
    $("login").hidden = true;
    $("workspace").hidden = false;
    $("logout").hidden = false;
  });
};
$("group").onchange = draw;
$("query").oninput = draw;
$("filters").onclick = (e) => {
  if (e.target.dataset.filter) {
    filter = e.target.dataset.filter;
    draw();
  }
};
$("refresh").onclick = () => task(refresh);
function release(id, keepalive = false) {
  const item = leases.get(id);
  if (!item) return Promise.resolve();
  return api(
    `profiles/${id}/release`,
    { lease: item.lease },
    "POST",
    keepalive,
  ).finally(() => {
    if (item === leases.get(id)) forget(id);
  });
}
async function releaseAll(leave) {
  const results = await Promise.allSettled(
    Array.from(leases.keys(), (id) => release(id, leave)),
  );
  if (!leave && results.some((r) => r.status === "rejected"))
    notice("部分归还未确认，服务器会在租约到期后释放");
}
$("logout").onclick = () =>
  task(async () => {
    await releaseAll(false);
    reset();
  });
window.addEventListener("pagehide", () => {
  void releaseAll(true);
  reset();
});
async function renew() {
  if (!key || renewing || !leases.size) return;
  renewing = true;
  try {
    await Promise.all(
      Array.from(leases, async ([id, item]) => {
        try {
          const result = await api(`profiles/${id}/renew`, {
            lease: item.lease,
          });
          item.expiresAt = result.expiresAt;
        } catch {
          if (item === leases.get(id)) {
            forget(id);
            draw();
            if (!busy) task(refresh);
            notice("续租未成功，已停止网页调用");
          }
        }
      }),
    );
  } finally {
    renewing = false;
  }
}
setInterval(renew, 15000);
function sync() {
  if (!busy && key && !document.hidden && !remote) task(refresh);
}
setInterval(sync, 10000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    void renew();
    sync();
  }
});
function editor(p = {}, edit = false) {
  const defaults = {
    name: "",
    group: "",
    locale: "zh-CN",
    zone: "Asia/Shanghai",
    width: 1440,
    height: 900,
    node: "",
  };
  const field = (k, t, attrs = "") =>
    `<label>${t}<input name="${k}" maxlength="64" value="${esc(p[k] ?? defaults[k])}" ${attrs}></label>`;
  show(
    edit ? "编辑分区" : "新建分区",
    `<form id="editor">
 ${field("name", "分区名称", "required")}
 <div class="fields">${field("group", "分组")}${field("node", "出口别名")}${field("locale", "语言", "required")}${field("zone", "时区", "required")}${field("width", "窗口宽度", 'type="number" min="800" max="3840" required')}${field("height", "窗口高度", 'type="number" min="600" max="2160" required')}</div>
 <small>留空使用系统网络。填写别名后，运行设备须配置同名节点。</small>
 <button class="primary">${edit ? "保存修改" : "创建独占分区"}</button></form>`,
    p.id,
  );
  const id = edit ? p.id : uuid();
  $("editor").onsubmit = (ev) => {
    ev.preventDefault();
    const data = Object.fromEntries(
      Array.from(new FormData(ev.target), ([k, v]) => [k, v.trim()]),
    );
    task(async () => {
      await api(
        `profiles/${id}`,
        {
          ...data,
          width: Number(data.width),
          height: Number(data.height),
          rev: edit ? p.rev : 0,
        },
        "PUT",
      );
      close();
      filter = "all";
      $("group").value = "";
      $("query").value = "";
      await refresh();
      notice("已保存到 NAS");
    });
  };
}
$("create").onclick = () => editor();
$("import").onclick = () => $("file").click();
$("file").onchange = (ev) => {
  const [file] = ev.target.files;
  ev.target.value = "";
  if (!file) return;
  task(async () => {
    if (file.size > 1048576) throw Error("配置文件不能超过 1 MiB");
    const data = JSON.parse(await file.text());
    if (data?.format === "iceport-catalog-v1") {
      if (!admin) throw Error("仅管理员可以批量导入");
      if (!Array.isArray(data.profiles) || !data.profiles.length)
        throw Error("没有可导入的配置");
      show(
        "批量导入配置",
        `<p>将新建 ${data.profiles.length} 个独占分区。已有分区保持原样，同名配置也会生成新编号。不会恢复浏览器档案。</p>${data.profiles
          .slice(0, 8)
          .map((p) => line(p?.name, p?.group || "未分组"))
          .join(
            "",
          )}${data.profiles.length > 8 ? "<p>仅显示前 8 项</p>" : ""}<button class="primary" id="restore">确认导入</button>`,
      );
      $("restore").onclick = () =>
        task(async () => {
          const result = await api("catalog", data);
          close();
          filter = "all";
          $("group").value = "";
          $("query").value = "";
          await refresh();
          notice(`已导入 ${result.count} 个分区`);
        });
      return;
    }
    if (
      data?.format !== "iceport-profile-v1" ||
      !data.profile ||
      Object.keys(data).length !== 2 ||
      Object.keys(data.profile).length !== fields.length ||
      !fields.every((k) => Object.hasOwn(data.profile, k))
    )
      throw Error("请选择 IcePort 独立分区配置");
    editor(data.profile);
  });
};
function details(p) {
  const own = leases.has(p.id);

  show(
    p.name,
    `${line("编号", p.id)}${line("分组", p.group || "未分组")}${line("环境", `${p.locale} · ${p.zone} · ${p.width} × ${p.height}`)}${line("出口别名", p.node || "系统网络")}${line("使用策略", p.shared ? "允许共享" : "单人独占")}${line("当前持有者", p.holders.map((h) => h.device).join("、") || "无")}
 ${own ? "<p>本页正持有配置，关闭详情仍会自动续租。完成后请归还。</p>" : ""}
 <div class="buttons">
 ${!p.holders.length ? button("edit", "编辑") + button("copy", "复制配置") : ""}
 ${available(p) && !p.holders.length ? button("acquire", "仅调用配置") : ""}
 ${available(p) && (own || !p.holders.length) ? remoteButton(p) : ""}
 ${running(p) ? button("stop", "停止浏览器", "danger") : ""}
 ${own ? button("export", "下载配置") + button("release", "归还", "primary") : ""}
 ${ai && !p.shared && !p.holders.length ? button("automation", p.automation ? "修改 AI 授权" : "授权 AI") : ""}
 ${admin ? button("policy", p.shared ? "恢复独占" : "允许共享") : ""}
 ${admin && p.holders.length ? button("unlock", "强制解锁", "danger") : ""}
 </div>`,
    p.id,
  );
  $("content").dataset.id = p.id;
}
async function act(op, p) {
  if (!p) throw Error("分区已变化，请刷新");
  const path = `profiles/${p.id}/`;
  if (op === "automation") {
    show(
      "分区 AI 授权",
      `<form id="aiPolicy">
    <label class="row"><input type="checkbox" name="enabled" ${p.automation ? "checked" : ""}>允许 AI 调整此分区及启动、停止 AI 窗口</label>
    <label>可选启动页<input name="page" type="url" placeholder="https://example.com" value="${esc(p.automationPage)}"></label>
    <p>AI 可启动浏览器并打开这里指定的页面。你可以在管理台接管窗口。</p>
    <button class="primary">保存授权</button></form>`,
      p.id,
    );
    $("aiPolicy").onsubmit = (ev) => {
      ev.preventDefault();
      const { enabled, page } = ev.target.elements;
      task(async () => {
        await api(`${path}automation`, {
          enabled: enabled.checked,
          page: enabled.checked ? page.value.trim() : "",
        });
        close();
        await refresh();
        notice("已保存 AI 授权");
      });
    };
    return;
  }
  if (op === "desktop") {
    await startRemote(p);
    return;
  }
  if (op === "stop") {
    await stopRemote(p);
    return;
  }
  if (op === "copy") {
    editor({ ...p, name: `${p.name} 副本`.slice(0, 64), id: undefined });
    return;
  }
  if (op === "details") {
    details(p);
    return;
  }
  if (op === "edit") {
    editor(p, true);
    return;
  }
  if (op === "acquire") {
    const item = await api(`${path}acquire`, { device, rev: p.rev });
    leases.set(p.id, item);
    await refresh();
    if (leases.has(p.id)) details(profiles.find((row) => row.id === p.id));
    return;
  }
  if (op === "release") {
    try {
      await release(p.id);
    } finally {
      await refresh();
    }
    return;
  }
  if (op === "export") {
    const item = leases.get(p.id);
    if (!item) throw Error("请重新调用");
    const result = await api(`${path}renew`, { lease: item.lease });
    if (item !== leases.get(p.id)) return;
    item.expiresAt = result.expiresAt;
    const profile = Object.fromEntries(fields.map((k) => [k, p[k]]));
    const file = new Blob(
      [JSON.stringify({ format: "iceport-profile-v1", profile }, null, 2)],
      { type: "application/json" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = `iceport-${p.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return;
  }
  if (op === "unlock" || op === "policy") {
    const action =
      op === "unlock"
        ? "解除所有使用权"
        : p.shared
          ? "恢复单人独占"
          : "允许多人共享";
    show(
      action,
      `<p>确认对「${esc(p.name)}」执行此操作？${op === "unlock" ? "其他设备将在下次续租时停止，未保存的内容可能丢失。" : ""}</p><button id="confirm" class="primary">确认</button>`,
      p.id,
    );
    $("confirm").onclick = () =>
      task(async () => {
        await api(path + op, op === "unlock" ? {} : { shared: !p.shared });
        if (op === "unlock") forget(p.id);
        close();
        await refresh();
        notice("已更新使用权");
      });
  }
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-action]");
  if (!b) return;
  const id = b.closest("[data-id]")?.dataset.id;
  task(() =>
    act(
      b.dataset.action,
      profiles.find((p) => p.id === id),
    ),
  );
});
$("logs").onclick = () =>
  task(async () => {
    const { logs } = await api("logs");
    show(
      "审计日志",
      logs
        .reverse()
        .map(
          (l) =>
            `<div class="event">${esc(actions.get(l.action) || l.action)} · ${esc(profiles.find((p) => p.id === l.id)?.name || l.id || "系统")}<small>${esc(new Date(l.at).toLocaleString("zh-CN"))} · ${esc(l.device || "分区服务")}</small></div>`,
        )
        .join("") || "<p>暂无记录</p>",
    );
  });

function leaveScreen() {
  clearTimeout(retryTimer);
  const old = remote;
  remote = null;
  old?.rfb?.disconnect();
  $("screen").replaceChildren();
  if ($("confirmStop") || $("transferFiles")) close();
  $("typing").hidden = true;
  $("typing").reset();
  $("desktop").hidden = true;
  $("state").textContent = "";
  document.querySelector("main").inert = false;
  document.querySelector("header").inert = false;
  if (document.fullscreenElement)
    void document.exitFullscreen().catch(() => {});
}
async function connectScreen(view) {
  if (remote !== view || !leases.has(view.p.id)) return;
  clearTimeout(retryTimer);
  const previous = view.rfb;
  view.rfb = null;
  previous?.disconnect();
  $("screen").replaceChildren();
  $("state").textContent = "连接中…";
  $("retry").disabled = true;
  const epoch = ++view.epoch;
  try {
    const { ticket } = await api(`profiles/${view.p.id}/desktop`, {
      lease: leases.get(view.p.id).lease,
    });
    if (remote !== view || view.epoch !== epoch) return;
    const url = new URL("/desktop", location.origin);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const RFB = desktopLib.default;
    const rfb = new RFB($("screen"), url.href, {
      wsProtocols: ["iceport", ticket],
    });
    view.rfb = rfb;
    rfb.scaleViewport = true;
    rfb.qualityLevel = 7;
    $("fit").textContent = "实际尺寸";
    rfb.addEventListener("connect", () => {
      if (view.rfb !== rfb || remote !== view) return;
      $("state").textContent = "已连接";
      retryCount = 0;
      rfb.focus();
    });
    rfb.addEventListener("disconnect", () => {
      if (view.rfb !== rfb || remote !== view) return;
      $("state").textContent = "连接中断";
      view.rfb = null;
      $("screen").replaceChildren();
      if (retryCount++ < 2) {
        retryTimer = setTimeout(() => task(() => connectScreen(view)), 2200);
      } else
        $("state").textContent = "连接中断，请检查反向代理的 WebSocket 支持";
    });
  } catch (e) {
    if (view === remote) {
      $("state").textContent = e.message;
      if (e.status === 409 || e.status === 423) {
        await release(view.p.id).catch(() => {});
        forget(view.p.id);
        await refresh();
      }
    }
    throw e;
  } finally {
    $("retry").disabled = false;
  }
}
async function startRemote(p) {
  if (!available(p))
    throw Error("请使用独占分区，并为已绑定的出口配置 NAS 节点");
  if (!window.isSecureContext)
    throw Error("请通过 HTTPS 或本机端口转发连接 NAS");
  if (!desktopLib)
    desktopLib = await import(new URL("/rfb.js", location.origin).href);
  const fresh = !leases.has(p.id);
  if (fresh)
    leases.set(
      p.id,
      await api(`profiles/${p.id}/acquire`, { device, rev: p.rev }),
    );
  $("items").replaceChildren();
  close();
  retryCount = 0;
  const view = { p, epoch: 0 };
  remote = view;
  document.querySelector("main").inert = true;
  document.querySelector("header").inert = true;
  $("desktop").hidden = false;
  $("remoteName").textContent = p.name;
  try {
    await connectScreen(view);
  } catch (e) {
    leaveScreen();
    if (fresh) await release(p.id).catch(() => {});
    await refresh();
    throw e;
  }
}
function stopRemote(p) {
  show(
    "停止 NAS 浏览器",
    `<p>确定要停止「${esc(p.name)}」吗？请先保存网页内容。关闭后独立档案仍保存在 NAS。</p><button class="danger" id="confirmStop">确认停止</button>`,
    p.id,
  );
  $("confirmStop").onclick = () => task(() => shutdownRemote(p));
}
async function shutdownRemote(p) {
  close();
  if (remote?.p.id === p.id) $("state").textContent = "正在停止…";
  try {
    await api(`profiles/${p.id}/stop`, {});
    notice("已停止 NAS 浏览器");
  } finally {
    try {
      await release(p.id);
    } finally {
      await refresh();
    }
  }
}
$("leave").onclick = () =>
  task(async () => {
    const { id } = remote.p;
    $("state").textContent = "正在归还…";
    try {
      await release(id);
    } finally {
      await refresh();
    }
    notice(`已归还使用权。空闲约 ${runtime?.idle || 15} 分钟后自动停止`);
  });
$("shutdown").onclick = () => task(() => stopRemote(remote.p));
$("retry").onclick = () =>
  task(() => {
    retryCount = 0;
    return connectScreen(remote);
  });
$("fit").onclick = () => {
  const r = remote?.rfb;
  if (!r) return;
  r.scaleViewport = !r.scaleViewport;
  $("fit").textContent = r.scaleViewport ? "实际尺寸" : "适应窗口";
  r.focus();
};
$("full").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $("desktop").requestFullscreen();
  } catch {
    notice("当前浏览器不支持全屏");
  }
};
document.addEventListener("fullscreenchange", () => {
  $("full").textContent = document.fullscreenElement ? "退出全屏" : "全屏";
});
$("keyboard").onclick = () => {
  $("typing").hidden = false;
  $("typing").elements.words.focus();
};
$("dismiss").onclick = () => {
  $("typing").hidden = true;
  $("typing").reset();
  remote?.rfb?.focus();
};
$("typing").onsubmit = (ev) => {
  ev.preventDefault();
  const r = remote?.rfb;
  if (!r) return;
  for (const char of ev.target.elements.words.value) {
    const code = char.codePointAt(0);
    if (code >= 32) r.sendKey(code <= 255 ? code : 0x01000000 + code, null);
  }
  $("dismiss").click();
};
const line = (k, v) =>
  `<div class="line"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
$("devices").onclick = () => {
  const items = profiles.filter((p) => p.holders.length);
  show(
    "设备与锁",
    items
      .map(
        (p) =>
          `<div class="meta" data-id="${esc(p.id)}"><b>${esc(p.name)}</b>${p.holders.map((h) => line("持有设备", h.device) + line("租期至", new Date(h.expiresAt).toLocaleString("zh-CN"))).join("")}<div class="buttons">${button("details", "使用策略")}${admin ? button("unlock", "强制解锁", "danger") : ""}</div></div>`,
      )
      .join("") || "<p>当前没有正在调用的设备。</p>",
  );
};
function networkPanel() {
  show(
    "出口分配",
    (cloud
      ? `<p>Linux IceCore 按分区选择出口，可设置预期 IP 核验。</p>
    <div class="buttons"><button id="addNode" class="primary">保存 NAS 出口</button></div>
    ${nodes.map((n, i) => `<div class="meta">${line(n.name, n.type + (n.expectedIP ? ` · ${n.expectedIP}` : ""))}<button data-remove-node="${i}">移除</button></div>`).join("")}`
      : "<p>出口别名由实际运行浏览器的设备解析。</p>") +
      profiles
        .map(
          (p) =>
            `<div class="meta" data-id="${esc(p.id)}">${line(p.name, p.node || "系统网络")}<div class="buttons">${!p.holders.length ? button("edit", "修改绑定") : button("details", "查看详情")}</div></div>`,
        )
        .join(""),
  );
  if (!cloud) return;
  $("addNode").onclick = () => {
    show(
      "保存 NAS 出口",
      `<form id="nodeEditor">
       <label>出口别名<input required name="alias" maxlength="64" list="nodeAliases"></label>
       <datalist id="nodeAliases">${nodes.map((n) => `<option value="${esc(n.name)}"></option>`).join("")}</datalist>
       <label>IceCore 出站 JSON<textarea required name="outbound" rows="6" spellcheck="false" placeholder='{"type":"http","server":"proxy.example.com","port":3128}'></textarea></label>
       <div class="fields"><label>预期出口 IP<input name="ip"></label><label>HTTPS IP 检测地址<input type="url" name="check"></label></div>
       <p>同名保存会替换原节点。绑定该节点的浏览器须先停止。</p><button class="primary">保存节点</button>
    </form>`,
    );
    $("nodeEditor").onsubmit = (ev) => {
      ev.preventDefault();
      const { alias, outbound, ip, check } = ev.target.elements;
      task(async () => {
        let parsed;
        try {
          parsed = JSON.parse(outbound.value);
        } catch {
          throw Error("出站 JSON 无效");
        }
        ({ nodes } = await api("nodes", {
          op: "save",
          item: {
            name: alias.value.trim(),
            outbound: parsed,
            expectedIP: ip.value.trim(),
            check: check.value.trim(),
          },
        }));
        networkPanel();
        draw();
        notice("已保存 NAS 出口");
      });
    };
  };
  const displayed = nodes;
  $("content")
    .querySelectorAll("[data-remove-node]")
    .forEach((b) => {
      b.onclick = () => {
        const n = displayed[Number(b.dataset.removeNode)];
        show(
          "移除 NAS 出口",
          `<p>移除「${esc(n.name)}」后，绑定该别名的云端分区须重新配置出口。</p><button class="danger" id="confirmNode">确认移除</button>`,
        );
        $("confirmNode").onclick = () =>
          task(async () => {
            ({ nodes } = await api("nodes", { op: "remove", name: n.name }));
            networkPanel();
            draw();
            notice("已移除出口");
          });
      };
    });
}
$("network").onclick = networkPanel;
$("system").onclick = () =>
  task(async () => {
    const info = await api("system");
    const r = info.runtime;
    const gb = (n) => `${(n / 1073741824).toFixed(1)} GiB`;
    show(
      "运行状态",
      line("平台", info.platform) +
        line("服务运行时间", `${Math.floor(info.uptime / 60)} 分钟`) +
        line("数据盘可用 / 总计", `${gb(info.free)} / ${gb(info.total)}`) +
        line("分区 / 租约", `${info.profiles} / ${info.leases}`) +
        line(
          "浏览器服务",
          !r
            ? "未启用"
            : r.offline
              ? "未连接"
              : `${r.running.length} / ${r.limit} 运行中`,
        ) +
        (r?.running
          ? line("暂离保留", `${r.idle} 分钟`) +
            r.running
              .map((v) => {
                const p = profiles.find((i) => i.id === v.id);
                return p
                  ? `<div class="meta" data-id="${esc(p.id)}">${line(p.name, `v${v.rev} · ${v.automation ? "AI 启动" : "管理员启动"}`)}<div class="buttons">${available(p) && (!p.holders.length || leases.has(p.id)) ? remoteButton(p) : ""}${button("stop", "停止浏览器", "danger")}</div></div>`
                  : "";
              })
              .join("")
          : "<p>在 NAS 部署目录执行 sh setup.sh --cloud 启用私人浏览器。</p>"),
    );
  });
$("settings").onclick = () => {
  const r = runtime;
  show(
    "浏览器设置",
    `<form id="limits"><div class="fields"><label>同时运行数量<input type="number" required name="limit" min="1" max="${r.maximum}" value="${r.limit}"></label><label>暂离保留分钟数<input type="number" required name="idle" min="1" max="1440" value="${r.idle}"></label></div>
 <p>部署允许同时运行 ${r.maximum} 个浏览器，当前运行 ${r.running.length} 个。暂离保留时间可设为 1 至 1440 分钟，缩短时间可能关闭已经暂离的窗口。</p>
 <button class="primary">保存设置</button></form>`,
  );
  $("limits").onsubmit = (ev) => {
    ev.preventDefault();
    const form = ev.target.elements;
    task(async () => {
      await api(
        "system/browser",
        { limit: Number(form.limit.value), idle: Number(form.idle.value) },
        "PUT",
      );
      close();
      await refresh();
      notice("已更新 NAS 浏览器设置");
    });
  };
};
$("apiInfo").onclick = () =>
  show(
    "接口说明",
    `<p>配置客户端使用普通令牌。NAS AI 使用单独的 ICEPORT_AI_TOKEN。${
      ai ? "AI 接口已启用。" : "可在 NAS .env 中配置并重启服务。"
    }</p><code>POST /v1/command\n{"op":"list"}\n{"op":"status"}\n{"op":"start","id":"分区编号","rev":1}</code><p>在分区详情授权后，AI 可调整配置和启动浏览器。CLI 与 MCP 通过 ICEPORT_NAS_URL 连接此服务。</p>`,
  );
$("backup").onclick = () => {
  if (!profiles.length) {
    notice("没有可备份的分区");
    return;
  }
  const data = {
    format: "iceport-catalog-v1",
    profiles: profiles.map((p) =>
      Object.fromEntries(fields.map((k) => [k, p[k]])),
    ),
  };
  const a = document.createElement("a");
  a.download = `iceport-config-${new Date().toISOString().slice(0, 10)}.json`;
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  notice("已导出分区配置，不包含浏览器档案、密钥或锁");
};

async function transfer(view, method, name, file) {
  const lease = leases.get(view.p.id)?.lease;
  if (remote !== view || !lease) throw Error("分区使用权已失效");
  const url = new URL(`/v1/profiles/${view.p.id}/files`, location.origin);
  if (name !== undefined) url.searchParams.set("name", name);
  const response = await fetch(url, {
    method,
    body: file,
    headers: { Authorization: `Bearer ${key}`, "X-IcePort-Lease": lease },
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok)
    throw Error((await response.json()).error || "文件传输失败");
  return response;
}
async function filePanel() {
  const view = remote;
  const { files, limit, more } = await (await transfer(view, "GET")).json();
  if (remote !== view) return;
  show(
    "分区文件",
    `<div id="transferFiles">
  <p>上传的文件可在 NAS 浏览器文件选择器中打开。浏览器下载也保存在此处。单个上传文件最大 ${limit / 1048576} MiB。</p>
  <form id="sendFile"><input name="upload" aria-label="选择上传文件" type="file" required><button class="primary">上传</button></form>
  ${files.map((name, i) => `<div class="meta">${line("文件", name)}<div class="buttons"><button data-get-file="${i}">下载</button><button data-delete-file="${i}">移除</button></div></div>`).join("") || "<p>当前没有分区文件。</p>"}
  ${more ? "<p>仅显示前 500 个文件。</p>" : ""}</div>`,
  );
  $("sendFile").onsubmit = (ev) => {
    ev.preventDefault();
    const file = ev.target.elements.upload.files[0];
    task(async () => {
      if (!file || file.size > limit) throw Error("请先选择符合大小限制的文件");
      await transfer(view, "PUT", file.name, file);
      await filePanel();
      notice("已上传到分区");
    });
  };
  $("transferFiles").onclick = (ev) => {
    const { getFile, deleteFile } = ev.target.dataset;
    if (getFile !== undefined)
      task(async () => {
        const name = files[Number(getFile)];
        const response = await transfer(view, "GET", name);
        const content = await response.blob();
        if (remote !== view) return;
        const anchor = document.createElement("a");
        anchor.href = URL.createObjectURL(content);
        anchor.download = name;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
      });
    if (deleteFile !== undefined) {
      const name = files[Number(deleteFile)];
      show(
        "移除文件",
        `<div id="transferFiles"><p>确认从 NAS 分区移除「${esc(name)}」？</p><button class="danger" id="deleteFile">确认移除</button></div>`,
      );
      $("deleteFile").onclick = () =>
        task(async () => {
          await transfer(view, "DELETE", name);
          await filePanel();
          notice("已移除文件");
        });
    }
  };
}
$("fileCenter").onclick = () => task(filePanel);
