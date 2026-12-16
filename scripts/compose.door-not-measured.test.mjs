/**
 * @file scripts/compose.door-not-measured.test.mjs
 * @description S2: THE COMPOSE DOOR REFUSES A PAIR WHOSE PORT MAPPING IS UNUSABLE — NOT MEASURED,
 * EMPTY stdout, ONE exact sentence, and nothing written.
 *
 * ## What this file is
 *
 *   node --test scripts/compose.door-not-measured.test.mjs
 *
 * `scripts/compose.sh` derives the three base URLs from the pair's own rendered port-mapping targets:
 * the backend service's mapping and the frontend web service's mapping. A service whose mapping is
 * unusable (none, a non-numeric target, or several mappings with no single one published on the run's
 * host port) is NOT MEASURED with its own sentence naming the service — never a silent default and
 * never a FAIL. The door aborts with that sentence BEFORE it starts anything or creates the run's host
 * work directory, so a refused door writes nothing and prints nothing on stdout.
 *
 * ## The fixture, and why the REAL door is used
 *
 * Every case builds a THROWAWAY SYNTHETIC PAIR under `mkdtempSync(os.tmpdir())` — a real `pack.yaml`
 * with the seven roles, a real manifest, a real git index — and drives the REAL `scripts/compose.sh`
 * with `TESTENV_COMPOSE_RENDER_ONLY=1` and the real `docker compose config --format json` render
 * (`docker compose config` is a client-side render: it starts no container and contacts no daemon).
 * Nothing here stubs the render: the sentence under test is produced by the door's own discovery
 * render of the fixture's own compose file.
 *
 * Each case asserts BOTH HALVES: the unusable shapes are refused with the exact sentence, and the SAME
 * fixture with a mapping published on this run's host port renders and interpolates the derived URLs.
 *
 * Hermetic: every scratch pair is removed in teardown, the components are local git repositories, no
 * network, no daemon, no container, and this checkout's `workdir/` is only LISTED, never written.
 */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** This checkout. Derived from the file's own location, never from the caller's cwd. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMPOSE = path.join(ROOT, "scripts", "compose.sh");
const WORKDIR = path.join(ROOT, "workdir");

/** The run id every case runs under: the default lane's derived host ports are 4173 and 8088. */
const RUN_ID = "default";

/** The service names of the synthetic pair — none of them the reference pair's. */
const BACKEND_SERVICE = "alpha-api";
const WEB_SERVICE = "alpha-extra";

/** The descriptor: the three classes and the seven roles `scripts/pack.mjs` requires. */
const PACK_YAML = `version: 1
root: .
classes:
  - class: stack
    doctrine: "the files compose renders"
    shape: "One compose file, one include, two env files and one stub directory."
    paths:
      - path: docker-compose.test.yml
        role: compose-file
      - path: compose/
        role: compose-dir
      - path: .env.test.backend
        role: env-backend
      - path: .env.test.frontend
        role: env-frontend
      - path: stubs/
        role: stubs-dir
  - class: boundary
    doctrine: "the API a case calls"
    shape: "One document."
    paths:
      - path: contracts/stack-api.json
        role: stack-api
  - class: closing
    doctrine: "what is built"
    shape: "One manifest."
    paths:
      - path: repositories/manifest.yaml
        role: manifest
`;

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function commitAll(directory, message) {
  git(["init", "-q"], directory);
  git(["-c", "user.email=case@example.com", "-c", "user.name=case", "add", "-A"], directory);
  git(["-c", "user.email=case@example.com", "-c", "user.name=case", "commit", "-q", "-m", message], directory);
  return git(["rev-parse", "HEAD"], directory);
}

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/**
 * The synthetic pair: the backend service declares ONE mapping (`4173:4173`, this run's derived host
 * port), and the frontend web service declares whatever `webPorts` says — an EMPTY list means the
 * compose file declares no `ports:` for it at all, which is the shape the door must refuse.
 */
