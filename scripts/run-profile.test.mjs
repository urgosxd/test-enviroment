/**
 * @file scripts/run-profile.test.mjs
 * @description S1/S2: THE CONTAINER PORTS ARE DERIVED FROM THE PAIR'S OWN RENDER, not from module
 * constants — and ONE derivation feeds both the base URLs and the checks that judge them.
 *
 * ## What this file is
 *
 *   node --test scripts/run-profile.test.mjs
 *
 * The reported defect: `scripts/run-profile.mjs` declared `WEB_CONTAINER_PORT = 80` for the published
 * port check and `FRONTEND_CONTAINER_PORT = 8080` for `RUN_PUBLIC_BASE_URL`, so the core contradicted
 * itself about one port and no pair could feed it. The fix retires every container-port constant:
 * `deriveContainerPorts` reads the target of each service's port mapping out of the rendered model and
 * `derivedBaseUrls` builds the three base URLs from THAT answer, so the contradiction cannot exist.
 *
 * Every case here asserts BOTH HALVES of a rule: the derivation that must work, and the shape that
 * must be refused or must fail — never just one of them.
 *
 * ## Hermetic
 *
 * No daemon, no container, no network, no git history, and no scratch directory: the pair view is a
 * hand-built one in the shape `scripts/pair.mjs` emits (`pairView()`), and the rendered model is a
 * fixture this file builds, so a value that came from here cannot be mistaken for one read off a
 * product. The digits in the fixtures are FIXTURE digits — the module under test may spell none.
 */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import * as runProfile from "./run-profile.mjs";

/** This checkout. Derived from the file's own location, never from the caller's cwd. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULE = path.join(ROOT, "scripts", "run-profile.mjs");
const LANE = path.join(ROOT, "scenarios", "lib", "lane.mjs");

/** The modules' bytes: the SOURCE-level assertions read these, never a paraphrase of them. */
const SOURCE = readFileSync(MODULE, "utf8");
const LANE_SOURCE = readFileSync(LANE, "utf8");

/** Fixture digits: the target a fixture's mapping declares. */
const FIXTURE_BACKEND_TARGET = 4173;
const FIXTURE_WEB_TARGET = 80;
const FIXTURE_OTHER_TARGET = 8080;

/** The reference pair's service and product names: NONE of them may appear in the core's derivation. */
const REFERENCE_LITERALS = /db-llmwiki|provider-stub|migrate-llmwiki|postgres-agentdoc|llmwiki|agentdoc/;

/**
 * A pair view shaped like `pairView()`'s output, with names that are NOT the reference pair's: a
 * value that came from here cannot be mistaken for one read off a product.
 */
const PAIR = (() => {
  const backend = {
    name: "backend",
    service: "portal-api",
    databaseService: "postgres-portal",
    migrateService: "portal-migrate",
    database: "portal",
    suiteDatabase: "portal_suite",
    volumeKey: "RUN_VOLUME_PORTAL",
    dataVolume: "portal_data",
    databaseUrlKeys: ["DATABASE_URL"],
    suiteDatabaseUrlKeys: ["PORTAL_TEST_DATABASE_URL"],
  };
  const frontend = {
    name: "frontend",
    service: "portal-server",
    webService: "portal-web",
    databaseService: "postgres-portal-web",
    database: "portalweb",
    volumeKey: "RUN_VOLUME_PORTALWEB",
    dataVolume: "portalweb_data",
    databaseUrlKeys: ["DATABASE_URL"],
  };
  return { components: [backend, frontend], byName: { backend, frontend } };
})();

/**
 * The same shape carrying the REFERENCE pair's frontend service names (`server` / `web`), so the
 * derived host the running reference pair interpolates is pinned without reading the pair off this host.
 */
const REFERENCE_SHAPED_PAIR = (() => {
  const frontend = { ...PAIR.byName.frontend, service: "server", webService: "web" };
  return { ...PAIR, components: [PAIR.byName.backend, frontend], byName: { backend: PAIR.byName.backend, frontend } };
})();

/**
 * A rendered compose model for one profile, with the port mappings a case states: `undefined` for a
 * target means the service declares NO mapping at all.
 */
