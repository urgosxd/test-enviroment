/**
 * @file scripts/cli-exitcodes.test.mjs
 * @description S1, S3, S4: `scenario`'s exit code is the LANE'S own outcome, read from the record
 * the lane wrote — never inferred from make's status, and never typed over as "misuse".
 *
 * ## The defect these cases exist for
 *
 * `make` reports EVERY failed recipe as exit 2. `scenario` used to declare `refusalIsMisuse: true`,
 * so the CLI read that 2 as "your invocation was wrong" — including on the run whose case simply
 * failed, where the truth is the opposite: the invocation was right and the CODE is wrong. The
 * mechanism that removes the lie is not prose: `scenarios/lib/lane.mjs` WRITES the run's verdict
 * into `$(RUN_ARTIFACTS_PATH)/scenario-status.json`, and the CLI READS it. These cases pin the
 * mapping and nothing else:
 *
 *   verdict `red`      -> exit 1, stderr naming `lane: RED — the runner exited <code>` and the report
 *   verdict `green`    -> exit 0
 *   verdict `refused`  -> exit 2, with the refusal sentence this tool has always printed, unchanged
 *   no usable record   -> exit 1, saying it could NOT determine the lane's status — S4: «I could not
 *                         look» is never «you typed it wrong»
 *
 * ## How to run it — this repository ships no runner
 *
 *   node --test scripts/cli-exitcodes.test.mjs
 *
 * ## Hermetic, and honest about what it does NOT cover
 *
 * Every fixture is a directory under `mkdtempSync(tmpdir())`, removed in `after`: no docker, no
 * network, no product checkout, no `./bin/testenv`, no `make`, and no write anywhere in the
 * repository. The child is INJECTED (`io.run`), so what each case measures is the CLI's mapping
 * from a `make` status plus a record on disk, and nothing else. `RUN_ARTIFACTS_PATH` in `io.env` is
 * how a record is placed in the scratch directory instead of the checkout: it is the SAME variable
 * make derives and exports, answered by the ONE resolver (`scenarios/lib/lane.mjs`).
 *
 * NOT COVERED HERE, said so nobody reads this file as more: the lane's own WRITING of the record
 * (that is `scripts/lane-status-record.test.mjs`'s subject), whether a real run reaches these states
 * (that is the live proof set), and the byte identity of the other verbs' help pages (that is the
 * differential check).
 */

import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { main } from "./cli.mjs";

/** ONE scratch root for the whole file, outside the repository. */
const ROOT = mkdtempSync(path.join(tmpdir(), "cli-exitcodes-"));

