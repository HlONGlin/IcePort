import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import { startServer } from "../main.mjs";
import {
  ADMIN_TOKEN,
  closeServer,
  createProfile,
  request,
  startTestServer,
  USER_TOKEN,
} from "./helpers.mjs";

const id = "77777777-aaaa-4bbb-8ccc-123456789abc";
test("failed persistence rolls back, refuses silent reset of corrupt data, and releases directory ownership", async () => {
  const { base, data, server } = await startTestServer();
  const restart = () =>
    startServer({ data, port: 0, token: USER_TOKEN, adminToken: ADMIN_TOKEN });
  await assert.rejects(restart(), { status: 409 });
  const file = join(data, "state.json");
  await mkdir(file);
  assert.equal((await createProfile(base, id)).status, 500);
  assert.deepEqual((await request(base, "/v1/profiles")).body.profiles, []);
  await rm(file, { recursive: true });
  assert.equal((await createProfile(base, id)).status, 201);
  const saved = await readFile(file);
  await closeServer(server);
  try {
    await writeFile(file, "{}");
    await assert.rejects(restart(), /校验失败/);
    await writeFile(file, saved);
    const restored = await restart();
    try {
      assert.equal(
        (
          await request(
            `http://127.0.0.1:${restored.address().port}`,
            "/v1/profiles",
          )
        ).body.profiles[0].id,
        id,
      );
    } finally {
      await closeServer(restored);
    }
  } finally {
    await rm(data, { force: true, recursive: true });
  }
});
test("lease is reclaimed after its deadline and old holder cannot renew", async (t) => {
  const { base } = await startTestServer();
  await createProfile(base, id);
  const lease = async (device) =>
    request(base, `/v1/profiles/${id}/acquire`, {
      method: "POST",
      body: { device, rev: 1 },
    });
  const old = await lease("device-a");
  assert.equal(old.status, 200);
  t.mock.method(Date, "now", () => old.body.expiresAt + 1);
  assert.equal((await lease("device-b")).status, 200);
  assert.equal(
    (
      await request(base, `/v1/profiles/${id}/renew`, {
        method: "POST",
        body: { lease: old.body.lease },
      })
    ).status,
    409,
  );
});
