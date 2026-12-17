import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { REPO_ROOT } from "./run-profile.mjs";

const SCRATCH = mkdtempSync(path.join(tmpdir(), "d5-probe-"));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const DECL_NO_LIST = JSON.stringify({ version: 1, stack_api: { create: {
  method: "POST", path: "/stacks", ok_status: 201, conflict_status: 409,
  body: { name_field: "name", domain_field: "domain" }, id_field: "id", domain_field: "domain" } } });
const run = (extraEnv) => spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts/seed-stack.mjs")], {
  cwd: REPO_ROOT, encoding: "utf8",
  env: { PATH: process.env.PATH, STACK_API_DECLARATION: DECL_NO_LIST,
         INGEST_API_BASE_URL: "http://127.0.0.1:1", SEED_STACK_DOMAIN: "testenv", ...extraEnv } });

test("S7(a): STACK_IDS_FILE wins with no HTTP (unreachable base URL) — covers S7/S1", () => {
  const f = path.join(SCRATCH, "ids.json");
  writeFileSync(f, JSON.stringify({ testenv: "uuid-from-file" }));
  const r = run({ STACK_IDS_FILE: f });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "uuid-from-file\n");
});

test("S7(b): the last MENTRA_TENANT_IDS= line in SEEDER_OUTPUT_FILE wins — covers S7/S1", () => {
  const f = path.join(SCRATCH, "one-shot.log");
  writeFileSync(f, 'MENTRA_TENANT_IDS={"testenv":"first"}\nnoise\nMENTRA_TENANT_IDS={"testenv":"last"}\n');
  const r = run({ SEEDER_OUTPUT_FILE: f });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "last\n");
});

test("S7(d): no seeder ids and no declared list refuses in ONE sentence naming both — covers S7/S1", () => {
  const f = path.join(SCRATCH, "empty.log");
  writeFileSync(f, "nothing to report\n");
  const r = run({ SEEDER_OUTPUT_FILE: f });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr.trim().split("\n").length, 1);
  assert.match(r.stderr, /STACK_IDS_FILE/);
  assert.match(r.stderr, /SEEDER_OUTPUT_FILE/);
  assert.match(r.stderr, /'list'/);
});

test("S7(e): a whitespace-bearing id refuses and never prints — covers S7/S1", () => {
  const f = path.join(SCRATCH, "ws.json");
  writeFileSync(f, JSON.stringify({ testenv: "bad id" }));
  const r = run({ STACK_IDS_FILE: f });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /whitespace/i);
  assert.ok(r.stderr.includes(f));
});
