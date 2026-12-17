/**
 * @file scripts/seed-stack.test.mjs
 * @description S4: the Stack seed runs on the HOST over HTTP against the declared Stack API, and
 * EVERY failure NAMES THE RESPONSE — never a garbage `stack-id.txt`.
 *
 * ## Why this file exists
 *
 * B3: the `up` recipe used to seed through `docker compose exec … node --input-type=module <
 * scripts/seed-stack.mjs`, which assumed `node` inside the frontend container, and captured stderr
 * into `STACK_ID` behind a guard that only checked for an empty string. A 500, a non-JSON body or a
 * 201 with no id could therefore be written into `artifacts/<run>/stack-id.txt` as if it were an id.
 * `scripts/seed-stack.mjs` had NO committed test at all.
 *
 * Two subjects, both hermetic:
 *
 *   1. the PROGRAM (`main()` from `scripts/seed-stack.mjs`) against a real `node:http` server bound to
 *      `127.0.0.1` on an ephemeral port — no docker daemon, no product checkout, no `make`;
 *   2. the `up` recipe's seed BLOCK, read out of the Makefile by its own text and RUN with bash
 *      against a stub `node` — proving the host invocation, the stdout-only capture, and that
 *      `stack-id.txt` is written ONLY on success with a single-token id.
 *
 * ## How to run it
 *
 *   node --test scripts/seed-stack.test.mjs
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { REPO_ROOT } from "./run-profile.mjs";
import { main, parseStackApi } from "./seed-stack.mjs";

/** ONE scratch root for the whole file, outside the repository. */
const SCRATCH = mkdtempSync(path.join(tmpdir(), "seed-stack-test-"));

after(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

/** The pair's declaration shape: ONE parser reads it, and these cases hand it the same bytes. */
const DECLARATION = JSON.stringify({
  version: 1,
  stack_api: {
    list: { method: "GET", path: "/stacks", ok_status: 200, domain_field: "domain" },
    create: {
      method: "POST",
      path: "/stacks",
      ok_status: 201,
      conflict_status: 409,
      body: { name_field: "name", domain_field: "domain" },
      id_field: "id",
      domain_field: "domain",
    },
  },
});

/** The same contract WITHOUT the optional `list` part — a multi-tenant pair declares only `create`. */
const DECLARATION_WITHOUT_LIST = JSON.stringify({
  version: 1,
  stack_api: {
    create: {
      method: "POST",
      path: "/stacks",
      ok_status: 201,
      conflict_status: 409,
      body: { name_field: "name", domain_field: "domain" },
      id_field: "id",
      domain_field: "domain",
    },
  },
});

/** A scratch file inside this file's own scratch root, returning its absolute path. */
function scratchFile(name, contents) {
  const directory = mkdtempSync(path.join(SCRATCH, "file-"));
  const file = path.join(directory, name);
  if (contents !== undefined) writeFileSync(file, contents, "utf8");
  return file;
}

/** A server that records every request and answers the listing with an existing stack. */
function countingServer() {
  const seen = [];
  const handler = (request, response) => {
    seen.push({ method: request.method, url: request.url });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify([{ id: "listed-id", domain: "testenv" }]));
  };
  return { handler, seen };
}

/**
 * Run one case against a real HTTP server on `127.0.0.1`'s ephemeral port, and tear it down
 * afterwards — including its keep-alive sockets, so `close` cannot hang the runner.
 */
async function withServer(handler, run) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

/** `main()` with the declaration and base URL supplied as an argument, and both streams captured. */
async function runSeed({ declaration = DECLARATION, baseUrl, env = {} } = {}) {
  const out = [];
  const err = [];
  const io = {
    out: { write: (chunk) => out.push(String(chunk)) },
    err: { write: (chunk) => err.push(String(chunk)) },
  };
  const fullEnv = baseUrl === undefined ? { ...env } : { ...env, INGEST_API_BASE_URL: baseUrl };
  const code = await main([], io, { env: fullEnv, declaration });
  return { code, stdout: out.join(""), stderr: err.join("") };
}

/** A server that answers the list with [] and the create with the given status/body. */
function createAnswers({ status, body, listBody = "[]", listStatus = 200, listContentType = "application/json" }) {
  const seen = [];
  const handler = (request, response) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      seen.push({ method: request.method, url: request.url, body: raw });
      if (request.method === "GET") {
        response.writeHead(listStatus, { "content-type": listContentType });
        response.end(listBody);
        return;
      }
      response.writeHead(status, { "content-type": "application/json" });
      response.end(body);
    });
  };
  return { handler, seen };
}

// ---------------------------------------------------------------------------------------
// S4 — the program: success, and every failure NAMES THE RESPONSE, never stdout
// ---------------------------------------------------------------------------------------

