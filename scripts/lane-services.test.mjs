/**
 * @file scripts/lane-services.test.mjs
 * @description S1/S2/S3/S8: THE UP PLAN COMES FROM THE PAIR — the case that would have caught the defect.
 *
 * ## What this file is
 *
 *   node --test scripts/lane-services.test.mjs
 *
 * The defect: `up` spelled the REFERENCE pair's service names, so a second pair whose compose declared
 * other names rendered fine, passed `doctor` as APT, and could not be brought up at all — and
 * `certify` reaches `up`, so certifying was blocked with it. The fix has ONE derivation
 * (`scripts/lane-services.mjs`) that reads WHAT to start and IN WHAT ORDER from the pair's manifest
 * (`lane`, and the one-shot set as `collector` minus `lane`) and WHICH services exist, WHICH declare a
 * healthcheck and WHICH a `build:` from ONE render through the compose door.
 *
 * ## Why the fixture is a synthetic pair and not an assertion about the reference one
 *
 * A test that read the reference pair would prove the reference pair. This file builds a THROWAWAY
 * SYNTHETIC PAIR in `mkdtempSync(os.tmpdir())` — `git init` and one commit, because `pack.yaml` is
 * verified against an INDEX — whose compose declares service names the reference pair has NEVER used:
 *
 *   alpha-db       healthcheck, no build      (lane)
 *   alpha-worker   no healthcheck, no build   (lane)
 *   alpha-api      healthcheck + build        (lane)
 *   alpha-migrate  build, no healthcheck      (collector, NOT lane: the one-shot set)
 *   alpha-extra    healthcheck, no build      (rendered, in neither list: named and not started)
 *
 * and puts a `docker` STUB FIRST on `PATH` that answers `compose ... config --format json` with the
 * fixture's own model, so NO daemon is contacted and NO container is started. The stub also logs every
 * invocation, which is what makes "nothing was started" an observation instead of a claim.
 *
 * THE MODEL CARRIES PORT MAPPINGS for the backend service (`alpha-api`) and the frontend web service
 * (`alpha-extra`), published on THIS run's derived host ports, because the compose door derives the
 * three base URLs from the pair's own rendered port-mapping targets: a fixture model without them is
 * refused as NOT MEASURED before any plan can be derived.
 *
 * ## Hermetic, and honest about what it does NOT cover
 *
 * Every child is a node/bash process on a temp tree; the only files read outside the scratch directory
 * are this checkout's own scripts, the `Makefile` (the literal grep) and the pair descriptor inside the
 * fixture. No docker, no network, no commit of the core, and no git history is read: a committed test
 * may not check out an old blob, so the RED this case was written against is a live observation
 * reported with the change, never a case that runs at an older commit.
 */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { profile } from "./run-profile.mjs";

/** This checkout. Derived from the file's own location, never from the caller's cwd. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LANE_SERVICES = path.join(ROOT, "scripts", "lane-services.mjs");

/** The reference pair's service and product names: NONE of them may appear in the plan or the recipe. */
const REFERENCE_LITERALS = /db-llmwiki|provider-stub|migrate-llmwiki|postgres-agentdoc|llmwiki|agentdoc/;

// ---------------------------------------------------------------------------------------
// The synthetic pair: a real descriptor, a real index, service names the reference pair never used
// ---------------------------------------------------------------------------------------

const git = (args, cwd) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** `git init` + one commit: `pack.yaml` is verified against an INDEX, so a fixture without one proves nothing. */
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