function modelFor(
  p,
  view,
  { backendTarget = FIXTURE_BACKEND_TARGET, webTarget = FIXTURE_WEB_TARGET, backendPublished = String(p.RUN_BACKEND_PORT), webPublished = String(p.RUN_WEB_PORT), webPorts = undefined } = {},
) {
  const backend = view.byName.backend;
  const frontend = view.byName.frontend;
  const dsn = (service, database) => `postgres://fixture:fixture@${service}:5432/${database}`;
  const services = {
    [backend.service]: {
      networks: { testnet: { ipv4_address: p.RUN_BACKEND_ADDRESS } },
      environment: {
        DATABASE_URL: dsn(backend.databaseService, p.RUN_BACKEND_DB),
        PORTAL_TEST_DATABASE_URL: dsn(backend.databaseService, p.RUN_SUITE_DB),
      },
      volumes: [{ target: "/work", source: `/tmp/fixture/${p.RUN_WORKDIR}` }],
    },
    [backend.databaseService]: {
      environment: { POSTGRES_DB: p.RUN_BACKEND_DB },
      labels: { "testenv.run.id": p.RUN_ID },
    },
    [backend.migrateService]: {
      environment: { DATABASE_URL: dsn(backend.databaseService, p.RUN_BACKEND_DB) },
    },
    [frontend.service]: {
      environment: {
        DATABASE_URL: dsn(frontend.databaseService, p.RUN_FRONTEND_DB),
      },
    },
    [frontend.databaseService]: { environment: { POSTGRES_DB: p.RUN_FRONTEND_DB } },
    [frontend.webService]: {},
  };
  if (backendTarget !== null) {
    services[backend.service].ports = [{ target: backendTarget, published: backendPublished, protocol: "tcp" }];
  }
  if (webPorts !== undefined) {
    services[frontend.webService].ports = webPorts;
  } else if (webTarget !== null) {
    services[frontend.webService].ports = [{ target: webTarget, published: webPublished, protocol: "tcp" }];
  }
  return { name: p.RUN_PROJECT, networks: { testnet: { ipam: { config: [{ subnet: p.RUN_SUBNET }] } } }, services };
}

/**
 * The model as a compose RENDER would hand it over: the frontend service's environment interpolates
 * the URLs the derivation produced from the SAME model. A URL that cannot be derived is not written.
 */
function withDerivedUrls(model, p, view) {
  const rendered = structuredClone(model);
  const frontendService = view.byName.frontend.service;
  const ports = runProfile.deriveContainerPorts(rendered, p, view);
  if (ports.backendTarget !== undefined) {
    rendered.services[frontendService].environment.INGEST_API_BASE_URL = `http://${p.RUN_BACKEND_ADDRESS}:${ports.backendTarget}`;
  }
  if (ports.frontendTarget !== undefined) {
    rendered.services[frontendService].environment.PUBLIC_BASE_URL = `http://${view.byName.frontend.webService}:${ports.frontendTarget}`;
  }
  return rendered;
}

// ---------------------------------------------------------------------------------------
// 1. ONE derivation feeds the URLs AND the checks — a service's own mapping target
// ---------------------------------------------------------------------------------------

