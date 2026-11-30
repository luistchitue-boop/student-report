import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { prepareVercelBuild } from "../scripts/prepare-vercel-build.mjs";

test("production builds run migrations exactly once", () => {
  let calls = 0;
  prepareVercelBuild({ VERCEL_ENV: "production", DATABASE_URL: "postgresql://example" }, () => { calls += 1; });
  assert.equal(calls, 1);
});

test("preview and development builds never migrate", () => {
  for (const VERCEL_ENV of ["preview", "development"]) {
    prepareVercelBuild({ VERCEL_ENV, DATABASE_URL: "postgresql://example" }, () => assert.fail("unexpected migration"));
  }
});

test("missing environment or production database URL fails closed", () => {
  assert.throws(() => prepareVercelBuild({}, () => assert.fail("unexpected migration")), /VERCEL_ENV/);
  assert.throws(() => prepareVercelBuild({ VERCEL_ENV: "production" }, () => assert.fail("unexpected migration")), /DATABASE_URL/);
  assert.throws(() => prepareVercelBuild({ VERCEL_ENV: "staging" }, () => assert.fail("unexpected migration")), /VERCEL_ENV/);
});

test("migration failure blocks production build", () => {
  assert.throws(() => prepareVercelBuild({ VERCEL_ENV: "production", DATABASE_URL: "postgresql://example" }, () => { throw new Error("migration failed"); }), /migration failed/);
});

test("script exits non-zero without a deployment environment", () => {
  const env = { ...process.env };
  delete env.VERCEL_ENV;
  const result = spawnSync(process.execPath, ["scripts/prepare-vercel-build.mjs"], { env, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /VERCEL_ENV/);
});