test("S4: a 201 create answers the Stack id alone on stdout and exits 0", async () => {
  const { handler, seen } = createAnswers({
    status: 201,
    body: JSON.stringify({ id: "11111111-1111-1111-1111-111111111111", domain: "testenv" }),
  });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 0, `a 201 with the declared id must exit 0, got ${result.code}\nstderr:\n${result.stderr}`);
    assert.equal(result.stdout, "11111111-1111-1111-1111-111111111111\n", `stdout must be EXACTLY the id and a newline (got: ${JSON.stringify(result.stdout)})`);
    const create = seen.find((entry) => entry.method === "POST");
    assert.ok(create !== undefined, "the create route was never called after the listing answered []");
    assert.deepEqual(JSON.parse(create.body), { name: "testenv", domain: "testenv" }, "the create body's member names are the declaration's");
  });
});

test("S4: a 500 create exits 1, writes NOTHING to stdout, and names HTTP 500 and the body on stderr", async () => {
  const { handler } = createAnswers({ status: 500, body: JSON.stringify({ error: "boom-500" }) });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 1, `a 500 create must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", `a failed seed must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /500/, `stderr must name HTTP 500 (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /boom-500/, `stderr must name the response body (got: ${JSON.stringify(result.stderr)})`);
  });
});

test("S4: a list answering non-2xx exits 1, stdout empty, stderr naming the status and body", async () => {
  const { handler } = createAnswers({ status: 201, body: "{}", listStatus: 503, listBody: JSON.stringify({ error: "db-down-list" }) });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 1, `a non-2xx list must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", `a failed list must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /503/, `stderr must name HTTP 503 (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /db-down-list/, `stderr must name the response body (got: ${JSON.stringify(result.stderr)})`);
  });
});

test("S4: a list answering a non-JSON body exits 1, stdout empty, stderr naming non-JSON and the response", async () => {
  const { handler } = createAnswers({ status: 201, body: "{}", listBody: "<html>not-json-list</html>" });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 1, `a non-JSON list must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", `a failed list must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /non-JSON/i, `stderr must say the body is non-JSON (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /200/, `stderr must name HTTP 200 (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /not-json-list/, `stderr must name the response body (got: ${JSON.stringify(result.stderr)})`);
  });
});

test("S4: a list answering JSON that is not an array exits 1 and names the response", async () => {
  const { handler } = createAnswers({ status: 201, body: "{}", listBody: JSON.stringify({ stacks: "not-an-array" }) });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 1, `a non-array list must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", `a failed list must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /array/i, `stderr must say the JSON body is not an array (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /200/, `stderr must name HTTP 200 (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /not-an-array/, `stderr must name the response body (got: ${JSON.stringify(result.stderr)})`);
  });
});

test("S4: a 201 with a non-JSON body exits 1, stdout empty, stderr naming non-JSON and the response", async () => {
  const { handler } = createAnswers({ status: 201, body: "created-but-not-json" });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 1, `a non-JSON 201 body must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", `a failed seed must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /non-JSON/i, `stderr must say non-JSON (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /201/, `stderr must name HTTP 201 (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /created-but-not-json/, `stderr must name the response body (got: ${JSON.stringify(result.stderr)})`);
  });
});

test("S4: a 201 JSON body without the declared id_field exits 1, naming the missing field and the response", async () => {
  const body = JSON.stringify({ domain: "testenv", name: "testenv" });
  const { handler } = createAnswers({ status: 201, body });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 1, `a 201 without id_field must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", `a failed seed must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /'id'/, `stderr must name the missing declared id_field 'id' (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /missing|invalid/i, `stderr must say the id is missing or invalid (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /201/, `stderr must name HTTP 201 (got: ${JSON.stringify(result.stderr)})`);
    assert.ok(result.stderr.includes(body), `stderr must name the response body (got: ${JSON.stringify(result.stderr)})`);
  });
});

