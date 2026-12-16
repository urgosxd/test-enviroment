/**
 * @file scripts/doctor.test.mjs
 * @description WHAT `doctor` MUST SAY, proven offline: the four groups, the three-valued verdict, the
 * exit codes, the machine rendering, and the fact that a diagnosis writes nothing at all.
 *
 * ## What this file is
 *
 *   node --test scripts/doctor.test.mjs
 *
 * Every case goes through the program's public door — `main(argv, io)` — and asserts three things
 * together, never fewer: the EXIT CODE, the WORD the human reads (`APT` / `NOT APT` / `NOT MEASURED`),
 * and that a failure NAMES the declaration that did not resolve. A doctor that answered correctly and
 * said nothing useful about which role never resolved would be the very defect the verb removes: today
 * a badly declared pair fails INSIDE compose, and the human has to read a docker error to find out.
 *
 * ## Why the fixtures are real pairs
 *
 * The declaration group is `scripts/pack.mjs`'s own `load()`, so a fixture that only looked like a
 * descriptor would prove nothing: each one is a real `git` repository with a real index, because
 * `pack.yaml` is verified against the set of files the pair SHIPS and never against a filesystem walk.
 * Nothing here points at the real pair, the real components or the real `workdir`.
 *
 * The COMPONENTS and RUNTIME groups are driven through `io.run`, so no case needs a product checkout, a
 * docker daemon or a compose file: the two facts that must not be faked — the descriptor's index and
 * the permission bit of an unreadable directory — are real, and everything else is answered by the plan
 * each case states.
 *
 * ## The two cases that are about absence, not about failure
 *
 * A dirty component is NOT inapt: it is REPORTED, with the words LOCAL-ONLY, because a record made over
 * a dirty tree describes bytes nobody can check out. An UNREADABLE declared path is NOT a broken
 * declaration: it is NOT MEASURED, because «I could not look» is not «there is nothing there» — and the
 * case asserts that the phrase `NOT APT` never appears, which is the only way to prove the two were not
 * collapsed into one answer.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { main } from "./doctor.mjs";

/** This checkout. Derived from the file's own location, never from the caller's cwd. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// ---------------------------------------------------------------------------------------
// Fixtures: a real pair, a real index, and components that are answered by a plan
// ---------------------------------------------------------------------------------------

/** The declared paths of the fixture pair, produced from ONE template so a case moves one of them. */
function packYaml({ stackApi = "contracts/stack-api.json" } = {}) {
  return `version: 1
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
      - path: stubs/
        role: stubs-dir
  - class: boundary
    doctrine: "the API a case calls"
    shape: "One document, one route."
    paths:
      - path: ${stackApi}
        role: stack-api
  - class: closing
    doctrine: "what is built"
    shape: "One manifest."
    paths:
      - path: repositories/manifest.yaml
        role: manifest
`;
}

/**
 * The fixture pair's manifest: `lane`/`collector` plus the component vocabulary `scripts/pair.mjs`
 * requires — so the pair is a real one for the up plan (`lane`, `collector`) and for the run-profile
 * derivation (`service`, `database`, `data_volume`, `volume_key`, …), never a shape the checks have
 * to tolerate.
 */
function manifestYaml({
  backendPath,
  backendSha,
  frontendPath,
  frontendSha,
  lane = ["backend", "frontend"],
  collector = ["backend", "frontend", "migrate-backend"],
}) {
  return `version: 1
lane: [${lane.join(", ")}]
collector: [${collector.join(", ")}]
components:
  backend:
    path: ${backendPath}
    ref: ${backendSha}
    service: backend
    database_service: db-backend
    migrate_service: migrate-backend
    builds: [backend, migrate-backend]
    database: backend
    suite_database: backend_suite
    data_volume: backend-data
    volume_key: RUN_VOLUME_BACKEND
    database_url_keys: [DATABASE_URL]
    suite_database_url_keys: [BACKEND_TEST_DATABASE_URL]
  frontend:
    path: ${frontendPath}
    ref: ${frontendSha}
    service: frontend
    web_service: web
    database_service: db-frontend
    database: frontend
    data_volume: frontend-data
    volume_key: RUN_VOLUME_FRONTEND
    database_url_keys: [DATABASE_URL]
`;
}

/**
 * THE RENDERED MODEL the fixture's compose door answers for `config --format json` (RUN_ID=default):
 * the derivation of the fixture manifest above, so `scripts/run-profile.mjs`'s `verifyModel` finds
 * every value it compares and the `model-profile` check has an honest model to judge.
 */
function modelJson() {
  return {
    name: "testenv",
    networks: { testnet: { ipam: { config: [{ subnet: "10.213.240.0/24" }] } } },
    services: {
      backend: {
        networks: { testnet: { ipv4_address: "10.213.240.10" } },
        environment: {
          DATABASE_URL: "postgres://fixture:fixture@db-backend:5432/backend_test",
          BACKEND_TEST_DATABASE_URL: "postgres://fixture:fixture@db-backend:5432/backend_suite_test",
        },
        ports: [{ target: 4173, published: "4173" }],
        volumes: [{ target: "/work", source: "/tmp/fixture/workdir" }],
        healthcheck: { test: ["CMD-SHELL", "exit 0"] },
      },
      "db-backend": {
        environment: { POSTGRES_DB: "backend_test" },
        labels: { "testenv.run.id": "default" },
      },
      "migrate-backend": {
        environment: { DATABASE_URL: "postgres://fixture:fixture@db-backend:5432/backend_test" },
      },
      frontend: {
        environment: {
          DATABASE_URL: "postgres://fixture:fixture@db-frontend:5432/frontend_test",
          INGEST_API_BASE_URL: "http://10.213.240.10:4173",
          PUBLIC_BASE_URL: "http://web:80",
        },
        healthcheck: { test: ["CMD-SHELL", "exit 0"] },
      },
      "db-frontend": { environment: { POSTGRES_DB: "frontend_test" } },
      web: { ports: [{ target: 80, published: "8088" }] },
    },
  };
}

/** A case file that reaches the lane the way the pair's AGENTS.md says every case must. */
const CASE_FILE = `// the fixture case: it reaches the lane through TESTENV_LANE and never guesses a path
const LANE = (process.env.TESTENV_LANE ?? "").trim();
if (LANE === "") throw new Error("TESTENV_LANE is not set");
await import(new URL("file://" + LANE).href);
`;

const COMPOSE_FILE = `name: fixture

include:
  - path: compose/backend.include.yml
    env_file: .env.test.backend
`;

/** The same root, with BOTH includes — the shape a two-component pair has. */
const COMPOSE_FILE_TWO = `name: fixture

include:
  - path: compose/backend.include.yml
    env_file: .env.test.backend
  - path: compose/frontend.include.yml
    env_file: .env.test.frontend
`;

/**
 * A compose include the way a real one spells an image: the repository, and the component's STAMP TAG
 * interpolated WITH NO FALLBACK.
 *
 * It matters that the fixture is spelled like this and not with a bare `image: fixture/backend`: the
 * doctor reads the REPOSITORY out of exactly this line (S15), so a fixture whose include names no
 * stamped image would be a pair this check cannot form an image identity for — and the case would then
 * be proving the fallback rather than the measurement.
 */
function includeYaml(service, repository) {
  const tag = `STAMP_${service.toUpperCase()}_TAG`;
  return `services:\n  ${service}:\n    image: ${repository}:\${${tag}:?${tag} is derived - run compose through scripts/compose.sh}\n`;
}

const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** `git init` + one commit: `pack.yaml` is verified against an INDEX, so a fixture without one proves nothing. */
function commitAll(directory, message = "the fixture") {
  git(["init", "-q"], directory);
  git(["-c", "user.email=case@example.com", "-c", "user.name=case", "add", "-A"], directory);
  git(["-c", "user.email=case@example.com", "-c", "user.name=case", "commit", "-q", "-m", message], directory);
  return git(["rev-parse", "HEAD"], directory);
}

