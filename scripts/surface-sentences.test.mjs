/**
 * @file scripts/surface-sentences.test.mjs
 * @description S8 + S12: the documents that state the surface state the surface that exists — plus
 * S4/D7, the `up` recipe that has to INVOKE the stale-process guard to make any of it true.
 *
 * S12 — no tracked document may still describe this repository as having three verbs.
 * S8  — every sentence that enumerates the verbs enumerates ALL of them, read from `COMMANDS`.
 * S4/D7 — the guard is WIRED: `up` recreates a stale container AFTER the group's build and BEFORE the
 *   group's health wait, for exactly the services that build an image, while the provider stub keeps
 *   its own unconditional recreation. Proven from the recipe's own lines, so deleting a guard line is
 *   a red suite instead of a silently unwired module.
 *
 * Read-only: these cases open the tracked files and the command table, and write nothing.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { COMMANDS } from "./cli.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(path.join(ROOT, relative), "utf8");

/** The sentence that enumerates the surface: up to the first code fence or heading. */
function preamble(text) {
  const end = Math.min(
    ...[text.indexOf("```"), text.indexOf("\n## ")].filter((index) => index !== -1),
  );
  return end === -1 ? text : text.slice(0, end);
}

test("S12: no tracked document still says three verbs", () => {
  for (const relative of ["AGENTS.md", "README.md", "Makefile", "scripts/cli.mjs"]) {
    assert.doesNotMatch(read(relative), /three verbs/i, `${relative} still says three verbs`);
  }
});

test("S8/S12: AGENTS.md and README.md name EVERY verb in the sentence that states the surface", () => {
  for (const relative of ["AGENTS.md", "README.md"]) {
    const sentence = preamble(read(relative));
    for (const command of COMMANDS) {
      assert.match(
        sentence,
        new RegExp(`\\b${command.name}\\b`),
        `${relative}'s surface sentence does not name '${command.name}'`,
      );
    }
  }
});

test("S12: the Makefile header names the same verbs as the CLI table", () => {
  const header = read("Makefile").split("## The invariant")[0];
  for (const command of COMMANDS) {
    assert.match(header, new RegExp(`testenv ${command.name}\\b`), `the Makefile header does not name '${command.name}'`);
  }
});

// ---------------------------------------------------------------------------------------
// S4/D7 — the stale-process guard's PLACE in the `up` recipe
// ---------------------------------------------------------------------------------------

/**
 * The `up` recipe's own lines, and nothing else.
 *
 * A recipe line starts with a TAB; anything that does not ends the recipe. That is what makes the four
 * order rules below assertions about ONE recipe instead of assertions about the whole file — a guard
 * line that drifted into another target would satisfy a whole-file search and still be wrong.
 *
 * The preceding comment column belongs to the recipe's documentation and is deliberately EXCLUDED:
 * this case is about what `up` RUNS, not about what it says it runs.
 */
function upRecipe(text) {
  const lines = text.split("\n");
  const start = lines.indexOf("up: repos");
  assert.notEqual(start, -1, "the Makefile has no `up: repos` target, so the recipe these four rules guard cannot be read at all");
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("\t")) break;
    body.push(line);
  }
  assert.ok(body.length > 0, "the `up` recipe is empty — a guard that is not in a recipe proves nothing");
  return body;
}

/** The index of the ONE recipe line containing `needle`, or a failure that says what its absence means. */
function recipeLine(body, needle, rule, absent) {
  const index = body.findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `${rule}: the \`up\` recipe no longer contains \`${needle}\` — ${absent}`);
  return index;
}

/**
 * S4/D7: the stale-process guard is WIRED, and its position is part of the rule.
 *
 * Deleting either guard line from the `up` recipe used to leave every suite green: the module and its
 * decision were proven, and the one line that makes them act was not. Every assertion here names the
 * rule it guards and what breaking it would silently do, because the failure this case prevents is not
 * a red suite — it is a `certify` that reads fresh stamps off an image nobody is running.
 */