test("1. one derivation feeds the base URLs and the checks: the port a service's mapping declares is the port its URLs name and the port its checks compare", () => {
  for (const target of [FIXTURE_WEB_TARGET, FIXTURE_OTHER_TARGET]) {
    for (const runId of ["default", "alpha"]) {
      const p = runProfile.profile(runId, PAIR);
      const model = withDerivedUrls(modelFor(p, PAIR, { webTarget: target }), p, PAIR);

      const ports = runProfile.deriveContainerPorts(model, p, PAIR);
      assert.deepEqual(ports.notMeasured, [], `the fixture's mapping is usable: ${JSON.stringify(ports.notMeasured)}`);
      assert.equal(ports.backendTarget, FIXTURE_BACKEND_TARGET, `RUN_ID=${runId}: the backend target comes from the mapping`);
      assert.equal(ports.frontendTarget, target, `RUN_ID=${runId}: the frontend target comes from the mapping, not a constant`);

      const urls = runProfile.derivedBaseUrls(model, p, PAIR);
      assert.deepEqual(urls.notMeasured, [], `RUN_ID=${runId}: both mappings are usable`);
      assert.equal(urls.RUN_INGEST_BASE_URL, `http://${p.RUN_BACKEND_ADDRESS}:${FIXTURE_BACKEND_TARGET}`);
      assert.equal(urls.RUN_PUBLIC_BASE_URL, `http://${PAIR.byName.frontend.webService}:${target}`);
      assert.equal(urls.RUN_E2E_BASE_URL, `http://${PAIR.byName.frontend.webService}:${target}`);

      const verdict = runProfile.verifyModel(model, p, PAIR);
      assert.deepEqual(verdict.problems, [], `RUN_ID=${runId} target ${target}: the model that interpolated these URLs IS the derivation: ${JSON.stringify(verdict.problems)}`);
      assert.deepEqual(verdict.notMeasured, [], `RUN_ID=${runId} target ${target}: nothing was left unmeasured`);
    }
  }

  // THE CONTRADICTION THIS CLOSES, as its own assertion: a mapping that says 80 with a PUBLIC_BASE_URL
  // that says 8080 is a FAIL naming the field — the core can no longer both enforce 80 and declare 8080.
  const p = runProfile.profile("default", PAIR);
  const contradictory = withDerivedUrls(modelFor(p, PAIR, { webTarget: FIXTURE_WEB_TARGET }), p, PAIR);
  contradictory.services[PAIR.byName.frontend.service].environment.PUBLIC_BASE_URL = `http://${PAIR.byName.frontend.webService}:${FIXTURE_OTHER_TARGET}`;
  const verdict = runProfile.verifyModel(contradictory, p, PAIR);
  assert.deepEqual(verdict.notMeasured, []);
  assert.ok(
    verdict.problems.some((line) => line.includes(`${PAIR.byName.frontend.service}.PUBLIC_BASE_URL`)),
    `a PUBLIC_BASE_URL that disagrees with the derived target is a FAIL naming the field: ${JSON.stringify(verdict.problems)}`,
  );
  assert.ok(
    verdict.problems.some((line) => line.includes(`:${FIXTURE_OTHER_TARGET}`) && line.includes(`:${FIXTURE_WEB_TARGET}`)),
    `and the failure quotes both the value found and the one derived: ${JSON.stringify(verdict.problems)}`,
  );

  // The reference pair's shape: the mapping on the declared web service derives http://web:<target>.
  const referenceView = REFERENCE_SHAPED_PAIR;
  const referenceProfile = runProfile.profile("default", referenceView);
  const referenceModel = withDerivedUrls(modelFor(referenceProfile, referenceView, { webTarget: FIXTURE_WEB_TARGET }), referenceProfile, referenceView);
  const referenceUrls = runProfile.derivedBaseUrls(referenceModel, referenceProfile, referenceView);
  assert.equal(referenceUrls.RUN_PUBLIC_BASE_URL, `http://web:${FIXTURE_WEB_TARGET}`);
  assert.equal(referenceUrls.RUN_E2E_BASE_URL, `http://web:${FIXTURE_WEB_TARGET}`);
  assert.deepEqual(runProfile.verifyModel(referenceModel, referenceProfile, referenceView), { problems: [], notMeasured: [] });
});

// ---------------------------------------------------------------------------------------
// 2. An unusable mapping is NOT MEASURED with its own sentence — never a default, never FAIL
// ---------------------------------------------------------------------------------------

