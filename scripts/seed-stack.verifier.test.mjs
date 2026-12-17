import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { REPO_ROOT } from "./run-profile.mjs";

const SCRATCH = mkdtempSync(path.join(tmpdir(), "seed-verifier-"));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const DECL = JSON.stringify({ version: 1, stack_api: {
  list: { method: "GET", path: "/stacks", ok_status: 200, domain_field: "domain" },
  create: { method: "POST", path: "/stacks", ok_status: 201, conflict_status: 409,
    body: { name_field: "name", domain_field: "domain" }, id_field: "id", domain_field: "domain" } } });

async function withServer(handler, fn) {
  const s = createServer(handler); await new Promise((r) => s.listen(0, "127.0.0.1", r));
  try { return await fn(`http://127.0.0.1:${s.address().port}`); }
  finally { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
}
function seedProgram(env) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ["scripts/seed-stack.mjs"], { cwd: REPO_ROOT,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, STACK_API_DECLARATION: DECL, ...env } });
    let stdout = "", stderr = "";
    c.stdout.on("data", (d) => (stdout += d)); c.stderr.on("data", (d) => (stderr += d));
    c.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("S4 PROBE: program entry refuses non-scalar/boolean/204/409-then-list-500 with exit 1, empty stdout, named response", async () => {
  const cases = [
    [201, '{"id":true}', /201.*true/],
    [204, "", /204/],
    [201, "[]", /201.*missing 'id'/],
  ];
  for (const [status, body, want] of cases) {
    const r = await withServer((req, res) => {
      if (req.method === "GET") { res.writeHead(200, { "content-type": "application/json" }); res.end("[]"); return; }
      res.writeHead(status, { "content-type": "application/json" }); res.end(body);
    }, (base) => seedProgram({ INGEST_API_BASE_URL: base }));
    assert.equal(r.status, 1); assert.equal(r.stdout, ""); assert.match(r.stderr, want);
  }
  let n = 0;
  const r = await withServer((req, res) => {
    if (req.method === "GET") { n += 1; res.writeHead(n === 1 ? 200 : 500, { "content-type": "application/json" });
      res.end(n === 1 ? "[]" : '{"error":"relist-boom"}'); return; }
    res.writeHead(409, { "content-type": "application/json" }); res.end('{"error":"conflict"}');
  }, (base) => seedProgram({ INGEST_API_BASE_URL: base }));
  assert.equal(r.status, 1); assert.equal(r.stdout, "");
  assert.match(r.stderr, /409.*conflict/); assert.match(r.stderr, /500.*relist-boom/);
});

test("S4 PROBE: seed block preserves declaration bytes through shell quoting and a failed seed leaves a pre-existing file untouched", () => {
  const lines = readFileSync(path.join(REPO_ROOT, "Makefile"), "utf8").split("\n");
  const start = lines.findIndex((l) => l.trimEnd() === "up: repos");
  const body = []; for (const l of lines.slice(start + 1)) { if (!l.startsWith("\t")) break; body.push(l); }
  const b0 = body.findIndex((l) => !l.trimStart().startsWith("@#") && l.includes("pack-path.mjs --shell"));
  const b1 = body.findIndex((l, i) => i > b0 && l.includes('echo "up: Stack'));
  const decl = '{\n  "version": 1,\n  "q": "he said \\"hi\\" $HOME `x`",\n  "stack_api": {}\n}\n';
  const dir = mkdtempSync(path.join(SCRATCH, "b-")); const art = path.join(dir, "a"); const bin = path.join(dir, "bin"); const workdir = path.join(dir, "w");
  mkdirSync(art, { recursive: true }); mkdirSync(bin, { recursive: true }); mkdirSync(workdir, { recursive: true });
  const declFile = path.join(dir, "decl.json"); writeFileSync(declFile, decl);
  writeFileSync(path.join(art, "stack-id.txt"), "old-id\n");
  const log = path.join(dir, "log");
  writeFileSync(path.join(bin, "node"), `#!/usr/bin/env bash
case "$1" in
  *pack-path.mjs) printf "PAIR_PATH_STACK_API='%s'\\n" "$STUB_DECL"; exit 0;;
  *seed-stack.mjs) printf '%s' "$STACK_API_DECLARATION" | sha256sum | cut -d' ' -f1 >> "$STUB_LOG"; exit "\${STUB_CODE:-0}";;
esac
exit 64
`);
  chmodSync(path.join(bin, "node"), 0o755);
  const shell = body.slice(b0, b1 + 1).join("\n").replace(/^\t*@/, "").replaceAll("$$", "$")
    .replaceAll("$(CURDIR)", REPO_ROOT).replaceAll("$(RUN_ARTIFACTS_PATH)", `'${art}'`)
    .replaceAll("$(RUN_WORKDIR)", `'${workdir}'`).replace(/\\\s*$/, "");
  const r = spawnSync("bash", ["-c", shell], { cwd: dir, encoding: "utf8",
    env: { PATH: `${bin}:${process.env.PATH}`, RUN_BACKEND_PORT: "4321", RUN_WORKDIR: workdir, STUB_DECL: declFile, STUB_LOG: log, STUB_CODE: "1" } });
  assert.equal(r.status, 1);
  assert.equal(readFileSync(path.join(art, "stack-id.txt"), "utf8"), "old-id\n", "a failed seed must not overwrite stack-id.txt");
  // $(cat …) strips trailing newlines, so the declaration arrives without them; the bytes inside are what must survive.
  const want = spawnSync("bash", ["-c", `printf '%s' "$1" | sha256sum | cut -d' ' -f1`, "x", decl.replace(/\n+$/, "")], { encoding: "utf8" }).stdout.trim();
  assert.equal(readFileSync(log, "utf8").trim(), want, "declaration bytes must survive the block's shell quoting");
});