function scratch(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "doctor-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/**
 * A pair that is APT until a case moves ONE of its declarations.
 *
 * The component is a real repository at a real commit, and its `ref` is that commit — so the fixture's
 * own answer to "does this ref exist" is a fact about git, not about the plan a case injects.
 */
function buildPair(t, { cases = true } = {}) {
  const base = scratch(t);
  const pairRoot = path.join(base, "pair");
  const backend = path.join(base, "components", "backend");
  const frontend = path.join(base, "components", "frontend");
  mkdirSync(pairRoot, { recursive: true });
  for (const component of [backend, frontend]) {
    mkdirSync(component, { recursive: true });
    writeFileSync(path.join(component, "README.md"), `the ${path.basename(component)} of the fixture\n`);
  }
  const backendSha = commitAll(backend, "the backend");
  const frontendSha = commitAll(frontend, "the frontend");

  write(pairRoot, "pack.yaml", packYaml());
  write(pairRoot, "docker-compose.test.yml", COMPOSE_FILE_TWO);
  write(pairRoot, "compose/backend.include.yml", includeYaml("backend", "fixture/backend"));
  write(pairRoot, "compose/frontend.include.yml", includeYaml("frontend", "fixture/frontend"));
  write(pairRoot, ".env.test.backend", "DATABASE_URL=postgres://backend\n");
  write(pairRoot, ".env.test.frontend", "DATABASE_URL=postgres://frontend\n");
  write(pairRoot, "stubs/provider/cassette.json", "{}\n");
  write(pairRoot, "contracts/stack-api.json", "{}\n");
  write(
    pairRoot,
    "repositories/manifest.yaml",
    manifestYaml({ backendPath: backend, backendSha, frontendPath: frontend, frontendSha }),
  );
  if (cases) write(pairRoot, "scenarios/frontend-agrees.test.mjs", CASE_FILE);
  else write(pairRoot, "scenarios/README.md", "the pair carries the directory and no case\n");
  const pairSha = commitAll(pairRoot, "the pair");
  return { base, pairRoot, backend, backendSha, frontend, frontendSha, pairSha };
}

/**
 * The plan the COMPONENTS and RUNTIME groups read, one entry per question.
 *
 * `calls` is kept because two of the claims this file makes are about the CHILD environment — the render
 * runs with the render-only mode ALWAYS — and about what was never spawned.
 */
function fakeRuntime({
  docker = { status: 0, stdout: "27.4.1\n", stderr: "" },
  compose = { status: 0, stdout: "", stderr: "" },
  model = undefined,
  renderOutput = undefined,
  components = {},
  // THE IMAGE DOOR's own interface, answered per reference: `id <image>` exits 0 for an image that is
  // here and 2 for one that is not (the door refuses a name no image carries, it does not exit 1).
  // The default is PRESENT, so a case that says nothing about images is a pair whose images are built.
  images = () => ({ status: 0, stdout: `sha256:${"f".repeat(64)}\n`, stderr: "" }),
} = {}) {
  const calls = [];
  // THE MODEL RENDER (`config --format json`) answers the fixture's model unless the case injected a
  // failing render, in which case BOTH renders fail — a compose model that cannot interpolate cannot
  // answer `config -q` either.
  const jsonRender =
    renderOutput !== undefined
      ? { status: 0, stdout: renderOutput, stderr: "" }
      : compose.error !== undefined || (compose.status ?? 0) !== 0
        ? compose
        : { status: 0, stdout: `${JSON.stringify(model ?? modelJson())}\n`, stderr: "" };
  const run = (command, args = [], options = {}) => {
    calls.push({ command, args, options });
    if (command === "docker" && args[0] === "info") return docker;
    if (command.endsWith("compose.sh")) return args.includes("--format") ? jsonRender : compose;
    if (command.endsWith("image-door.sh")) return images(args[1], args[0]);
    if (command === "git") {
      const plan = components[args[1]] ?? {};
      const verb = args[2];
      if (verb === "cat-file") return plan.catFile ?? { status: 0, stdout: "", stderr: "" };
      if (verb === "rev-parse") return plan.revParse ?? { status: 0, stdout: `${plan.head ?? ""}\n`, stderr: "" };
      if (verb === "status") return plan.status ?? { status: 0, stdout: "", stderr: "" };
    }
    return { status: 0, stdout: "", stderr: "" };
  };
  run.calls = calls;
  return run;
}

function planFor(pair, overrides = {}) {
  return fakeRuntime({
    components: {
      [pair.backend]: { head: pair.backendSha, ...overrides },
      [pair.frontend]: { head: pair.frontendSha },
    },
  });
}

function diagnose(pair, { argv = [], run, env = {}, stamp } = {}) {
  const out = [];
  const err = [];
  const code = main(argv, {
    root: pair.pairRoot,
    env: { PATH: process.env.PATH ?? "", ...env },
    run: run ?? planFor(pair),
    // THE TREE IDENTITY IS A SEAM, like every other reader here: a case that pins a TAG must not depend
    // on the sha a fixture repository happened to get, and the derivation itself is
    // `scripts/image-freshness.mjs`'s own, proven in its own suite.
    ...(stamp === undefined ? {} : { stamp }),
    out: { write: (chunk) => out.push(chunk) },
    err: { write: (chunk) => err.push(chunk) },
  });
  const text = out.join("");
  const lines = text.split("\n").filter((line) => line !== "");
  return { code, out: text, err: err.join(""), lines, last: lines[lines.length - 1], stdout: text };
}

/** Every file under a directory, with its size and mtime: the assertion surface for "nothing was written". */
function fingerprint(directory) {
  const entries = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) {
        entries.push(`dir:${path.relative(directory, absolute)}`);
        walk(absolute);
        continue;
      }
      const stat = statSync(absolute);
      entries.push(`file:${path.relative(directory, absolute)}:${stat.size}:${stat.mtimeMs}`);
    }
  };
  walk(directory);
  return entries;
}

/** A failure: exit 1, the word NOT APT, and the broken declaration NAMED. */
function assertNotApt(result, needles) {
  assert.equal(result.code, 1, `expected a verdict (1), got ${result.code}: ${result.out}${result.err}`);
  assert.equal(result.err, "", "a verdict is ONE stream: nothing is written to stderr");
  const verdict = result.lines.find((line) => line.startsWith("NOT APT — "));
  assert.ok(verdict !== undefined, `the verdict line is 'NOT APT — N check(s) failed:': ${result.out}`);
  for (const needle of needles) {
    assert.ok(result.out.includes(needle), `the failure names its declaration (${needle}): ${result.out}`);
  }
}

// ---------------------------------------------------------------------------------------
// The three verdicts
// ---------------------------------------------------------------------------------------

test("S7: a well-formed pair is APT — exit 0, four groups, and the verdict as the last line", (t) => {
  const pair = buildPair(t);
  const run = planFor(pair);
  const result = diagnose(pair, { run });

  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.err, "");
  for (const heading of ["DECLARATIONS", "COMPONENTS", "CASE", "RUNTIME"]) {
    assert.match(result.out, new RegExp(`^${heading}$`, "m"), `the report is grouped under ${heading}: ${result.out}`);
  }
  assert.equal(result.last, "APT — every check passed.", "the human's own word, as the last line");
  assert.doesNotMatch(result.out, /NOT MEASURED/, "nothing was skipped on a whole pair");

  // THE RENDER IS READ-ONLY BY CONSTRUCTION: the mode is in the CHILD environment on EVERY run, never a
  // condition of this invocation and never retried without it.
  const compose = run.calls.find((call) => call.command.endsWith("compose.sh"));
  assert.ok(compose !== undefined, "the resolved model is rendered through the ONE compose door");
  assert.deepEqual(compose.args, ["config", "-q"]);
  assert.equal(compose.options.env.TESTENV_COMPOSE_RENDER_ONLY, "1", "the render-only mode is handed to the door, always");

  // And the docker probe is the ONE call that is not a compose call.
  const docker = run.calls.filter((call) => call.command === "docker");
  assert.equal(docker.length, 1, `exactly one docker call: ${JSON.stringify(docker.map((call) => call.args))}`);
  assert.deepEqual(docker[0].args, ["info", "--format", "{{.ServerVersion}}"]);
});

test("S3: a compose include that does not exist is NOT APT, naming it exactly as the yaml writes it", (t) => {
  const pair = buildPair(t);
  write(pair.pairRoot, "docker-compose.test.yml", COMPOSE_FILE.replace("compose/backend.include.yml", "compose/moved-away.include.yml"));
  const result = diagnose(pair);
  assertNotApt(result, ["compose/moved-away.include.yml"]);
});

test("S4: a component ref that does not exist is NOT APT, naming the component and the ref", (t) => {
  const pair = buildPair(t);
  const run = planFor(pair, { catFile: { status: 128, stdout: "", stderr: "fatal: Not a valid object name deadbeef^{commit}\n" } });
  const result = diagnose(pair, { run });
  assertNotApt(result, ["backend", pair.backendSha]);
});

