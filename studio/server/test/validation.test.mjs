import assert from "node:assert/strict";
import test from "node:test";

import { profile, validLease, validToken } from "../validation.mjs";
import { profileBody } from "./helpers.mjs";

test("access tokens require at least 32 permitted characters", () => {
  assert.equal(validToken("a".repeat(32)), true);
  assert.equal(validToken("a".repeat(31)), false);
  assert.equal(validToken(`${"a".repeat(31)} `), false);
});

test("lease tokens require a 32-byte base64url token", () => {
  assert.equal(validLease("A".repeat(43)), true);
  assert.equal(validLease("A".repeat(42)), false);
  assert.equal(validLease(`${"A".repeat(42)}=`), false);
});

test("profile data accepts valid locale, time zone, aliases and dimensions", () => {
  assert.doesNotThrow(() => profile(profileBody()));
  assert.doesNotThrow(() =>
    profile(profileBody({ node: "", group: "", width: 3840, height: 2160 })),
  );
});

test("profile validation rejects extra fields, IP literals and out-of-range dimensions", () => {
  assert.throws(() => profile({ ...profileBody(), cookie: "forbidden" }), {
    status: 400,
  });
  assert.throws(() => profile(profileBody({ node: "127.0.0.1" })), {
    status: 400,
  });
  assert.throws(() => profile(profileBody({ width: 799 })), { status: 400 });
  assert.throws(() => profile(profileBody({ height: 2161 })), { status: 400 });
  assert.throws(() => profile(profileBody({ locale: "not a locale" })), {
    status: 400,
  });
  assert.throws(() => profile(profileBody({ zone: "Mars/Olympus" })), {
    status: 400,
  });
});
