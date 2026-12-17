/**
 * @file scripts/lane-status-record.recipe.test.mjs
 * @description S2: the MECHANISM around the run's status record — the recipe that clears it, the
 * writer that fills it, and the reader that decides the CLI's exit code — pinned against each other
 * instead of against three separate descriptions of the same fact.
 *
 * ## Why the recipe is a test subject
 *
 * The record is only the truth about THIS run if the run clears the previous one first, and the
 * lane's own status is only readable by the caller if nothing after the lane's `node` line swallows
 * it. Both are properties of four lines in the `Makefile`, and both used to be unobservable: a
 * deleted `rm -f` leaves every other suite green while a stale GREEN is read as this run's verdict —
 * the same lie in the other direction. So the recipe is anchored BY ITS OWN TEXT and its shape is
 * asserted line by line.
 *
 * ## Why the writer and the reader are pinned to each other
 *
 * `scenarios/lib/lane.mjs` writes the record; `scripts/scenario-status.mjs` reads it. They are
 * separate files, so the only thing keeping them from drifting is a test that runs the WRITER and
 * reads the result back through the READER — for every verdict the writer accepts. A rename or a
 * schema change on one side is then a red suite instead of a permanent "could not determine the
 * lane's status" at the other.
 *
 * ## How to run it — this repository ships no runner
 *
 *   node --test scripts/lane-status-record.recipe.test.mjs
 *
 * ## Hermetic
 *
 * The scratch root is `mkdtempSync(tmpdir())`, removed in `after`; nothing here starts docker, opens
 * a socket, reads a product checkout or writes inside the repository. The `profile()` assertions read
 * the real derivation because the path it answers IS the subject — and the expected value is that
 * function's own answer, never an `artifacts` literal written here.
 */

import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, after } from "node:test";

import { readScenarioStatus, scenarioStatusDirectory, SCENARIO_STATUS_FILE } from "./scenario-status.mjs";
import { profile, REPO_ROOT } from "./run-profile.mjs";
import { runArtifactsDirectory, writeScenarioStatus } from "../scenarios/lib/lane.mjs";

/** ONE scratch root for the whole file, outside the repository. */
const ROOT = mkdtempSync(path.join(tmpdir(), "lane-status-recipe-"));