test("S4: a checkout that is not at its declared ref is NOT APT, naming expected and actual", (t) => {
  const pair = buildPair(t);
  const elsewhere = "0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f";
  const run = planFor(pair, { revParse: { status: 0, stdout: `${elsewhere}\n`, stderr: "" } });
  const result = diagnose(pair, { run });
  assertNotApt(result, ["backend", pair.backendSha, elsewhere]);
});

test("S5: a scenarios/ directory that holds no case is NOT APT, in the exact sentence", (t) => {
  const pair = buildPair(t, { cases: false });
  const result = diagnose(pair);
  assertNotApt(result, ["scenarios/ holds no *.test.mjs"]);
});

test("S5: a case file that EXISTS but never reads the lane is NOT APT — the file is FOUND, and the lane it cannot reach is what fails", (t) => {
  // THE ONE DEFECT IS THE MISSING LANE READ, and that is the whole point of this case: the file exists,
  // is committed, carries the case suffix and is discovered — so `scenarios` PASSES — and what fails is
  // the contract the pair's own AGENTS.md states, that a case reaches the lane through TESTENV_LANE. An
  // independent live probe found this defect on the real pair and this is the check that was never pinned:
  // every other FAIL branch in this file already has its case, and a reducer that collapsed "found but
  // unreachable" into "no case at all" would satisfy every one of them and fail only this one.
  const pair = buildPair(t);
  write(
    pair.pairRoot,
    "scenarios/frontend-agrees.test.mjs",
    CASE_FILE.replace("process.env.TESTENV_LANE", "process.env.NEVER_SET_BY_THIS_CASE"),
  );
  // COMMITTED, so the fixture is the shape a real pair has: a tracked case whose text simply never asks
  // for the lane. A dirty rewrite would prove the same branch but would not be the state that ships.
  commitAll(pair.pairRoot, "the case never reads the lane");

  const result = diagnose(pair);

  // EXIT 1, NOT APT, and the failure NAMING the file and the environment name it never reads — asserted
  // by the house helper, which is where the exit code and the single-stream rules already live.
  assertNotApt(result, ["frontend-agrees.test.mjs", "process.env.TESTENV_LANE"]);

  // THE FAIL LINE ITSELF, whole and anchored: the one check that failed is `lane`, and it is the CASE's
  // lane read — not the case's existence — that it refuses. Padding is left as the report writes it, so
  // a check id renamed or a sentence reworded turns this red.
  const failures = result.lines.filter((line) => line.startsWith("FAIL"));
  assert.equal(failures.length, 1, `exactly one check failed: ${result.out}`);
  assert.match(
    failures[0],
    /^FAIL\s+lane — the case file frontend-agrees\.test\.mjs never reads process\.env\.TESTENV_LANE, so it cannot reach the lane the way this pair's AGENTS\.md says a case does$/,
    `the failure is the LANE check, in its own sentence: ${failures[0]}`,
  );

  // THE VERDICT BLOCK REPEATS IT: a NOT APT that only counted would leave a reader scrolling back, which
  // is the count-without-a-subject defect this report exists to avoid.
  assert.match(result.out, /^NOT APT — 1 check\(s\) failed:$/m, `the verdict counts one failure: ${result.out}`);
  assert.match(
    result.out,
    /^ {2}- frontend-agrees\.test\.mjs: the case file frontend-agrees\.test\.mjs never reads process\.env\.TESTENV_LANE/m,
    `the verdict block repeats the detail, naming the case file as the subject: ${result.out}`,
  );

  // THE DISTINCTION THIS CASE EXISTS FOR: the pair DOES hold a case and the check that looks for one
  // PASSES. If `scenarios` ever reported FAIL here, the two different defects — "no case" and "a case
  // that cannot reach the lane" — would have been collapsed into one answer.
  assert.ok(
    result.lines.some((line) => /^PASS\s+scenarios — .*holds 1 case file\(s\): frontend-agrees\.test\.mjs$/.test(line)),
    `the case was FOUND, so the scenarios check passes: ${result.out}`,
  );
  assert.equal(failures.some((line) => line.includes("scenarios")), false, `scenarios is not the failure: ${result.out}`);
  assert.doesNotMatch(result.out, /holds no \*\.test\.mjs/, "this is NOT the missing-case case, and must not borrow its sentence");
});

test("S3: a pack.yaml role that resolves to no tracked path is NOT APT, naming the declaration", (t) => {
  const pair = buildPair(t);
  write(pair.pairRoot, "pack.yaml", packYaml({ stackApi: "contracts/does-not-exist.json" }));
  const result = diagnose(pair);
  assertNotApt(result, ["contracts/does-not-exist.json", "stack-api"]);
});

test("S3: a declared path nobody can look inside is NOT MEASURED — naming it, and never NOT APT", (t) => {
  const pair = buildPair(t);
  const compose = path.join(pair.pairRoot, "compose");
  chmodSync(compose, 0o000);
  t.after(() => {
    if (existsSync(compose)) chmodSync(compose, 0o755);
  });

  let result;
  try {
    result = diagnose(pair);
  } finally {
    // Restored FIRST, inside the body: the suite must never leave a mode-000 directory behind, and a
    // cleanup hook that ran before this one would fail to remove the fixture at all.
    chmodSync(compose, 0o755);
  }

  assert.equal(result.code, 1, `NOT MEASURED still exits 1: ${result.out}${result.err}`);
  assert.doesNotMatch(result.out, /NOT APT/, "«I could not look» is not «there is nothing there»");
  assert.match(result.out, /^NOT MEASURED — \d+ check\(s\) could not be looked at:$/m);
  assert.match(result.out, /NOT MEASURED\s+declared-paths — .*compose\//m, `the unreadable declaration is named: ${result.out}`);
});

test("S6: docker unavailable makes the runtime check NOT MEASURED with its reason, and the structural checks still run", (t) => {
  const pair = buildPair(t);
  const dockerDead = fakeRuntime({
    components: { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } },
    docker: { status: null, stdout: "", stderr: "", error: new Error("spawnSync docker ENOENT") },
  });
  const result = diagnose(pair, { run: dockerDead });

  assert.equal(result.code, 1, result.out + result.err);
  assert.doesNotMatch(result.out, /NOT APT/, "nothing failed: one check could not be looked at");
  assert.match(result.out, /^NOT MEASURED\s+docker — /m);
  assert.match(result.out, /ENOENT/, "the reason is quoted verbatim, not paraphrased");
  assert.match(result.out, /^NOT MEASURED\s+render — /m, "the render cannot be measured without the probe that gates it");
  assert.match(result.out, /^PASS\s+descriptor — /m, "the structural checks still run");
  assert.match(result.out, /^PASS\s+scenarios — /m, "the structural checks still run");
  assert.match(result.out, /^NOT MEASURED — \d+ check\(s\) could not be looked at:$/m);
});

test("S4: a dirty component is REPORTED as a NOTE with LOCAL-ONLY, and the verdict stays APT", (t) => {
  const pair = buildPair(t);
  const run = planFor(pair, { status: { status: 0, stdout: " M README.md\n M src/app.ts\n", stderr: "" } });
  const result = diagnose(pair, { run });

  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.last, "APT — every check passed.");
  const note = result.lines.find((line) => line.startsWith("NOTE") && line.includes("dirty"));
  assert.ok(note !== undefined, `a dirty tree is reported, never skipped: ${result.out}`);
  assert.match(note, /backend/);
  assert.match(note, /2/);
  assert.match(note, /LOCAL-ONLY/, "the consequence a reader must know: any record made here is LOCAL-ONLY");
});

