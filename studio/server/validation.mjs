import { isIP } from "node:net";

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const MAX_PROFILES = 512;
export const MAX_HOLDERS = 64;
export const MAX_LOGS = 1000;
export const MAX_BODY_BYTES = 64 * 1024;
export const LEASE_MS = 90_000;

export const PROFILE_FIELDS = [
  "name",
  "group",
  "node",
  "locale",
  "zone",
  "width",
  "height",
  "rev",
];
export const ACTIONS = [
  "create",
  "update",
  "acquire",
  "renew",
  "release",
  "policy",
  "unlock",
  "expire",
];
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const TOKEN = /^[A-Za-z0-9._~+/-]+={0,2}$/u;
const LEASE = /^[A-Za-z0-9_-]{43}$/u;
const ALIAS = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]*$/u;
const ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/u;

function invalid(field, reason) {
  throw new RequestError(400, `${field} ${reason}`);
}

export function validToken(value) {
  return (
    typeof value === "string" &&
    value.length >= 32 &&
    value.length <= 512 &&
    TOKEN.test(value)
  );
}

export function validLease(value) {
  return typeof value === "string" && LEASE.test(value);
}

export function fields(value, keys) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  ) {
    throw new RequestError(400, "JSON 对象字段缺失或包含未允许的字段");
  }
}

export function id(value) {
  if (typeof value !== "string" || !UUID.test(value))
    invalid("id", "必须是标准小写 UUID");
}

export function integer(value, field, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    invalid(field, "超出整数取值范围");
}

export function label(value, field, allowEmpty = false) {
  if (
    typeof value !== "string" ||
    (!allowEmpty && value === "") ||
    value !== value.trim() ||
    [...value].length > 64 ||
    /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)
  ) {
    invalid(field, "必须为至多 64 字符的标签");
  }
}

export function bool(value, field) {
  if (typeof value !== "boolean") invalid(field, "必须为布尔值");
}

export function profile(value) {
  fields(value, PROFILE_FIELDS);
  label(value.name, "name");
  label(value.group, "group", true);
  label(value.node, "node", true);
  if (value.node !== "" && (!ALIAS.test(value.node) || isIP(value.node))) {
    invalid("node", "必须为本地出口别名或空字符串");
  }
  label(value.locale, "locale");
  try {
    Intl.getCanonicalLocales(value.locale);
  } catch {
    invalid("locale", "必须为有效语言区域标签，例如 zh-CN");
  }
  label(value.zone, "zone");
  if (!ZONE.test(value.zone))
    invalid("zone", "必须为有效 IANA 时区，例如 Asia/Shanghai");
  try {
    Intl.DateTimeFormat("en", { timeZone: value.zone });
  } catch {
    invalid("zone", "必须为有效 IANA 时区，例如 Asia/Shanghai");
  }
  integer(value.width, "width", 800, 3840);
  integer(value.height, "height", 600, 2160);
  integer(value.rev, "rev");
}
