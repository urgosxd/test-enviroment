/**
 * @file scripts/compose.door-distinct-webservice.test.mjs
 * @description S2 PIN at the REAL door: the derived public/E2E host is `frontend.webService` and its
 * mapping target, never the frontend API service or its `PORT` literal.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMPOSE = path.join(ROOT, "scripts", "compose.sh");
const API_SERVICE = "alpha-webapp";
const WEB_SERVICE = "alpha-web";
const BACKEND_SERVICE = "alpha-api";
const RUN_ID = "default";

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

function git(args, cwd) { return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); }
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

function buildPair(t, { webPorts }) {
  const base = mkdtempSync(path.join(os.tmpdir(), "compose-distinct-webservice-"));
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
  write(pairRoot, ".env.test.backend", "ALPHA_BACKEND=ok\n");
  write(pairRoot, ".env.test.frontend", "ALPHA_FRONTEND=ok\n");
  write(pairRoot, "stubs/provider/README.md", "stub\n");
  write(pairRoot, "contracts/stack-api.json", "{}\n");
  write(pairRoot, "repositories/manifest.yaml", `version: 1
lane: [alpha-db, ${BACKEND_SERVICE}, ${API_SERVICE}, ${WEB_SERVICE}]
collector: [alpha-db, ${BACKEND_SERVICE}, alpha-migrate, ${API_SERVICE}, ${WEB_SERVICE}]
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
    service: ${API_SERVICE}
    web_service: ${WEB_SERVICE}
    database_service: alpha-fe-db
    database: alpha_fe
    data_volume: alpha-fe-data
    volume_key: RUN_VOLUME_ALPHAFE
    port_env: ALPHA_WEB_PORT
    port_from: RUN_WEB_PORT
    database_url_keys: [DATABASE_URL]
`);
  const webPortsBlock = webPorts.length === 0 ? "" : `\n    ports:\n${webPorts.map((m) => `      - "${m}"`).join("\n")}`;
  write(pairRoot, "docker-compose.test.yml", `services:
  alpha-db:
    image: postgres:16-alpine
  ${BACKEND_SERVICE}:
    image: alpha/api:fixture
    ports:
      - "4173:4173"
  ${API_SERVICE}:
    image: alpha/webapp:fixture
    environment:
      PORT: "8080"
      INGEST_API_BASE_URL: \${RUN_INGEST_BASE_URL:?RUN_INGEST_BASE_URL is derived - run compose through scripts/compose.sh}
      PUBLIC_BASE_URL: \${RUN_PUBLIC_BASE_URL:?RUN_PUBLIC_BASE_URL is derived - run compose through scripts/compose.sh}
  ${WEB_SERVICE}:
    image: alpha/web:fixture${webPortsBlock}
    environment:
      PUBLIC_BASE_URL: \${RUN_PUBLIC_BASE_URL:?RUN_PUBLIC_BASE_URL is derived - run compose through scripts/compose.sh}
      E2E_BASE_URL: \${RUN_E2E_BASE_URL:?RUN_E2E_BASE_URL is derived - run compose through scripts/compose.sh}
`);
  commitAll(pairRoot, "the synthetic pair");
  return { pairRoot };
}

function door(pairRoot) {
  return spawnSync(COMPOSE, ["config", "--format", "json"], {
    cwd: ROOT, encoding: "utf8",
    env: { ...process.env, TESTENV_PACK: pairRoot, RUN_ID, TESTENV_COMPOSE_RENDER_ONLY: "1" },
  });
}

test("S2: the derived public/E2E URL names the WEB service and its mapping target, never the API service's PORT literal", (t) => {
  const fixture = buildPair(t, { webPorts: ["8088:80"] });
  const rendered = door(fixture.pairRoot);
  assert.equal(rendered.status, 0, `the pair must render: exit ${rendered.status}\n${rendered.stderr}`);
  const model = JSON.parse(rendered.stdout);
  assert.equal(model.services[WEB_SERVICE].environment.PUBLIC_BASE_URL, `http://${WEB_SERVICE}:80`);
  assert.equal(model.services[WEB_SERVICE].environment.E2E_BASE_URL, `http://${WEB_SERVICE}:80`);
  assert.equal(model.services[API_SERVICE].environment.PUBLIC_BASE_URL, `http://${WEB_SERVICE}:80`);
  assert.equal(model.services[API_SERVICE].environment.INGEST_API_BASE_URL, "http://10.213.240.10:4173");
  assert.equal(String(model.services[API_SERVICE].environment.PUBLIC_BASE_URL).includes("8080"), false);
  assert.equal(rendered.stdout.includes("pending.invalid"), false);
});

test("S2: an unusable mapping on the WEB service is NOT MEASURED naming that service, with empty stdout", (t) => {
  const fixture = buildPair(t, { webPorts: [] });
  const refused = door(fixture.pairRoot);
  assert.equal(refused.status, 1, `the door must refuse as exit 1, got ${refused.status}\n${refused.stdout}`);
  assert.equal(refused.stdout, "");
  assert.deepEqual(
    refused.stderr.trimEnd().split("\n"),
    [`compose: NOT MEASURED: the container port of service '${WEB_SERVICE}' cannot be derived: the rendered model declares no port mapping for it`],
  );
});