test("S4/D7: `up` recreates a stale container AFTER its build and BEFORE its health wait, and only for the services that build", () => {
  const body = upRecipe(read("Makefile"));

  const LLMWIKI = "S4/D7 rule 1 (the `llmwiki` group)";
  assert.ok(
    recipeLine(body, "up -d --build llmwiki", LLMWIKI, "the `up` recipe no longer builds the backend image, so there is nothing for a guard to recreate") <
      recipeLine(body, "node scripts/recreate-stale.mjs llmwiki", LLMWIKI, "the backend guard is GONE and `up` would rebuild the image while running the old container — the stale-process defect is back"),
    `${LLMWIKI}: \`node scripts/recreate-stale.mjs llmwiki\` must come AFTER \`up -d --build llmwiki\` — a guard before the build recreates from an image that does not exist yet, which recreates nothing and hides the staleness`,
  );
  assert.ok(
    recipeLine(body, "node scripts/recreate-stale.mjs llmwiki", LLMWIKI, "the backend guard is GONE and `up` would rebuild the image while running the old container — the stale-process defect is back") <
      recipeLine(body, "wait-healthy.sh llmwiki", LLMWIKI, "the backend readiness wait is gone, so this rule has no position to guard"),
    `${LLMWIKI}: \`node scripts/recreate-stale.mjs llmwiki\` must come BEFORE \`wait-healthy.sh llmwiki\` — a guard after the health wait measures the OLD bytes and declares them \`healthy\`, which is the false green this unit removes`,
  );

  const FRONTEND = "S4/D7 rule 2 (the frontend group)";
  assert.ok(
    recipeLine(body, "up -d --build $(FRONTEND_SERVICES)", FRONTEND, "the `up` recipe no longer builds the frontend group, so there is nothing for a guard to recreate") <
      recipeLine(body, "node scripts/recreate-stale.mjs server web", FRONTEND, "the frontend guard is GONE and `up` would rebuild `server` and `web` while running the old containers — the stale-process defect is back"),
    `${FRONTEND}: \`node scripts/recreate-stale.mjs server web\` must come AFTER \`up -d --build $(FRONTEND_SERVICES)\` — a guard before the build recreates from an image that does not exist yet, which recreates nothing and hides the staleness`,
  );
  assert.ok(
    recipeLine(body, "node scripts/recreate-stale.mjs server web", FRONTEND, "the frontend guard is GONE and `up` would rebuild `server` and `web` while running the old containers — the stale-process defect is back") <
      recipeLine(body, "wait-healthy.sh server", FRONTEND, "the frontend readiness wait is gone, so this rule has no position to guard"),
    `${FRONTEND}: \`node scripts/recreate-stale.mjs server web\` must come BEFORE \`wait-healthy.sh server\` — a guard after the health wait measures the OLD bytes and declares them \`healthy\`, which is the false green this unit removes`,
  );

  // S4/D7 rule 3: the guard's SUBJECT is exactly the services that build an image. A guard on a service
  // that builds nothing would compare a pulled image with itself, and on `provider-stub` it would
  // double the unconditional recreation that already exists for a different reason (its mode file).
  // The recipe's own comment column is not an INVOCATION: a README sentence about the guard must not
  // be able to satisfy — or break — a rule about what `up` runs.
  const invocation = (line) => {
    const trimmed = line.trimStart();
    return !trimmed.startsWith("#") && !trimmed.startsWith("@#");
  };
  const guards = body
    .filter((line) => invocation(line) && line.includes("recreate-stale.mjs"))
    .map((line) => line.trim().split("recreate-stale.mjs")[1].trim());
  assert.deepEqual(
    guards,
    ["llmwiki", "server web"],
    "S4/D7 rule 3: the `up` recipe must invoke `scripts/recreate-stale.mjs` exactly twice — `llmwiki` after its build and `server web` after the frontend build — and for no other service, in that order",
  );
  for (const service of ["db-llmwiki", "postgres-agentdoc", "provider-stub"]) {
    assert.ok(
      !guards.some((arguments_) => arguments_.split(/\s+/).includes(service)),
      `S4/D7 rule 3: the \`up\` recipe recreates '${service}', which declares no build — its image does not move with the tree, so the guard could only compare a pulled or already-forced image with itself`,
    );
  }

  // S4/D7 rule 4: the provider stub keeps its OWN recreation, which is not the guard's. Its mode and
  // budget live in a mounted file the process reads once at startup, so it is unconditional on purpose.
  recipeLine(
    body,
    "up -d --build --force-recreate provider-stub",
    "S4/D7 rule 4 (the provider stub)",
    "the stub's unconditional `--force-recreate` is gone, so a previous run's mode file could survive into this one — that recreation is NOT the guard's and must not be replaced by it",
  );
});