after(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

/** The record's decided name, in the run's UN-STAMPED artifact directory. */
const RECORD = "scenario-status.json";

/**
 * The status `make` answers, and the ONLY status these cases hand the CLI: 2 for everything below,
 * because that is what a failed recipe is and it is exactly the value that used to be folded into
 * "misuse". A case that needs 0 says 0.
 */
const MAKE_STATUS = 2;

/** A directory this file may write a record into — inside the scratch root, never the checkout. */
function scratch(name) {
  const directory = path.join(ROOT, name);
  mkdirSync(directory, { recursive: true });
  return directory;
}

/**
 * The CLI driven through its own `main()`, with the child, the streams and the environment injected.
 * Nothing is spawned, so an exit code here is the CLI's decision and not a process's.
 */
function harness(status = MAKE_STATUS) {
  const out = [];
  const err = [];
  const calls = [];
  return {
    out,
    err,
    calls,
    io: (env = {}) => ({
      out: { write: (chunk) => out.push(chunk) },
      err: { write: (chunk) => err.push(chunk) },
      env,
      run: (call) => {
        calls.push(call);
        return { status };
      },
    }),
  };
}

/**
 * A record in the shape `scenarios/lib/lane.mjs` writes — every key present, `null` included — with
 * the fields a case cares about overridden.
 */
function record(directory, fields) {
  const decided = {
    verdict: "green",
    code: 0,
    label: "all",
    report: null,
    reason: null,
    finished: "2026-01-02T03:04:05.000Z",
    ...fields,
  };
  const target = path.join(directory, RECORD);
  writeFileSync(target, `${JSON.stringify(decided)}\n`, "utf8");
  return target;
}

/** The report path a red run names, repository-relative like the lane writes it. */
const REPORT = "artifacts/testenv-r1-7/20260102T030405Z/scenario-the-case-junit.xml";

// ---------------------------------------------------------------------------------------
// S1 — the lane RAN and failed: exit 1, the runner's own code, the report, and no "misuse"
// ---------------------------------------------------------------------------------------

test("S1: a RED lane exits 1, names the runner's own code and the report, and never says 'misuse'", async () => {
  const directory = scratch("red");
  record(directory, { verdict: "red", code: 3, label: "the-case", report: REPORT });
  const h = harness();

  const code = await main(["scenario"], h.io({ RUN_ARTIFACTS_PATH: directory }));
  const stderr = h.err.join("");

  assert.equal(code, 1, `a case that ran and failed is exit 1, not ${code}: ${stderr}`);
  // 3, deliberately: neither make's 2 nor the lane's normalised 1, so a guessed or normalised code
  // cannot satisfy this assertion by coincidence.
  assert.ok(
    stderr.includes("lane: RED — the runner exited 3"),
    `stderr does not carry the lane's own sentence for the runner's own code:\n${stderr}`,
  );
  assert.ok(stderr.includes(REPORT), `stderr does not name the report of what the runner saw:\n${stderr}`);
  assert.doesNotMatch(stderr, /misuse/, `a failed case is not a mistyped invocation:\n${stderr}`);
  assert.equal(h.out.join(""), "", "the CLI writes nothing of its own on stdout here");
});

test("S1: a nonzero make status with a record whose code is 0 is NOT silently reported green", async () => {
  // The record's verdict and code are the only facts read. A `red` verdict is 1 whatever the number
  // beside it says — and the number is printed as recorded, never replaced by one that reads better.
  const directory = scratch("red-zero");
  record(directory, { verdict: "red", code: 0, label: "the-case", report: REPORT });
  const h = harness();

  const code = await main(["scenario"], h.io({ RUN_ARTIFACTS_PATH: directory }));
  const stderr = h.err.join("");

  assert.equal(code, 1, `a red verdict must not answer 0: ${stderr}`);
  assert.ok(stderr.includes("lane: RED — the runner exited 0"), `stderr does not print the recorded code:\n${stderr}`);
  assert.doesNotMatch(stderr, /misuse/, stderr);
});

// ---------------------------------------------------------------------------------------
// S1 — green, and the refusal that stays a refusal
// ---------------------------------------------------------------------------------------

test("S1: a GREEN record exits 0", async () => {
  const directory = scratch("green");
  record(directory, { verdict: "green", code: 0, label: "all", report: REPORT });
  const h = harness();

  const code = await main(["scenario"], h.io({ RUN_ARTIFACTS_PATH: directory }));

  assert.equal(code, 0, `a green run is exit 0, not ${code}: ${h.err.join("")}${h.out.join("")}`);
});

test("S5-style PRESERVE: a REFUSED record keeps exit 2 and its sentence BYTE FOR BYTE", async () => {
  const directory = scratch("refused");
  record(directory, { verdict: "refused", code: null, label: "nope", report: null, reason: 'there is no case "nope"' });
  const h = harness();

  const code = await main(["scenario"], h.io({ RUN_ARTIFACTS_PATH: directory }));

  assert.equal(code, 2, `a refusal where nothing was measured stays 2, not ${code}: ${h.err.join("")}`);
  // The one sentence that must not move: the documented refusals (the pair's `scenarios/` absent,
  // empty or unlistable) are invocation-level stops, and their output is frozen.
  assert.equal(
    h.err.join(""),
    "\ntestenv: scenario REFUSED (exit 2) — the recipe refused before it measured anything, so this is misuse, not a failed check.\n",
    "the refusal sentence moved: the documented refusals are frozen contract",
  );
  assert.equal(h.out.join(""), "", "a refusal writes 0 bytes to stdout — nothing was started");
});

// ---------------------------------------------------------------------------------------
// S4 — the record could not be read: say so, and never blame the invocation
// ---------------------------------------------------------------------------------------

/** The exit-1, no-"misuse", could-not-determine shape every unreadable-record case must produce. */
function assertCouldNotDetermine(code, out, err, target, state) {
  const stderr = err.join("");
  assert.equal(code, 1, `an unreadable record is exit 1 (never 2), not ${code} — ${state}: ${stderr}`);
  assert.match(stderr, /could not determine the lane's status/i, `${state}: stderr does not say the status could not be determined:\n${stderr}`);
  assert.ok(stderr.includes(target), `${state}: stderr does not name the record it tried (${target}):\n${stderr}`);
  assert.doesNotMatch(stderr, /misuse/, `${state}: "I could not look" is never "you typed it wrong":\n${stderr}`);
  assert.equal(out.join(""), "", `${state}: nothing was measured, so nothing is written to stdout`);
}

test("S4: an ABSENT record exits 1 and says it could not determine the lane's status", async () => {
  const directory = scratch("absent");
  const h = harness();

  const code = await main(["scenario"], h.io({ RUN_ARTIFACTS_PATH: directory }));

  assertCouldNotDetermine(code, h.out, h.err, path.join(directory, RECORD), "absent");
});

test("S4: a record that is NOT JSON exits 1, and says so", async () => {
  const directory = scratch("not-json");
  const target = path.join(directory, RECORD);
  writeFileSync(target, "lane: RED — the runner exited 1\n", "utf8");
  const h = harness();

  const code = await main(["scenario"], h.io({ RUN_ARTIFACTS_PATH: directory }));

  assertCouldNotDetermine(code, h.out, h.err, target, "not JSON");
});

test("S4: a record with an UNKNOWN verdict exits 1 rather than being guessed at", async () => {
  const directory = scratch("unknown-verdict");
  const target = record(directory, { verdict: "passed", code: 0, label: "all" });
  const h = harness();

  const code = await main(["scenario"], h.io({ RUN_ARTIFACTS_PATH: directory }));

  assertCouldNotDetermine(code, h.out, h.err, target, "unknown verdict");
});

test("S4: a record MISSING a decided key exits 1 rather than being read as green", async () => {
  const directory = scratch("missing-key");
  const target = path.join(directory, RECORD);
  // A record without `code`: half a record is not a weaker record, it is one nobody can read.
  writeFileSync(target, `${JSON.stringify({ verdict: "red", label: "all", report: REPORT, reason: null, finished: "2026-01-02T03:04:05.000Z" })}\n`, "utf8");
  const h = harness();

  const code = await main(["scenario"], h.io({ RUN_ARTIFACTS_PATH: directory }));

  assertCouldNotDetermine(code, h.out, h.err, target, "missing key");
});

// ---------------------------------------------------------------------------------------
// S3 — every OTHER verb answers exactly what it answered before this change
// ---------------------------------------------------------------------------------------

test("S3 PRESERVE: a nonzero make status on `up` still exits 1 with the sentence it always printed", async () => {
  // `up` (and `down`, `certify`, `citation`, `doctor`) never declared `refusalIsMisuse`, so a failed
  // recipe has always been exit 1 with this sentence. Removing the declaration from `scenario` must
  // not move one byte of it.
  const h = harness(2);

  const code = await main(["up"], h.io());

  assert.equal(code, 1, `a failed \`up\` recipe is exit 1: ${h.err.join("")}`);
  assert.equal(
    h.err.join(""),
    "\ntestenv: up failed — make up exited 2. That is exit 1, not 2: your input was valid and the recipe ran.\n",
    "the failure sentence of a verb that declares no refusal moved",
  );
  assert.equal(h.out.join(""), "", "the CLI writes nothing of its own on stdout here");
});

test("S3 PRESERVE: a bad flag on `scenario` is still misuse — exit 2, 0 bytes on stdout, no child started", async () => {
  const h = harness();

  const code = await main(["scenario", "--bogus"], h.io({ RUN_ARTIFACTS_PATH: scratch("bogus") }));

  assert.equal(code, 2, `an unknown flag is misuse: ${h.err.join("")}`);
  assert.equal(
    h.err.join(""),
    "testenv: 'bogus' is not a flag.\n  the flags are: --run-id, --scenario, --feature, --working-tree, --replace, --certificate, --sha256, --local-only, --json\n",
    "the unknown-flag refusal moved",
  );
  assert.equal(h.out.join(""), "", "misuse starts nothing, so stdout stays empty");
  assert.equal(h.calls.length, 0, "misuse never reaches a child process");
});