test("S4: a 201 JSON body with an empty or non-scalar id exits 1 and names the response", async () => {
  for (const bad of [{ id: "" }, { id: null }, { id: { nested: true } }, { id: ["a"] }]) {
    const body = JSON.stringify(bad);
    const { handler } = createAnswers({ status: 201, body });
    await withServer(handler, async (baseUrl) => {
      const result = await runSeed({ baseUrl });
      assert.equal(result.code, 1, `a 201 with ${body} must exit 1, got ${result.code}`);
      assert.equal(result.stdout, "", `a failed seed must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
      assert.match(result.stderr, /'id'/, `stderr must name the declared id_field 'id' for ${body} (got: ${JSON.stringify(result.stderr)})`);
      assert.match(result.stderr, /invalid|missing/i, `stderr must say the id is missing or invalid for ${body} (got: ${JSON.stringify(result.stderr)})`);
      assert.ok(result.stderr.includes(body), `stderr must name the response body ${body} (got: ${JSON.stringify(result.stderr)})`);
    });
  }
});

test("S4: a 409 is resolved by re-listing and answers the existing stack's id", async () => {
  let listCalls = 0;
  const handler = (request, response) => {
    if (request.method === "GET") {
      listCalls += 1;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(listCalls === 1 ? "[]" : JSON.stringify([{ id: "existing-77", domain: "testenv" }]));
      return;
    }
    response.writeHead(409, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "conflict" }));
  };
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 0, `a 409 whose re-list shows the domain must exit 0, got ${result.code}\nstderr:\n${result.stderr}`);
    assert.equal(result.stdout, "existing-77\n", `stdout must be the existing stack's id alone (got: ${JSON.stringify(result.stdout)})`);
    assert.equal(listCalls, 2, `the listing must be read once before the create and once after the 409, saw ${listCalls}`);
  });
});

test("S4: a 409 whose re-list itself fails exits 1, stdout empty, stderr naming BOTH the 409 conflict and the re-list failure response", async () => {
  let listCalls = 0;
  const handler = (request, response) => {
    if (request.method === "GET") {
      listCalls += 1;
      if (listCalls === 1) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end("[]");
        return;
      }
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "relist-boom" }));
      return;
    }
    response.writeHead(409, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "conflict-body" }));
  };
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 1, `a 409 whose re-list fails must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", `a failed seed must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /409.*conflict-body/, `stderr must name the 409 conflict response and its body (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /500.*relist-boom/, `stderr must name the re-list failure status and body (got: ${JSON.stringify(result.stderr)})`);
    assert.equal(listCalls, 2, `the listing must be read once before the create and once after the 409, saw ${listCalls}`);
  });
});

test("S4: a 409 whose re-list does not show the domain exits 1, stdout empty, stderr naming the response", async () => {
  const handler = (request, response) => {
    if (request.method === "GET") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end("[]");
      return;
    }
    response.writeHead(409, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "conflict-409-body" }));
  };
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 1, `a 409 the listing cannot resolve must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", `a failed seed must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /409/, `stderr must name the declared conflict status (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /\/stacks/, `stderr must name the listing route it re-read (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /200/, `stderr must name the listing's response status (got: ${JSON.stringify(result.stderr)})`);
    assert.match(result.stderr, /\[\]/, `stderr must name the listing's response body (got: ${JSON.stringify(result.stderr)})`);
  });
});

test("S4: an already-present stack in the listing answers its id without creating", async () => {
  const { handler, seen } = createAnswers({ status: 201, body: "{}", listBody: JSON.stringify([{ id: "already-1", domain: "testenv" }]) });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl });
    assert.equal(result.code, 0, `an existing stack must exit 0, got ${result.code}\nstderr:\n${result.stderr}`);
    assert.equal(result.stdout, "already-1\n", `stdout must be the existing id alone (got: ${JSON.stringify(result.stdout)})`);
    assert.equal(seen.filter((entry) => entry.method === "POST").length, 0, "an existing stack must not be created again");
  });
});

test("S4: a network error exits 1, stdout empty, and names the URL and the message", async () => {
  const probe = createServer(() => {});
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  probe.closeAllConnections();
  await new Promise((resolve) => probe.close(resolve));
  const baseUrl = `http://127.0.0.1:${port}`;

  const result = await runSeed({ baseUrl });
  assert.equal(result.code, 1, `a refused connection must exit 1, got ${result.code}`);
  assert.equal(result.stdout, "", `a failed seed must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
  assert.ok(result.stderr.includes(baseUrl), `stderr must name the URL it could not reach (got: ${JSON.stringify(result.stderr)})`);
  assert.match(result.stderr, /ECONNREFUSED|fetch failed|request to/i, `stderr must carry the network error's message (got: ${JSON.stringify(result.stderr)})`);
});

test("S4: a missing declaration exits 2 and sends no request", async () => {
  const { handler, seen } = createAnswers({ status: 201, body: JSON.stringify({ id: "never" }) });
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ declaration: "", baseUrl });
    assert.equal(result.code, 2, `an empty STACK_API_DECLARATION must exit 2, got ${result.code}`);
    assert.equal(result.stdout, "", `a refused declaration must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
    assert.match(result.stderr, /STACK_API_DECLARATION/, `stderr must name the missing variable (got: ${JSON.stringify(result.stderr)})`);
    assert.equal(seen.length, 0, `a refused declaration must send no request, saw ${seen.length}`);
  });
});

// ---------------------------------------------------------------------------------------
// S1/S2/S3 — the Stack id comes from the SEEDER, not from a listing
// ---------------------------------------------------------------------------------------

test("S2/S3: parseStackApi accepts a declaration with NO 'list' part and keeps 'create' required", () => {
  const api = parseStackApi(DECLARATION_WITHOUT_LIST, "stack-api.json");
  assert.equal(api.list, undefined, "a declaration without 'list' must parse with no list part");
  assert.equal(api.create.path, "/stacks", "the required create part is still parsed");

  const missingCreate = JSON.stringify({ version: 1, stack_api: { list: { method: "GET", path: "/stacks" } } });
  assert.throws(() => parseStackApi(missingCreate, "stack-api.json"), /create/, "a declaration without 'create' is still refused");
});

test("S1/S3: STACK_IDS_FILE supplies the id for the configured domain with NO HTTP request and no list declared", async () => {
  const { handler, seen } = countingServer();
  await withServer(handler, async (baseUrl) => {
    const file = scratchFile("stack-ids.json", JSON.stringify({ testenv: "id-from-file", other: "id-other" }));
    const result = await runSeed({ declaration: DECLARATION_WITHOUT_LIST, baseUrl, env: { STACK_IDS_FILE: file } });
    assert.equal(result.code, 0, `a valid STACK_IDS_FILE must exit 0, got ${result.code}\nstderr:\n${result.stderr}`);
    assert.equal(result.stdout, "id-from-file\n", `stdout must be exactly the domain's id and a newline (got: ${JSON.stringify(result.stdout)})`);
    assert.equal(seen.length, 0, `with seeder ids NO HTTP request may be made, saw ${JSON.stringify(seen)}`);

    const other = await runSeed({
      declaration: DECLARATION_WITHOUT_LIST,
      baseUrl,
      env: { STACK_IDS_FILE: file, SEED_STACK_DOMAIN: "other" },
    });
    assert.equal(other.code, 0, `the configured domain selects its own entry, got ${other.code}\nstderr:\n${other.stderr}`);
    assert.equal(other.stdout, "id-other\n", "SEED_STACK_DOMAIN must choose that domain's id, never another slug's");
    assert.equal(seen.length, 0, "the seeder-id path must not fall back to HTTP");

    // STACK_IDS_FILE is source (1): it wins over SEEDER_OUTPUT_FILE (2) and over a declared list (3).
    const seederFile = scratchFile("one-shot.log", 'MENTRA_TENANT_IDS={"testenv":"id-from-seeder"}\n');
    const precedence = await runSeed({
      baseUrl,
      env: { STACK_IDS_FILE: file, SEEDER_OUTPUT_FILE: seederFile },
    });
    assert.equal(precedence.code, 0, `STACK_IDS_FILE must win when both seeder sources are set, got ${precedence.code}\nstderr:\n${precedence.stderr}`);
    assert.equal(precedence.stdout, "id-from-file\n", "STACK_IDS_FILE is consulted before SEEDER_OUTPUT_FILE and the declared list");
    assert.equal(seen.length, 0, "with seeder ids NO HTTP request may be made, even when a list is declared");
  });
});

