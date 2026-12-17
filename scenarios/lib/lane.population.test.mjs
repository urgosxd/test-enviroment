/**
 * @file scenarios/lib/lane.population.test.mjs
 * @description THE REGRESSION PIN for the case-discovery contract: a pair whose case directory is
 * ABSENT, EMPTY or UNREADABLE is three different states, and `run`/`list` REFUSE on all three instead
 * of reporting an empty green about zero cases. It also pins the two seams the pair consumes: the
 * lane's absolute path exported to the child as `TESTENV_LANE`, and the exit-2 refusal naming the
 * resolved PAIR's case directory.
 *
 * ## How to run it — this repository ships no runner
 *
 *   node --test scenarios/lib/lane.population.test.mjs
 *
 * That is the whole entry point: no `package.json`, no test directory and no Makefile target exist or
 * are added for it. Every fixture is built under `mkdtempSync(tmpdir())` and removed in `after`, so
 * the repository is never read or written as test state.
 *
 * ## THE LAUNCHER DOES NOT RUN THIS FILE, and it cannot
 *
 * `./bin/testenv scenario` (and `node scenarios/lib/lane.mjs run`) discover the PAIR's
 * `scenarios/*.test.mjs` — files of the pair, found through the pair selector — and never look inside
 * this checkout's `scenarios/lib/`. So this file can never be mistaken for a case: a case asserts a
 * PRODUCT against a live lane, while this file asserts the STATE MACHINE that decides whether a case
 * exists at all, with no lane, no container and no network.
 *
 * The one property that needs a pair — the exit-2 refusal naming its case directory — is SKIPPED with
 * a printed reason when no selector names a usable pair, because a linked worktree has no sibling
 * `pairs/` to read. The skip is deliberate: an honest skip beats a test bent to pass.
 */

import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { CASE_SUFFIX, casePopulation, main, runnerEnvironment } from "./lane.mjs";

/** This checkout. Derived from the library's own location, never from the caller's cwd. */
const CORE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LANE_LIBRARY = path.join(CORE_ROOT, "scenarios", "lib", "lane.mjs");

/** ONE scratch root for the whole file, outside the repository; the mode-000 fixture restores itself. */
const ROOT = mkdtempSync(path.join(tmpdir(), "lane-population-"));

