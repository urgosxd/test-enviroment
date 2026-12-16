/**
 * @file scripts/compose.render-only.test.mjs
 * @description THE RENDER-ONLY MODE OF THE COMPOSE DOOR, proven both ways: the default still creates
 * the run's host directory, the render-only run creates nothing, and the guard cannot be deleted
 * without this suite going red.
 *
 * ## What this file is
 *
 *   node --test scripts/compose.render-only.test.mjs
 *
 * `scripts/compose.sh` has exactly ONE filesystem write — `workdir/<run>/{sources,misses}`, created
 * because Docker would otherwise create the bind-mount target as root. A read-only check (the
 * `doctor` verb) must render the model through that same door without writing anything, so the write
 * is behind `TESTENV_COMPOSE_RENDER_ONLY=1`, with the default preserved byte for byte.
 *
 * ## The two cases, and why the second one exists
 *
 *   * the BEHAVIOURAL case runs the real script twice with a `docker` STUB on `PATH` that only exits
 *     0 — `config -q` renders and starts nothing, so no daemon is needed and none is contacted — and
 *     compares the two runs: identical status, identical stdout, identical stderr, and the directory
 *     present after the default run and absent after the render-only one;
 *   * the STRUCTURAL case reads the script. The behavioural one NEEDS a pair (`TESTENV_PACK`) and
 *     skips without one — correctly, because a pair nobody could select proves nothing. That skip is
 *     exactly why the guard would otherwise be unpinned wherever no pair is selectable: a guard
 *     deleted while nobody is looking must still turn this suite red.
 *
 * ## What this file does not prove
 *
 * Whether the pair renders. That is the pair's and the run profile's business, and the two runs are
 * compared to EACH OTHER on purpose: a checkout whose pair and core come from incompatible generations
 * fails the same way in both modes, and the two runs being identical is still the whole claim here —
 * the mode changed nothing but the directory. What a green `config -q` means is `doctor`'s subject.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { pairView } from "./pair.mjs";
import { profile } from "./run-profile.mjs";

/** This checkout. Derived from the file's own location, never from the caller's cwd. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMPOSE = path.join(ROOT, "scripts", "compose.sh");

/** One run id for both probes, so the TWO runs own the same derived directory and can be compared. */
const RUN_ID = "render-only-probe";

/**
 * The directory `scripts/run-profile.mjs` derives for this run id: `workdir/<project>`, and the
 * project carries the sanitized run id. The PREFIX is what the cleanup may touch — never `workdir`
 * wholesale, because the human's own run directories live there too.
 */
const DERIVED_PREFIX = "testenv-render_only_probe-";

/** Every directory this file's own run id derives, right now. */
function derivedDirectories() {
  const workdir = path.join(ROOT, "workdir");
  if (!existsSync(workdir)) return [];
  return readdirSync(workdir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(DERIVED_PREFIX))
    .map((entry) => path.join(workdir, entry.name))
    .sort();
}

/** Remove ONLY the directories this file's run id derives. `workdir` itself is never touched. */
function removeDerivedDirectories() {
  for (const directory of derivedDirectories()) rmSync(directory, { recursive: true, force: true });
}

/**
 * A `docker` that answers renders and nothing else, placed FIRST on `PATH`.
 *
 * `config -q` is a render: it reads the files, interpolates and validates, and never contacts a
 * daemon. The stub makes that explicit — if the script ever needed Docker for real, this probe would
 * answer 0 without one and the comparison below would say nothing, so the stub's presence is checked
 * through the absence of a "command not found" before the runs are trusted.
 *
 * `config --format json` answers a model whose port mappings carry the run's derived PUBLISHED host
 * ports, because the door runs its ONE discovery render through the same docker and derives the
 * container ports from THAT model: a stub answering nothing would be refused as NOT MEASURED before
 * the two modes could be compared at all.
 */
function dockerStub(t, runId) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "compose-render-only-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const view = pairView();
  const derived = profile(runId, view);
  const model = {
    name: derived.RUN_PROJECT,
    services: {
      [view.byName.backend.service]: { ports: [{ target: 4173, published: String(derived.RUN_BACKEND_PORT), protocol: "tcp" }] },
      [view.byName.frontend.webService]: { ports: [{ target: 80, published: String(derived.RUN_WEB_PORT), protocol: "tcp" }] },
    },
  };
  const stub = path.join(directory, "docker");
  writeFileSync(
    stub,
    `#!/bin/sh\n# render-only probe: a render writes nothing and starts nothing\ncase "$*" in\n  *"config --format json"*) cat <<'__PROBE_MODEL__'\n${JSON.stringify(model, null, 2)}\n__PROBE_MODEL__\n    exit 0 ;;\n  *) exit 0 ;;\nesac\n`,
  );
  chmodSync(stub, 0o755);
  return directory;
}

/** One `compose.sh config -q`, with the given extra environment, stdout and stderr captured. */
function render(environment) {
  return spawnSync(COMPOSE, ["config", "-q"], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, RUN_ID, ...environment },
  });
}