after(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

/** A directory nothing has created yet, under the scratch root. */
function fresh(name) {
  return path.join(ROOT, name, "nested");
}

const MAKEFILE = readFileSync(path.join(REPO_ROOT, "Makefile"), "utf8");

/**
 * A pair view with the TWO members `profile()` reads, deliberately unlike the real manifest: a path
 * that came from here cannot be mistaken for one read off a product. It is also why these cases do
 * not need a product checkout to be present — which a linked worktree does not have.
 */
const PAIR = (() => {
  const backend = {
    name: "backend",
    service: "api",
    databaseService: "postgres-api",
    database: "alpha",
    suiteDatabase: "alpha_suite",
    volumeKey: "RUN_VOLUME_ALPHA",
    dataVolume: "alpha_data",
  };
  const frontend = {
    name: "frontend",
    service: "api-web",
    webService: "web",
    databaseService: "postgres-web",
    database: "beta",
    volumeKey: "RUN_VOLUME_BETA",
    dataVolume: "beta_data",
  };
  return { components: [backend, frontend], byName: { backend, frontend } };
})();

/**
 * The lines of ONE recipe, and nothing else — anchored on the recipe's own header TEXT, never on a
 * line number, and excluding the comment column above it (a documented command is not an invocation).
 */
function recipe(text, header) {
  const lines = text.split("\n");
  const headers = lines
    .map((line, index) => ({ line: line.trimEnd(), index }))
    .filter((entry) => entry.line === header);
  assert.equal(
    headers.length,
    1,
    `the Makefile declares ${headers.length} recipe headers named '${header}' and must declare exactly one — a second one is a second recipe for one act`,
  );
  const body = [];
  for (const line of lines.slice(headers[0].index + 1)) {
    if (!line.startsWith("\t")) break;
    body.push(line);
  }
  assert.ok(body.length > 0, `the '${header}' recipe is empty, so nothing about its order can be read`);
  return body;
}

// ---------------------------------------------------------------------------------------
// S2 — the recipe: clear the previous record, then run the lane, and swallow nothing
// ---------------------------------------------------------------------------------------

test("S2: the `scenario` recipe is exactly four lines, in one order, and the lane line swallows no status", () => {
  const body = recipe(MAKEFILE, "scenario:");
  const steps = body.filter((line) => line.trim() !== "").map((line) => line.replace(/^\t/, ""));

  assert.equal(
    steps.length,
    4,
    `the \`scenario\` recipe is ${steps.length} non-empty line(s): it must be the empty-path guard, \`mkdir -p\`, \`rm -f\` of the previous record, and the lane — nothing else, because a fifth line is one more chance to swallow the lane's status:\n${steps.join("\n")}`,
  );

  // LINE 1 — the guard, because `$(RUN_ARTIFACTS_PATH)` is DERIVED: when `run-profile` cannot answer
  // it is empty, and `rm -f /scenario-status.json` would name a file at the filesystem root.
  assert.match(
    steps[0],
    /^@test -n "\$\(RUN_ARTIFACTS_PATH\)" \|\| \{ .*exit 2; \}$/,
    `the recipe's first line is not the empty-expansion guard that refuses before anything is cleared or run:\n${steps[0]}`,
  );
  assert.match(steps[0], /RUN_ARTIFACTS_PATH is empty/, "the guard does not say WHICH declaration did not resolve");

  // LINE 2 — the directory, created before anything is written into it.
  assert.equal(steps[1], "@mkdir -p $(RUN_ARTIFACTS_PATH)", `the recipe does not create the run's artifact directory: ${steps[1]}`);

  // LINE 3 — THE PREVIOUS RECORD IS CLEARED. Without this, an earlier run's GREEN is read as this
  // run's verdict, which is the same false sentence this whole feature removes, pointing the other way.
  assert.equal(
    steps[2],
    "@rm -f $(RUN_ARTIFACTS_PATH)/scenario-status.json",
    `the recipe does not clear the previous run's status record, so a stale verdict can be read as this run's: ${steps[2]}`,
  );

  // LINE 4 — the lane itself, ONE bare command: no `||`, no `;` chain, no `exit 0` and no `-k`, each
  // of which would replace the lane's own status with something that reads better.
  assert.equal(
    steps[3],
    "@node scenarios/lib/lane.mjs run $(SCENARIO)",
    `the recipe's last line is not the lane invocation and nothing else: ${steps[3]}`,
  );
  for (const swallowed of ["||", ";", "exit 0", "-k"]) {
    assert.ok(
      !steps[3].includes(swallowed),
      `the lane line carries '${swallowed}', so the runner's own exit status is replaced before it reaches the caller: ${steps[3]}`,
    );
  }

  // AND IT IS LAST: a recipe line after the lane could do nothing but change the status the caller reads.
  assert.equal(body[body.length - 1].replace(/^\t/, ""), steps[3], "the lane invocation is not the recipe's last line");
});

// ---------------------------------------------------------------------------------------
// S2 — the writer's two closed states, asserted where they cannot be papered over
// ---------------------------------------------------------------------------------------

test("S2: an unknown verdict is refused WITHOUT creating its directory", () => {
  const directory = fresh("unknown-verdict");

  assert.throws(
    () => writeScenarioStatus(directory, { verdict: "passed", code: 0, label: "all", report: null, reason: null }),
    /passed/,
    "an unknown verdict was serialized instead of refused",
  );
  // The refusal must cost nothing: a directory created for a record that was then rejected is the
  // kind of leftover a later reader can mistake for a run's artifact directory.
  assert.equal(existsSync(directory), false, `the refused write created ${directory}`);
});

test("S2: a refusal records `code: null`, because a refusal measured nothing", () => {
  const directory = fresh("refused");
  const reason = 'there is no case "nope" in the PAIR\'s case directory (/pair/scenarios/nope.test.mjs does not exist).';

  // `code` omitted entirely: the writer decides `null`, not the caller.
  writeScenarioStatus(directory, { verdict: "refused", label: "nope", report: null, reason });

  const read = readScenarioStatus(directory);
  assert.ok(read.ok, `the reader could not read the record the writer had just written: ${read.reason}`);
  assert.equal(read.record.verdict, "refused");
  assert.equal(read.record.code, null, `a refusal recorded code ${JSON.stringify(read.record.code)}, and it measured nothing`);
  assert.equal(read.record.reason, reason, "the record does not carry the refusal's own sentence");
});

// ---------------------------------------------------------------------------------------
// S2 — the reader reads what the writer writes, for every verdict the writer accepts
// ---------------------------------------------------------------------------------------

test("S2: the reader reads every verdict the writer writes, and refuses the ones it cannot", () => {
  const cases = [
    { verdict: "green", code: 0 },
    { verdict: "red", code: 7 },
    { verdict: "refused", code: null },
  ];
  for (const decided of cases) {
    const directory = fresh(`round-trip-${decided.verdict}`);
    writeScenarioStatus(directory, { ...decided, label: "the-case", report: "artifacts/r/1/scenario-the-case-junit.xml", reason: null });

    const read = readScenarioStatus(directory);
    assert.ok(read.ok, `the reader refused the '${decided.verdict}' record the writer had just written: ${read.reason}`);
    assert.equal(read.record.verdict, decided.verdict);
    assert.equal(read.record.code, decided.code);
  }

  // The reader's closed list is not WIDER than the writer's: a verdict the writer refuses to produce
  // is one the CLI cannot interpret, so it is the missing-record branch rather than a guess. Written
  // by hand because the writer — correctly — will not write it.
  const directory = fresh("unknown-verdict-read");
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    path.join(directory, SCENARIO_STATUS_FILE),
    `${JSON.stringify({ verdict: "passed", code: 0, label: "all", report: null, reason: null, finished: "2026-01-02T03:04:05.000Z" })}\n`,
    "utf8",
  );
  const forged = readScenarioStatus(directory);
  assert.equal(forged.ok, false, "the reader accepted a verdict the writer refuses to write");
  assert.match(forged.reason, /passed/, `the refusal does not say which verdict it found: ${forged.reason}`);
});