test("2. an unusable mapping is NOT MEASURED with its own sentence naming the service — never a default and never a FAIL", () => {
  const p = runProfile.profile("default", PAIR);
  const frontendService = PAIR.byName.frontend.service;
  const webService = PAIR.byName.frontend.webService;

  const variants = [
    {
      label: "a service that declares no port mapping at all",
      model: modelFor(p, PAIR, { webTarget: null }),
      reason: /no port mapping/,
    },
    {
      label: "a mapping whose target is not numeric",
      model: modelFor(p, PAIR, { webPorts: [{ target: "http", published: String(p.RUN_WEB_PORT) }] }),
      reason: /no numeric target/,
    },
    {
      label: "several mappings and none is published on the run's host port",
      model: modelFor(p, PAIR, {
        webPorts: [
          { target: FIXTURE_WEB_TARGET, published: "1111" },
          { target: FIXTURE_OTHER_TARGET, published: "2222" },
        ],
      }),
      reason: /ambiguous/,
    },
  ];

  for (const { label, model, reason } of variants) {
    const withBackendUrl = structuredClone(model);
    withBackendUrl.services[frontendService].environment.INGEST_API_BASE_URL = `http://${p.RUN_BACKEND_ADDRESS}:${FIXTURE_BACKEND_TARGET}`;

    const urls = runProfile.derivedBaseUrls(withBackendUrl, p, PAIR);
    assert.equal(urls.notMeasured.length, 1, `${label}: exactly one underivable service is named: ${JSON.stringify(urls.notMeasured)}`);
    const sentence = urls.notMeasured[0];
    assert.ok(sentence.includes(`'${webService}'`), `${label}: the sentence names the service '${webService}': ${sentence}`);
    assert.match(sentence, reason, `${label}: the sentence says why: ${sentence}`);
    assert.equal("RUN_PUBLIC_BASE_URL" in urls, false, `${label}: no URL is invented for an underivable mapping`);
    assert.equal("RUN_E2E_BASE_URL" in urls, false, `${label}: no URL is invented for an underivable mapping`);

    const verdict = runProfile.verifyModel(withBackendUrl, p, PAIR);
    assert.deepEqual(verdict.problems, [], `${label}: NOTHING in the port-dependent checks is a FAIL: ${JSON.stringify(verdict.problems)}`);
    assert.ok(verdict.notMeasured.includes(sentence), `${label}: the unmeasured list carries the derivation's own sentence: ${JSON.stringify(verdict.notMeasured)}`);
  }

  // The OTHER service: an underivable backend mapping lands its own sentence in notMeasured and leaves
  // the frontend checks running — the two services are measured apart, never as one blob.
  const noBackend = modelFor(p, PAIR, { backendTarget: null, webTarget: FIXTURE_WEB_TARGET });
  noBackend.services[frontendService].environment.PUBLIC_BASE_URL = `http://${webService}:${FIXTURE_WEB_TARGET}`;
  const noBackendPorts = runProfile.deriveContainerPorts(noBackend, p, PAIR);
  assert.equal(noBackendPorts.backendTarget, undefined);
  assert.equal(noBackendPorts.frontendTarget, FIXTURE_WEB_TARGET);
  assert.ok(noBackendPorts.backendSentence.includes(`'${PAIR.byName.backend.service}'`), `the backend sentence names the backend service: ${noBackendPorts.backendSentence}`);
  const noBackendVerdict = runProfile.verifyModel(noBackend, p, PAIR);
  assert.deepEqual(noBackendVerdict.problems, [], `an underivable backend mapping is NOT a FAIL: ${JSON.stringify(noBackendVerdict.problems)}`);
  assert.deepEqual(noBackendVerdict.notMeasured, [noBackendPorts.backendSentence], `only the backend sentence is unmeasured: ${JSON.stringify(noBackendVerdict.notMeasured)}`);
});

// ---------------------------------------------------------------------------------------
// 3. A published host port that does not match the run id is a FAIL; a multi-entry mapping
//    resolves by the run's published port
// ---------------------------------------------------------------------------------------

test("3. a published host port that disagrees with the run id is a FAIL, and several mappings resolve by the run's published port", () => {
  const p = runProfile.profile("default", PAIR);
  const webService = PAIR.byName.frontend.webService;

  // A single mapping is used whatever its published side says, so a mismatch is the FAIL it must be.
  const mismatched = withDerivedUrls(modelFor(p, PAIR, { webPublished: "9999" }), p, PAIR);
  const mismatch = runProfile.verifyModel(mismatched, p, PAIR);
  assert.deepEqual(mismatch.notMeasured, [], "a single usable mapping is measured, not skipped");
  assert.ok(
    mismatch.problems.some((line) => line.includes(`${webService} published host port`)),
    `the published host port mismatch names the service: ${JSON.stringify(mismatch.problems)}`,
  );
  assert.ok(
    mismatch.problems.some((line) => line.includes("9999") && line.includes(String(p.RUN_WEB_PORT))),
    `and it quotes the value found and the one RUN_ID=${p.RUN_ID} derives: ${JSON.stringify(mismatch.problems)}`,
  );

  // The other half: the same fixture with the run's own published port PASSES.
  const matching = withDerivedUrls(modelFor(p, PAIR), p, PAIR);
  assert.deepEqual(runProfile.verifyModel(matching, p, PAIR), { problems: [], notMeasured: [] });

  // Several mappings: the one published on THIS run's host port is the one whose target is derived.
  const several = modelFor(p, PAIR, {
    webPorts: [
      { target: FIXTURE_WEB_TARGET, published: "1111" },
      { target: FIXTURE_OTHER_TARGET, published: String(p.RUN_WEB_PORT) },
    ],
  });
  const ports = runProfile.deriveContainerPorts(several, p, PAIR);
  assert.deepEqual(ports.notMeasured, []);
  assert.equal(ports.frontendTarget, FIXTURE_OTHER_TARGET, `the mapping published on RUN_WEB_PORT=${p.RUN_WEB_PORT} is the one selected`);
  const severalRendered = withDerivedUrls(several, p, PAIR);
  const severalUrls = runProfile.derivedBaseUrls(severalRendered, p, PAIR);
  assert.equal(severalUrls.RUN_PUBLIC_BASE_URL, `http://${webService}:${FIXTURE_OTHER_TARGET}`);
  assert.deepEqual(runProfile.verifyModel(severalRendered, p, PAIR), { problems: [], notMeasured: [] });
});