test("S6: the default run still creates the run's host directory, the render-only run creates none, and both render identically", (t) => {
  const pair = process.env.TESTENV_PACK ?? "";
  if (pair === "" || !existsSync(path.join(pair, "pack.yaml"))) {
    t.skip(`no pair to select: TESTENV_PACK=${JSON.stringify(pair)} holds no pack.yaml, so a render proves nothing`);
    return;
  }

  const stubDirectory = dockerStub(t, RUN_ID);
  const environment = { PATH: `${stubDirectory}${path.delimiter}${process.env.PATH ?? ""}` };
  // A previous interrupted run must not be read as this one's result.
  removeDerivedDirectories();
  t.after(removeDerivedDirectories);

  // 1. THE PRESERVING DEFAULT: unset, exactly as every existing caller leaves it.
  const before = derivedDirectories();
  const byDefault = render(environment);
  const afterDefault = derivedDirectories();

  assert.deepEqual(before, [], "the probe starts from no directory of its own run id, or its result is not its own");
  assert.equal(afterDefault.length, 1, `the default run creates the run's host directory: ${JSON.stringify(afterDefault)} (stderr: ${byDefault.stderr})`);
  for (const name of ["sources", "misses"]) {
    assert.ok(existsSync(path.join(afterDefault[0], name)), `the default run creates ${name}/ under ${afterDefault[0]}: ${byDefault.stderr}`);
  }
  assert.doesNotMatch(byDefault.stderr, /command not found|not found/, "the docker STUB was reached: this probe compares two renders, not two missing commands");
  assert.equal(byDefault.error, undefined, `compose.sh is runnable: ${byDefault.error}`);

  // 2. THE NEW MODE: same run id, same environment, one variable.
  removeDerivedDirectories();
  const renderOnly = render({ ...environment, TESTENV_COMPOSE_RENDER_ONLY: "1" });
  const afterRenderOnly = derivedDirectories();

  assert.deepEqual(afterRenderOnly, [], `a render-only run creates NO host state: ${JSON.stringify(afterRenderOnly)} (stderr: ${renderOnly.stderr})`);

  // 3. THE TWO RUNS ARE THE SAME RENDER. The mode may change the directory and nothing else: a
  // different status, or a byte of stdout/stderr that differs, would mean the mode changed the model.
  assert.equal(renderOnly.status, byDefault.status, `same exit status in both modes: default=${byDefault.status} render-only=${renderOnly.status}`);
  assert.equal(renderOnly.stdout, byDefault.stdout, `same stdout in both modes: ${JSON.stringify(byDefault.stdout)} vs ${JSON.stringify(renderOnly.stdout)}`);
  assert.equal(renderOnly.stderr, byDefault.stderr, `same stderr in both modes: ${JSON.stringify(byDefault.stderr)} vs ${JSON.stringify(renderOnly.stderr)}`);
});

test("S12: the render-only guard is IN THE SCRIPT — a behavioural probe skips without a pair, and a deleted guard must still turn this suite red", () => {
  const source = readFileSync(COMPOSE, "utf8");

  // The ONE write the read-only promise depends on, spelled exactly as the script spells it.
  const mkdirLine = 'mkdir -p "${COMPOSE_ROOT}/${RUN_WORKDIR}/sources" "${COMPOSE_ROOT}/${RUN_WORKDIR}/misses"';
  const occurrences = source.split(mkdirLine).length - 1;
  assert.equal(occurrences, 1, `compose.sh has exactly one run-directory write, and this file guards THAT line: found ${occurrences}`);

  // The mode travels as an ENVIRONMENT NAME, never as a flag: the script reads it, defaults it to 0,
  // and everything except the literal "1" keeps today's behaviour.
  assert.match(source, /TESTENV_COMPOSE_RENDER_ONLY/, "the render-only mode is named in the script at all");
  // Read as a STRING, not a pattern: the guard's own line, character for character. The mode is an
  // environment variable that DEFAULTS to 0, so unset is the preserving default and only "1" is new.
  const guardOpening = 'if [ "${TESTENV_COMPOSE_RENDER_ONLY:-0}" != "1" ]; then';
  assert.ok(source.includes(guardOpening), `the guard opens with the render-only variable, defaulted: ${guardOpening}`);

  // THE ASSERTION THE UNIT TURNS ON: the write sits INSIDE the guard, not beside it.
  const guardStart = source.indexOf('if [ "${TESTENV_COMPOSE_RENDER_ONLY');
  assert.ok(guardStart >= 0, "the guard opens with the render-only variable");
  const guardEnd = source.indexOf("\nfi", guardStart);
  assert.ok(guardEnd > guardStart, "the guard is CLOSED, so exactly the write is conditional and nothing after it");
  const guarded = source.slice(guardStart, guardEnd);
  assert.ok(
    guarded.includes(mkdirLine),
    `the run-directory write is inside the render-only guard, between:\n${guarded}\n— a write left outside it is host state a read-only check cannot help creating`,
  );

  // And NOTHING after the guard was made conditional by accident: the compose call is still the last
  // statement of the script, unconditional, with its argument pass-through intact.
  assert.match(source, /^exec docker compose -p "\$\{RUN_PROJECT\}" -f "\$\{COMPOSE_ROOT\}\/\$\{PAIR_PATH_COMPOSE_FILE\}" "\$@"$/m);
});