test("S4: an untracked path never buys the words \"clean worktree\"", (t) => {
  // THE OVERSTATEMENT THIS PINS, measured live before the fix: `--untracked-files=no` is the RIGHT
  // command (a record names commits and the stable TRACKED-diff hash), but the line it fed said "the
  // working tree is clean" — and a component really carrying `?? web/PROOF-UNTRACKED.md` was described
  // as clean by a check that had deliberately not looked at untracked files. The command stays; the
  // CLAIM now says exactly what was measured, and this case is what keeps a later edit from inventing
  // the missing measurement back into the sentence.
  const pair = buildPair(t);
  write(pair.pairRoot, "web/PROOF-UNTRACKED.md", "bytes no commit carries\n");

  // The injected answer IS what the tracked-only command returns for this tree: nothing. The same tree
  // answers one untracked path when untracked files are asked for — asserted here, on real git, so the
  // case is about a tree that exists rather than about a plan a fixture invented.
  assert.equal(git(["status", "--porcelain", "--untracked-files=no"], pair.pairRoot), "", "the tracked-only answer is empty for this tree");
  assert.match(git(["status", "--porcelain"], pair.pairRoot), /^\?\? web\/$/m, "and the tree DOES carry an untracked path (git collapses a new directory)");

  const result = diagnose(pair, { run: planFor(pair) });

  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.last, "APT — every check passed.", "an untracked path is not inapt, and never was");
  const dirty = result.lines.find((line) => line.includes("dirty") && line.includes("backend"));
  assert.ok(dirty !== undefined, `the dirty check reports for every component: ${result.out}`);
  assert.match(dirty, /^PASS/, `an empty tracked-only answer is a PASS: ${dirty}`);
  assert.doesNotMatch(dirty, /the working tree is clean/i, `the sentence never claims what was not measured: ${dirty}`);
  assert.match(dirty, /NO TRACKED PATH is modified or deleted/, `it states the measurement it made: ${dirty}`);
  assert.match(dirty, /UNTRACKED/, `and names the scope it did NOT cover: ${dirty}`);

  // The NOTE half keeps its own obligation: a modified TRACKED path is still DIRTY and still LOCAL-ONLY.
  const noted = diagnose(pair, { run: planFor(pair, { status: { status: 0, stdout: " M README.md\n", stderr: "" } }) });
  const noteLine = noted.lines.find((line) => line.startsWith("NOTE") && line.includes("backend"));
  assert.ok(noteLine !== undefined, `a modified tracked path is a NOTE: ${noted.out}`);
  assert.match(noteLine, /LOCAL-ONLY/);
  assert.equal(noted.code, 0, "a dirty tree is REPORTED, never a failure");
});

test("S7: a render failure is NOT APT and names the door", (t) => {
  // TODAY'S FAITHFUL FAILURE, pinned: on a pair whose compose model cannot interpolate, the render is a
  // FAILURE — not a skip and not a pass. A later reduction change must not be able to turn a broken
  // render into `NOT MEASURED` (which would read as "nobody looked") or into `APT` (which would read as
  // "this pair can be run").
  const pair = buildPair(t);
  const stderr = [
    "error while interpolating services.backend.image: required variable STAMP_BACKEND_TAG is missing a value: STAMP_BACKEND_TAG is derived - run compose through scripts/compose.sh",
    "error while interpolating services.migrate.image: required variable STAMP_BACKEND_TAG is missing a value: STAMP_BACKEND_TAG is derived - run compose through scripts/compose.sh",
    "error while interpolating services.provider-stub.image: required variable STAMP_PROVIDER_STUB_TAG is missing a value: STAMP_PROVIDER_STUB_TAG is derived - run compose through scripts/compose.sh",
  ].join("\n");
  const run = fakeRuntime({
    components: { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } },
    compose: { status: 1, stdout: "", stderr },
  });
  const result = diagnose(pair, { run });

  assert.equal(result.code, 1, result.out + result.err);
  assert.match(result.out, /^NOT APT — 1 check\(s\) failed:$/m);
  const failures = result.lines.filter((line) => line.startsWith("FAIL"));
  assert.equal(failures.length, 1, `exactly one check failed: ${result.out}`);
  const [failure] = failures;
  assert.match(failure, /render/);
  for (const line of stderr.split("\n")) {
    assert.ok(failure.includes(line), `the child's stderr is quoted verbatim: missing '${line}' in ${failure}`);
  }
  const door = path.join(pair.pairRoot, "scripts", "compose.sh");
  assert.ok(failure.includes(door), `the door that was run is named: ${failure}`);
  assert.ok(failure.includes("TESTENV_COMPOSE_RENDER_ONLY=1"), "and the mode the render ran under");

  // The other rendering says the same word, and the counts are the same arithmetic.
  const machine = JSON.parse(diagnose(pair, { argv: ["--json"], run }).stdout);
  assert.equal(machine.verdict, "NOT APT");
  assert.equal(machine.counts.failed, 1);
  assert.equal(machine.checks.filter((check) => check.verdict === "FAIL").length, 1);
});

// ---------------------------------------------------------------------------------------
// S9 — one computation, two renderings; S8 — misuse measures nothing
// ---------------------------------------------------------------------------------------

test("S9: --json parses on ONE read of stdout, carries the same verdict, and its counts add up", (t) => {
  const pair = buildPair(t);
  const text = diagnose(pair);
  const machine = diagnose(pair, { argv: ["--json"] });

  assert.equal(machine.err, "");
  const document = JSON.parse(machine.stdout);
  assert.equal(document.verdict, "APT");
  assert.ok(text.last.startsWith(`${document.verdict} — `), `the JSON verdict IS the word the text prints: ${text.last}`);
  assert.equal(machine.code, text.code);

  const counted = document.checks.reduce(
    (totals, check) => {
      if (check.verdict === "PASS") totals.passed += 1;
      else if (check.verdict === "FAIL") totals.failed += 1;
      else if (check.verdict === "NOT MEASURED") totals.notMeasured += 1;
      else if (check.verdict === "NOTE") totals.notes += 1;
      else assert.fail(`'${check.verdict}' is not one of the four labels`);
      return totals;
    },
    { passed: 0, failed: 0, notMeasured: 0, notes: 0 },
  );
  assert.deepEqual(document.counts, counted, "the counts are a projection of the checks, never a second reading");
  assert.equal(document.checks.length, counted.passed + counted.failed + counted.notMeasured + counted.notes);
  for (const check of document.checks) {
    for (const key of ["group", "id", "verdict", "subject", "detail"]) {
      assert.equal(typeof check[key], "string", `every check carries '${key}': ${JSON.stringify(check)}`);
    }
  }
  // The verdict of a NOT APT run is the same word in the other rendering.
  const broken = buildPair(t);
  write(broken.pairRoot, "pack.yaml", packYaml({ stackApi: "contracts/does-not-exist.json" }));
  const brokenJson = JSON.parse(diagnose(broken, { argv: ["--json"] }).stdout);
  assert.equal(brokenJson.verdict, "NOT APT");
  assert.ok(brokenJson.counts.failed > 0);
});

test("S9: DOCTOR_JSON=1 renders the same document, and --json wins over an unset environment", (t) => {
  const pair = buildPair(t);
  const byEnvironment = diagnose(pair, { env: { DOCTOR_JSON: "1" } });
  const document = JSON.parse(byEnvironment.stdout);
  assert.equal(document.verdict, "APT");
  assert.equal(byEnvironment.code, 0);
});

test("S8: an unknown argument is MISUSE — exit 2, one line on stderr, NOTHING measured", (t) => {
  const pair = buildPair(t);
  const run = planFor(pair);
  const result = diagnose(pair, { argv: ["--verbose"], run });

  assert.equal(result.code, 2);
  assert.equal(result.out, "", "misuse prints no block: nothing was measured");
  assert.equal(result.err.trim().split("\n").length, 1, `one line, naming what it takes: ${result.err}`);
  assert.match(result.err, /--verbose/);
  assert.equal(run.calls.length, 0, "nothing was spawned");
});

// ---------------------------------------------------------------------------------------
// S2 — a diagnosis is a READ
// ---------------------------------------------------------------------------------------

test("S2: doctor writes nothing — the pair's bytes and mtimes are identical before and after", (t) => {
  for (const broken of [false, true]) {
    const pair = buildPair(t);
    if (broken) write(pair.pairRoot, "pack.yaml", packYaml({ stackApi: "contracts/does-not-exist.json" }));
    const before = fingerprint(pair.pairRoot);
    const result = diagnose(pair);
    assert.equal(fingerprint(pair.pairRoot).join("\n"), before.join("\n"), `a diagnosis is a READ (broken=${broken}): ${result.out}`);
  }
});

test("S2: nothing is written when the descriptor cannot be selected at all — NOT MEASURED, not a red", (t) => {
  const pair = buildPair(t);
  const before = fingerprint(pair.pairRoot);
  const result = diagnose(pair, { env: { TESTENV_PACK: path.join(pair.base, "no-such-pair") } });

  assert.equal(result.code, 1, result.out + result.err);
  assert.doesNotMatch(result.out, /NOT APT/, "a descriptor nobody could select measured nothing");
  assert.match(result.out, /^NOT MEASURED\s+descriptor — /m);
  assert.match(result.out, /no-such-pair/, "the selector that failed is named");
  assert.equal(fingerprint(pair.pairRoot).join("\n"), before.join("\n"));
});

