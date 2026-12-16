import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach } from "node:test";

import { startServer } from "../main.mjs";

export const USER_TOKEN = "iceport-test-user-token-0123456789";
export const ADMIN_TOKEN = "iceport-test-admin-token-0123456789";
let current;

export async function startTestServer() {
  const data = await mkdtemp(path.join(os.tmpdir(), "iceport-server-test-"));
  const server = await startServer({
    port: 0,
    data,
    token: USER_TOKEN,
    adminToken: ADMIN_TOKEN,
  });
  const address = server.address();
  current = { data, server };
  return { data, server, base: `http://127.0.0.1:${address.port}` };
}

export async function stopTestServer() {
  if (!current) return;
  const { data, server } = current;
  current = undefined;
  await closeServer(server);
  await rm(data, { recursive: true, force: true });
}

export async function closeServer(server) {
  if (current?.server === server) current = undefined;
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

afterEach(stopTestServer);

export async function request(
  base,
  route,
  { token = USER_TOKEN, method = "GET", body } = {},
) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

export function profileBody(overrides = {}) {
  return {
    name: "测试分区",
    group: "",
    node: "local-egress",
    locale: "zh-CN",
    zone: "Asia/Shanghai",
    width: 1280,
    height: 800,
    rev: 0,
    ...overrides,
  };
}

export async function createProfile(base, profileId, overrides = {}) {
  return request(base, `/v1/profiles/${profileId}`, {
    method: "PUT",
    body: profileBody(overrides),
  });
}
