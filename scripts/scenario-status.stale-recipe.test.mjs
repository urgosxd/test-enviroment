/**
 * @file scripts/scenario-status.stale-recipe.test.mjs
 * @description The blocker class a LIVE proof closed, pinned hermetically: when the recipe's clear of
 * the previous status record FAILS, the recipe stops BEFORE the lane runs, and the record left on disk
 * must NOT read as this run's outcome.
 *
 * ## Why this file exists next to `lane-status-record.recipe.test.mjs`
 *
 * That suite asserts the recipe's four lines as TEXT — the guard, `mkdir -p`, the `rm -f`, the lane —
 * which is enough to notice a reordered or deleted line, and not enough to notice what the ORDER does
 * when the clear cannot complete. A live verifier reproduced the gap: with an artifact directory
 * nobody may write into, `rm -f` failed, `make` stopped at that line, the lane NEVER ran — and the CLI
 * answered for a record left by a PREVIOUS run, exit 0 for a stale GREEN. A green exit for a run that
 * measured nothing is the same lie this feature removes, pointing the other way, and no assertion
 * about the recipe's text can see it. So this file runs the recipe.
 *
 * ## What is asserted, and against WHAT
 *
 * The `scenario` recipe's four lines are READ AND PARSED out of the real `Makefile` at `REPO_ROOT`
 * (never retyped from memory: a shape that drifts makes the parsed line count wrong instead of
 * quietly asserting about a recipe this repository no longer has), and copied into a scratch
 * makefile with ONE substitution — the lane's own `node … run $(SCENARIO)` line becomes a marker that
 * records that it ran. The assertions are therefore about the recipe's SHAPE (does the lane start
 * after a failed clear?), never about the lane's work, and nothing here needs docker, `./bin/testenv`,
 * a lane, a socket or a network.
 *
 * ## Why the clear is made impossible with a DIRECTORY, and not with `chmod`
 *
 * `rm -f` never removes a directory — that holds for root and for an unprivileged runner alike —
 * whereas `chmod 500` on the parent directory is honoured by an unprivileged runner and silently
 * ignored by root, so a `chmod`-based trap would PASS for the wrong reason (or fail to reproduce the
 * blocker at all) depending on who runs the suite. The directory trick is the portable one.
 *
 * ## Rule 10 — an absent tool is not a red
 *
 * This file spawns the SYSTEM `make`, so `make` is probed once, up front. Absent, the two cases that
 * launch a recipe SKIP with their reason instead of failing: a missing tool proves nothing about the
 * rule (testenv-multirepo Rule 10), and the shape case above them still pins the recipe's text.
 *
 * ## How to run it — this repository ships no runner
 *
 *   node --test scripts/scenario-status.stale-recipe.test.mjs
 *
 * Hermetic: one `mkdtempSync(tmpdir())` root, removed in `after`; `make` runs with `cwd` set to a
 * directory under that root and a minimal environment, so nothing is written inside the checkout.
 */

import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { readScenarioStatus, SCENARIO_STATUS_FILE } from "./scenario-status.mjs";
import { REPO_ROOT } from "./run-profile.mjs";

/** ONE scratch root for the whole file, outside the repository. */
const ROOT = mkdtempSync(path.join(tmpdir(), "scenario-stale-recipe-"));

after(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

const MAKEFILE = path.join(REPO_ROOT, "Makefile");

/**
 * The non-empty steps of ONE recipe, anchored on its own header TEXT — never on a line number — and
 * excluding the comment column above it (a documented command is not an invocation).
 *
 * @param {string} header
 * @returns {string[]} each step with its leading tab removed
 */
function scenarioSteps(header = "scenario:") {
  const lines = readFileSync(MAKEFILE, "utf8").split("\n");
  const headers = lines
    .map((line, index) => ({ line: line.trimEnd(), index }))
    .filter((entry) => entry.line === header);

  assert.equal(
    headers.length,
    1,
    `the Makefile declares ${headers.length} recipe headers named '${header}' and must declare exactly one — a second one is a second recipe for one act, and this probe could copy either`,
  );

  const body = [];
  for (const line of lines.slice(headers[0].index + 1)) {
    if (!line.startsWith("\t")) break;
    body.push(line);
  }

  const steps = body.map((line) => line.replace(/^\t/, "")).filter((step) => step.trim() !== "");
  assert.ok(steps.length > 0, `the '${header}' recipe is empty, so nothing about its order can be read`);
  return steps;
}

/**
 * The system `make`, probed once. An absent tool is reported as a SKIP by the cases that need it, not
 * as a red (testenv-multirepo Rule 10): the recipe's shape is still asserted without it.
 */
const MAKE_PROBE = spawnSync("make", ["--version"], { encoding: "utf8" });
const MAKE_AVAILABLE = !MAKE_PROBE.error && MAKE_PROBE.status === 0;
const MAKE_ABSENT = `the system \`make\` is not runnable here (${
  MAKE_PROBE.error?.message ?? `\`make --version\` exited ${MAKE_PROBE.status}`
}), so this recipe could not be launched; an absent tool is not a red — the recipe's shape is still pinned by the case above, and only the launch is skipped`;