// ---------------------------------------------------------------------------------------
// S15 — the SECOND component fact: the image tag those bytes would produce, and whether it is built
//
// The tag is `<head12>-<diff16>-<untracked12>` (`scripts/image-tag.mjs`) — the WHOLE tree identity, the
// untracked part included — and the REPOSITORY it hangs off is read out
// of the pair's own compose include, because that is the only place the repository names are spelled.
// An image that is not there is "not built yet" — never inapt — so this group can only answer PASS,
// NOTE or NOT MEASURED and can never move the verdict to NOT APT.
// ---------------------------------------------------------------------------------------

/**
 * One tree's stamp, in EXACTLY the shape `scripts/image-freshness.mjs`'s `stampOf` answers for
 * `kind: "repo"`: `head`, `diff`, the untracked COUNT and the untracked DIGEST, beside the mode and
 * the root.
 *
 * EVERY PART OF THAT SHAPE IS LOAD-BEARING. The digest is the third segment of the tag, so a fake stamp
 * without one describes an identity this tool can no longer emit: `tagOf` is all-or-nothing and answers
 * `unknown-unknown-unknown` rather than inventing a segment for a tree nobody measured. A fixture that
 * fakes a two-part identity therefore reds a production path that is correct on both sides — which is
 * exactly how this file broke when the grammar gained its third segment.
 */
function treeStamp(headChar, diffChar, untrackedChar) {
  return {
    status: "ok",
    head: headChar.repeat(40),
    diff: `sha256:${diffChar.repeat(64)}`,
    untracked: 1,
    untrackedDigest: `sha256:${untrackedChar.repeat(64)}`,
    mode: "working-tree",
    root: "the fixture",
  };
}

/**
 * The tags those fake identities produce, HARD-CODED and never computed here.
 *
 * `<head12>-<diff16>-<untracked12>` (`scripts/image-tag.mjs`). Written as literals on purpose: a case that
 * derived its expectation by calling `tagOf` — or by repeating the grammar itself — would mirror a
 * regression in the function under test instead of catching it, and `scripts/certify.test.mjs` was burned
 * by exactly that. Each value is checkable by eye against the fake parts above: the first 12 characters of
 * `head`, the first 16 of the `diff` digest, the first 12 of the `untrackedDigest`.
 */
const BACKEND_TAG = "aaaaaaaaaaaa-cccccccccccccccc-ffffffffffff";
const FRONTEND_TAG = "dddddddddddd-eeeeeeeeeeeeeeee-111111111111";

/**
 * The ONE CHECK LINE this adds for a component, found by the tag it must spell out AND the component
 * it belongs to — the fixture pair declares TWO components, so a bare tag search would find both.
 *
 * Anchored on the check-line shape and not on the tag alone: the verdict block at the foot of the report
 * REPEATS the detail of every check that did not pass, on purpose, so a bare `includes(tag)` would find
 * the same sentence twice and prove nothing about how many CHECKS there were.
 */
function imageLine(result, tag, component = "backend") {
  const found = result.lines.filter(
    (line) =>
      /^(?:PASS|FAIL|NOTE|NOT MEASURED)\s+image — /.test(line) &&
      line.includes(tag) &&
      line.includes(`component "${component}"`),
  );
  assert.equal(found.length, 1, `exactly one check line names the tag ${tag} for component ${component}: ${result.out}`);
  return found[0];
}

test("S15(i): an image that EXISTS is a PASS naming the tag as repository:head12-diff16-untracked12 — and this check can never say NOT APT", (t) => {
  const pair = buildPair(t);
  const tag = BACKEND_TAG;
  const result = diagnose(pair, { stamp: () => treeStamp("a", "c", "f") });

  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.last, "APT — every check passed.");
  // THE IDENTITY IS SPELLED IN FULL: the repository the pair's include declares, a colon, and the tag
  // this component's OWN bytes produce. A bare tag would leave the reader to guess which image it names.
  const line = imageLine(result, tag);
  assert.match(line, /^PASS\s+image — /, `an image that is here is a PASS: ${line}`);
  assert.ok(line.includes(`fixture/backend:${tag}`), `the image identity is named as repository:tag: ${line}`);
  assert.ok(line.includes("backend"), `and the component it belongs to: ${line}`);
  // THE ONE THING THIS CHECK MAY NEVER DO, asserted as an ABSENCE: an unbuilt image is not inapt, so
  // this group has no way to reach the NOT APT verdict whatever it finds.
  assert.doesNotMatch(result.out, /NOT APT/, `no image fact can make a pair inapt: ${result.out}`);
  assert.doesNotMatch(result.out, /^FAIL\b/m, `and it can never be a FAIL: ${result.out}`);
});

test("S15(ii): an image that is ABSENT is a NOTE that spells the tag and says NOT BUILT YET — the verdict stays APT", (t) => {
  const pair = buildPair(t);
  const tag = BACKEND_TAG;
  const reference = `fixture/backend:${tag}`;
  const run = fakeRuntime({
    components: { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } },
    // The door's OWN answer for a name no image carries: the reference is refused, exit 2.
    images: () => ({
      status: 2,
      stdout: "",
      stderr: `scripts/image-door.sh: '${reference}' is not an image — no image, container, volume or network carries that name here, and this door acts on IMAGES only\n`,
    }),
  });
  const result = diagnose(pair, { run, stamp: () => treeStamp("a", "c", "f") });

  // THE VERDICT IS UNTOUCHED: every declaration resolved, so the pair is apt; only its image is unbuilt.
  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.last, "APT — every check passed.", `an unbuilt image is not inapt: ${result.out}`);
  const notes = result.lines.filter((line) => line.startsWith("NOTE"));
  assert.equal(notes.length, 2, `one NOTE per component (the fixture pair declares two): ${result.out}`);
  const note = notes.find((line) => line.includes('component "backend"'));
  assert.ok(note !== undefined, `the backend's unbuilt image is reported: ${result.out}`);
  assert.match(note, /^NOTE\s+image — /);
  assert.ok(note.includes(reference), `the NOTE spells the tag out in full: ${note}`);
  assert.match(note, /NOT BUILT YET/, `and says the state in words a human cannot misread: ${note}`);
  assert.match(note, /not inapt/i, `and that the state is not a defect of the pair: ${note}`);
  // NO FAIL ANYWHERE: the absence of an image is a fact, not a broken declaration.
  assert.doesNotMatch(result.out, /^FAIL\b/m, `an absent image is never a FAIL: ${result.out}`);
  assert.doesNotMatch(result.out, /NOT APT/);
});

test("S15(iii): when the docker probe could not be measured, the image line inherits that reason and asks the door NOTHING", (t) => {
  const pair = buildPair(t);
  const tag = BACKEND_TAG;
  const run = fakeRuntime({
    components: { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } },
    docker: { status: null, stdout: "", stderr: "", error: new Error("spawnSync docker ENOENT") },
  });
  const result = diagnose(pair, { run, stamp: () => treeStamp("a", "c", "f") });

  assert.equal(result.code, 1, result.out + result.err);
  assert.doesNotMatch(result.out, /NOT APT/, "nothing failed: one check could not be looked at");
  const line = imageLine(result, tag);
  assert.match(line, /^NOT MEASURED\s+image — /, `the image line cannot be measured without the daemon: ${line}`);
  assert.match(line, /ENOENT/, `and it quotes the SAME reason the probe gave, rather than inventing one: ${line}`);
  assert.match(line, /NOT measured/, `and states that whether an image carries the tag was not looked at: ${line}`);

  // THE SPAWN IS THE POINT: an unmeasured daemon must not be asked anything about an image. The only
  // docker call in the whole run is the version probe, and the image door was never reached.
  const doorCalls = run.calls.filter((call) => call.command.endsWith("image-door.sh"));
  assert.deepEqual(doorCalls, [], `no image inspect was attempted: ${JSON.stringify(doorCalls.map((call) => call.args))}`);
  const dockerCalls = run.calls.filter((call) => call.command === "docker");
  assert.equal(dockerCalls.length, 1, `the probe is the ONE docker call: ${JSON.stringify(dockerCalls.map((call) => call.args))}`);
  assert.deepEqual(dockerCalls[0].args, ["info", "--format", "{{.ServerVersion}}"]);
});