test("S1/S3: a defective STACK_IDS_FILE refuses naming the path and the defect, never falling through", async () => {
  const { handler, seen } = countingServer();
  const missing = path.join(SCRATCH, "does-not-exist", "stack-ids.json");
  const cases = [
    [missing, /cannot be read/i],
    [scratchFile("bad.json", "not json{"), /JSON/i],
    [scratchFile("array.json", JSON.stringify(["id"])), /object/i],
    [scratchFile("missing-domain.json", JSON.stringify({ other: "id-other" })), /no entry for domain 'testenv'/i],
    [scratchFile("empty.json", JSON.stringify({ testenv: "", other: "id-other" })), /invalid id/i],
    [scratchFile("ws.json", JSON.stringify({ testenv: "bad id", other: "id-other" })), /whitespace/i],
  ];
  await withServer(handler, async (baseUrl) => {
    for (const [file, defect] of cases) {
      const result = await runSeed({ baseUrl, env: { STACK_IDS_FILE: file } });
      assert.equal(result.code, 1, `STACK_IDS_FILE '${file}' must exit 1, got ${result.code}`);
      assert.equal(result.stdout, "", `a refused STACK_IDS_FILE must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
      assert.ok(result.stderr.includes(file), `the refusal must name the path '${file}' (got: ${JSON.stringify(result.stderr)})`);
      assert.match(result.stderr, defect, `the refusal must name the defect (got: ${JSON.stringify(result.stderr)})`);
      assert.ok(!result.stderr.includes("id-other"), "a refusal must never pick or print another slug's id");
      assert.equal(seen.length, 0, "a defective STACK_IDS_FILE never falls through to the listing");
    }
  });
});

test("S1/S3: the LAST MENTRA_TENANT_IDS= line in SEEDER_OUTPUT_FILE supplies the id, no HTTP request", async () => {
  const { handler, seen } = countingServer();
  const output = [
    "migrate: starting",
    'MENTRA_TENANT_IDS={"testenv":"first-id"}',
    "migrate: still running",
    'MENTRA_TENANT_IDS={"testenv":"second-id","other":"other-id"}',
    "",
  ].join("\n");
  await withServer(handler, async (baseUrl) => {
    const file = scratchFile("one-shot.log", output);
    const result = await runSeed({ declaration: DECLARATION_WITHOUT_LIST, baseUrl, env: { SEEDER_OUTPUT_FILE: file } });
    assert.equal(result.code, 0, `a seeder output with ids must exit 0, got ${result.code}\nstderr:\n${result.stderr}`);
    assert.equal(result.stdout, "second-id\n", `the LAST marker must win (got: ${JSON.stringify(result.stdout)})`);
    assert.equal(seen.length, 0, `with seeder ids NO HTTP request may be made, saw ${JSON.stringify(seen)}`);

    const other = await runSeed({
      declaration: DECLARATION_WITHOUT_LIST,
      baseUrl,
      env: { SEEDER_OUTPUT_FILE: file, SEED_STACK_DOMAIN: "other" },
    });
    assert.equal(other.code, 0, `the configured domain selects its own entry, got ${other.code}\nstderr:\n${other.stderr}`);
    assert.equal(other.stdout, "other-id\n", "the marker's entry for the configured domain must be chosen");
    assert.equal(seen.length, 0, "the seeder-output path must not fall back to HTTP");

    const withList = await runSeed({ baseUrl, env: { SEEDER_OUTPUT_FILE: file } });
    assert.equal(withList.code, 0, `seeder ids must win over a declared list, got ${withList.code}\nstderr:\n${withList.stderr}`);
    assert.equal(withList.stdout, "second-id\n", "the seeder output supplies the id even when the contract declares list");
    assert.equal(seen.length, 0, "seeder ids must not make any HTTP request, not even the declared list");
  });
});

test("S1/S3: an unreadable SEEDER_OUTPUT_FILE refuses naming the path", async () => {
  const { handler, seen } = countingServer();
  const missing = path.join(SCRATCH, "no-such-dir", "one-shot.log");
  await withServer(handler, async (baseUrl) => {
    const result = await runSeed({ baseUrl, env: { SEEDER_OUTPUT_FILE: missing } });
    assert.equal(result.code, 1, `an unreadable SEEDER_OUTPUT_FILE must exit 1, got ${result.code}`);
    assert.equal(result.stdout, "", "a refused SEEDER_OUTPUT_FILE writes nothing to stdout");
    assert.ok(result.stderr.includes(missing), `the refusal must name the path (got: ${JSON.stringify(result.stderr)})`);
    assert.equal(seen.length, 0, "an unreadable SEEDER_OUTPUT_FILE never falls through to the listing");
  });
});

test("S1/S3: a malformed MENTRA_TENANT_IDS= marker refuses naming its line and defect, never falling through", async () => {
  const { handler, seen } = countingServer();
  const cases = [
    ["MENTRA_TENANT_IDS=not-json", /JSON/i],
    ["MENTRA_TENANT_IDS=[]", /object/i],
    ['MENTRA_TENANT_IDS={"other":"other-id"}', /no entry for domain 'testenv'/i],
    ['MENTRA_TENANT_IDS={"testenv":""}', /invalid id/i],
    ['MENTRA_TENANT_IDS={"testenv":"bad id"}', /whitespace/i],
  ];
  await withServer(handler, async (baseUrl) => {
    for (const [marker, defect] of cases) {
      const file = scratchFile("one-shot.log", `noise\nmore noise\n${marker}\n`);
      const result = await runSeed({ baseUrl, env: { SEEDER_OUTPUT_FILE: file } });
      assert.equal(result.code, 1, `marker '${marker}' must exit 1, got ${result.code}`);
      assert.equal(result.stdout, "", `a refused marker must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
      assert.ok(result.stderr.includes(file), `the refusal must name the file (got: ${JSON.stringify(result.stderr)})`);
      assert.match(result.stderr, /line 3/, `the refusal must name the marker line (got: ${JSON.stringify(result.stderr)})`);
      assert.match(result.stderr, defect, `the refusal must name the defect (got: ${JSON.stringify(result.stderr)})`);
      assert.ok(!result.stderr.includes("other-id"), "a refusal must never pick another slug's id");
      assert.equal(seen.length, 0, "a malformed marker never falls through to the listing");
    }
  });
});

test("S1/S3: a readable SEEDER_OUTPUT_FILE with no marker falls back to the declared list", async () => {
  const { handler, seen } = countingServer();
  await withServer(handler, async (baseUrl) => {
    const file = scratchFile("one-shot.log", "migrate: nothing to report\n");
    const result = await runSeed({ baseUrl, env: { SEEDER_OUTPUT_FILE: file } });
    assert.equal(result.code, 0, `a marker-less seeder output with a declared list must fall back, got ${result.code}\nstderr:\n${result.stderr}`);
    assert.equal(result.stdout, "listed-id\n", `the list fallback must supply the id (got: ${JSON.stringify(result.stdout)})`);
    assert.equal(seen.length, 1, `the fallback must list once, saw ${JSON.stringify(seen)}`);
  });
});

test("S1/S3: no seeder ids and no declared list exits 1 with ONE sentence naming BOTH missing facts", async () => {
  const { handler, seen } = countingServer();
  await withServer(handler, async (baseUrl) => {
    const markerless = scratchFile("one-shot.log", "migrate: nothing to report\n");
    const withOutput = await runSeed({ declaration: DECLARATION_WITHOUT_LIST, baseUrl, env: { SEEDER_OUTPUT_FILE: markerless } });
    for (const result of [
      withOutput,
      await runSeed({ declaration: DECLARATION_WITHOUT_LIST, baseUrl }),
    ]) {
      assert.equal(result.code, 1, `no seeder ids + no list must exit 1, got ${result.code}`);
      assert.equal(result.stdout, "", `the refusal must write NOTHING to stdout (got: ${JSON.stringify(result.stdout)})`);
      assert.match(result.stderr, /STACK_IDS_FILE/, `the sentence must name the missing STACK_IDS_FILE source (got: ${JSON.stringify(result.stderr)})`);
      assert.match(result.stderr, /SEEDER_OUTPUT_FILE/, `the sentence must name the missing seeder-output source (got: ${JSON.stringify(result.stderr)})`);
      assert.match(result.stderr, /'list'/, `the sentence must name the absent 'list' declaration (got: ${JSON.stringify(result.stderr)})`);
      assert.equal(result.stderr.trim().split("\n").length, 1, `the refusal must be ONE sentence (got: ${JSON.stringify(result.stderr)})`);
      assert.equal(seen.length, 0, "no list was declared, so no HTTP request may be made");
    }
  });
});

// ---------------------------------------------------------------------------------------
// S4 — the `up` RECIPE's seed block: host HTTP seed, stdout-only capture, file written only on success
// ---------------------------------------------------------------------------------------

const MAKEFILE = readFileSync(path.join(REPO_ROOT, "Makefile"), "utf8");

/** One shell-safe single-quoted word, for the stub's own script text. */
function quoted(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

/** The `up: repos` recipe's own lines, comment column excluded. */
function upRecipeLines() {
  const lines = MAKEFILE.split("\n");
  const start = lines.findIndex((line) => line.trimEnd() === "up: repos");
  assert.notEqual(start, -1, "the Makefile declares no `up: repos` recipe, so the seed block cannot be read");
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("\t")) break;
    body.push(line);
  }
  assert.ok(body.length > 0, "the `up` recipe is empty");
  return body;
}