// ---------------------------------------------------------------------------------------
// 4. profile() stays PURE: no *_BASE_URL key, because those need a render
// ---------------------------------------------------------------------------------------

test("4. profile() derives no *_BASE_URL before a render, and its published ports still differ per run id", () => {
  const ids = ["default", "alpha", "beta"];
  const derived = ids.map((id) => runProfile.profile(id, PAIR));

  for (const key of ["RUN_INGEST_BASE_URL", "RUN_PUBLIC_BASE_URL", "RUN_E2E_BASE_URL"]) {
    for (const p of derived) {
      assert.equal(key in p, false, `${key} is underivable before a render: it must not be a profile key (RUN_ID=${p.RUN_ID})`);
    }
  }

  // PRESERVE: the PUBLISHED host ports are still derived per run id, or two runs collide.
  for (const key of ["RUN_BACKEND_PORT", "RUN_WEB_PORT"]) {
    const values = derived.map((p) => p[key]);
    assert.equal(
      new Set(values).size,
      ids.length,
      `${key} is the DERIVED (published, host-side) port and must differ per run id; ${ids.map((id, at) => `${id}=${values[at]}`).join(", ")}`,
    );
  }
});

// ---------------------------------------------------------------------------------------
// 5. NO container-port constant, and no port literal in a URL — in the module or the lane
// ---------------------------------------------------------------------------------------