after(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

/** A fixture directory that EXISTS, so a test can put something in it. */
function directory(name) {
  const target = path.join(ROOT, name);
  mkdirSync(target, { recursive: true });
  return target;
}

// ---------------------------------------------------------------------------------------
// 1-4. The four states a case directory has, one test per state
// ---------------------------------------------------------------------------------------

test("1. an ABSENT case directory is its own state, never an empty one", () => {
  // NOT created: the path is named and left missing, which is what a pair with no `scenarios/` is.
  const absent = path.join(ROOT, "absent");
  const population = casePopulation(absent);

  assert.equal(population.kind, "absent", `a missing directory was answered as "${population.kind}"`);
  assert.equal(population.detail, "does not exist", `the detail does not say the directory is missing: ${population.detail}`);
  assert.deepEqual(population.names, []);
  assert.equal(population.directory, absent, "the population does not name the directory it was asked about");
});

test("2. an EMPTY case directory is NOT green — the false green this pin exists for", () => {
  const empty = directory("empty");
  // A document, not a case: the directory exists and holds a file whose suffix is not the case suffix.
  writeFileSync(path.join(empty, "notes.md"), "# a document, not a case\n");
  const population = casePopulation(empty);

  // THE DEFECT THIS ASSERTS AGAINST, stated as its own assertion: the old reader answered `[]` from a
  // `catch`, so "I could not look" and "there is nothing here" both read as an empty GREEN.
  assert.notEqual(
    population.kind,
    "ok",
    `an empty case directory (names=${JSON.stringify(population.names)}) was answered as "ok": a lane of zero cases would be reported green`,
  );
  assert.equal(population.kind, "empty", `an existing directory with no case file was answered as "${population.kind}"`);
  assert.deepEqual(population.names, []);
  assert.match(population.detail, /holds no/, `the detail does not say the directory holds no case: ${population.detail}`);
  assert.ok(
    population.detail.includes(CASE_SUFFIX),
    `the detail does not name the suffix that was looked for (${CASE_SUFFIX}): ${population.detail}`,
  );
});

test("3. one case file is an OK population, and its names are SORTED", () => {
  const one = directory("one");
  writeFileSync(path.join(one, `x${CASE_SUFFIX}`), "");
  const single = casePopulation(one);
  assert.equal(single.kind, "ok", `a directory holding one case file was answered as "${single.kind}"`);
  assert.deepEqual(single.names, ["x"], "the case file is not named by its name alone");

  // Two files, written in the order that readdirSync does NOT promise to return: the population sorts,
  // so two runs of the same lane report the same order.
  const many = directory("many");
  for (const name of ["b", "a"]) writeFileSync(path.join(many, `${name}${CASE_SUFFIX}`), "");
  assert.deepEqual(casePopulation(many).names, ["a", "b"], "the population is not sorted");
});

test("4. an UNREADABLE case directory is a THIRD state — not empty, not green", (t) => {
  if (process.getuid?.() === 0) {
    t.skip("running as root: mode 000 does not stop a root reader, so this state cannot be produced here");
    return;
  }
  const locked = directory("locked");
  chmodSync(locked, 0o000);
  try {
    const population = casePopulation(locked);
    assert.equal(
      population.kind,
      "unreadable",
      `a directory nobody could list was answered as "${population.kind}": an unreadable directory is not an empty one`,
    );
    assert.match(population.detail, /cannot be/, `the detail does not say what could not be done: ${population.detail}`);
    assert.deepEqual(population.names, []);
  } finally {
    // Restored HERE, in a `finally`, so a failed assertion cannot leave a mode-000 directory behind for
    // the teardown to trip over.
    chmodSync(locked, 0o755);
  }
});

// ---------------------------------------------------------------------------------------
// 5. The seam the pair consumes: the lane's absolute path in the child's environment
// ---------------------------------------------------------------------------------------

test("5. runnerEnvironment exports TESTENV_LANE as an ABSOLUTE PATH and drops NODE_TEST_CONTEXT", () => {
  // The two measured facts this function exists for, both set in the input the way a runner would see
  // them: NODE_TEST_CONTEXT makes a `node --test` child SKIP every file and exit 0.
  const answer = runnerEnvironment({ NODE_TEST_CONTEXT: "child-v8" });

  assert.equal(typeof answer.TESTENV_LANE, "string", "runnerEnvironment did not export TESTENV_LANE");
  assert.ok(path.isAbsolute(answer.TESTENV_LANE), `TESTENV_LANE is not an absolute path: ${answer.TESTENV_LANE}`);
  assert.ok(
    !answer.TESTENV_LANE.startsWith("file:"),
    `TESTENV_LANE carries a URL, and no exported variable in this repository does: ${answer.TESTENV_LANE}`,
  );
  assert.ok(
    answer.TESTENV_LANE.endsWith(path.join("scenarios", "lib", "lane.mjs")),
    `TESTENV_LANE does not point at the lane library: ${answer.TESTENV_LANE}`,
  );
  assert.equal(
    "NODE_TEST_CONTEXT" in answer,
    false,
    "NODE_TEST_CONTEXT survived into the runner's environment: a node --test child would then skip every file and exit 0",
  );
});

// ---------------------------------------------------------------------------------------
// 6. The refusal is misuse (exit 2), and it names the PAIR's case directory
// ---------------------------------------------------------------------------------------

test("6. an unknown case name REFUSES with exit 2, naming the PAIR's case directory", (t) => {
  const pack = (process.env.TESTENV_PACK ?? "").trim();
  const cases = pack === "" ? "" : path.join(pack, "scenarios");
  let usable = false;
  try {
    usable =
      cases !== "" &&
      existsSync(cases) &&
      readdirSync(cases).some((name) => name.endsWith(CASE_SUFFIX));
  } catch {
    usable = false;
  }
  if (!usable) {
    t.skip(
      `no usable pair selector: TESTENV_PACK is ${pack === "" ? "not set" : `"${pack}"`} and no ${CASE_SUFFIX} file was readable there — a linked worktree has no sibling pairs/, so set TESTENV_PACK to a pair with a case to run this property`,
    );
    return;
  }

  // `main` writes its refusal to the CONSOLE (the same door the CLI uses), so the capture replaces that
  // one writer and restores it in `finally`: a failed assertion must not leave the console patched.
  const lines = [];
  const original = console.error;
  console.error = (...parts) => lines.push(parts.map(String).join(" "));
  let code;
  try {
    code = main(["run", "nonexistent"], { ...process.env });
  } finally {
    console.error = original;
  }
  const text = lines.join("\n");

  assert.equal(code, 2, `an unknown case name answered ${code}: zero cases is MISUSE (nothing ran), not a failed check (1)`);
  assert.ok(
    text.includes('there is no case "nonexistent"'),
    `the refusal does not name the case it refused: ${JSON.stringify(text)}`,
  );
  assert.ok(text.includes(cases), `the refusal does not name the PAIR's case directory ${cases}: ${JSON.stringify(text)}`);
});

// ---------------------------------------------------------------------------------------
// 7. The lane's backend Host port is DERIVED from the render through the compose door —
//    never a module constant — and an unusable mapping REFUSES with the derivation's sentence
// ---------------------------------------------------------------------------------------

/** `git init` + one commit, so the fixture pair is a real pair with a real index. */
function fixtureGit(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function fixtureCommitAll(directory) {
  fixtureGit(["init", "-q"], directory);
  fixtureGit(["-c", "user.email=case@example.com", "-c", "user.name=case", "add", "-A"], directory);
  fixtureGit(["-c", "user.email=case@example.com", "-c", "user.name=case", "commit", "-q", "-m", "the fixture"], directory);
  return fixtureGit(["rev-parse", "HEAD"], directory);
}

function fixtureWrite(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/**
 * A synthetic pair with a real descriptor, a real index and a `docker` STUB on PATH that answers ONE
 * rendered model — no daemon, no product checkout. The model is the case's to shape, so the target the
 * lane derives is the model's digit and cannot be a constant of the core.
 */
function buildLanePair(t, { backendPorts = undefined, webPorts = undefined } = {}) {
  const base = mkdtempSync(path.join(tmpdir(), "lane-door-case-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));

  const backend = path.join(base, "components", "backend");
  const frontend = path.join(base, "components", "frontend");
  for (const component of [backend, frontend]) {
    mkdirSync(component, { recursive: true });
    writeFileSync(path.join(component, "README.md"), "a component of the synthetic pair\n");
  }
  const backendSha = fixtureCommitAll(backend);
  const frontendSha = fixtureCommitAll(frontend);

  const pairRoot = path.join(base, "pair");
  mkdirSync(pairRoot, { recursive: true });
  fixtureWrite(
    pairRoot,
    "pack.yaml",
    `version: 1
root: .
classes:
  - class: stack
    doctrine: "the file compose renders, and the four files it interpolates"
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
  - class: boundary
    doctrine: "the provider stub a case calls"
    shape: "One stub directory."
    paths:
      - path: stubs/
        role: stubs-dir
  - class: closing
    doctrine: "what is built"
    shape: "One manifest."
    paths:
      - path: repositories/manifest.yaml
        role: manifest
`,
  );
  fixtureWrite(
    pairRoot,
    "docker-compose.test.yml",
    `name: fixture

include:
  - path: compose/backend.include.yml
    env_file: .env.test.backend
  - path: compose/frontend.include.yml
    env_file: .env.test.frontend
`,
  );
  fixtureWrite(pairRoot, "compose/backend.include.yml", "services:\n  alpha-api:\n    image: alpha/api\n");
  fixtureWrite(pairRoot, "compose/frontend.include.yml", "services:\n  alpha-worker:\n    image: alpha/worker\n");
  fixtureWrite(pairRoot, ".env.test.backend", "DATABASE_URL=postgres://alpha\n");
  fixtureWrite(pairRoot, ".env.test.frontend", "DATABASE_URL=postgres://alpha_fe\n");
  fixtureWrite(pairRoot, "stubs/provider/cassette.json", "{}\n");
  fixtureWrite(
    pairRoot,
    "repositories/manifest.yaml",
    `version: 1
lane: [alpha-db, alpha-api]
collector: [alpha-db, alpha-api, alpha-migrate]
components:
  backend:
    path: ${backend}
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
    path: ${frontend}
    ref: ${frontendSha}
    service: alpha-worker
    web_service: alpha-extra
    database_service: alpha-fe-db
    database: alpha_fe
    data_volume: alpha-fe-data
    volume_key: RUN_VOLUME_ALPHAFE
    port_env: ALPHA_WEB_PORT
    port_from: RUN_WEB_PORT
    database_url_keys: [DATABASE_URL]
`,
  );
  fixtureWrite(pairRoot, "scenarios/alpha-agrees.test.mjs", "// a case of the fixture pair\n");
  fixtureCommitAll(pairRoot);

  const services = { "alpha-db": { environment: { POSTGRES_DB: "alpha_test" } } };
  if (backendPorts !== undefined) services["alpha-api"] = { ports: backendPorts };
  else services["alpha-api"] = { ports: [{ target: 7777, published: "4173" }] };
  if (webPorts !== undefined) services["alpha-extra"] = { ports: webPorts };
  else services["alpha-extra"] = { ports: [{ target: 80, published: "8088" }] };
  const model = { name: "testenv", services };

  const stubDirectory = path.join(base, "stub-bin");
  mkdirSync(stubDirectory, { recursive: true });
  const log = path.join(base, "docker-calls.log");
  writeFileSync(log, "");
  const stub = path.join(stubDirectory, "docker");
  writeFileSync(
    stub,
    `#!/bin/sh
printf '%s\\n' "$*" >> ${JSON.stringify(log)}
case "$*" in
  *"config --format json"*) cat <<'__LANE_MODEL__'
${JSON.stringify(model, null, 2)}
__LANE_MODEL__
    exit 0 ;;
  *) exit 0 ;;
esac
`,
  );
  chmodSync(stub, 0o755);
  return { pairRoot, stubDirectory, log };
}

/** One `endpoints()` call in a child process, plus the docker-call count before and after a second call. */
function laneEndpointsInChild(env) {
  const script = `
import { readFileSync } from "node:fs";
const lane = await import(process.env.TESTENV_LANE);
const count = () => readFileSync(process.env.LANE_STUB_LOG, "utf8").trim().split("\\n").filter((line) => line !== "").length;
try {
  const first = lane.endpoints(process.env);
  const afterFirst = count();
  lane.endpoints(process.env);
  const afterSecond = count();
  console.log(JSON.stringify({ host: first.backend?.host ?? null, afterFirst, afterSecond }));
} catch (error) {
  console.error(error.name + ": " + error.message);
  process.exit(2);
}
`;
  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: CORE_ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env, TESTENV_LANE: LANE_LIBRARY },
  });
}

/** One `uniqueCaseToken()` call in a child process, with the same pair fixture the lane is driven against. */
function laneTokenInChild(env) {
  const script = `
const lane = await import(process.env.TESTENV_LANE);
const result = { hasFn: typeof lane.uniqueCaseToken === "function" };
try {
  result.first = lane.uniqueCaseToken("Alpha Case", process.env);
  result.second = lane.uniqueCaseToken("Alpha Case", process.env);
  result.other = lane.uniqueCaseToken("other", process.env);
  try { lane.uniqueCaseToken("", process.env); } catch (error) { result.refusal = error.name + ": " + error.message; }
} catch (error) {
  result.error = error.name + ": " + error.message;
}
console.log(JSON.stringify(result));
`;
  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: CORE_ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env, TESTENV_LANE: LANE_LIBRARY },
  });
}

