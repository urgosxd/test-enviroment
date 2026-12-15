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
 * S3/T4 — the STRUCTURAL precondition the whole live proof set rests on: `certify` runs `up` BEFORE it
 *   reads stamps, and no target and no verb can read stamps alone. Proven the same way, from the
 *   Makefile's own recipe, because a `certify` that does NOT call `up` cannot be expressed on this
 *   surface at all — so the surface is what has to be pinned.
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
 * The lines of ONE recipe, and nothing else.
 *
 * A recipe line starts with a TAB; anything that does not ends the recipe. That is what makes every
 * order rule here an assertion about ONE recipe instead of an assertion about the whole file — a line
 * that drifted into another target would satisfy a whole-file search and still be wrong.
 *
 * The preceding comment column belongs to the recipe's documentation and is deliberately EXCLUDED:
 * these cases are about what a recipe RUNS, not about what it says it runs.
 */
function recipeOf(text, header, absent, empty) {
  const lines = text.split("\n");
  const start = lines.indexOf(header);
  assert.notEqual(start, -1, absent);
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("\t")) break;
    body.push(line);
  }
  assert.ok(body.length > 0, empty);
  return body;
}

/** The `up` recipe's own lines. */
function upRecipe(text) {
  return recipeOf(
    text,
    "up: repos",
    "the Makefile has no `up: repos` target, so the recipe these four rules guard cannot be read at all",
    "the `up` recipe is empty — a guard that is not in a recipe proves nothing",
  );
}

/**
 * Whether a recipe line actually RUNS something, as opposed to explaining it.
 *
 * `#` is a recipe's comment column and `@#` is a comment behind make's own silence; neither is an
 * INVOCATION, so a sentence about a command must not be able to satisfy — or break — a rule about
 * what a recipe runs.
 */