/** THE seed block: from the descriptor door (`pack-path.mjs --shell`) to the final `up: Stack` echo. */
function seedBlockLines() {
  const body = upRecipeLines();
  const start = body.findIndex(
    (line) => !line.trimStart().startsWith("@#") && !line.trimStart().startsWith("#") && line.includes("pack-path.mjs --shell"),
  );
  assert.notEqual(start, -1, "the `up` recipe has no `pack-path.mjs --shell` invocation, so the seed block cannot be located");
  const end = body.findIndex((line, index) => index > start && line.includes('echo "up: Stack'));
  assert.ok(end > start, "the seed block never reaches its `up: Stack …` success line");
  return body.slice(start, end + 1);
}

test("S4: the `up` seed block runs node on the HOST over the declared contract, never compose exec", () => {
  const region = seedBlockLines().join("\n");

  assert.doesNotMatch(region, /compose exec|exec -T/, `the seed block must not run compose exec: seeding is an HTTP call from the host, and requiring node inside any container is the defect (saw: ${region})`);
  assert.doesNotMatch(region, /--input-type=module/, `the seed block must not feed the program to a container over stdin (node --input-type=module) (saw: ${region})`);
  assert.doesNotMatch(region, /PAIR_FRONTEND_SERVICE/, "the seed block must not need the pair's frontend service: seeding talks HTTP to the backend from the host");
  assert.match(region, /node scripts\/seed-stack\.mjs/, `the seed block must run \`node scripts/seed-stack.mjs\` on the host (saw: ${region})`);
  assert.match(
    region,
    /STACK_API_DECLARATION="\$\$\(cat "\$\$\{PAIR_PATH_STACK_API\}"\)"/,
    `the seed block must hand the program the pair's declared contract bytes as STACK_API_DECLARATION (saw: ${region})`,
  );
  assert.match(
    region,
    /INGEST_API_BASE_URL="http:\/\/127\.0\.0\.1:\$\$\{RUN_BACKEND_PORT\}"/,
    `the seed block must point the program at the host-reachable loopback port derived for the run (INGEST_API_BASE_URL="http://127.0.0.1:\${RUN_BACKEND_PORT}") (saw: ${region})`,
  );
});

