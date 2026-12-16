/**
 * @file scripts/up-recipe.test.mjs
 * @description S3: a one-shot that exits non-zero fails `up` with the one-shot's OWN exit code and
 * one stderr sentence naming the service.
 *
 * ## Why the recipe is the subject
 *
 * `docker compose up <service>` answers 0 regardless of the container's exit code. `Makefile`'s
 * one-shot line therefore used to carry `|| exit 1`, which replaced a one-shot's own failure code
 * with 1 — and without compose's `--abort-on-container-exit --exit-code-from <service>` it would
 * have answered 0 even when the one-shot failed. Both facts are properties of ONE recipe line, and
 * a unit test of a helper cannot see either. So this file extracts the REAL `up` recipe's one-shot
 * loop from the Makefile by its own header TEXT (never by line number) and RUNS that block with
 * bash against a stub `compose` executable.
 *
 * ## Hermetic
 *
 * No docker daemon, no `make`, no product checkout, no socket: one `mkdtempSync(tmpdir())` root,
 * removed in `after`, and a stub compose that only records its arguments and exits with the code
 * the case asked for.
 *
 * ## How to run it — this repository ships no runner
 *
 *   node --test scripts/up-recipe.test.mjs
 */
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { REPO_ROOT } from "./run-profile.mjs";

/** ONE scratch root for the whole file, outside the repository. */
const ROOT = mkdtempSync(path.join(tmpdir(), "up-recipe-"));

