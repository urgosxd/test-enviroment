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
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { CASE_SUFFIX, casePopulation, main, runnerEnvironment } from "./lane.mjs";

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