test("S4: the `up` seed block writes stack-id.txt ONLY after the exit-code and single-token guards", () => {
  const block = seedBlockLines();
  const region = block.join("\n");

  const writeAt = region.search(/printf '%s\\n' "\$\$\{STACK_ID\}" > \$\(RUN_ARTIFACTS_PATH\)\/stack-id\.txt/);
  assert.notEqual(writeAt, -1, `the seed block must write the captured id with \`printf '%s\\n' "$STACK_ID" > $(RUN_ARTIFACTS_PATH)/stack-id.txt\` (saw: ${region})`);
  assert.equal(
    (MAKEFILE.match(/> \$\(RUN_ARTIFACTS_PATH\)\/stack-id\.txt/g) ?? []).length,
    1,
    "the Makefile must write stack-id.txt in exactly ONE place — the success-only printf",
  );

  const exitGuardAt = region.search(/seed_code=\$\$\?/);
  assert.notEqual(exitGuardAt, -1, `the seed block must capture the script's exit code (\`seed_code=$?\`) instead of trusting stdout alone (saw: ${region})`);
  assert.ok(exitGuardAt < writeAt, "the exit-code guard must run BEFORE stack-id.txt is written");
  assert.match(region, /if \[ "\$\$\{seed_code\}" -ne 0 \]/, `a non-zero seed exit must be its own branch (saw: ${region})`);

  const tokenGuardAt = region.search(/case "\$\$\{STACK_ID\}" in/);
  assert.notEqual(tokenGuardAt, -1, `the seed block must reject an empty or whitespace-bearing captured id with a \`case\` guard (saw: ${region})`);
  assert.ok(exitGuardAt < tokenGuardAt, "the single-token guard must come after the exit-code guard");
  assert.ok(tokenGuardAt < writeAt, "the single-token guard must come BEFORE stack-id.txt is written");
  assert.match(region, /\[\[:space:\]\]/, "the token guard must reject ANY whitespace or newline in the captured value");
  assert.match(region, /got: '\$\$\{STACK_ID\}'/, "the token guard's refusal must name the captured value it rejected");
});