after(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

const MAKEFILE = readFileSync(path.join(REPO_ROOT, "Makefile"), "utf8");

/** One shell-safe single-quoted word, for the stub's own script text. */
function quoted(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

/**
 * The lines of ONE recipe, anchored on its own header TEXT and excluding the comment column above it:
 * what a recipe RUNS is the subject, not what it says it runs.
 */
function recipeOf(text, header) {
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
  assert.ok(body.length > 0, `the '${header}' recipe is empty, so nothing about its steps can be read`);
  return body;
}

/** THE one-shot loop of the `up` recipe, found by its own opening and closing text. */
function oneShotOwnLines() {
  const body = recipeOf(MAKEFILE, "up: repos");
  const start = body.findIndex((line) => line.includes('for one_shot in "$${UP_ONE_SHOT[@]}"'));
  assert.notEqual(
    start,
    -1,
    "the `up` recipe has no one-shot loop (`for one_shot in \"${UP_ONE_SHOT[@]}\"`), so the rule this file guards has no subject",
  );
  const end = body.findIndex((line, index) => index > start && line.includes("done;"));
  assert.ok(end > start, "the `up` recipe's one-shot loop is never closed with `done;`");
  return body.slice(start, end + 1);
}

/**
 * Write a stub `compose` that records every invocation and fails for ONE named service.
 *
 * The stub's exit code is a case input, never a property of the recipe, so the same block proves
 * both a zero one-shot and a failing one. A failure is attributed to the service named in the
 * arguments, so a multi-service case can prove the loop stops at the service that actually failed.
 */
function writeStub(directory) {
  const stub = path.join(directory, "compose-stub");
  writeFileSync(
    stub,
    [
      "#!/usr/bin/env bash",
      'printf \'%s\\n\' "$*" >> "${STUB_COMPOSE_LOG}"',
      'if [ -n "${STUB_FAIL_SERVICE:-}" ] && printf \'%s\\n\' "$*" | grep -Fq -- " ${STUB_FAIL_SERVICE}"; then',
      '  exit "${STUB_FAIL_CODE:-1}"',
      "fi",
      "exit 0",
      "",
    ].join("\n"),
    "utf8",
  );
  chmodSync(stub, 0o755);
  return stub;
}

/**
 * RUN the real one-shot block with bash: `$$` is unescaped the way make does it, `$(COMPOSE)` is
 * pointed at the stub, and a trailing marker stands for the lane that follows the loop. The marker
 * makes "the success path continues" and "a failure stops before the lane" observable, not asserted
 * about the recipe's text.
 */
function runOneShotBlock({ services = ["fixture-one-shot"], failService = services[0], exitCode = 0 }) {
  const lines = oneShotOwnLines();
  const region = lines
    .join("\n")
    .replaceAll("$$", "$")
    .replaceAll("$(COMPOSE)", '"${COMPOSE}"')
    .replace(/\\\s*$/, "");

  const directory = mkdtempSync(path.join(ROOT, "case-"));
  const log = path.join(directory, "compose.log");
  const stub = writeStub(directory);

  const script = ["set -u", `UP_ONE_SHOT=(${services.map(quoted).join(" ")})`, region, "echo AFTER-LOOP", ""].join("\n");
  const result = spawnSync("bash", ["-c", script], {
    cwd: directory,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      COMPOSE: stub,
      STUB_COMPOSE_LOG: log,
      STUB_FAIL_SERVICE: failService ?? "",
      STUB_FAIL_CODE: String(exitCode),
    },
  });

  const invocations = existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .filter((line) => line.trim() !== "")
    : [];
  return { ...result, invocations };
}

// ---------------------------------------------------------------------------------------
// S3 — a failing one-shot fails `up` with its OWN exit code, names the service, swallows nothing
// ---------------------------------------------------------------------------------------

test("S3: a one-shot that exits non-zero fails the up block with its own exit code and names the service", () => {
  for (const code of [1, 7]) {
    const result = runOneShotBlock({ exitCode: code });

    assert.equal(
      result.status,
      code,
      `a one-shot exiting ${code} must fail the up block with ${code} — its OWN code, never a generic 1 — not ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
    assert.equal(
      result.stderr,
      `up: one-shot 'fixture-one-shot' failed with exit code ${code}\n`,
      `stderr must be EXACTLY one sentence naming the failed service and its own exit code (got: ${JSON.stringify(result.stderr)})`,
    );
    assert.equal(
      result.stdout.includes("AFTER-LOOP"),
      false,
      `the lane ran although the one-shot failed — stdout:\n${result.stdout}`,
    );
    assert.equal(
      result.invocations.length,
      1,
      `the one-shot must be started exactly once, saw ${result.invocations.length} compose invocation(s): ${JSON.stringify(result.invocations)}`,
    );
  }
});

test("S3: a successful one-shot runs to completion and the up block continues to the lane", () => {
  const result = runOneShotBlock({ failService: null, exitCode: 0 });

  assert.equal(result.status, 0, `the up block failed after a one-shot exited 0:\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  assert.equal(result.stderr, "", `a successful one-shot must write no failure sentence to stderr, got: ${JSON.stringify(result.stderr)}`);
  assert.ok(result.stdout.includes("AFTER-LOOP"), `the up block stopped after a successful one-shot instead of continuing to the lane:\n${result.stdout}`);
  assert.equal(result.invocations.length, 1, `the one-shot must be started exactly once, saw ${result.invocations.length}`);
});

test("S3: the loop stops at the failing one-shot, naming the service that failed", () => {
  const result = runOneShotBlock({
    services: ["first-one-shot", "second-one-shot"],
    failService: "second-one-shot",
    exitCode: 7,
  });

  assert.equal(result.status, 7, `the failing one-shot's own code must escape the loop, got ${result.status}`);
  assert.equal(result.stderr, "up: one-shot 'second-one-shot' failed with exit code 7\n", `stderr must name the service that failed (got: ${JSON.stringify(result.stderr)})`);
  assert.equal(result.invocations.length, 2, `the loop must run the first one-shot, then stop at the second: ${JSON.stringify(result.invocations)}`);
  assert.equal(result.stdout.includes("AFTER-LOOP"), false, "the lane ran after the second one-shot failed");
});

test("S3: the one-shot invocation uses compose's own exit-code mechanism and swallows nothing", () => {
  const region = oneShotOwnLines().join("\n");

  assert.match(
    region,
    /--abort-on-container-exit/,
    "the one-shot start must pass `--abort-on-container-exit`, so compose stops when the one-shot finishes instead of leaving the command's own 0",
  );
  assert.match(
    region,
    /--exit-code-from "\$\$\{one_shot\}"/,
    "the one-shot start must pass `--exit-code-from <the one-shot>`, so compose returns the one-shot container's own exit code",
  );
  assert.match(
    region,
    /exit "\$\$\{one_shot_code\}"/,
    "the failure branch must exit with the captured one-shot's own code verbatim, not a literal",
  );
  for (const swallow of ["|| exit 1", "|| true", "|| :", "|| exit 0"]) {
    assert.ok(
      !region.includes(swallow),
      `the one-shot region carries '${swallow}', which replaces or discards the one-shot's own exit status: ${region}`,
    );
  }
});

test("S3: the one-shot start passes no --no-deps and names the service exactly twice", () => {
  const region = oneShotOwnLines().join("\n");
  assert.doesNotMatch(
    region,
    /--no-deps/,
    `the one-shot start must NOT pass --no-deps — compose's own depends_on conditions are what start and wait on its prerequisites: ${region}`,
  );

  const result = runOneShotBlock({ failService: null, exitCode: 0 });
  assert.equal(result.status, 0, `the up block failed after a successful one-shot:\nstderr:\n${result.stderr}`);
  assert.deepEqual(
    result.invocations,
    ["up --build --abort-on-container-exit --exit-code-from fixture-one-shot fixture-one-shot"],
    `the one-shot start must carry compose's own exit-code mechanism and name the service exactly twice, once for --exit-code-from and once for the service itself (got: ${JSON.stringify(result.invocations)})`,
  );
});

test("S3: an empty one-shot set proceeds straight to the lane with no compose call", () => {
  const result = runOneShotBlock({ services: [], failService: null, exitCode: 0 });

  assert.equal(result.status, 0, `an empty one-shot set must not fail the up block:\nstderr:\n${result.stderr}`);
  assert.equal(result.stderr, "", `an empty one-shot set must write no failure sentence to stderr, got: ${JSON.stringify(result.stderr)}`);
  assert.ok(result.stdout.includes("AFTER-LOOP"), `an empty one-shot set stopped before the lane:\n${result.stdout}`);
  assert.equal(result.invocations.length, 0, `an empty one-shot set must invoke compose zero times, saw: ${JSON.stringify(result.invocations)}`);
});
