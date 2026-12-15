/**
 * @file scripts/lane-status-record.test.mjs
 * @description S2 + S5: the lane's own status record, the ONE fact the CLI needs in order to stop
 * calling a red run "misuse".
 *
 * ## The defect this pin exists for
 *
 * `make` reports EVERY failed recipe as exit 2, and `scenario` declared `refusalIsMisuse: true`, so
 * `./bin/testenv scenario` types "you invoked it wrong" over a run whose case simply failed. The
 * mechanism that removes the lie is not prose: the lane WRITES its own outcome where the CLI can
 * read it, and the record carries the VERDICT (`green` / `red` / `refused`) beside the runner's exit
 * code — because a refused invocation must stay 2 while a RED run becomes 1 (S5), and a bare number
 * cannot make that distinction.
 *
 * ## How to run it — this repository ships no runner
 *
 *   node --test scripts/lane-status-record.test.mjs
 *
 * That is the whole entry point: no `package.json`, no test directory and no Makefile target is
 * added for it.
 *
 * ## Hermetic, and honest about what it does NOT cover
 *
 * Every fixture is a directory under `mkdtempSync(tmpdir())`, removed in `after`: no docker, no
 * network, no product checkout, no `./bin/testenv`, and no write anywhere in the repository. The
 * PAIR is a fixture OBJECT rather than the real pair, because the derivation reads exactly two
 * members of it (`byName.backend`/`byName.frontend` and `components`); that is also why the resolver
 * is asserted against `profile()`'s own answer for the same run id instead of a written string.
 *
 * WHAT IS NOT COVERED HERE, said so nobody reads this file as more than it is: `runCommand` is not
 * exercised, because running a CASE needs a live lane (docker). These cases pin the writer and the
 * resolver DIRECTLY. That the writer is called from `runCommand`'s outcome and from the two refusal
 * sites is a wiring fact, and the live proof of the resulting exit codes belongs to the run itself.
 */

import { strict as assert } from "node:assert";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { runArtifactsDirectory, writeScenarioStatus } from "../scenarios/lib/lane.mjs";
import { profile, REPO_ROOT } from "./run-profile.mjs";

/** ONE scratch root for the whole file, outside the repository. */
const ROOT = mkdtempSync(path.join(tmpdir(), "lane-status-record-"));

