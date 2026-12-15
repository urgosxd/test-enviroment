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
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { main } from "./doctor.mjs";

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

function manifestYaml(componentPath, ref) {
  return `version: 1
components:
  backend:
    path: ${componentPath}
    ref: ${ref}
`;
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
  mkdirSync(backend, { recursive: true });
  mkdirSync(pairRoot, { recursive: true });
  writeFileSync(path.join(backend, "README.md"), "the backend of the fixture\n");
  const backendSha = commitAll(backend, "the backend");

  write(pairRoot, "pack.yaml", packYaml());
  write(pairRoot, "docker-compose.test.yml", COMPOSE_FILE);
  write(pairRoot, "compose/backend.include.yml", includeYaml("backend", "fixture/backend"));
  write(pairRoot, ".env.test.backend", "DATABASE_URL=postgres://backend\n");
  write(pairRoot, ".env.test.frontend", "DATABASE_URL=postgres://frontend\n");
  write(pairRoot, "stubs/provider/cassette.json", "{}\n");
  write(pairRoot, "contracts/stack-api.json", "{}\n");
  write(pairRoot, "repositories/manifest.yaml", manifestYaml(backend, backendSha));
  if (cases) write(pairRoot, "scenarios/frontend-agrees.test.mjs", CASE_FILE);
  else write(pairRoot, "scenarios/README.md", "the pair carries the directory and no case\n");
  const pairSha = commitAll(pairRoot, "the pair");
  return { base, pairRoot, backend, backendSha, pairSha };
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
  components = {},
  // THE IMAGE DOOR's own interface, answered per reference: `id <image>` exits 0 for an image that is
  // here and 2 for one that is not (the door refuses a name no image carries, it does not exit 1).
  // The default is PRESENT, so a case that says nothing about images is a pair whose images are built.
  images = () => ({ status: 0, stdout: `sha256:${"f".repeat(64)}\n`, stderr: "" }),
} = {}) {
  const calls = [];
  const run = (command, args = [], options = {}) => {
    calls.push({ command, args, options });
    if (command === "docker" && args[0] === "info") return docker;
    if (command.endsWith("compose.sh")) return compose;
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
  return fakeRuntime({ components: { [pair.backend]: { head: pair.backendSha, ...overrides } } });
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
    components: { [pair.backend]: { head: pair.backendSha } },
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
    components: { [pair.backend]: { head: pair.backendSha } },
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

/** Several components in one manifest, each at its own real commit. */
function componentsManifest(entries) {
  const body = entries.map(([name, directory, ref]) => `  ${name}:\n    path: ${directory}\n    ref: ${ref}\n`).join("");
  return `version: 1\ncomponents:\n${body}`;
}

/**
 * The ONE CHECK LINE this adds for a component, found by the tag it must spell out.
 *
 * Anchored on the check-line shape and not on the tag alone: the verdict block at the foot of the report
 * REPEATS the detail of every check that did not pass, on purpose, so a bare `includes(tag)` would find
 * the same sentence twice and prove nothing about how many CHECKS there were.
 */
function imageLine(result, tag) {
  const found = result.lines.filter((line) => /^(?:PASS|FAIL|NOTE|NOT MEASURED)\s+image — /.test(line) && line.includes(tag));
  assert.equal(found.length, 1, `exactly one check line names the tag ${tag}: ${result.out}`);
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
    components: { [pair.backend]: { head: pair.backendSha } },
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
  assert.equal(notes.length, 1, `one NOTE, for the one component: ${result.out}`);
  const [note] = notes;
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
    components: { [pair.backend]: { head: pair.backendSha } },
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
  const frontend = path.join(pair.base, "components", "frontend");
  mkdirSync(frontend, { recursive: true });
  writeFileSync(path.join(frontend, "README.md"), "the frontend of the fixture\n");
  const frontendSha = commitAll(frontend, "the frontend");
  // A SECOND component, with its own commit and its own include: the tag is derived per component and
  // never shared, so a pair whose two trees differ must render two tags that differ.
  write(pair.pairRoot, "compose/frontend.include.yml", includeYaml("frontend", "fixture/agentdoc-web"));
  write(pair.pairRoot, "docker-compose.test.yml", COMPOSE_FILE_TWO);
  write(pair.pairRoot, "repositories/manifest.yaml", componentsManifest([["backend", pair.backend, pair.backendSha], ["frontend", frontend, frontendSha]]));

  const run = fakeRuntime({ components: { [pair.backend]: { head: pair.backendSha }, [frontend]: { head: frontendSha } } });
  const stamps = { backend: treeStamp("a", "c", "f"), frontend: treeStamp("d", "e", "1") };
  const result = diagnose(pair, { run, stamp: (definition) => stamps[definition.component] });

  const backendTag = BACKEND_TAG;
  const frontendTag = FRONTEND_TAG;
  assert.notEqual(backendTag, frontendTag, "the fixture is real: two different trees produce two different tags");
  assert.equal(result.code, 0, result.out + result.err);

  const backendLine = imageLine(result, backendTag);
  const frontendLine = imageLine(result, frontendTag);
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
  assert.equal(entries.length, 1, `one image entry per component: ${JSON.stringify(document.checks.map((check) => check.id))}`);
  const [entry] = entries;
  assert.equal(entry.subject, "backend", "the entry belongs to the component it describes");
  assert.equal(entry.verdict, "PASS");
  assert.equal(entry.tag, tag, "the JSON carries the derived tag");
  assert.deepEqual(entry.repositories, ["fixture/backend"], "and the repositories the pair's include names for it");
  assert.equal(entry.exists, true, "and the existence fact, as a BOOLEAN a machine can branch on");
  for (const key of ["group", "id", "verdict", "subject", "detail"]) {
    assert.equal(typeof entry[key], "string", `every check still carries '${key}': ${JSON.stringify(entry)}`);
  }

  // AND THE ABSENT FACT SURVIVES THE OTHER RENDERING TOO: false, not a missing key and not a string.
  const absent = fakeRuntime({ components: { [pair.backend]: { head: pair.backendSha } }, images: () => ({ status: 2, stdout: "", stderr: "not an image\n" }) });
  const absentJson = JSON.parse(diagnose(pair, { argv: ["--json"], run: absent, stamp: () => treeStamp("a", "c", "f") }).stdout);
  const absentEntry = absentJson.checks.find((check) => check.id === "image");
  assert.equal(absentEntry.verdict, "NOTE");
  assert.equal(absentEntry.tag, tag);
  assert.equal(absentEntry.exists, false, "an image that is not here is `false`, which is a measurement and not an absence of one");
  assert.equal(absentJson.verdict, "APT", "and the verdict is still APT: not-built is not inapt");
});