test("7. the lane derives the backend Host port from the render through the compose door, caches it per process, and REFUSES with the derivation's sentence when the mapping is unusable", (t) => {
  const live = buildLanePair(t);
  const liveEnv = {
    PATH: `${live.stubDirectory}${path.delimiter}${process.env.PATH ?? ""}`,
    TESTENV_PACK: live.pairRoot,
    RUN_ID: "default",
    LANE_STUB_LOG: live.log,
  };
  delete liveEnv.NODE_TEST_CONTEXT;

  const answered = laneEndpointsInChild(liveEnv);
  assert.equal(answered.status, 0, `the lane derived its endpoints through the door: ${answered.stderr}`);
  const seen = JSON.parse(answered.stdout);
  assert.equal(
    seen.host,
    "10.213.240.10:7777",
    `the backend Host port is the TARGET THE RENDERED MAPPING DECLARES (7777), carried on the run's derived address — never a constant: ${JSON.stringify(seen)}`,
  );
  assert.equal(seen.afterFirst, 2, `one render through the door is two docker calls (the discovery render and the requested one): ${JSON.stringify(seen)}`);
  assert.equal(seen.afterSecond, seen.afterFirst, `the derived port is CACHED for the process: a second endpoints() call renders nothing: ${JSON.stringify(seen)}`);

  // The unusable mapping: the door refuses with the derivation's sentence, and the lane refuses with it.
  const broken = buildLanePair(t, { backendPorts: [] });
  const brokenEnv = {
    PATH: `${broken.stubDirectory}${path.delimiter}${process.env.PATH ?? ""}`,
    TESTENV_PACK: broken.pairRoot,
    RUN_ID: "default",
    LANE_STUB_LOG: broken.log,
  };
  delete brokenEnv.NODE_TEST_CONTEXT;
  const refused = laneEndpointsInChild(brokenEnv);
  assert.equal(refused.status, 2, `an underivable container port is MISUSE (2), not a red case: ${refused.stdout}${refused.stderr}`);
  assert.ok(refused.stderr.includes("LaneRefusal:"), `the lane REFUSES with its own error type: ${refused.stderr}`);
  assert.ok(refused.stderr.includes("the container port of service 'alpha-api' cannot be derived"), `and the sentence is the derivation's own, naming the service: ${refused.stderr}`);
  assert.ok(refused.stderr.includes("no port mapping"), `and it says why: ${refused.stderr}`);
});