after(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

/** The record's decided name: this file asserts the schema, so it may name it. */
const RECORD = "scenario-status.json";

/** The decided schema, CLOSED: every key always present, and nothing else beside them. */
const KEYS = ["code", "finished", "invocation", "label", "reason", "report", "verdict"];

/**
 * The variable the CLI hands its child, spelled as a LITERAL: it is a contract between two files, and a
 * test that imported the constant could not notice one side renaming it.
 */
const INVOCATION = "TESTENV_SCENARIO_INVOCATION";

/**
 * A pair view with the TWO members `profile()` reads. Deliberately unlike the real manifest: a value
 * that came from here cannot be mistaken for one read off a product.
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

/** A directory a case may create its record in: nothing exists there yet. */
function fresh(name) {
  return path.join(ROOT, name, "nested");
}

/** The record as a reader sees it — parsed from the bytes on disk, never from memory. */
function readRecord(directory) {
  return JSON.parse(readFileSync(path.join(directory, RECORD), "utf8"));
}

// ---------------------------------------------------------------------------------------
// 1-2. Every key present, and `code` is the RUNNER'S number
// ---------------------------------------------------------------------------------------

test("1. a green run writes a record with every decided key present and nothing else", () => {
  const directory = fresh("green");
  const report = "artifacts/testenv-r1-7/20260102T030405Z/scenario-the-case-junit.xml";

  // The writer CREATES its directory: the CLI's first read must not depend on `up` having run.
  const written = writeScenarioStatus(directory, {
    verdict: "green",
    code: 0,
    label: "the-case",
    report,
    reason: null,
  });

  assert.equal(written, path.join(directory, RECORD), `the writer returned ${written}, not the record it wrote`);
  const record = readRecord(directory);
  assert.deepEqual(Object.keys(record).sort(), KEYS, `the record's keys are ${JSON.stringify(Object.keys(record).sort())}`);
  assert.equal(record.verdict, "green");
  assert.equal(record.code, 0, `a green run recorded code ${record.code}: the runner exited 0`);
  assert.equal(record.label, "the-case");
  assert.equal(record.report, report, "the record does not carry the report path it was given");
  assert.equal(record.reason, null, "a green run recorded a reason, and it has nothing to explain");
  assert.match(
    record.finished,
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    `"finished" is not an ISO-8601 UTC stamp: ${record.finished}`,
  );
});

test("2. a red run records the RUNNER'S own exit code — not make's 2, not the normalised 1", () => {
  const directory = fresh("red");
  // 3, deliberately: an integer that is neither make's 2 nor the 1 this library returns, so a
  // normalised or substituted code cannot pass this assertion by coincidence.
  writeScenarioStatus(directory, {
    verdict: "red",
    code: 3,
    label: "all",
    report: "artifacts/testenv-r1-7/20260102T030405Z/scenario-all-junit.xml",
    reason: null,
  });

  const record = readRecord(directory);
  assert.equal(
    record.code,
    3,
    `the recorded code is ${record.code}: the record must carry the RUNNER's own status, never make's 2 and never this library's normalised 1`,
  );
  assert.equal(record.verdict, "red");
  assert.deepEqual(Object.keys(record).sort(), KEYS);
});

test("3. a refused invocation records the verdict AND the sentence, with a null code", () => {
  const directory = fresh("refused");
  const reason = 'there is no case "nope" in the PAIR\'s case directory /pair/scenarios (/pair/scenarios/nope.test.mjs does not exist).';

  writeScenarioStatus(directory, { verdict: "refused", code: null, label: "nope", report: null, reason });

  const record = readRecord(directory);
  assert.equal(
    record.verdict,
    "refused",
    "the record does not carry the verdict: without it the CLI cannot keep a refusal at 2 while a RED run becomes 1",
  );
  assert.equal(record.code, null, `a refusal that measured nothing recorded code ${record.code}`);
  assert.equal(record.reason, reason, "the record does not carry the refusal's own sentence");
  assert.equal(record.report, null);
  assert.deepEqual(Object.keys(record).sort(), KEYS);
});

test("4. an unknown verdict is refused instead of serialized", () => {
  // The CLI's 2-versus-1 decision rests on the verdict being ONE of three: a fourth value would be a
  // record nobody can interpret, which is worse than no record at all (the missing record has its own
  // honest branch).
  assert.throws(
    () => writeScenarioStatus(fresh("unknown-verdict"), { verdict: "passed", code: 0, label: "all", report: null, reason: null }),
    /passed/,
    "an unknown verdict was serialized into the record",
  );
});

// ---------------------------------------------------------------------------------------
// 5. A second write replaces the first, and a write that cannot finish leaves the first intact
// ---------------------------------------------------------------------------------------

test("5. a second write replaces the first, leaving no temp file behind", () => {
  const directory = fresh("replace");
  writeScenarioStatus(directory, { verdict: "green", code: 0, label: "all", report: "a.xml", reason: null });
  const first = readRecord(directory);

  writeScenarioStatus(directory, { verdict: "red", code: 1, label: "all", report: "b.xml", reason: null });

  assert.deepEqual(
    readdirSync(directory),
    [RECORD],
    `the directory holds ${JSON.stringify(readdirSync(directory))}: a temp file from the write survived`,
  );
  const second = readRecord(directory);
  assert.equal(second.verdict, "red", "the second write did not replace the first");
  assert.equal(second.report, "b.xml");
  assert.equal(first.verdict, "green", "the first read already saw the second write: the two are not distinguishable");
});

test("6. a write that cannot complete never truncates the record a reader may be holding", (t) => {
  if (process.getuid?.() === 0) {
    t.skip("running as root: a mode 000 directory does not stop a root writer, so this state cannot be produced here");
    return;
  }
  const directory = fresh("locked");
  writeScenarioStatus(directory, { verdict: "green", code: 0, label: "all", report: null, reason: null });
  const before = readFileSync(path.join(directory, RECORD), "utf8");

  chmodSync(directory, 0o500);
  try {
    // Writing in place would have emptied the record before failing; a temp file + rename cannot.
    assert.throws(() => writeScenarioStatus(directory, { verdict: "red", code: 1, label: "all", report: null, reason: null }));
    assert.equal(
      readFileSync(path.join(directory, RECORD), "utf8"),
      before,
      "the failed write changed the record a reader could have been holding",
    );
    assert.deepEqual(readdirSync(directory), [RECORD], "the failed write left a temp file behind");
  } finally {
    chmodSync(directory, 0o755);
  }
});

// ---------------------------------------------------------------------------------------
// 7. The resolver: the UN-STAMPED artifact directory, equal to profile()'s own answer
// ---------------------------------------------------------------------------------------

test("7. the resolver answers the run's UN-STAMPED artifact directory, as profile() derives it", () => {
  for (const runId of ["red1", "T2-lane-status"]) {
    const resolved = runArtifactsDirectory({ RUN_ID: runId }, PAIR);
    const derived = profile(runId, PAIR, { root: REPO_ROOT });

    assert.ok(path.isAbsolute(resolved), `the resolution is not an absolute path: ${resolved}`);
    assert.equal(
      resolved,
      path.join(REPO_ROOT, derived.RUN_ARTIFACTS_PATH),
      `the resolver answered ${resolved}, and profile() names ${derived.RUN_ARTIFACTS_PATH} for RUN_ID '${runId}'`,
    );
    // The record must land BESIDE `stack-id.txt`, which `up` writes into the run's own project
    // directory — not inside a per-invocation `<UTC stamp>/`, which is where the JUnit report goes.
    assert.equal(
      path.basename(resolved),
      derived.RUN_PROJECT,
      `the resolution ends in ${path.basename(resolved)} instead of the run's project ${derived.RUN_PROJECT}`,
    );
    assert.doesNotMatch(
      path.basename(resolved),
      /^\d{8}T\d{6}Z$/,
      `the resolution carries a UTC stamp (${path.basename(resolved)}): the record would land inside a report directory instead of beside stack-id.txt`,
    );
  }

  // The documented single-run alias: RUN_ID unset and the literal `default` are the same directory.
  const unset = runArtifactsDirectory({}, PAIR);
  const literal = runArtifactsDirectory({ RUN_ID: "default" }, PAIR);
  assert.equal(unset, literal, "an unset RUN_ID and the literal `default` resolved to two different directories");
  assert.equal(
    unset,
    path.join(REPO_ROOT, profile(undefined, PAIR, { root: REPO_ROOT }).RUN_ARTIFACTS_PATH),
    "the default lane's artifact directory does not come from profile()'s RUN_ARTIFACTS_PATH",
  );
});

test("8. the resolver refuses to invent a directory for a RUN_ID that derives nothing", () => {
  // `---` sanitizes to an empty token: run-profile refuses it rather than falling back to the shared
  // default lane, and the resolver must not paper over that with a directory of its own.
  assert.throws(
    () => runArtifactsDirectory({ RUN_ID: "---" }, PAIR),
    /derive|token/,
    "an underivable RUN_ID was given an artifact directory instead of being refused",
  );
});

// ---------------------------------------------------------------------------------------
// 9. The tie to the invocation: the record carries the value the CLI handed the child
// ---------------------------------------------------------------------------------------
//
// A record on disk is not automatically THIS run's verdict. The recipe clears it and then runs the
// lane, and the clear can fail (an artifact directory nobody may write into), which stops `make`
// before the lane starts — so the CLI compares the record's invocation with the one it generated.
// That comparison is only meaningful if the writer RECORDS the value, which is what this case pins:
// the child inherits the CLI's environment through `make`, so the value is read from `process.env`.

/**
 * Run `body` with `TESTENV_SCENARIO_INVOCATION` set to `value` (or absent), and restore the ambient
 * environment afterwards, so no later case in this file — or in another suite sharing the process —
 * can answer differently because of this one.
 */
function withInvocation(value, body) {
  const previous = process.env[INVOCATION];
  if (value === undefined) delete process.env[INVOCATION];
  else process.env[INVOCATION] = value;
  try {
    return body();
  } finally {
    if (previous === undefined) delete process.env[INVOCATION];
    else process.env[INVOCATION] = previous;
  }
}

test("9. the record carries the invocation the CLI handed the child, and `null` when it handed none", () => {
  const handed = "7b3d1f60-5c22-4a89-9e44-0a1f2d3c5b67";
  const withValue = fresh("invocation-handed");

  withInvocation(handed, () => {
    writeScenarioStatus(withValue, { verdict: "green", code: 0, label: "all", report: null, reason: null });
  });

  const recorded = readRecord(withValue);
  assert.equal(
    recorded.invocation,
    handed,
    `the record carries ${JSON.stringify(recorded.invocation)} instead of the invocation the CLI handed the child, so a PREVIOUS run's verdict could be read as this one's`,
  );
  assert.deepEqual(Object.keys(recorded).sort(), KEYS, "the key is not part of the closed schema");

  // THE OTHER HALF, and it must not be read as the same case: under `certify`'s sub-make no value is
  // handed over, and that record must still be WRITABLE and readable — `null` is a decided value, not
  // a missing one, because the record's schema always carries every key.
  const withNone = fresh("invocation-absent");
  withInvocation(undefined, () => {
    writeScenarioStatus(withNone, { verdict: "green", code: 0, label: "all", report: null, reason: null });
  });

  const bare = readRecord(withNone);
  assert.equal(bare.invocation, null, `a record written with no invocation carries ${JSON.stringify(bare.invocation)}, not null`);
  assert.ok(Object.hasOwn(bare, "invocation"), "a record written with no invocation omits the key instead of carrying null");
  assert.deepEqual(Object.keys(bare).sort(), KEYS);

  // An EMPTY value is absent, not an invocation: two runs must never compare equal because one of them
  // handed down a blank.
  const withEmpty = fresh("invocation-empty");
  withInvocation("", () => {
    writeScenarioStatus(withEmpty, { verdict: "green", code: 0, label: "all", report: null, reason: null });
  });
  assert.equal(readRecord(withEmpty).invocation, null, "an empty value was recorded as an invocation");
});