/** The descriptor: the three classes and the seven roles `scripts/pack.mjs` requires. */
function packYaml() {
  return `version: 1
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
}

const COMPOSE_ROOT = `name: fixture

include:
  - path: compose/backend.include.yml
    env_file: .env.test.backend
`;

/**
 * The include the fixture SHIPS: real `healthcheck:` blocks and real `build:` blocks, so the compose
 * file says the same facts the stubbed render answers. The stub is what makes the case daemon-free —
 * it is not what makes the declaration fictional.
 */
function composeInclude(rendered) {
  const blocks = Object.entries(rendered).map(([name, shape]) => {
    const lines = [`  ${name}:`, `    image: ${shape.image}`];
    if (shape.build !== undefined) lines.push("    build:", "      context: .", "      dockerfile: Dockerfile");
    if (Array.isArray(shape.ports) && shape.ports.length > 0) {
      lines.push("    ports:");
      for (const port of shape.ports) lines.push(`      - "${port.published}:${port.target}"`);
    }
    if (shape.healthcheck !== undefined) {
      lines.push(
        "    healthcheck:",
        '      test: ["CMD-SHELL", "exit 0"]',
        "      interval: 5s",
        "      timeout: 3s",
        "      retries: 3",
      );
    }
    return lines.join("\n");
  });
  return `services:\n${blocks.join("\n")}\n`;
}

/**
 * The manifest: `lane` is the boot order, `collector` is the lane plus the one-shot set, and the
 * component vocabulary is the pair's own — `service`, `database`, `data_volume` and `volume_key` are
 * the fields `scripts/pair.mjs` requires of every component.
 */
function manifestYaml({ backendPath, frontendPath, backendSha, frontendSha, lane, collector }) {
  return `version: 1
lane: [${lane.join(", ")}]
collector: [${collector.join(", ")}]

components:
  backend:
    path: ${backendPath}
    ref: ${backendSha}
    service: alpha-api
    database_service: alpha-db
    migrate_service: alpha-migrate
    builds: [alpha-api, alpha-migrate]
    database: alpha
    suite_database: alpha_suite
    data_volume: alpha-data
    volume_key: RUN_VOLUME_ALPHA
    port_env: ALPHA_PORT
    port_from: RUN_BACKEND_PORT
    database_url_keys: [DATABASE_URL]
    suite_database_url_keys: [ALPHA_TEST_DATABASE_URL]

  frontend:
    path: ${frontendPath}
    ref: ${frontendSha}
    service: alpha-worker
    web_service: alpha-extra
    database_service: alpha-db
    database: alpha_fe
    data_volume: alpha-fe-data
    volume_key: RUN_VOLUME_ALPHAFE
    port_env: ALPHA_WEB_PORT
    port_from: RUN_WEB_PORT
    database_url_keys: [DATABASE_URL]
`;
}

/** The fixture's own declared lane, collector and rendered services — one source for every assertion. */
const LANE = ["alpha-db", "alpha-worker", "alpha-api"];
const COLLECTOR = ["alpha-api", "alpha-migrate", "alpha-db", "alpha-worker"];

/**
 * The pair view this fixture's manifest declares, in the shape `pairView()` emits: the ONE input
 * `profile()` needs to derive the published host ports the fixture's port mappings must carry.
 */
const FIXTURE_VIEW = (() => {
  const backend = {
    name: "backend",
    service: "alpha-api",
    databaseService: "alpha-db",
    migrateService: "alpha-migrate",
    database: "alpha",
    suiteDatabase: "alpha_suite",
    volumeKey: "RUN_VOLUME_ALPHA",
    dataVolume: "alpha-data",
    databaseUrlKeys: ["DATABASE_URL"],
    suiteDatabaseUrlKeys: ["ALPHA_TEST_DATABASE_URL"],
  };
  const frontend = {
    name: "frontend",
    service: "alpha-worker",
    webService: "alpha-extra",
    databaseService: "alpha-db",
    database: "alpha_fe",
    volumeKey: "RUN_VOLUME_ALPHAFE",
    dataVolume: "alpha-fe-data",
    databaseUrlKeys: ["DATABASE_URL"],
  };
  return { components: [backend, frontend], byName: { backend, frontend } };
})();

/** The run id every case runs under (`runLaneServices`), and its derived PUBLISHED host ports. */
const RUN_ID = "default";
const DERIVED = profile(RUN_ID, FIXTURE_VIEW);

const RENDERED = {
  "alpha-db": { image: "postgres:16-alpine", healthcheck: { test: ["CMD-SHELL", "pg_isready -U alpha"] } },
  "alpha-migrate": { image: "alpha/api:fixture", build: { context: "/tmp/alpha", dockerfile: "Dockerfile" } },
  "alpha-api": {
    image: "alpha/api:fixture",
    build: { context: "/tmp/alpha", dockerfile: "Dockerfile" },
    healthcheck: { test: ["CMD-SHELL", "exit 0"] },
    ports: [{ target: 7777, published: String(DERIVED.RUN_BACKEND_PORT), protocol: "tcp" }],
  },
  "alpha-worker": { image: "alpha/worker:fixture" },
  "alpha-extra": {
    image: "alpha/extra:fixture",
    healthcheck: { test: ["CMD-SHELL", "exit 0"] },
    ports: [{ target: 80, published: String(DERIVED.RUN_WEB_PORT), protocol: "tcp" }],
  },
};

/**
 * A `docker` that logs its argv and answers every render with THIS model, placed FIRST on `PATH`.
 *
 * `config --format json` is a render: it starts nothing and needs no daemon. The stub makes that
 * explicit and its log is what proves the plan derivation asked for a render and for nothing else.
 * `renderOutput` answers the render with RAW BYTES instead of a model, which is how a probe feeds an
 * unparsable render through the same door.
 */
function dockerStubSource(model, logPath, renderOutput = undefined) {
  return `#!/bin/sh
printf '%s\\n' "$*" >> ${JSON.stringify(logPath)}
cat <<'__LANE_SERVICES_RENDER__'
${renderOutput ?? JSON.stringify(model, null, 2)}
__LANE_SERVICES_RENDER__
`;
}

/**
 * Build the throwaway synthetic pair and the stub that answers its render.
 *
 * Every case gets its own scratch directory, removed in teardown; nothing is written inside the core.
 */
function buildPair(t, { lane = LANE, collector = COLLECTOR, rendered = RENDERED, renderOutput = undefined } = {}) {
  const base = mkdtempSync(path.join(os.tmpdir(), "lane-services-case-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));

  const backendPath = path.join(base, "components", "backend");
  const frontendPath = path.join(base, "components", "frontend");
  let backendSha;
  let frontendSha;
  for (const component of [backendPath, frontendPath]) {
    mkdirSync(component, { recursive: true });
    writeFileSync(path.join(component, "README.md"), "a component of the synthetic pair\n");
    const sha = commitAll(component, "the component");
    if (component === backendPath) backendSha = sha;
    else frontendSha = sha;
  }

  const pairRoot = path.join(base, "pair");
  mkdirSync(pairRoot, { recursive: true });
  write(pairRoot, "pack.yaml", packYaml());
  write(pairRoot, "docker-compose.test.yml", COMPOSE_ROOT);
  write(pairRoot, "compose/backend.include.yml", composeInclude(rendered));
  write(pairRoot, ".env.test.backend", "DATABASE_URL=postgres://alpha\n");
  write(pairRoot, ".env.test.frontend", "DATABASE_URL=postgres://alpha_fe\n");
  write(pairRoot, "stubs/provider/cassette.json", "{}\n");
  write(pairRoot, "contracts/stack-api.json", "{}\n");
  write(pairRoot, "repositories/manifest.yaml", manifestYaml({ backendPath, frontendPath, backendSha, frontendSha, lane, collector }));
  commitAll(pairRoot, "the synthetic pair");

  const stubDirectory = path.join(base, "stub-bin");
  mkdirSync(stubDirectory, { recursive: true });
  const calls = path.join(base, "docker-calls.log");
  const stub = path.join(stubDirectory, "docker");
  writeFileSync(stub, dockerStubSource({ name: "testenv", services: rendered, networks: {}, volumes: {} }, calls, renderOutput));
  chmodSync(stub, 0o755);

  return { base, pairRoot, stubDirectory, calls };
}

/** The plan derivation, driven as the `up` recipe drives it: from the core root, with the pair named. */
function runLaneServices({ pairRoot, stubDirectory }, args = ["--json"]) {
  return spawnSync("node", [LANE_SERVICES, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      TESTENV_PACK: pairRoot,
      RUN_ID,
      // The plan is a READ: the render-only mode keeps the door from creating this checkout's workdir.
      TESTENV_COMPOSE_RENDER_ONLY: "1",
      PATH: `${stubDirectory}${path.delimiter}${process.env.PATH ?? ""}`,
    },
  });
}

/** The derived plan as a document, or the case's failure with the script's own sentence. */
function planOf(fixture) {
  const run = runLaneServices(fixture, ["--json"]);
  assert.equal(run.status, 0, `\`lane-services.mjs --json\` must answer the plan: exit ${run.status}\n${run.stderr}`);
  return JSON.parse(run.stdout);
}