/**
 * Write a scratch makefile holding the REAL recipe's steps, with its lane line replaced by a marker.
 *
 * The substitution is done on the step this function FINDS, not on an index written here: if the lane
 * line ever stops being the last step, or stops naming the lane, this throws instead of probing a
 * recipe whose shape changed underneath it.
 *
 * @param {string} caseDirectory
 * @param {string} marker - absolute path the lane line `touch`es when it runs
 * @returns {string} the scratch makefile's path
 */
function writeScratchRecipe(caseDirectory, marker) {
  const steps = scenarioSteps();
  const lane = steps[steps.length - 1];

  assert.match(
    lane,
    /^@node\s.*scenarios\/lib\/lane\.mjs\s+run\b/,
    `the 'scenario' recipe's last step is not the lane invocation, so this probe cannot tell which line launched the lane:\n${lane}`,
  );

  const steps2 = steps.slice(0, -1).concat(`@touch ${marker}`);
  mkdirSync(caseDirectory, { recursive: true });

  const makefile = path.join(caseDirectory, "Makefile");
  writeFileSync(
    makefile,
    ["# scratch recipe, copied from the real Makefile by scenario-status.stale-recipe.test.mjs", ".PHONY: scenario", "scenario:", ...steps2.map((step) => `\t${step}`), ""].join("\n"),
    "utf8",
  );
  return makefile;
}

/**
 * Run the scratch recipe with `RUN_ARTIFACTS_PATH` pointing at a scratch artifact directory, and
 * nothing else handed to it: a minimal environment and a `cwd` under the scratch root, so a recipe
 * that compiles to something unexpected still cannot write inside the checkout.
 *
 * @param {string} makefile
 * @param {string} artifacts
 */
function runScratchRecipe(makefile, artifacts) {
  return spawnSync("make", ["--no-print-directory", "-f", makefile, "scenario"], {
    cwd: ROOT,
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", RUN_ARTIFACTS_PATH: artifacts },
  });
}

// ---------------------------------------------------------------------------------------
// S2 — the shape this probe copies, asserted before anything is launched
// ---------------------------------------------------------------------------------------

test("S2: the `scenario` recipe is still the guard, `mkdir`, the clear and the lane — in that order", () => {
  const steps = scenarioSteps();

  assert.equal(
    steps.length,
    4,
    `the \`scenario\` recipe is ${steps.length} non-empty step(s), not the four this probe copies — the recipe's SHAPE moved, and a probe that copied it blindly would assert about a recipe nobody has:\n${steps.join("\n")}`,
  );

  assert.match(
    steps[0],
    /^@test -n "\$\(RUN_ARTIFACTS_PATH\)" \|\| \{ .*exit 2; \}$/,
    `the first step is not the empty-expansion guard that refuses before anything is cleared or run:\n${steps[0]}`,
  );
  assert.equal(steps[1], "@mkdir -p $(RUN_ARTIFACTS_PATH)", `the recipe does not create the run's artifact directory: ${steps[1]}`);

  // THE CLEAR, named from the record's own single-sourced name — the step the blocker needs to fail.
  assert.equal(
    steps[2],
    `@rm -f $(RUN_ARTIFACTS_PATH)/${SCENARIO_STATUS_FILE}`,
    `the recipe no longer clears the previous run's status record with the name the reader reads, so the blocker this file pins cannot occur: ${steps[2]}`,
  );

  // THE LANE, last and alone — the step the probe replaces with its marker.
  assert.match(
    steps[3],
    /^@node\s.*scenarios\/lib\/lane\.mjs\s+run\b/,
    `the last step is not the lane invocation, so the marker would replace something else:\n${steps[3]}`,
  );
  assert.equal(steps[steps.length - 1], steps[3], "the lane invocation is not the recipe's last step");
});

// ---------------------------------------------------------------------------------------
// S4/S2 — the blocker: a clear that cannot complete stops the run before the lane
// ---------------------------------------------------------------------------------------