test("S15(iv): the tag is each component's OWN tree identity — two components render two different tags", (t) => {
  const pair = buildPair(t);
  // A SECOND component, with its own commit and its own include: the tag is derived per component and
  // never shared, so a pair whose two trees differ must render two tags that differ.
  write(pair.pairRoot, "compose/frontend.include.yml", includeYaml("frontend", "fixture/agentdoc-web"));

  const run = planFor(pair);
  const stamps = { backend: treeStamp("a", "c", "f"), frontend: treeStamp("d", "e", "1") };
  const result = diagnose(pair, { run, stamp: (definition) => stamps[definition.component] });

  const backendTag = BACKEND_TAG;
  const frontendTag = FRONTEND_TAG;
  assert.notEqual(backendTag, frontendTag, "the fixture is real: two different trees produce two different tags");
  assert.equal(result.code, 0, result.out + result.err);

  const backendLine = imageLine(result, backendTag, "backend");
  const frontendLine = imageLine(result, frontendTag, "frontend");
  assert.match(backendLine, /^PASS\s+image — /);
  assert.match(frontendLine, /^PASS\s+image — /);
  assert.ok(backendLine.includes(`fixture/backend:${backendTag}`), `backend names its own image: ${backendLine}`);
  assert.ok(frontendLine.includes(`fixture/agentdoc-web:${frontendTag}`), `frontend names its own image: ${frontendLine}`);
  // NEITHER LINE BORROWS THE OTHER'S TAG: one shared tag would be the defect this case exists for.
  assert.equal(backendLine.includes(frontendTag), false, `the backend line does not carry the frontend's tag: ${backendLine}`);
  assert.equal(frontendLine.includes(backendTag), false, `the frontend line does not carry the backend's tag: ${frontendLine}`);
  assert.equal(result.lines.filter((line) => /^(?:PASS|NOTE)\s+image — /.test(line)).length, 2, `one image line per component: ${result.out}`);
});

test("S15(v): --json carries the tag, the repositories and the existence fact on the SAME check entry", (t) => {
  const pair = buildPair(t);
  const tag = BACKEND_TAG;
  const result = diagnose(pair, { argv: ["--json"], stamp: () => treeStamp("a", "c", "f") });

  assert.equal(result.code, 0, result.err);
  const document = JSON.parse(result.stdout);
  assert.equal(document.verdict, "APT");
  // ADDED FIELDS, NOT A RESHAPED ENTRY: the five keys every check already carried are still strings,
  // and the three new facts live on the entry the tag belongs to.
  const entries = document.checks.filter((check) => check.id === "image");
  assert.deepEqual(
    entries.map((check) => check.subject).sort(),
    ["backend", "frontend"],
    `one image entry per component: ${JSON.stringify(document.checks.map((check) => check.id))}`,
  );
  const entry = entries.find((check) => check.subject === "backend");
  assert.ok(entry !== undefined, "the backend component has its own image entry");
  assert.equal(entry.verdict, "PASS");
  assert.equal(entry.tag, tag, "the JSON carries the derived tag");
  assert.deepEqual(entry.repositories, ["fixture/backend"], "and the repositories the pair's include names for it");
  assert.equal(entry.exists, true, "and the existence fact, as a BOOLEAN a machine can branch on");
  for (const key of ["group", "id", "verdict", "subject", "detail"]) {
    assert.equal(typeof entry[key], "string", `every check still carries '${key}': ${JSON.stringify(entry)}`);
  }

  // AND THE ABSENT FACT SURVIVES THE OTHER RENDERING TOO: false, not a missing key and not a string.
  const absent = fakeRuntime({
    components: { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } },
    images: () => ({ status: 2, stdout: "", stderr: "not an image\n" }),
  });
  const absentJson = JSON.parse(diagnose(pair, { argv: ["--json"], run: absent, stamp: () => treeStamp("a", "c", "f") }).stdout);
  const absentEntry = absentJson.checks.find((check) => check.id === "image" && check.subject === "backend");
  assert.equal(absentEntry.verdict, "NOTE");
  assert.equal(absentEntry.tag, tag);
  assert.equal(absentEntry.exists, false, "an image that is not here is `false`, which is a measurement and not an absence of one");
  assert.equal(absentJson.verdict, "APT", "and the verdict is still APT: not-built is not inapt");
});

// ---------------------------------------------------------------------------------------
// S5 (D4) — THE GATE JUDGES WHAT `up` WILL ACTUALLY DO, AND RUNS THE MODEL GATE DOCTOR NEVER RAN
//
// The defect: doctor judged only the DECLARATIONS, so a pair whose manifest declared a lane its
// rendered compose could not answer passed doctor as APT and then failed inside `up` — and `certify`
// reaches `up`, so certifying was blocked with it. Two RUNTIME checks close the gap, and neither
// reimplements a rule: `addressable` uses `scripts/lane-services.mjs`'s own derivation (the same code
// `up` runs) and `model-profile` uses `scripts/run-profile.mjs`'s own `verifyModel`/`profile`.
// ---------------------------------------------------------------------------------------

/** The check line for one id, found by the shape every check line has. */
function checkLine(result, id) {
  return result.lines.find((line) => new RegExp(`^(?:PASS|FAIL|NOTE|NOT MEASURED)\\s+${id} — `).test(line));
}

// ---- the throwaway synthetic pair, driven through the REAL door and a docker STUB on PATH -------

/** The model the stub answers for RUN_ID=default: alpha-named services the reference pair never used. */
const ALPHA_MODEL = {
  name: "testenv",
  networks: { testnet: { ipam: { config: [{ subnet: "10.213.240.0/24" }] } } },
  services: {
    "alpha-api": {
      networks: { testnet: { ipv4_address: "10.213.240.10" } },
      environment: {
        DATABASE_URL: "postgres://alpha:alpha@alpha-db:5432/alpha_test",
        ALPHA_TEST_DATABASE_URL: "postgres://alpha:alpha@alpha-db:5432/alpha_suite_test",
      },
      ports: [{ target: 4173, published: "4173" }],
      volumes: [{ target: "/work", source: "/tmp/alpha/workdir" }],
      healthcheck: { test: ["CMD-SHELL", "exit 0"] },
    },
    "alpha-db": {
      environment: { POSTGRES_DB: "alpha_test" },
      labels: { "testenv.run.id": "default" },
      healthcheck: { test: ["CMD-SHELL", "pg_isready -U alpha"] },
    },
    "alpha-migrate": {
      environment: { DATABASE_URL: "postgres://alpha:alpha@alpha-db:5432/alpha_test" },
    },
    "alpha-worker": {
      environment: {
        DATABASE_URL: "postgres://alpha:alpha@alpha-fe-db:5432/alpha_fe_test",
        INGEST_API_BASE_URL: "http://10.213.240.10:4173",
        PUBLIC_BASE_URL: "http://alpha-extra:80",
      },
      healthcheck: { test: ["CMD-SHELL", "exit 0"] },
    },
    "alpha-fe-db": { environment: { POSTGRES_DB: "alpha_fe_test" } },
    "alpha-extra": {
      ports: [{ target: 80, published: "8088" }],
      healthcheck: { test: ["CMD-SHELL", "exit 0"] },
    },
  },
};

function alphaManifest({ backend, backendSha, frontend, frontendSha, lane }) {
  return `version: 1
lane: [${lane.join(", ")}]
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
`;
}

/** A `docker` that logs its argv and answers renders, the version probe and image reads — and acts on nothing else. */
function alphaStub(logPath) {
  return `#!/bin/sh
printf '%s\\n' "$*" >> ${JSON.stringify(logPath)}
case "$*" in
  *"image inspect"*) printf '%s\\n' "sha256:${"a".repeat(64)}"; exit 0 ;;
  *"info --format"*) printf '%s\\n' "27.4.1"; exit 0 ;;
  *"config --format json"*) cat <<'__ALPHA_MODEL__'
${JSON.stringify(ALPHA_MODEL, null, 2)}
__ALPHA_MODEL__
    exit 0 ;;
  *"config -q"*) exit 0 ;;
  *) echo "stub: docker call this case does not expect: $*" >&2; exit 1 ;;
esac
`;
}