function isInvocation(line) {
  const trimmed = line.trimStart();
  return !trimmed.startsWith("#") && !trimmed.startsWith("@#");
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
  const guards = body
    .filter((line) => isInvocation(line) && line.includes("recreate-stale.mjs"))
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

// ---------------------------------------------------------------------------------------
// S3/T4 — `certify` ALWAYS runs `up` before it reads stamps, and no target and no verb can
// run `stamps` alone
// ---------------------------------------------------------------------------------------

/**
 * S3/T4: the structural precondition every proof of this feature depends on.
 *
 * HOLE 3's prescribed proof — "move a component's tree, certify WITHOUT calling `up`" — is NOT
 * EXPRESSIBLE on this surface, and that is the fact this case pins rather than an excuse: `up` is a
 * line INSIDE the `certify` recipe, `certify.mjs stamps` has exactly one invoker, there is no
 * `stamps:` target and no verb dispatches to one, and the phase is not reachable any other way. So
 * the surface is what has to be asserted: the moment somebody deletes that `up` line, splits
 * `stamps` into a target of its own, or adds a verb that runs it, a certify that measures stamps off
 * an image nobody is running becomes expressible again — silently, with today's proof set still
 * green, because every unit case drives the phases directly.
 *
 * Positions are taken over the recipe's own TEXT, not over its line numbers, so two steps that share
 * one shell line — the scenario's exit is captured on the very line that hands it to `record` —
 * still have exactly one order.
 */
test("S3/T4: `certify` runs `up` BEFORE it reads stamps, and neither a target nor a verb can run `stamps` alone", () => {
  const makefile = read("Makefile");
  const body = recipeOf(
    makefile,
    "certify:",
    "the Makefile has no `certify:` target, so the recipe every proof of this feature depends on cannot be read at all",
    "the `certify` recipe is empty — a recipe that runs nothing proves no order at all",
  );
  const text = body.join("\n");

  // The FIVE steps of the ladder, in the only order that proves anything. Each carries what breaking
  // it would silently do, because the failure this case prevents is not a red suite: it is a record
  // that is still written, still citable, and describes a lane nobody rebuilt.
  const steps = [
    {
      needle: "certify.mjs plan",
      rule: "S3/T4 rule 1 (plan)",
      consequence:
        "the phase that refuses BEFORE anything is built is gone, so an uncertifiable subject would spend a full build and start before it was refused",
    },
    {
      needle: "$(MAKE) --no-print-directory up",
      rule: "S3/T4 rule 2 (up)",
      consequence:
        "HOLE 3'S EXACT DEFECT IS BACK — nothing rebuilds and restarts the lane, so `certify` reads stamps off an image while the containers still run the bytes that were there before, and the record certifies a lane nobody measured",
    },
    {
      needle: "certify.mjs stamps",
      rule: "S3/T4 rule 3 (stamps)",
      consequence:
        "the stamps are proven over the window BEFORE `up` rebuilt the lane, which is a measurement of images the run is not running",
    },
    {
      needle: "$(MAKE) --no-print-directory scenario",
      rule: "S3/T4 rule 4 (the scenario)",
      consequence:
        "nothing is proven against the lane, so the record has no verdict to carry and a green record would describe a scenario that never ran",
    },
    {
      needle: "certify.mjs record",
      rule: "S3/T4 rule 5 (record)",
      consequence:
        "the record is written over an identity and a set of stamps nobody re-derived AFTER the scenario ran",
    },
  ];

  const positions = steps.map(({ needle, rule, consequence }) => {
    const index = text.indexOf(needle);
    assert.notEqual(
      index,
      -1,
      `${rule}: the \`certify\` recipe no longer contains \`${needle}\` — ${consequence}`,
    );
    return index;
  });
  for (let step = 1; step < steps.length; step += 1) {
    assert.ok(
      positions[step - 1] < positions[step],
      `${steps[step].rule}: \`${steps[step].needle}\` must come AFTER \`${steps[step - 1].needle}\` — ${steps[step].consequence}`,
    );
  }

  // EXACTLY ONE INVOCATION, AND IT IS THIS RECIPE'S. A second one anywhere is the risk itself: a
  // `stamps` a human or another target can reach measures an image without ever having rebuilt the
  // lane, which is hole 3 arrived at from a different door. The comment column is excluded because
  // a documented command is not an invocation.
  const invocations = makefile
    .split("\n")
    .filter((line) => isInvocation(line) && line.includes("certify.mjs stamps"));
  assert.equal(
    invocations.length,
    1,
    `S3/T4 rule 3: the Makefile invokes \`certify.mjs stamps\` ${invocations.length} times and must invoke it exactly once — every invocation beyond the one in the \`certify\` recipe is a way to read stamps over a lane nobody rebuilt, which is hole 3 reachable without a certify`,
  );
  assert.ok(
    body.includes(invocations[0]),
    "S3/T4 rule 3: the ONLY `certify.mjs stamps` invocation is not inside the `certify` recipe — a stamps phase that is not part of `certify` can run without `up` having rebuilt the lane, and that is hole 3's exact defect",
  );

  // NO `stamps:` TARGET. `up` is the one owner of the boot order, and `certify` is the one owner of
  // the stamps phase; a target of its own gives both up.
  assert.doesNotMatch(
    makefile,
    /^[ \t]*stamps[ \t]*:/m,
    "S3/T4 rule 3: the Makefile declares a `stamps:` target — `stamps` is only ever honest after `up` has rebuilt the lane, so a target that can be called on its own is hole 3 reached from the surface instead of through `certify`",
  );

  // AND NO VERB DISPATCHES TO IT. The CLI is the surface a human types; a verb pointed at a `stamps`
  // target would put that target one word away from a run that never rebuilt anything.
  for (const command of COMMANDS) {
    assert.notEqual(
      command.target,
      "stamps",
      `S3/T4 rule 3: the '${command.name}' verb dispatches to a \`stamps\` target — a verb that reads stamps alone measures an image the lane is not running, and no \`up\` has to happen first`,
    );
  }
});