function buildPair(t, { webPorts }) {
  const base = mkdtempSync(path.join(os.tmpdir(), "compose-door-not-measured-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));

  const backend = path.join(base, "components", "backend");
  const frontend = path.join(base, "components", "frontend");
  for (const component of [backend, frontend]) {
    mkdirSync(component, { recursive: true });
    writeFileSync(path.join(component, "README.md"), "a component of the synthetic pair\n");
  }
  const backendSha = commitAll(backend, "the backend");
  const frontendSha = commitAll(frontend, "the frontend");

  const pairRoot = path.join(base, "pair");
  mkdirSync(pairRoot, { recursive: true });
  write(pairRoot, "pack.yaml", PACK_YAML);
  write(pairRoot, "compose/backend.include.yml", "services: {}\n");
  write(pairRoot, ".env.test.backend", "DATABASE_URL=postgres://alpha\n");
  write(pairRoot, ".env.test.frontend", "DATABASE_URL=postgres://alpha_fe\n");
  write(pairRoot, "stubs/provider/cassette.json", "{}\n");
  write(pairRoot, "contracts/stack-api.json", "{}\n");
  write(
    pairRoot,
    "repositories/manifest.yaml",
    `version: 1
lane: [alpha-db, ${BACKEND_SERVICE}, ${WEB_SERVICE}]
collector: [alpha-db, ${BACKEND_SERVICE}, alpha-migrate, ${WEB_SERVICE}]
components:
  backend:
    path: ${backend}
    ref: ${backendSha}
    service: ${BACKEND_SERVICE}
    database_service: alpha-db
    migrate_service: alpha-migrate
    builds: [${BACKEND_SERVICE}, alpha-migrate]
    database: alpha
    suite_database: alpha_suite
    data_volume: alpha-data
    volume_key: RUN_VOLUME_ALPHA
    port_env: ALPHA_PORT
    port_from: RUN_BACKEND_PORT
    database_url_keys: [DATABASE_URL]
    suite_database_url_keys: [ALPHA_TEST_DATABASE_URL]
  frontend:
    path: ${frontend}
    ref: ${frontendSha}
    service: ${WEB_SERVICE}
    web_service: ${WEB_SERVICE}
    database_service: alpha-fe-db
    database: alpha_fe
    data_volume: alpha-fe-data
    volume_key: RUN_VOLUME_ALPHAFE
    port_env: ALPHA_WEB_PORT
    port_from: RUN_WEB_PORT
    database_url_keys: [DATABASE_URL]
`,
  );

  // The compose file the REAL door renders: the web service declares `ports:` ONLY when the case gives
  // it mappings, and both services interpolate the base URLs the door derives, with NO fallback.
  const webPortsBlock =
    webPorts.length === 0 ? "" : `\n    ports:\n${webPorts.map((mapping) => `      - "${mapping}"`).join("\n")}`;
  write(
    pairRoot,
    "docker-compose.test.yml",
    `services:
  alpha-db:
    image: postgres:16-alpine
  ${BACKEND_SERVICE}:
    image: alpha/api:fixture
    ports:
      - "4173:4173"
    environment:
      INGEST_API_BASE_URL: \${RUN_INGEST_BASE_URL:?RUN_INGEST_BASE_URL is derived - run compose through scripts/compose.sh}
  ${WEB_SERVICE}:
    image: alpha/extra:fixture${webPortsBlock}
    environment:
      PUBLIC_BASE_URL: \${RUN_PUBLIC_BASE_URL:?RUN_PUBLIC_BASE_URL is derived - run compose through scripts/compose.sh}
`,
  );
  commitAll(pairRoot, "the synthetic pair");
  return { pairRoot };
}

/** One real render request through the ONE compose door, with the render-only mode ALWAYS on. */
function door(pairRoot) {
  return spawnSync(COMPOSE, ["config", "--format", "json"], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      TESTENV_PACK: pairRoot,
      RUN_ID,
      TESTENV_COMPOSE_RENDER_ONLY: "1",
    },
  });
}

/** What this checkout's `workdir/` holds right now — the surface "the door wrote nothing" is measured on. */
function workdirEntries() {
  return existsSync(WORKDIR) ? readdirSync(WORKDIR).sort() : [];
}

// ---------------------------------------------------------------------------------------
// 1. NO mapping for the frontend web service → NOT MEASURED, one exact sentence, nothing written
// ---------------------------------------------------------------------------------------

