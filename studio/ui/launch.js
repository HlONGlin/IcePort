import { desktop, openManager } from "./data.js";

const query = new URLSearchParams(location.hash.slice(1));
const server = query.get("server");
const id = query.get("id");
const rev = Number(query.get("rev"));
const $ = (s) => document.getElementById(s);
async function check() {
  $("again").disabled = true;
  $("start").hidden = true;
  $("preview").replaceChildren();
  try {
    if (
      !server ||
      !URL.canParse(server) ||
      new URL(server).origin !== server ||
      !id ||
      !Number.isSafeInteger(rev) ||
      rev <= 0
    )
      throw Error("启动链接无效，请从 NAS 重新打开");
    const data = await desktop("snapshot");
    if (!data.config.server || data.config.server !== server)
      throw Error(
        "本机当前未连接该 NAS。请在管理台的数据中心手动连接同一服务，再重新检查。",
      );
    if (data.error) throw Error(data.error);
    const p = data.profiles.find((item) => item.id === id);
    if (!p || p.rev !== rev) throw Error("配置已变化，请回到 NAS 刷新后重试");
    for (const text of [
      data.config.server,
      `${p.name} · v${p.rev}`,
      `${p.locale} · ${p.zone} · ${p.width} × ${p.height}`,
      `出口 · ${p.node || "系统网络"}`,
    ]) {
      const line = document.createElement("b");
      line.textContent = text;
      $("preview").append(line);
    }
    if (p.active) throw Error("本机已启动此分区，请在管理台查看");
    if (!p.shared && p.holders.length) throw Error("该分区已被占用，请先归还");
    $("result").textContent = p.shared
      ? "此分区允许共享"
      : "此分区默认独占，停止后归还。";
    $("start").hidden = false;
  } catch (e) {
    $("result").textContent = e.message;
  } finally {
    $("again").disabled = false;
  }
}
if (window.top === window.self && !window.opener) {
  $("prompt").hidden = false;
  $("manager").onclick = () => openManager();
  $("again").onclick = check;
  $("start").onclick = async (e) => {
    if (!e.isTrusted || $("start").disabled) return;
    $("start").disabled = true;
    $("again").disabled = true;
    try {
      $("result").textContent = "正在申请使用权并启动…";
      await desktop("start", { id, server, rev });
      $("result").textContent =
        "已启动。在管理台停止分区，或关闭独立窗口即可归还。";
    } catch (error) {
      $("result").textContent = error.message;
    } finally {
      $("start").hidden = true;
      $("start").disabled = false;
      $("again").disabled = false;
    }
  };
  await check();
}