// ---------------------------------------------------------------------------------------
// S2 — the path: ONE resolver, and the record lands in the run's own artifact directory
// ---------------------------------------------------------------------------------------

test("S2: the default lane's record resolves to the run's UN-STAMPED artifact directory, as `profile()` derives it", () => {
  const derived = profile(undefined, PAIR, { root: REPO_ROOT });
  const resolved = scenarioStatusDirectory({}, PAIR);

  assert.ok(path.isAbsolute(resolved), `the resolution is not an absolute path: ${resolved}`);
  assert.equal(
    resolved,
    path.resolve(REPO_ROOT, derived.RUN_ARTIFACTS_PATH),
    `the record resolves to ${resolved}, and profile() names ${derived.RUN_ARTIFACTS_PATH} as the directory the run CREATES`,
  );
  // The run's own artifact directory — not the per-invocation `<UTC stamp>/` the JUnit report
  // lands in, which the next invocation could never find.
  assert.equal(
    path.basename(resolved),
    path.basename(derived.RUN_ARTIFACTS_PATH),
    `the record ends in ${path.basename(resolved)} instead of the directory profile() derives`,
  );
  assert.doesNotMatch(path.basename(resolved), /^\d{8}T\d{6}Z$/, `the record landed in a stamped report directory: ${resolved}`);
});

test("S2: the reader's directory IS the writer's resolver — one expression, compared, not asserted", () => {
  for (const runId of ["red1", "T3-status-reader"]) {
    const env = { RUN_ID: runId };
    assert.equal(
      scenarioStatusDirectory(env, PAIR),
      path.resolve(runArtifactsDirectory(env, PAIR)),
      `for RUN_ID '${runId}' the reader resolves a different directory than the writer's own resolver — two expressions for one path is how a record is written where nobody reads`,
    );
  }
});

test("S2: a relative RUN_ARTIFACTS_PATH is re-derived, an absolute one is taken as given", () => {
  // The Makefile derives and exports a RELATIVE value, so a stale one inherited from a shell must
  // never be able to point the read somewhere the recipe did not write: it is re-derived from RUN_ID.
  const relative = scenarioStatusDirectory({ RUN_ID: "red1", RUN_ARTIFACTS_PATH: "artifacts/somewhere-else" }, PAIR);
  assert.equal(
    relative,
    path.resolve(runArtifactsDirectory({ RUN_ID: "red1" }, PAIR)),
    "a relative RUN_ARTIFACTS_PATH was trusted instead of re-derived, so an inherited value could redirect the read",
  );

  // An ABSOLUTE value cannot come from that derivation at all, so it is an explicit placement — which
  // is what lets a hermetic test keep a record in a scratch directory instead of in the checkout.
  assert.equal(scenarioStatusDirectory({ RUN_ARTIFACTS_PATH: ROOT }), path.resolve(ROOT));
});

test("S2: the record's name is the one the writer uses, proven by reading a written record back", () => {
  const directory = fresh("name");
  const written = writeScenarioStatus(directory, { verdict: "green", code: 0, label: "all", report: null, reason: null });

  assert.equal(path.basename(written), SCENARIO_STATUS_FILE, `the reader names ${SCENARIO_STATUS_FILE} and the writer named ${path.basename(written)}`);
  assert.ok(readScenarioStatus(directory).ok, `the reader could not find the record at ${directory}`);
});