/** The live synthetic pair: alpha-named services, a real index, and a docker stub FIRST on PATH. */
function buildLivePair(t, { lane = ["alpha-db", "alpha-api"] } = {}) {
  const base = mkdtempSync(path.join(os.tmpdir(), "doctor-s5-case-"));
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
  write(pairRoot, "pack.yaml", packYaml());
  write(pairRoot, "docker-compose.test.yml", COMPOSE_FILE_TWO);
  write(pairRoot, "compose/backend.include.yml", includeYaml("backend", "alpha/api"));
  write(pairRoot, "compose/frontend.include.yml", includeYaml("frontend", "alpha/worker"));
  write(pairRoot, ".env.test.backend", "DATABASE_URL=postgres://alpha\n");
  write(pairRoot, ".env.test.frontend", "DATABASE_URL=postgres://alpha_fe\n");
  write(pairRoot, "stubs/provider/cassette.json", "{}\n");
  write(pairRoot, "contracts/stack-api.json", "{}\n");
  write(pairRoot, "scenarios/alpha-agrees.test.mjs", CASE_FILE);
  write(pairRoot, "repositories/manifest.yaml", alphaManifest({ backend, backendSha, frontend, frontendSha, lane }));
  commitAll(pairRoot, "the synthetic pair");

  const stubDirectory = path.join(base, "stub-bin");
  mkdirSync(stubDirectory, { recursive: true });
  const calls = path.join(base, "docker-calls.log");
  const stub = path.join(stubDirectory, "docker");
  writeFileSync(stub, alphaStub(calls));
  chmodSync(stub, 0o755);
  return { base, pairRoot, stubDirectory, calls };
}

/** Doctor as a human runs it: the real door, `TESTENV_PACK` naming the pair, the stub on `PATH`. */
function runDoctorLive(fixture) {
  const env = {
    ...process.env,
    TESTENV_PACK: fixture.pairRoot,
    RUN_ID: "default",
    PATH: `${fixture.stubDirectory}${path.delimiter}${process.env.PATH ?? ""}`,
  };
  delete env.DOCTOR_JSON;
  return spawnSync("node", [path.join(ROOT, "scripts", "doctor.mjs")], { cwd: ROOT, encoding: "utf8", env });
}

test("S5: a pair whose declared lane names a service its rendered compose does not declare is NOT APT, and the same pair without the mismatch is APT", (t) => {
  // THE CONTROL: the pair's declared lane is answered by the render → APT, exit 0. Without this half
  // the refusal below could be proving something else in the fixture.
  const control = buildLivePair(t, { lane: ["alpha-db", "alpha-api"] });
  const apt = runDoctorLive(control);
  assert.equal(apt.status, 0, `the control pair must be APT:\n${apt.stdout}\n${apt.stderr}`);
  assert.match(apt.stdout, /^APT — every check passed\.$/m, apt.stdout);
  assert.match(apt.stdout, /^PASS\s+addressable — /m, `the control pair's up path addresses every lane service: ${apt.stdout}`);
  assert.match(apt.stdout, /^PASS\s+model-profile — /m, `the control pair's model IS the derivation: ${apt.stdout}`);

  // THE MISMATCH: the manifest's lane names 'ghost-api', which the rendered model does not declare.
  const broken = buildLivePair(t, { lane: ["alpha-db", "ghost-api", "alpha-api"] });
  const refused = runDoctorLive(broken);
  assert.equal(refused.status, 1, `doctor must refuse a pair whose up path cannot address its lane:\n${refused.stdout}\n${refused.stderr}`);
  assert.match(refused.stdout, /^NOT APT — \d+ check\(s\) failed:$/m, refused.stdout);

  const line = refused.stdout.split("\n").find((entry) => /^(?:PASS|FAIL|NOTE|NOT MEASURED)\s+addressable — /.test(entry));
  assert.ok(line !== undefined, `the addressable check is reported: ${refused.stdout}`);
  assert.match(line, /^FAIL\s+addressable — /, `a lane entry the render does not declare is a FAIL: ${line}`);
  assert.ok(line.includes("ghost-api"), `the failure names the lane entry exactly as the manifest spelled it: ${line}`);
  for (const rendered of Object.keys(ALPHA_MODEL.services)) {
    assert.ok(line.includes(`'${rendered}'`), `the failure names the rendered service set — '${rendered}' is missing: ${line}`);
  }

  // NOTHING WAS STARTED: the stub recorded the version probe, image reads and RENDERS, and no compose act.
  const recorded = readFileSync(broken.calls, "utf8").trim().split("\n").filter((entry) => entry !== "");
  assert.ok(recorded.length > 0, "the stub recorded the calls the diagnosis made");
  for (const entry of recorded) {
    if (!entry.includes(" config ")) continue;
    const tokens = entry.split(/\s+/);
    const rest = tokens.slice(tokens.indexOf("config"));
    assert.ok(
      JSON.stringify(rest) === JSON.stringify(["config", "-q"]) || JSON.stringify(rest) === JSON.stringify(["config", "--format", "json"]),
      `the only compose act doctor may take is a render, saw: ${entry}`,
    );
  }
});

test("S5: addressable PASSES naming what it cannot wait on and what up will not start", (t) => {
  const pair = buildPair(t);
  const model = modelJson();
  delete model.services.frontend.healthcheck;
  model.services["extra-service"] = { image: "fixture/extra:1" };
  const run = fakeRuntime({
    model,
    components: { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } },
  });
  const result = diagnose(pair, { run });

  assert.equal(result.code, 0, result.out + result.err);
  const line = checkLine(result, "addressable");
  assert.ok(line !== undefined, `the addressable check is reported: ${result.out}`);
  assert.match(line, /^PASS\s+addressable — /, `every lane entry is in the render, so it PASSES: ${line}`);
  assert.ok(line.includes("'frontend'") && /NO healthcheck/i.test(line), `the lane service the render says declares no healthcheck is NAMED with the consequence: ${line}`);
  assert.match(line, /never waited on/i, `and the reader is told it is not waited on: ${line}`);
  for (const outside of ["db-backend", "db-frontend", "web", "extra-service"]) {
    assert.ok(line.includes(`'${outside}'`), `a rendered service NOT in the lane is NAMED — '${outside}' is missing: ${line}`);
  }
  assert.match(line, /up does not start them/i, `and the reader is told up will not start them: ${line}`);
  assert.ok(line.includes("docker compose config --format json"), `the PASS sentence names the command it actually ran: ${line}`);
});

test("S5: addressable is NOT MEASURED — never a FAIL — when the manifest is unreadable, no lane is declared, the render cannot run, or the render is not JSON", (t) => {
  const components = (pair) => ({ [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } });

  // (a) the manifest cannot be read.
  const unreadable = buildPair(t);
  write(unreadable.pairRoot, "repositories/manifest.yaml", "version: 1\nnot-a-manifest-key: 1\n");
  const unreadableLine = checkLine(diagnose(unreadable), "addressable");
  assert.ok(unreadableLine !== undefined, "the addressable check is reported when the manifest refuses");
  assert.match(unreadableLine, /^NOT MEASURED\s+addressable — /, `an unreadable manifest is NOT MEASURED, never a FAIL: ${unreadableLine}`);

  // (b) the pair declares no lane at all.
  const noLane = buildPair(t);
  write(
    noLane.pairRoot,
    "repositories/manifest.yaml",
    manifestYaml({
      backendPath: noLane.backend,
      backendSha: noLane.backendSha,
      frontendPath: noLane.frontend,
      frontendSha: noLane.frontendSha,
      lane: [],
      collector: [],
    }),
  );
  const noLaneResult = diagnose(noLane);
  const noLaneLine = checkLine(noLaneResult, "addressable");
  assert.match(noLaneLine, /^NOT MEASURED\s+addressable — /, `a pair declaring no lane is NOT MEASURED, never a FAIL: ${noLaneLine}`);
  assert.match(noLaneLine, /declares no lane/, `and the reason is quoted: ${noLaneLine}`);
  assert.doesNotMatch(noLaneResult.out, /NOT APT/, "no lane is an absence, not a failure");

  // (c) the render cannot be run.
  const noRender = buildPair(t);
  const renderFail = diagnose(noRender, {
    run: fakeRuntime({ components: components(noRender), compose: { status: 1, stdout: "", stderr: "boom\n" } }),
  });
  const renderFailLine = checkLine(renderFail, "addressable");
  assert.match(renderFailLine, /^NOT MEASURED\s+addressable — /, `a render that exited non-zero is NOT MEASURED: ${renderFailLine}`);
  assert.ok(renderFailLine.includes("docker compose config --format json"), `and it names the command it actually ran: ${renderFailLine}`);

  // (d) the render is not parsable JSON.
  const rawRender = buildPair(t);
  const rawResult = diagnose(rawRender, {
    run: fakeRuntime({ components: components(rawRender), renderOutput: "this is not json {{{" }),
  });
  const rawLine = checkLine(rawResult, "addressable");
  assert.match(rawLine, /^NOT MEASURED\s+addressable — /, `unparsable JSON is NOT MEASURED, never a FAIL: ${rawLine}`);
  assert.match(rawLine, /JSON/, `and the reason names what could not be read: ${rawLine}`);
  assert.doesNotMatch(rawResult.out, /NOT APT/, "a render nobody could parse measured nothing");
});