test("5. neither scripts/run-profile.mjs nor scenarios/lib/lane.mjs spells a container-port constant or a port literal in a URL", () => {
  for (const [label, source] of [
    ["scripts/run-profile.mjs", SOURCE],
    ["scenarios/lib/lane.mjs", LANE_SOURCE],
  ]) {
    const constants = [...source.matchAll(/\b[A-Z_]*CONTAINER_PORT\b/g)].map((match) => match[0]);
    assert.deepEqual(
      constants,
      [],
      `${label} must carry no container-port constant: the container port is DERIVED from the rendered model, and a named constant is the module-level fact no pair can feed`,
    );
    const urlLines = source
      .split("\n")
      .map((text, index) => ({ number: index + 1, text }))
      .filter(({ text }) => /https?:\/\//.test(text));
    for (const { number, text } of urlLines) {
      assert.doesNotMatch(
        text,
        /:\d+\b/,
        `${label}:${number} spells a port literal in a URL (${text.trim()}); every URL port comes from the derivation`,
      );
    }
  }
});

// ---------------------------------------------------------------------------------------
// 6. The core still carries no product identifier (the claim the file header makes)
// ---------------------------------------------------------------------------------------

test("6. the module contains no product identifier", () => {
  const matches = [...SOURCE.matchAll(new RegExp(REFERENCE_LITERALS.source, "g"))].map((match) => match[0]);
  assert.deepEqual(
    matches,
    [],
    `scripts/run-profile.mjs claims to contain no product identifier, but spells ${JSON.stringify(matches)}; the pair's names are DECLARED in its manifest and read through scripts/pair.mjs`,
  );
});

// ---------------------------------------------------------------------------------------
// 7. Verifier probe (S2): multi-mapping resolution by the RUN'S published port, and every
//    unusable shape is NOT MEASURED naming the service — no URL invented
// ---------------------------------------------------------------------------------------

test("7. several mappings resolve by the run's published port, and [], a non-numeric target, an ambiguous multi-mapping and a zero target are NOT MEASURED naming the service", () => {
  const p = runProfile.profile("default", PAIR);
  const webService = PAIR.byName.frontend.webService;
  const backendService = PAIR.byName.backend.service;

  // RESOLUTION: 9090 for the web service and 4100 for the backend are the targets published on THIS
  // run's host ports, and those targets feed both the URLs and the checks.
  const several = modelFor(p, PAIR, {
    webPorts: [
      { target: FIXTURE_OTHER_TARGET, published: "1111" },
      { target: 9090, published: String(p.RUN_WEB_PORT) },
    ],
  });
  several.services[backendService].ports = [
    { target: FIXTURE_BACKEND_TARGET, published: "1111" },
    { target: 4100, published: String(p.RUN_BACKEND_PORT) },
  ];
  const resolved = runProfile.derivedBaseUrls(several, p, PAIR);
  assert.deepEqual(resolved.notMeasured, [], `several mappings resolve by the run's published port: ${JSON.stringify(resolved.notMeasured)}`);
  assert.equal(resolved.RUN_PUBLIC_BASE_URL, `http://${webService}:9090`, `the mapping published on RUN_WEB_PORT=${p.RUN_WEB_PORT} derives port 9090: ${resolved.RUN_PUBLIC_BASE_URL}`);
  assert.equal(resolved.RUN_E2E_BASE_URL, `http://${webService}:9090`, `the E2E URL names the same derived target: ${resolved.RUN_E2E_BASE_URL}`);
  assert.equal(resolved.RUN_INGEST_BASE_URL, `http://${p.RUN_BACKEND_ADDRESS}:4100`, `the mapping published on RUN_BACKEND_PORT=${p.RUN_BACKEND_PORT} derives port 4100: ${resolved.RUN_INGEST_BASE_URL}`);
  assert.deepEqual(
    runProfile.verifyModel(withDerivedUrls(several, p, PAIR), p, PAIR),
    { problems: [], notMeasured: [] },
    "and the model that interpolated those derived URLs IS the derivation",
  );

  // UNUSABLE SHAPES: each one answers NO URL and a sentence naming the service that says why.
  const unusable = [
    ["an empty ports list", []],
    ["a non-numeric target", [{ target: "http", published: String(p.RUN_WEB_PORT) }]],
    [
      "two mappings both published on the run's port",
      [
        { target: FIXTURE_WEB_TARGET, published: String(p.RUN_WEB_PORT) },
        { target: FIXTURE_OTHER_TARGET, published: String(p.RUN_WEB_PORT) },
      ],
    ],
    [
      "two mappings and none published on the run's port",
      [
        { target: FIXTURE_WEB_TARGET, published: "1111" },
        { target: FIXTURE_OTHER_TARGET, published: "2222" },
      ],
    ],
    ["a zero target", [{ target: 0, published: String(p.RUN_WEB_PORT) }]],
  ];
  for (const [label, webPorts] of unusable) {
    const model = modelFor(p, PAIR, { webPorts });
    const urls = runProfile.derivedBaseUrls(model, p, PAIR);
    assert.ok(urls.notMeasured.length >= 1, `${label}: notMeasured must carry a sentence: ${JSON.stringify(urls)}`);
    assert.ok(
      urls.notMeasured.some((sentence) => sentence.includes(`'${webService}'`) && sentence.includes("cannot be derived")),
      `${label}: the sentence names the service '${webService}' and says it cannot be derived: ${JSON.stringify(urls.notMeasured)}`,
    );
    assert.equal("RUN_PUBLIC_BASE_URL" in urls, false, `${label}: no public URL is invented for an underivable mapping`);
    assert.equal("RUN_E2E_BASE_URL" in urls, false, `${label}: no E2E URL is invented for an underivable mapping`);
  }
});

// ---------------------------------------------------------------------------------------
// 8. Verifier probe (S2/S4): the CLI `verify` prints NOT MEASURED lines and exits 1 — never OK
// ---------------------------------------------------------------------------------------

/** `git init` + one commit: `pack.yaml` is verified against an INDEX, so a fixture without one proves nothing. */
function cliGit(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

const CLI_PAIR_ROOT = mkdtempSync(path.join(os.tmpdir(), "run-profile-cli-"));

after(() => {
  rmSync(CLI_PAIR_ROOT, { recursive: true, force: true });
});

/**
 * A minimal pair whose manifest is `PAIR`'s own vocabulary: the CLI reads it through `pairView()`, and
 * `pack.yaml` declares the seven roles `scripts/pack.mjs` requires, tracked in the pair's index.
 */
(function buildCliPair() {
  const write = (relative, content) => {
    const file = path.join(CLI_PAIR_ROOT, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  write(
    "pack.yaml",
    `version: 1
root: .
classes:
  - class: stack
    doctrine: "the files compose renders"
    shape: "One compose file, one include, two env files and one stub."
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
`,
  );
  write("docker-compose.test.yml", "name: fixture\n\ninclude:\n  - path: compose/backend.include.yml\n    env_file: .env.test.backend\n");
  write("compose/backend.include.yml", "services:\n  portal-api:\n    image: fixture/api\n");
  write(".env.test.backend", "DATABASE_URL=postgres://fixture\n");
  write(".env.test.frontend", "DATABASE_URL=postgres://fixture\n");
  write("stubs/provider/cassette.json", "{}\n");
  write("contracts/stack-api.json", "{}\n");
  write(
    "repositories/manifest.yaml",
    `version: 1
lane: [portal-api, portal-server]
collector: [portal-api, portal-migrate, portal-server]
components:
  backend:
    path: /tmp/fixture/portal-api
    ref: 0000000000000000000000000000000000000000
    service: portal-api
    database_service: postgres-portal
    migrate_service: portal-migrate
    builds: [portal-api, portal-migrate]
    database: portal
    suite_database: portal_suite
    data_volume: portal_data
    volume_key: RUN_VOLUME_PORTAL
    port_env: PORTAL_PORT
    port_from: RUN_BACKEND_PORT
    database_url_keys: [DATABASE_URL]
    suite_database_url_keys: [PORTAL_TEST_DATABASE_URL]
  frontend:
    path: /tmp/fixture/portal-server
    ref: 0000000000000000000000000000000000000000
    service: portal-server
    web_service: portal-web
    database_service: postgres-portal-web
    database: portalweb
    data_volume: portalweb_data
    volume_key: RUN_VOLUME_PORTALWEB
    port_env: PORTAL_WEB_PORT
    port_from: RUN_WEB_PORT
    database_url_keys: [DATABASE_URL]
`,
  );
  cliGit(["init", "-q"], CLI_PAIR_ROOT);
  cliGit(["-c", "user.email=case@example.com", "-c", "user.name=case", "add", "-A"], CLI_PAIR_ROOT);
  cliGit(["-c", "user.email=case@example.com", "-c", "user.name=case", "commit", "-q", "-m", "the fixture"], CLI_PAIR_ROOT);
})();

test("8. `run-profile.mjs verify` exits 1 printing NOT MEASURED lines — and no FAIL — for a model missing the web mapping", () => {
  const p = runProfile.profile("default", PAIR);
  const model = withDerivedUrls(modelFor(p, PAIR, { webTarget: null }), p, PAIR);
  const env = { ...process.env, TESTENV_PACK: CLI_PAIR_ROOT, RUN_ID: "default" };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, [MODULE, "verify"], {
    cwd: ROOT,
    encoding: "utf8",
    input: JSON.stringify(model),
    env,
  });

  assert.equal(run.status, 1, `verify must exit 1 on a NOT MEASURED subject: ${run.stdout}${run.stderr}`);
  const lines = run.stdout.split("\n").filter((line) => line !== "");
  assert.ok(
    lines.some((line) => line.startsWith("NOT MEASURED: ") && line.includes("the container port of service 'portal-web' cannot be derived")),
    `stdout carries the derivation's own NOT MEASURED: line: ${run.stdout}`,
  );
  assert.equal(
    lines.some((line) => line.startsWith("FAIL: ")),
    false,
    `no port subject is a FAIL — the mapping could not be looked at: ${run.stdout}`,
  );
  assert.equal(run.stdout.includes("portal-web published host port"), false, `the web published-port subject is not reported as a FAIL: ${run.stdout}`);
  assert.equal(run.stdout.includes("portal-server.PUBLIC_BASE_URL"), false, `the public base URL subject is not reported as a FAIL: ${run.stdout}`);
  assert.equal(run.stdout.includes("run-profile: OK"), false, `a NOT MEASURED subject is never reported as a pass: ${run.stdout}`);
  assert.ok(run.stderr.includes("could NOT be measured"), `stderr says the subjects could not be measured: ${run.stderr}`);
  assert.equal(run.stderr.includes("do not come from the derivation"), false, `the mismatch sentence is not used for an unmeasured subject: ${run.stderr}`);
});