/** A stub `node` that answers the two host programs the seed block calls, and records the seed call. */
function writeNodeStub(binDir) {
  const stub = path.join(binDir, "node");
  writeFileSync(
    stub,
    [
      "#!/usr/bin/env bash",
      'case "$1" in',
      "  *pack-path.mjs)",
      "    printf \"PAIR_PATH_STACK_API='%s'\\n\" \"${STUB_STACK_API_PATH}\"",
      "    exit 0;",
      "    ;;",
      "  *seed-stack.mjs)",
      '    printf \'%s\\n\' "$*" >> "${STUB_NODE_LOG}"',
      '    printf \'INGEST_API_BASE_URL=%s\\n\' "${INGEST_API_BASE_URL:-}" >> "${STUB_NODE_LOG}"',
      '    printf \'SEEDER_OUTPUT_FILE=%s\\n\' "${SEEDER_OUTPUT_FILE:-}" >> "${STUB_NODE_LOG}"',
      '    printf \'STACK_API_DECLARATION=%s\\n\' "${STACK_API_DECLARATION:-}" >> "${STUB_NODE_LOG}"',
      '    if [ -n "${STUB_SEED_STDERR:-}" ]; then printf \'%s\' "${STUB_SEED_STDERR}" >&2; fi',
      '    if [ -n "${STUB_SEED_STDOUT:-}" ]; then printf \'%s\\n\' "${STUB_SEED_STDOUT}"; fi',
      '    exit "${STUB_SEED_EXIT:-0}";',
      "    ;;",
      "esac",
      "exit 64",
      "",
    ].join("\n"),
    "utf8",
  );
  chmodSync(stub, 0o755);
  return stub;
}

/**
 * RUN the real seed block with bash: `$$` is unescaped the way make does it, `$(CURDIR)` is this
 * repository, `$(RUN_ARTIFACTS_PATH)` is a scratch directory, and a stub `node` stands in for the
 * host interpreter so the block's own logic is what is observed.
 */
