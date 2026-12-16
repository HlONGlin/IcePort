// Only transfer the navigable address. Strip parameters, fragments, credentials
// and known authorization routes. The user reviews the path before opening it.
export function localLink(value) {
  try {
    const u = new URL(value);
    if (
      !["http:", "https:"].includes(u.protocol) ||
      u.username ||
      u.password ||
      value.length > 4096
    )
      return null;
    if (
      /(?:^|\/)(?:oauth2?|sso|callback|magic-link|reset-password|verify-token|authorize|token)(?:\/|$)/i.test(
        decodeURIComponent(u.pathname),
      )
    )
      return null;
    u.search = "";
    u.hash = "";
    return u.href;
  } catch {
    return null;
  }
}

export function nasRoot(value) {
  const raw = value.trim();
  if (!/^https?:\/\/[^/\\@?#\s]+\/?$/i.test(raw) || !URL.canParse(raw))
    throw Error("请输入 HTTP 或 HTTPS 根地址，不要包含凭据、路径、参数或片段");
  const url = new URL(raw);
  if (!url.hostname || url.port === "0")
    throw Error("请检查管理台根地址和端口");
  return url.origin;
}