test("8. uniqueCaseToken mints one opaque whitespace-free slug-safe token per call, derived from the run identity and label, and refuses an empty label", (t) => {
  const live = buildLanePair(t);
  const env = {
    PATH: `${live.stubDirectory}${path.delimiter}${process.env.PATH ?? ""}`,
    TESTENV_PACK: live.pairRoot,
    RUN_ID: "default",
    LANE_STUB_LOG: live.log,
  };
  delete env.NODE_TEST_CONTEXT;

  const answered = laneTokenInChild(env);
  assert.equal(answered.status, 0, `uniqueCaseToken ran in the child: ${answered.stderr}`);
  const result = JSON.parse(answered.stdout);
  assert.equal(result.hasFn, true, "the lane exports uniqueCaseToken(label, env)");
  assert.equal(result.error, undefined, `uniqueCaseToken threw: ${result.error}`);
  for (const token of [result.first, result.second, result.other]) {
    assert.match(token, /^[a-z0-9-]+$/, `a case token must be whitespace-free and slug-safe: ${JSON.stringify(token)}`);
  }
  assert.match(result.first, /^testenv-default-alpha-case-\d+-\d+$/, `the token derives from the run identity and the slugged label: ${result.first}`);
  assert.notEqual(result.first, result.second, "two calls with the same label must still mint different tokens");
  assert.notEqual(result.first, result.other, "two labels must mint different tokens");
  assert.match(result.refusal ?? "", /LaneRefusal: uniqueCaseToken\(\) needs a label/, `an empty label is refused: ${result.refusal}`);
});