function runSeedBlock({ stdout = "", stderr = "", exitCode = 0, backendPort = "4173", initialId = null }) {
  const directory = mkdtempSync(path.join(SCRATCH, "case-"));
  const artifacts = path.join(directory, "artifacts");
  const workdir = path.join(directory, "workdir");
  const binDir = path.join(directory, "bin");
  const log = path.join(directory, "node.log");
  const declarationFile = path.join(directory, "stack-api.json");
  writeFileSync(declarationFile, `${DECLARATION}\n`, "utf8");
  // The stub bin dir, workdir and artifacts dir have to exist before bash runs.
  mkdirSync(artifacts, { recursive: true });
  mkdirSync(workdir, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  writeNodeStub(binDir);
  if (initialId !== null) writeFileSync(path.join(artifacts, "stack-id.txt"), initialId, "utf8");

  const region = seedBlockLines()
    .join("\n")
    .replace(/^\t*@/, "")
    .replaceAll("$$", "$")
    .replaceAll("$(CURDIR)", REPO_ROOT)
    .replaceAll("$(RUN_ARTIFACTS_PATH)", quoted(artifacts))
    .replaceAll("$(RUN_WORKDIR)", quoted(workdir))
    .replace(/\\\s*$/, "");

  const result = spawnSync("bash", ["-c", region], {
    cwd: directory,
    encoding: "utf8",
    env: {
      PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      RUN_BACKEND_PORT: backendPort,
      RUN_WORKDIR: workdir,
      STUB_STACK_API_PATH: declarationFile,
      STUB_NODE_LOG: log,
      STUB_SEED_STDOUT: stdout,
      STUB_SEED_STDERR: stderr,
      STUB_SEED_EXIT: String(exitCode),
    },
  });

  const idFile = path.join(artifacts, "stack-id.txt");
  return {
    ...result,
    idFile,
    workdir,
    idFileExists: existsSync(idFile),
    idFileContents: existsSync(idFile) ? readFileSync(idFile, "utf8") : null,
    nodeLog: existsSync(log) ? readFileSync(log, "utf8") : "",
  };
}

test("S4 PROBE: a successful seed writes the id on stdout to stack-id.txt and invokes host node with the loopback base URL", () => {
  const result = runSeedBlock({ stdout: "11111111-1111-1111-1111-111111111111" });

  assert.equal(result.status, 0, `a successful seed block must exit 0, got ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  assert.equal(result.idFileExists, true, "a successful seed must write stack-id.txt");
  assert.equal(result.idFileContents, "11111111-1111-1111-1111-111111111111\n", `stack-id.txt must hold exactly the captured id and a newline (got: ${JSON.stringify(result.idFileContents)})`);
  assert.match(result.nodeLog, /scripts\/seed-stack\.mjs/, `the seed must be invoked as \`node scripts/seed-stack.mjs\` on the host (log: ${JSON.stringify(result.nodeLog)})`);
  assert.match(result.nodeLog, /INGEST_API_BASE_URL=http:\/\/127\.0\.0\.1:4173/, `the seed must target the host-reachable loopback port derived for the run (log: ${JSON.stringify(result.nodeLog)})`);
  assert.match(result.nodeLog, /"version":1/, `the seed must receive the pair's declared contract bytes in STACK_API_DECLARATION (log: ${JSON.stringify(result.nodeLog)})`);
  assert.match(
    result.nodeLog,
    new RegExp(`SEEDER_OUTPUT_FILE=${result.workdir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/one-shot\\.log`),
    `the seed must receive SEEDER_OUTPUT_FILE pointing at the run's captured one-shot log (log: ${JSON.stringify(result.nodeLog)})`,
  );
  assert.ok(!result.nodeLog.includes("SEEDER_OUTPUT_FILE=/one-shot.log"), `SEEDER_OUTPUT_FILE must expand inside the run's workdir, never to /one-shot.log (log: ${JSON.stringify(result.nodeLog)})`);
  assert.match(result.stdout, /up: Stack 11111111-1111-1111-1111-111111111111/, `the block must still report the seeded Stack (stdout: ${JSON.stringify(result.stdout)})`);
});

test("S4 PROBE: a non-zero seed exit leaves stack-id.txt absent, exits non-zero, and passes the script's stderr through", () => {
  const scriptStderr = "seed-stack: create answered HTTP 500 {\"error\":\"boom-500\"}\n";
  const result = runSeedBlock({ exitCode: 1, stderr: scriptStderr, stdout: "" });

  assert.notEqual(result.status, 0, `a non-zero seed must fail the block, got status ${result.status}\nstdout:\n${result.stdout}`);
  assert.equal(result.idFileExists, false, `a failed seed must NOT write stack-id.txt (contents: ${JSON.stringify(result.idFileContents)})`);
  assert.ok(result.stderr.includes(scriptStderr), `the script's own stderr must reach the operator visibly (got: ${JSON.stringify(result.stderr)})`);
  assert.match(result.stderr, /up: seeding the Stack failed/, `the block must print one \`up:\` sentence naming the failure (got: ${JSON.stringify(result.stderr)})`);
  assert.doesNotMatch(result.stdout, /up: Stack/, `a failed seed must not report a Stack (stdout: ${JSON.stringify(result.stdout)})`);
});

test("S4 PROBE: an empty stdout leaves stack-id.txt absent and names the captured value", () => {
  const result = runSeedBlock({ exitCode: 0, stdout: "" });

  assert.notEqual(result.status, 0, `an empty id must fail the block, got status ${result.status}`);
  assert.equal(result.idFileExists, false, `an empty id must NOT write stack-id.txt (contents: ${JSON.stringify(result.idFileContents)})`);
  assert.match(result.stderr, /got: ''/, `the refusal must name the captured value (got: ${JSON.stringify(result.stderr)})`);
});

test("S4 PROBE: a whitespace-bearing stdout leaves stack-id.txt absent and names the captured value", () => {
  const result = runSeedBlock({ exitCode: 0, stdout: "two tokens here" });

  assert.notEqual(result.status, 0, `a whitespace-bearing id must fail the block, got status ${result.status}`);
  assert.equal(result.idFileExists, false, `a whitespace-bearing id must NOT write stack-id.txt (contents: ${JSON.stringify(result.idFileContents)})`);
  assert.match(result.stderr, /got: 'two tokens here'/, `the refusal must name the captured value (got: ${JSON.stringify(result.stderr)})`);
});

test("S4 PROBE: a whitespace-bearing or refused seeder id leaves a pre-existing stack-id.txt untouched", () => {
  const whitespace = runSeedBlock({ exitCode: 0, stdout: "bad id", initialId: "old-id\n" });
  assert.notEqual(whitespace.status, 0, `a whitespace-bearing id must fail the block, got status ${whitespace.status}`);
  assert.equal(whitespace.idFileContents, "old-id\n", `a refused id must leave stack-id.txt untouched (contents: ${JSON.stringify(whitespace.idFileContents)})`);

  const refused = runSeedBlock({ exitCode: 1, stdout: "", stderr: "seed-stack: SEEDER_OUTPUT_FILE line 1 holds an id with whitespace\n", initialId: "old-id\n" });
  assert.notEqual(refused.status, 0, `a refused seeder id must fail the block, got status ${refused.status}`);
  assert.equal(refused.idFileContents, "old-id\n", `a failed seed must leave stack-id.txt untouched (contents: ${JSON.stringify(refused.idFileContents)})`);
  assert.ok(refused.stderr.includes("holds an id with whitespace"), `the seeder refusal must reach the operator (got: ${JSON.stringify(refused.stderr)})`);
});
