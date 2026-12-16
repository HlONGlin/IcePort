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