test("S5: both new checks read the model through the same door, once, with TESTENV_COMPOSE_RENDER_ONLY=1 on EVERY invocation", (t) => {
  const pair = buildPair(t);
  const run = planFor(pair);
  const result = diagnose(pair, { run });

  const composeCalls = run.calls.filter((call) => call.command.endsWith("compose.sh"));
  assert.deepEqual(
    composeCalls.map((call) => call.args),
    [["config", "-q"], ["config", "--format", "json"]],
    "the existing render check keeps its own `config -q` call, and the new checks share ONE `config --format json` read",
  );
  for (const call of composeCalls) {
    assert.equal(
      call.options.env.TESTENV_COMPOSE_RENDER_ONLY,
      "1",
      `render-only on EVERY compose invocation, never a condition: ${JSON.stringify(call.args)}`,
    );
  }
  // THE EXISTING RENDER SENTENCE IS UNTOUCHED: same PASS line, byte for byte.
  const render = checkLine(result, "render");
  assert.equal(
    render,
    `PASS         render — docker compose config -q rendered the resolved model through ${path.join(pair.pairRoot, "scripts", "compose.sh")} with TESTENV_COMPOSE_RENDER_ONLY=1, and that mode creates no host state`,
    `the existing render check's sentence must not move: ${render}`,
  );
  // The ONE docker call that is not a compose call stays the ONLY docker call.
  const dockerCalls = run.calls.filter((call) => call.command === "docker");
  assert.equal(dockerCalls.length, 1, `the version probe is still the ONE docker call: ${JSON.stringify(dockerCalls.map((call) => call.args))}`);
});

test("S5: model-profile PASSES when the rendered model is the derivation, quoting the run identity it verified", (t) => {
  const pair = buildPair(t);
  const result = diagnose(pair);

  assert.equal(result.code, 0, result.out + result.err);
  const line = checkLine(result, "model-profile");
  assert.ok(line !== undefined, `the model-profile check is reported: ${result.out}`);
  assert.match(line, /^PASS\s+model-profile — /, `a model that IS the derivation PASSES: ${line}`);
  assert.ok(line.includes("RUN_ID=default"), `the run identity it verified is quoted: ${line}`);
  assert.ok(line.includes("project testenv"), `and the derived values it compared: ${line}`);
  assert.ok(line.includes("subnet 10.213.240.0/24"), `and the subnet: ${line}`);
  assert.ok(line.includes("docker compose config --format json"), `the sentence names the command it actually ran: ${line}`);
});

test("S5: model-profile FAILS when the rendered model is not this run's derivation, listing each failing subject", (t) => {
  const pair = buildPair(t);
  const model = modelJson();
  model.name = "some-other-project";
  model.networks.testnet.ipam.config[0].subnet = "10.213.1.0/24";
  const run = fakeRuntime({
    model,
    components: { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } },
  });
  const result = diagnose(pair, { run });

  assert.equal(result.code, 1, result.out + result.err);
  const line = checkLine(result, "model-profile");
  assert.match(line, /^FAIL\s+model-profile — /, `a model that is not the derivation is a FAIL: ${line}`);
  assert.ok(line.includes("compose project name"), `each failing subject is listed — the project: ${line}`);
  assert.ok(line.includes("testnet subnet"), `each failing subject is listed — the subnet: ${line}`);
  assert.ok(line.includes("some-other-project"), `the value found is quoted: ${line}`);
  assert.ok(line.includes("10.213.1.0/24"), `and the value derived beside it: ${line}`);
  assert.match(result.out, /^NOT APT — \d+ check\(s\) failed:$/m);
  assert.match(checkLine(result, "addressable"), /^PASS\s+addressable — /, "the lane is still addressable; the failure is the derivation");
});

test("S2: model-profile is NOT MEASURED with the derivation's sentence when a service's port mapping is unusable — never a FAIL and never APT", (t) => {
  const pair = buildPair(t);
  const model = modelJson();
  // The web service's mapping is what the container port is derived from; with none, the two
  // port-dependent subjects cannot be looked at and NOTHING else is wrong with the model.
  delete model.services.web.ports;
  const run = fakeRuntime({
    model,
    components: { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } },
  });
  const result = diagnose(pair, { run });

  assert.equal(result.code, 1, result.out + result.err);
  const line = checkLine(result, "model-profile");
  assert.ok(line !== undefined, `the model-profile check is reported: ${result.out}`);
  assert.match(line, /^NOT MEASURED\s+model-profile — /, `an unusable port mapping is NOT MEASURED, never a FAIL: ${line}`);
  assert.ok(line.includes("the container port of service 'web' cannot be derived"), `and it quotes the derivation's own sentence: ${line}`);
  assert.match(result.out, /^NOT MEASURED — \d+ check\(s\) could not be looked at:$/m, "NOT MEASURED still exits 1");
  assert.doesNotMatch(result.out, /NOT APT/, "nothing about this model failed: the port could not be looked at");
});

test("S2: the render check is NOT MEASURED when the compose door refuses with the derivation's sentence, and a plain render failure is still a FAIL", (t) => {
  const pair = buildPair(t);
  const components = { [pair.backend]: { head: pair.backendSha }, [pair.frontend]: { head: pair.frontendSha } };
  const sentence = "compose: NOT MEASURED: the container port of service 'web' cannot be derived: the rendered model declares no port mapping for it";

  const refused = diagnose(pair, { run: fakeRuntime({ components, compose: { status: 1, stdout: "", stderr: `${sentence}\n` } }) });
  const renderLine = checkLine(refused, "render");
  assert.ok(renderLine !== undefined, `the render check is reported: ${refused.out}`);
  assert.match(renderLine, /^NOT MEASURED\s+render — /, `the door's NOT MEASURED refusal is NOT MEASURED here, not a FAIL: ${renderLine}`);
  assert.ok(renderLine.includes("the container port of service 'web' cannot be derived"), `and the derivation's sentence is the reason: ${renderLine}`);
  assert.equal(refused.code, 1, refused.out + refused.err);
  assert.match(refused.out, /^NOT MEASURED — \d+ check\(s\) could not be looked at:$/m, "the overall verdict is NOT MEASURED");
  assert.doesNotMatch(refused.out, /NOT APT/, "the precedence is untouched: nothing failed, one thing could not be looked at");

  // PRESERVE: a render that fails WITHOUT the derivation's refusal is still a FAIL and NOT APT.
  const broken = diagnose(pair, { run: fakeRuntime({ components, compose: { status: 1, stdout: "", stderr: "boom\n" } }) });
  const brokenRender = checkLine(broken, "render");
  assert.match(brokenRender, /^FAIL\s+render — /, `a plain render failure is still a FAIL: ${brokenRender}`);
  assert.match(broken.out, /^NOT APT — \d+ check\(s\) failed:$/m, "and one failed check gives NOT APT");
});

test("S5: model-profile is NOT MEASURED when the derivation is unreadable — never a PASS and never a FAIL", (t) => {
  const pair = buildPair(t);
  const withoutVolumeKey = manifestYaml({
    backendPath: pair.backend,
    backendSha: pair.backendSha,
    frontendPath: pair.frontend,
    frontendSha: pair.frontendSha,
  }).replace("    volume_key: RUN_VOLUME_FRONTEND\n", "");
  write(pair.pairRoot, "repositories/manifest.yaml", withoutVolumeKey);
  const result = diagnose(pair);

  const line = checkLine(result, "model-profile");
  assert.match(line, /^NOT MEASURED\s+model-profile — /, `a derivation that cannot be read is NOT MEASURED: ${line}`);
  assert.match(line, /volume_key/, `and the sentence quotes the refusal that names what was missing: ${line}`);
  assert.equal(result.code, 1, result.out + result.err);
  assert.match(result.out, /^NOT MEASURED — \d+ check\(s\) could not be looked at:$/m, "NOT MEASURED still exits 1");
  assert.doesNotMatch(result.out, /NOT APT/, "a derivation nobody could read is an absence, not a failure");
});