test("S4: a clear that CANNOT complete stops the recipe before the lane, and the leftover is not this run's outcome", (t) => {
  if (!MAKE_AVAILABLE) return t.skip(MAKE_ABSENT);

  const caseDirectory = path.join(ROOT, "clear-fails");
  const artifacts = path.join(caseDirectory, "artifacts");
  const recordPath = path.join(artifacts, SCENARIO_STATUS_FILE);

  // THE TRAP, and why it is a DIRECTORY rather than a `chmod 500` parent: `rm -f` never removes a
  // directory, for root and for an unprivileged runner alike, while a read-only parent is honoured by
  // an unprivileged runner and ignored by root — so a `chmod` trap would pass or fail depending on
  // who runs the suite, and a gate that depends on the uid is a flaky gate. This one is portable.
  mkdirSync(recordPath, { recursive: true });

  const marker = path.join(caseDirectory, "lane-ran");
  const makefile = writeScratchRecipe(caseDirectory, marker);

  const result = runScratchRecipe(makefile, artifacts);

  assert.notEqual(
    result.status,
    0,
    `the recipe answered 0 although the clear could not complete — the run that measured nothing reported success:\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );

  // stderr NAMES the failed clear, so the non-zero status cannot be read as the lane's own failure.
  //
  // The VERB is deliberately not pinned: `rm`'s wording is the implementation's, not the contract's.
  // GNU coreutils says `cannot remove`, BSD/macOS says `rm: <path>: is a directory`, a permission
  // failure says `Permission denied`, and a busy file says `cannot unlink`. Asserting one of those
  // phrasings would red on any other host for a reason that has nothing to do with the recipe's
  // ORDER — a flake in the only pin of that order. What IS portable and IS the claim: the failure was
  // reported, and it names the record's own path, so the reader knows WHICH step stopped the run.
  const CLEAR_FAILURE_WORDS = ["cannot remove", "cannot delete", "cannot unlink", "permission denied", "is a directory"];
  const clearFailure = result.stderr
    .split("\n")
    .find((line) => line.includes(SCENARIO_STATUS_FILE) && CLEAR_FAILURE_WORDS.some((word) => line.toLowerCase().includes(word)));
  assert.ok(
    clearFailure,
    `stderr reports no failure naming ${SCENARIO_STATUS_FILE} (one of: ${CLEAR_FAILURE_WORDS.join(", ")}), so nothing in this run says WHERE it stopped:\n${result.stderr}`,
  );

  // THE LANE NEVER RAN: this is the half a text assertion about the recipe cannot see.
  assert.equal(existsSync(marker), false, `the lane ran although the clear had already failed — stderr:\n${result.stderr}`);

  // AND THE LEFTOVER IS NOT AN OUTCOME: the reader must answer "I could not look", never a verdict.
  const read = readScenarioStatus(artifacts);
  assert.equal(read.ok, false, `the unreadable leftover on disk was read as this run's outcome: ${JSON.stringify(read.record)}`);
  assert.equal(read.path, recordPath, `the reader looked for the record at ${read.path} instead of the path the recipe clears`);
  assert.equal(read.record, undefined, "the refused read still answered a record, which the CLI would then interpret");
});

// ---------------------------------------------------------------------------------------
// S4/S2 — Rule 11: the same scratch recipe with a CLEARABLE stale record reaches the lane
// ---------------------------------------------------------------------------------------

test("S4: the same scratch recipe with a CLEARABLE stale record clears it and runs the lane", (t) => {
  if (!MAKE_AVAILABLE) return t.skip(MAKE_ABSENT);

  const caseDirectory = path.join(ROOT, "clear-works");
  const artifacts = path.join(caseDirectory, "artifacts");
  const recordPath = path.join(artifacts, SCENARIO_STATUS_FILE);

  // A stale GREEN left by a previous invocation — the shape that answered exit 0 for a run that never
  // happened, which is the blocker. It MUST be readable first, or this control proves nothing.
  mkdirSync(artifacts, { recursive: true });
  writeFileSync(
    recordPath,
    `${JSON.stringify({ verdict: "green", code: 0, label: "a-previous-run", report: null, reason: null, finished: "2026-01-02T03:04:05.000Z" })}\n`,
    "utf8",
  );
  assert.equal(
    readScenarioStatus(artifacts).ok,
    true,
    "the planted stale record is not even readable, so this control cannot show that the clear REMOVED the false verdict",
  );

  const marker = path.join(caseDirectory, "lane-ran");
  const makefile = writeScratchRecipe(caseDirectory, marker);

  const result = runScratchRecipe(makefile, artifacts);

  assert.equal(result.status, 0, `the recipe failed although the clear could complete:\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  assert.ok(existsSync(marker), `the lane did not run although the clear succeeded:\n${result.stderr}`);
  assert.equal(existsSync(recordPath), false, "the stale record survived the clear, so a previous run's GREEN would be read as this one's");
  assert.equal(readScenarioStatus(artifacts).ok, false, "the cleared run's directory still answers a record, and this run wrote none");
});