// ---------------------------------------------------------------------------------------
// (a) the plan's service order IS the pair's declared lane order
// ---------------------------------------------------------------------------------------

test("S8(a): the up plan starts the pair's declared lane, in the pair's declared order", (t) => {
  const fixture = buildPair(t);
  const plan = planOf(fixture);

  assert.deepEqual(
    plan.lane.map((entry) => entry.service),
    LANE,
    `the plan's lane order must be the manifest's declared lane order ${JSON.stringify(LANE)} — an order the core invented would be a second boot order beside the pair's`,
  );

  // AND THE SHELL BLOCK THE RECIPE `eval`s CARRIES THE SAME ORDER, because that is the interface the
  // recipe consumes: a plan that answered JSON correctly and printed shell arrays in another order
  // would boot the lane in the wrong order while this case stayed green.
  const shell = runLaneServices(fixture, ["--shell"]);
  assert.equal(shell.status, 0, `\`lane-services.mjs --shell\` must answer the block: exit ${shell.status}\n${shell.stderr}`);
  assert.ok(
    shell.stdout.includes(`UP_LANE_SERVICE=('${LANE.join("' '")}')`),
    `the shell block must carry the lane in declared order: expected UP_LANE_SERVICE=('${LANE.join("' '")}')\ngot:\n${shell.stdout}`,
  );

  // The block is `eval`-able by bash, which is what the `up` recipe does with it.
  const evaled = spawnSync("bash", ["-c", 'eval "$(cat)"; printf "%s\\n" "${UP_LANE_SERVICE[@]}"'], {
    input: shell.stdout,
    encoding: "utf8",
  });
  assert.equal(evaled.status, 0, `the shell block must be eval-able by bash: ${evaled.stderr}`);
  assert.deepEqual(evaled.stdout.trimEnd().split("\n"), LANE);
});

