import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import test from "node:test";

import { startServer } from "../main.mjs";
import {
  ADMIN_TOKEN,
  closeServer,
  createProfile,
  profileBody,
  request,
  startTestServer,
  USER_TOKEN,
} from "./helpers.mjs";

const PROFILE_ID = "2a2b2c2d-3e3f-4a4b-8c8d-9e9f0a0b0c0d";
const OTHER_ID = "3a2b2c2d-3e3f-4a4b-8c8d-9e9f0a0b0c0d";

test("embedded startServer listens on loopback at port zero and close releases the lock", async () => {
  const { data, server } = await startTestServer();
  assert.equal(server.listening, true);
  assert.equal(server.address().address, "127.0.0.1");
  assert.ok(server.address().port > 0);
  await closeServer(server);
  try {
    const restarted = await startServer({
      port: 0,
      data,
      token: USER_TOKEN,
      adminToken: ADMIN_TOKEN,
    });
    await closeServer(restarted);
  } finally {
    await rm(data, { recursive: true, force: true });
  }
});

test("creates with rev 0 and returns rev 1, with optimistic update protection", async () => {
  const { base } = await startTestServer();
  const created = await createProfile(base, PROFILE_ID);
  assert.equal(created.status, 201);
  assert.equal(created.body.rev, 1);
  assert.equal(created.body.id, PROFILE_ID);

  const conflict = await request(base, `/v1/profiles/${PROFILE_ID}`, {
    method: "PUT",
    body: profileBody({ rev: 0, name: "冲突更新" }),
  });
  assert.equal(conflict.status, 409);
  assert.equal(typeof conflict.body.error, "string");

  const updated = await request(base, `/v1/profiles/${PROFILE_ID}`, {
    method: "PUT",
    body: profileBody({ rev: 1, name: "更新后的分区" }),
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.rev, 2);
});

test("acquisition is exclusive under concurrency, renews, and blocks profile edits while held", async () => {
  const { base } = await startTestServer();
  const created = await createProfile(base, PROFILE_ID);
  const results = await Promise.all([
    request(base, `/v1/profiles/${PROFILE_ID}/acquire`, {
      method: "POST",
      body: { device: "desktop-a", rev: created.body.rev },
    }),
    request(base, `/v1/profiles/${PROFILE_ID}/acquire`, {
      method: "POST",
      body: { device: "desktop-b", rev: created.body.rev },
    }),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 423]);
  const acquired = results.find((result) => result.status === 200).body;
  assert.equal(typeof acquired.lease, "string");
  assert.ok(acquired.expiresAt > Date.now());

  const heldEdit = await request(base, `/v1/profiles/${PROFILE_ID}`, {
    method: "PUT",
    body: profileBody({ rev: created.body.rev, name: "持有期间修改" }),
  });
  assert.equal(heldEdit.status, 423);

  const renewed = await request(base, `/v1/profiles/${PROFILE_ID}/renew`, {
    method: "POST",
    body: { lease: acquired.lease },
  });
  assert.equal(renewed.status, 200);
  assert.ok(renewed.body.expiresAt >= acquired.expiresAt);
});

test("per-profile shared policy permits concurrent distinct holders and can close with one holder", async () => {
  const { base } = await startTestServer();
  const created = await createProfile(base, PROFILE_ID);
  const policy = await request(base, `/v1/profiles/${PROFILE_ID}/policy`, {
    token: ADMIN_TOKEN,
    method: "POST",
    body: { shared: true },
  });
  assert.equal(policy.status, 200);

  const acquisitions = await Promise.all(
    ["desktop-a", "desktop-b"].map((device) =>
      request(base, `/v1/profiles/${PROFILE_ID}/acquire`, {
        method: "POST",
        body: { device, rev: created.body.rev },
      }),
    ),
  );
  assert.deepEqual(
    acquisitions.map((result) => result.status),
    [200, 200],
  );

  const denied = await request(base, `/v1/profiles/${PROFILE_ID}/policy`, {
    token: ADMIN_TOKEN,
    method: "POST",
    body: { shared: false },
  });
  assert.equal(denied.status, 423);

  const release = await request(base, `/v1/profiles/${PROFILE_ID}/release`, {
    method: "POST",
    body: { lease: acquisitions[1].body.lease },
  });
  assert.equal(release.status, 200);
  const closedPolicy = await request(
    base,
    `/v1/profiles/${PROFILE_ID}/policy`,
    {
      token: ADMIN_TOKEN,
      method: "POST",
      body: { shared: false },
    },
  );
  assert.equal(closedPolicy.status, 200);
  const profileList = await request(base, "/v1/profiles");
  const listed = profileList.body.profiles.find(
    (item) => item.id === PROFILE_ID,
  );
  assert.equal(listed.shared, false);
  assert.equal(listed.holders.length, 1);
});

test("per-profile administrator unlock only revokes the selected profile and audit logs require admin", async () => {
  const { base } = await startTestServer();
  const first = await createProfile(base, PROFILE_ID);
  const second = await createProfile(base, OTHER_ID);
  const [firstLease, secondLease] = await Promise.all([
    request(base, `/v1/profiles/${PROFILE_ID}/acquire`, {
      method: "POST",
      body: { device: "device-a", rev: first.body.rev },
    }),
    request(base, `/v1/profiles/${OTHER_ID}/acquire`, {
      method: "POST",
      body: { device: "device-b", rev: second.body.rev },
    }),
  ]);

  const regularLogs = await request(base, "/v1/logs");
  assert.equal(regularLogs.status, 403);
  const unlocked = await request(base, `/v1/profiles/${PROFILE_ID}/unlock`, {
    token: ADMIN_TOKEN,
    method: "POST",
    body: {},
  });
  assert.equal(unlocked.status, 200);
  const stale = await request(base, `/v1/profiles/${PROFILE_ID}/renew`, {
    method: "POST",
    body: { lease: firstLease.body.lease },
  });
  assert.equal(stale.status, 409);
  const otherRenewal = await request(base, `/v1/profiles/${OTHER_ID}/renew`, {
    method: "POST",
    body: { lease: secondLease.body.lease },
  });
  assert.equal(otherRenewal.status, 200);

  const logs = await request(base, "/v1/logs", { token: ADMIN_TOKEN });
  assert.equal(logs.status, 200);
  assert.ok(
    logs.body.logs.some(
      (entry) => entry.action === "unlock" && entry.id === PROFILE_ID,
    ),
  );
});

test("rejects unauthenticated access and malformed profile IDs with JSON errors", async () => {
  const { base } = await startTestServer();
  const unauthorized = await fetch(`${base}/v1/profiles`);
  assert.equal(unauthorized.status, 401);
  assert.equal(typeof (await unauthorized.json()).error, "string");
  const invalidId = await request(base, "/v1/profiles/not-a-uuid/acquire", {
    method: "POST",
    body: { device: "desktop", rev: 1 },
  });
  assert.equal(invalidId.status, 400);
  assert.equal(typeof invalidId.body.error, "string");
});
test("catalog import validates all rows before writing and creates new exclusive IDs", async () => {
  const { base } = await startTestServer();
  const row = profileBody({ node: "" });
  delete row.rev;
  const post = (profiles, token = ADMIN_TOKEN) =>
    request(base, "/v1/catalog", {
      method: "POST",
      token,
      body: { format: "iceport-catalog-v1", profiles },
    });
  assert.equal((await post([row], USER_TOKEN)).status, 403);
  assert.equal((await post([])).status, 400);
  assert.equal((await post([row, { ...row, id: PROFILE_ID }])).status, 400);
  assert.equal((await post([row, { ...row, width: 100 }])).status, 400);
  assert.equal((await request(base, "/v1/profiles")).body.profiles.length, 0);
  assert.equal((await post(Array(513).fill(row))).status, 413);
  assert.equal(
    (await post(Array(512).fill({ ...row, name: "测试".repeat(32) }))).status,
    201,
  );
  const { profiles } = (await request(base, "/v1/profiles")).body;
  assert.equal(new Set(profiles.map((p) => p.id)).size, 512);
  assert.ok(
    profiles.every((p) => p.rev === 1 && !p.shared && !p.holders.length),
  );
  assert.equal((await post([row])).status, 413);
});
test("system and browser actions are private and work without a cloud dependency", async () => {
  const { base } = await startTestServer();
  await createProfile(base, PROFILE_ID);
  assert.equal((await request(base, "/v1/system")).status, 403);
  const r = await request(base, "/v1/system", { token: ADMIN_TOKEN });
  assert.equal(r.body.profiles, 1);
  assert.equal(r.body.runtime, null);
  for (const op of ["desktop", "stop"]) {
    const path = `/v1/profiles/${PROFILE_ID}/${op}`;
    assert.equal(
      (await request(base, path, { method: "POST", body: {} })).status,
      403,
    );
    assert.equal(
      (
        await request(base, path, {
          method: "POST",
          token: ADMIN_TOKEN,
          body: {},
        })
      ).status,
      503,
    );
  }
});