test("S2: a frontend web service that declares no port mapping is refused as NOT MEASURED with one exact sentence and empty stdout", (t) => {
  const fixture = buildPair(t, { webPorts: [] });
  const before = workdirEntries();

  const refused = door(fixture.pairRoot);

  assert.equal(refused.status, 1, `the door must refuse as exit 1, got ${refused.status}\n${refused.stdout}\n${refused.stderr}`);
  assert.equal(refused.stdout, "", `a refused door prints NOTHING on stdout, got ${JSON.stringify(refused.stdout)}`);
  const lines = refused.stderr.trimEnd().split("\n");
  assert.deepEqual(
    lines,
    [`compose: NOT MEASURED: the container port of service '${WEB_SERVICE}' cannot be derived: the rendered model declares no port mapping for it`],
    `the door must abort with the derivation's OWN sentence, exactly:\n${refused.stderr}`,
  );
  assert.deepEqual(workdirEntries(), before, `a refused door writes NOTHING into this checkout's workdir (before ${JSON.stringify(before)})`);
});

// ---------------------------------------------------------------------------------------
// 2. Two mappings and none on the run's host port → the ambiguity sentence
// ---------------------------------------------------------------------------------------

test("S2: two mappings published on non-run ports are refused as NOT MEASURED with the ambiguity sentence", (t) => {
  const fixture = buildPair(t, { webPorts: ["1111:80", "2222:8080"] });
  const before = workdirEntries();

  const refused = door(fixture.pairRoot);

  assert.equal(refused.status, 1, `the door must refuse as exit 1, got ${refused.status}\n${refused.stdout}\n${refused.stderr}`);
  assert.equal(refused.stdout, "", `a refused door prints NOTHING on stdout, got ${JSON.stringify(refused.stdout)}`);
  const lines = refused.stderr.trimEnd().split("\n");
  assert.deepEqual(
    lines,
    [
      `compose: NOT MEASURED: the container port of service '${WEB_SERVICE}' cannot be derived: it declares 2 port mappings and none is published on host port 8088, so the target is ambiguous`,
    ],
    `the door must abort with the derivation's ambiguity sentence, exactly:\n${refused.stderr}`,
  );
  assert.deepEqual(workdirEntries(), before, `a refused door writes NOTHING into this checkout's workdir (before ${JSON.stringify(before)})`);
});

// ---------------------------------------------------------------------------------------
// 3. THE OTHER HALF: the SAME pair with a mapping published on this run's host port renders,
//    and the door interpolates the DERIVED URLs — the placeholder never reaches the model
// ---------------------------------------------------------------------------------------

test("S2: the same pair with a mapping published on this run's host port renders and interpolates the derived URLs", (t) => {
  const fixture = buildPair(t, { webPorts: ["8088:80"] });
  const before = workdirEntries();

  const rendered = door(fixture.pairRoot);

  assert.equal(rendered.status, 0, `a usable mapping must render: exit ${rendered.status}\n${rendered.stderr}`);
  const model = JSON.parse(rendered.stdout);
  assert.deepEqual(
    model.services[BACKEND_SERVICE].ports,
    [{ mode: "ingress", target: 4173, published: "4173", protocol: "tcp" }],
    "the backend mapping is the backend service's own rendered mapping",
  );
  assert.deepEqual(
    model.services[WEB_SERVICE].ports,
    [{ mode: "ingress", target: 80, published: "8088", protocol: "tcp" }],
    "the frontend mapping is the web service's own rendered mapping",
  );
  assert.equal(
    model.services[WEB_SERVICE].environment.PUBLIC_BASE_URL,
    `http://${WEB_SERVICE}:80`,
    "the web service's PUBLIC_BASE_URL carries the port the mapping's TARGET declares",
  );
  assert.equal(
    model.services[BACKEND_SERVICE].environment.INGEST_API_BASE_URL,
    "http://10.213.240.10:4173",
    "the ingest URL carries the run's derived address and the backend mapping's target",
  );
  assert.equal(rendered.stdout.includes("pending.invalid"), false, "the discovery placeholder never reaches the model a caller gets");
  assert.equal(rendered.stderr.trim(), "", `a successful render says nothing on stderr: ${rendered.stderr}`);
  assert.deepEqual(workdirEntries(), before, "the render-only door writes NOTHING into this checkout's workdir");
});