// ---------------------------------------------------------------------------------------
// (b) only healthcheck-declaring services are waited on; the rest are NAMED
// ---------------------------------------------------------------------------------------

test("S8(b): exactly the healthcheck-declaring services are waited on, and the ones it cannot judge are NAMED", (t) => {
  const fixture = buildPair(t);
  const plan = planOf(fixture);
  const shell = runLaneServices(fixture, ["--shell"]);
  assert.equal(shell.status, 0, shell.stderr);

  const waited = plan.lane.filter((entry) => entry.healthcheck).map((entry) => entry.service);
  assert.deepEqual(
    waited,
    ["alpha-db", "alpha-api"],
    "the lane services waited on must be EXACTLY the ones the render says declare a healthcheck",
  );
  assert.ok(
    shell.stdout.includes("UP_LANE_HEALTH=('1' '0' '1')"),
    `the shell block must carry one healthcheck flag per lane service: expected UP_LANE_HEALTH=('1' '0' '1')\ngot:\n${shell.stdout}`,
  );

  // A lane service that declares no healthcheck is NAMED and never waited on — and it is NOT a failure:
  // the plan still exits 0.
  const noHealth = plan.notes.filter((note) => note.includes("alpha-worker"));
  assert.equal(noHealth.length, 1, `'alpha-worker' declares no healthcheck and must be NAMED in exactly one line, got: ${JSON.stringify(plan.notes)}`);
  assert.match(noHealth[0], /no healthcheck/i, "the line naming a service it cannot judge must say WHY it is not waited on");
  assert.match(noHealth[0], /never waited on|not waited on/i);

  // THE ONE-SHOT IS NEVER WAITED ON and is NAMED as not judged: it is not in the lane at all.
  assert.ok(
    !plan.lane.some((entry) => entry.service === "alpha-migrate"),
    "the one-shot service must never be a lane entry: a lane entry is waited on, and the one-shot exits 0 by design",
  );
  const oneShotNamed = plan.notes.filter((note) => note.includes("alpha-migrate"));
  assert.equal(oneShotNamed.length, 1, `the one-shot set must be NAMED in one line, got: ${JSON.stringify(plan.notes)}`);
  assert.match(oneShotNamed[0], /one-shot/i);
  assert.match(oneShotNamed[0], /never/i);

  // A RENDERED SERVICE THE PAIR'S LANE DOES NOT ADDRESS is NAMED in one line and is NOT started.
  assert.ok(
    !plan.lane.some((entry) => entry.service === "alpha-extra"),
    "'alpha-extra' is rendered but absent from the pair's lane, so up must not start it",
  );
  const unaddressed = plan.notes.filter((note) => note.includes("alpha-extra"));
  assert.equal(unaddressed.length, 1, `a rendered service absent from the lane must be NAMED in one line, got: ${JSON.stringify(plan.notes)}`);
  assert.match(unaddressed[0], /not in the pair's lane/i);
  assert.deepEqual(plan.unaddressed, ["alpha-extra"]);
});

// ---------------------------------------------------------------------------------------
// (c) exactly the build-declaring services get `--force-recreate`
// ---------------------------------------------------------------------------------------

test("S8(c): exactly the build-declaring services are started with --force-recreate", (t) => {
  const fixture = buildPair(t);
  const plan = planOf(fixture);
  const shell = runLaneServices(fixture, ["--shell"]);
  assert.equal(shell.status, 0, shell.stderr);

  const renderedBuild = Object.entries(RENDERED)
    .filter(([, shape]) => shape.build !== undefined)
    .map(([name]) => name);
  assert.deepEqual(renderedBuild.sort(), ["alpha-api", "alpha-migrate"], "the fixture's own build declarations");

  const laneBuild = plan.lane.filter((entry) => entry.build).map((entry) => entry.service);
  assert.deepEqual(
    laneBuild,
    ["alpha-api"],
    "the lane services started with --force-recreate must be EXACTLY the lane services the render says declare a `build:`",
  );
  assert.ok(
    shell.stdout.includes("UP_LANE_BUILD=('0' '0' '1')"),
    `the shell block must carry one build flag per lane service: expected UP_LANE_BUILD=('0' '0' '1')\ngot:\n${shell.stdout}`,
  );
  // A lane service that declares no `build:` is started WITHOUT `--force-recreate` and is never
  // guarded: its image does not move with the tree.
  assert.ok(
    !laneBuild.includes("alpha-db") && !laneBuild.includes("alpha-worker"),
    "a service that declares no build must not be force-recreated",
  );
});

// ---------------------------------------------------------------------------------------
// (d) the one-shot set is collector minus lane, derived and never spelled
// ---------------------------------------------------------------------------------------

test("S8(d): the one-shot set is collector minus lane", (t) => {
  const fixture = buildPair(t);
  const plan = planOf(fixture);
  const shell = runLaneServices(fixture, ["--shell"]);
  assert.equal(shell.status, 0, shell.stderr);

  assert.deepEqual(plan.oneShot, ["alpha-migrate"], "the one-shot set must be {alpha-migrate}: collector minus lane");
  assert.deepEqual(
    plan.oneShot,
    COLLECTOR.filter((service) => !LANE.includes(service)),
    "the one-shot set is DERIVED as `collector` minus `lane`, never spelled",
  );
  assert.ok(
    shell.stdout.includes("UP_ONE_SHOT=('alpha-migrate')"),
    `the shell block must carry the one-shot set: expected UP_ONE_SHOT=('alpha-migrate')\ngot:\n${shell.stdout}`,
  );
});

// ---------------------------------------------------------------------------------------
// (e) a lane entry the render does not declare is a FAILURE naming BOTH, and nothing starts
// ---------------------------------------------------------------------------------------

test("S8(e): a lane entry the render does not declare REFUSES, naming the entry AND the rendered service set", (t) => {
  const fixture = buildPair(t, { lane: ["alpha-db", "alpha-ghost", "alpha-api"] });
  const run = runLaneServices(fixture, ["--json"]);

  assert.equal(run.status, 1, `a lane entry the render does not declare is a FAILURE (exit 1), got exit ${run.status}\n${run.stderr}`);
  assert.equal(run.stdout, "", "a refused plan prints NO plan: a half-answered block would be `eval`-ed by the recipe");

  const lines = run.stderr.trimEnd().split("\n");
  assert.equal(lines.length, 1, `the refusal must be ONE sentence naming both, got ${lines.length} line(s):\n${run.stderr}`);
  assert.ok(lines[0].includes("alpha-ghost"), `the refusal must name the manifest entry as the pair spelled it:\n${lines[0]}`);
  for (const rendered of Object.keys(RENDERED)) {
    assert.ok(
      lines[0].includes(rendered),
      `the refusal must name the rendered service set, and '${rendered}' is missing from it:\n${lines[0]}`,
    );
  }

  // NOTHING WAS STARTED: the stub recorded the render and, besides renders, no compose act at all.
  const recorded = readFileSync(fixture.calls, "utf8").trim().split("\n").filter((line) => line !== "");
  assert.ok(recorded.length > 0, "the plan derivation must ask the compose door for the render");
  for (const line of recorded) {
    const tokens = line.split(/\s+/);
    const renderAt = tokens.indexOf("config");
    assert.notEqual(renderAt, -1, `the only compose act a refused plan may take is a render, saw: ${line}`);
    assert.deepEqual(
      tokens.slice(renderAt),
      ["config", "--format", "json"],
      `the only compose act a refused plan may take is a render, and it takes no other argument: saw: ${line}`,
    );
  }
});

// ---------------------------------------------------------------------------------------
// (f) NO reference-pair service literal anywhere in the up recipe or the plan
// ---------------------------------------------------------------------------------------

test("S2/S3(f): neither the Makefile nor the up plan contains a reference-pair service literal", (t) => {
  const makefile = readFileSync(path.join(ROOT, "Makefile"), "utf8");
  assert.doesNotMatch(
    makefile,
    REFERENCE_LITERALS,
    "the Makefile still spells a reference-pair service or product name: `up` must read what to start and wait on from the pair, never from a literal",
  );

  const fixture = buildPair(t);
  for (const args of [["--json"], ["--shell"]]) {
    const run = runLaneServices(fixture, args);
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(
      run.stdout,
      REFERENCE_LITERALS,
      `\`lane-services.mjs ${args.join(" ")}\` names a reference-pair service: the plan may only carry names the pair declared`,
    );
  }
});

// ---------------------------------------------------------------------------------------
// (g) a plan nobody could derive REFUSES: exit 1, EMPTY stdout, exactly ONE sentence
// ---------------------------------------------------------------------------------------

/**
 * S8(g): the three ways the plan cannot be derived, and why each one's SHAPE is the rule.
 *
 * The recipe `eval`s the block the script prints, and `eval` of an empty string SUCCEEDS: a refusal
 * that still printed a partial block would be evaluated, and a refusal that printed nothing at all
 * would leave the recipe with unset arrays and a loop over nothing — a green `up` that started
 * nothing. So every refusal must be exit 1, ZERO bytes on stdout, and ONE sentence on stderr.
 */
test("S8(g): no lane, no rendered service, and an unparsable render all REFUSE with empty stdout", (t) => {
  const cases = [
    { label: "a manifest that declares no lane", fixture: () => buildPair(t, { lane: [] }), subject: /lane/i },
    {
      label: "a render that declares no service",
      // Through the door a model with no service has no port mapping either, so the DOOR refuses it as
      // NOT MEASURED with its own sentence and the plan forwards that sentence — a refusal is exit 1 with
      // empty stdout and ONE line whichever door spoke first.
      fixture: () => buildPair(t, { rendered: {} }),
      subject: /cannot be derived|no service/i,
    },
    {
      label: "a render that is not JSON",
      fixture: () => buildPair(t, { renderOutput: "this is not json {{{" }),
      subject: /JSON/,
    },
  ];

  for (const { label, fixture, subject } of cases) {
    const run = runLaneServices(fixture(), ["--json"]);
    assert.equal(run.status, 1, `${label}: the plan cannot be derived and that is exit 1, got ${run.status}\n${run.stderr}`);
    assert.equal(run.stdout, "", `${label}: a refused plan prints NOTHING on stdout, because the recipe \`eval\`s it`);
    const lines = run.stderr.trimEnd().split("\n").filter((line) => line !== "");
    assert.equal(lines.length, 1, `${label}: the refusal must be exactly ONE sentence, got ${lines.length}:\n${run.stderr}`);
    assert.match(lines[0], subject, `${label}: the sentence must name what could not be read:\n${lines[0]}`);

    // The shell form refuses the same way: a half-printed shell block would be `eval`-ed.
    const shell = runLaneServices(fixture(), ["--shell"]);
    assert.equal(shell.status, 1, `${label} (--shell): exit 1, got ${shell.status}`);
    assert.equal(shell.stdout, "", `${label} (--shell): a refused plan prints NOTHING on stdout`);
    assert.equal(shell.stderr.trimEnd().split("\n").filter((line) => line !== "").length, 1, `${label} (--shell): ONE sentence`);
  }
});

// ---------------------------------------------------------------------------------------
// (h) a disabled healthcheck is no healthcheck, and an empty one-shot set stays empty
// ---------------------------------------------------------------------------------------

/**
 * S8(h): two absences that must not be read as presence.
 *
 * Compose spells "there is no healthcheck" two ways — no `healthcheck:` block at all, and a block with
 * `disable: true` — and Docker reports no health for either. Treating a disabled block as a healthcheck
 * would make `up` wait on a status that will never arrive. And a `collector` equal to `lane` has NO
 * one-shot services: the set is derived, so it must come out EMPTY rather than as the lane restated.
 */
test("S8(h): healthcheck.disable:true is no healthcheck, and an empty one-shot set stays empty", (t) => {
  const rendered = {
    ...RENDERED,
    "alpha-worker": { image: "alpha/worker:fixture", healthcheck: { test: ["CMD-SHELL", "exit 0"], disable: true } },
  };
  // `collector` equal to `lane`: the one-shot set is collector minus lane mapped onto nothing.
  const fixture = buildPair(t, { rendered, collector: LANE });
  const plan = planOf(fixture);
  const shell = runLaneServices(fixture, ["--shell"]);
  assert.equal(shell.status, 0, shell.stderr);

  const worker = plan.lane.find((entry) => entry.service === "alpha-worker");
  assert.ok(worker !== undefined, "'alpha-worker' is a lane service in this fixture");
  assert.equal(
    worker.healthcheck,
    false,
    "a lane service whose healthcheck block says `disable: true` declares NO healthcheck: Docker will never report one, so `up` must not wait on it",
  );
  assert.deepEqual(
    plan.lane.filter((entry) => entry.healthcheck).map((entry) => entry.service),
    ["alpha-db", "alpha-api"],
    "the lane services waited on must exclude the disabled one",
  );
  assert.ok(
    shell.stdout.includes("UP_LANE_HEALTH=('1' '0' '1')"),
    `the shell block must carry the disabled healthcheck as 0: expected UP_LANE_HEALTH=('1' '0' '1')\ngot:\n${shell.stdout}`,
  );
  assert.ok(
    plan.notes.some((note) => note.includes("alpha-worker") && /no healthcheck/i.test(note)),
    `the disabled healthcheck must be NAMED as one it cannot judge, got: ${JSON.stringify(plan.notes)}`,
  );

  // AN EMPTY ONE-SHOT SET IS `()`, never the lane restated and never a missing variable.
  assert.deepEqual(plan.oneShot, [], "collector equal to lane yields an EMPTY one-shot set");
  assert.ok(
    shell.stdout.includes("UP_ONE_SHOT=()"),
    `an empty one-shot set must be an empty bash array: expected UP_ONE_SHOT=()\ngot:\n${shell.stdout}`,
  );

  // AND WHAT THE EMPTY ONE-SHOT SET LEAVES UNADDRESSED IS STILL NAMED: the one-shot fixture service is
  // rendered and is in neither list here.
  assert.deepEqual(
    plan.unaddressed,
    ["alpha-migrate", "alpha-extra"],
    "with collector equal to lane, every rendered service outside the lane is unaddressed and must be named",
  );
});

// ---------------------------------------------------------------------------------------
// (i) THE COMPOSE DOOR RENDERS THIS FIXTURE'S PORT-MAPPED SHAPE, AND THE PLAN ANSWERS
// ---------------------------------------------------------------------------------------

/**
 * S2(i): the fixture's model is one the door can DERIVE from, and the plan answers it.
 *
 * The door (`scripts/compose.sh`) derives the three base URLs from the pair's own rendered port-mapping
 * targets; a fixture model that declared no mapping for `alpha-api`/`alpha-extra` was refused as
 * NOT MEASURED before any plan could be derived. This case pins BOTH halves: the door renders the
 * fixture's published/derived shape (exit 0, model on stdout, no placeholder), and
 * `node scripts/lane-services.mjs --json` exits 0 with the declared lane.
 */
test("S2(i): the compose door renders the fixture's port-mapped model and the plan answers it", (t) => {
  const fixture = buildPair(t);
  const workdir = path.join(ROOT, "workdir");
  const before = existsSync(workdir) ? readdirSync(workdir).sort() : [];

  const rendered = spawnSync(path.join(ROOT, "scripts", "compose.sh"), ["config", "--format", "json"], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      TESTENV_PACK: fixture.pairRoot,
      RUN_ID,
      TESTENV_COMPOSE_RENDER_ONLY: "1",
      PATH: `${fixture.stubDirectory}${path.delimiter}${process.env.PATH ?? ""}`,
    },
  });
  assert.equal(rendered.status, 0, `the door must render the fixture's port-mapped model: exit ${rendered.status}\n${rendered.stderr}`);
  const model = JSON.parse(rendered.stdout);
  assert.deepEqual(
    model.services["alpha-api"].ports,
    [{ target: 7777, published: String(DERIVED.RUN_BACKEND_PORT), protocol: "tcp" }],
    `the backend mapping names the profile's derived published port ${DERIVED.RUN_BACKEND_PORT}`,
  );
  assert.deepEqual(
    model.services["alpha-extra"].ports,
    [{ target: 80, published: String(DERIVED.RUN_WEB_PORT), protocol: "tcp" }],
    `the frontend web mapping names the profile's derived published port ${DERIVED.RUN_WEB_PORT}`,
  );
  assert.equal(rendered.stdout.includes("pending.invalid"), false, "the discovery placeholder never reaches the model a caller gets");

  const plan = planOf(fixture);
  assert.deepEqual(plan.lane.map((entry) => entry.service), LANE, "and the plan over that model exits 0 with the declared lane");

  const after = existsSync(workdir) ? readdirSync(workdir).sort() : [];
  assert.deepEqual(after, before, "the render-only door writes NOTHING into this checkout's workdir");
});
