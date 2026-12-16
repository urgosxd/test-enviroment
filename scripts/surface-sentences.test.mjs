/**
 * @file scripts/surface-sentences.test.mjs
 * @description S8 + S12: the documents that state the surface state the surface that exists — plus
 * S4/D7/S8, the `up` recipe that has to DERIVE its plan from the pair and INVOKE the stale-process
 * guard to make any of it true.
 *
 * S12 — no tracked document may still describe this repository as having three verbs.
 * S8  — every sentence that enumerates the verbs enumerates ALL of them, read from `COMMANDS`.
 * S4/D7/S8 — the plan is DERIVED inside the recipe (`scripts/lane-services.mjs --shell`), and the guard
 *   is WIRED: `up` recreates a stale container AFTER the lane service's build and BEFORE its health
 *   wait, for exactly the services the render says declare a `build:`; a lane service that declares no
 *   `healthcheck` is never waited on, the one-shot set runs to completion before the lane and is never
 *   health-waited, there is no sleep, and no reference-pair service name is spelled in the recipe.
 *   Proven from the recipe's own lines, so deleting a guard line, moving it, or spelling a service
 *   name back into the recipe is a red suite instead of a silently unwired module.
 * S3/T4 — the STRUCTURAL precondition the whole live proof set rests on: `certify` runs `up` BEFORE it
 *   reads stamps, and no target and no verb can read stamps alone. Proven the same way, from the
 *   Makefile's own recipe, because a `certify` that does NOT call `up` cannot be expressed on this
 *   surface at all — so the surface is what has to be pinned.
 * DOWN SENTENCE — the `down` recipe's report names the volumes THIS pair's derivation produced, for
 *   any pair, and degrades honestly when the list is empty. It spelled two reference-pair variable
 *   names, so a second pair's report printed `(, )`: the volumes WERE kept, and the sentence that
 *   says which ones was broken. Proven by driving the REAL recipe on throwaway synthetic pairs, in
 *   `mkdtempSync(os.tmpdir())`, so nothing is written inside the checkout.
 *
 * Read-only in the checkout: these cases open the tracked files and the command table; the `down`
 * cases build and remove their own scratch pairs outside it.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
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
 * S8/S4/D7: the up plan is DERIVED in the recipe, and the stale-process guard keeps its PLACE.
 *
 * The defect: `up` spelled the reference pair's service names, so a second pair could not start at
 * all. The fix moved WHAT to start and IN WHAT ORDER into the pair's manifest and WHICH services
 * exist, declare a `healthcheck` or a `build:` into ONE render, both read inside the recipe by
 * `scripts/lane-services.mjs`. Every assertion here names the rule it guards and what breaking it
 * would silently do, because the failure this case prevents is not a red suite — it is a `certify`
 * that reads fresh stamps off an image nobody is running, or an `up` that cannot start a pair whose
 * services are named anything else.
 */
test("S8/S4/D7: `up` derives its plan in the recipe, and guards each build-declaring service AFTER its build and BEFORE its health wait", () => {
  const body = upRecipe(read("Makefile"));
  const recipe = body.join("\n");

  // RULE 0 — THE PLAN IS DERIVED BY THE RECIPE, through the door that reads the pair, and the
  // assignment is CHECKED: `eval` of an empty string succeeds, so a bare `eval` would let an
  // underivable plan start nothing and report green.
  const PLAN = "S8 rule 0 (the derived plan)";
  const planAt = recipeLine(
    body,
    "node $(CURDIR)/scripts/lane-services.mjs --shell",
    PLAN,
    "`up` no longer asks scripts/lane-services.mjs for the plan, so WHAT it starts is either nothing or a name spelled back into this recipe — the very defect this unit removes",
  );
  assert.match(
    body[planAt],
    /\|\|\s*\{\s*echo .*>&2;\s*exit 1;\s*\}/,
    `${PLAN}: the plan assignment must be CHECKED (… || { echo …; exit 1; }), because \`eval\` of an empty string SUCCEEDS and an empty plan would start nothing and report green`,
  );
  assert.ok(
    recipeLine(body, 'eval "$${up_plan}"', PLAN, "the block the script prints is never `eval`-ed, so the plan is derived and then ignored") > planAt,
    `${PLAN}: \`eval "\${up_plan}"\` must come AFTER the assignment`,
  );

  // RULE 1 — THE ONE-SHOT SET RUNS TO COMPLETION BEFORE THE LANE, AND IS NEVER HEALTH-WAITED. The
  // one-shot region is read as the text between its own loop and the `done` that closes it, so a wait
  // that drifted into it is caught even though both loops are one shell command.
  const ONE_SHOT = "S8 rule 1 (the one-shot set)";
  const oneShotAt = recipeLine(
    body,
    'for one_shot in "$${UP_ONE_SHOT[@]}"',
    ONE_SHOT,
    "nothing runs the one-shot set (collector minus lane) to completion before the lane any more",
  );
  const oneShotEnd = body.findIndex((line, index) => index > oneShotAt && line.includes("done;"));
  assert.ok(oneShotEnd > oneShotAt, `${ONE_SHOT}: the one-shot loop is never closed`);
  const oneShotRegion = body.slice(oneShotAt, oneShotEnd).join("\n");
  assert.match(
    oneShotRegion,
    /\$\(COMPOSE\) up --build --abort-on-container-exit --exit-code-from "\$\$\{one_shot\}" "\$\$\{one_shot\}"/,
    `${ONE_SHOT}: the one-shot must run attached (\`up --build <service>\`, no \`-d\`) with compose's own exit-code mechanism (\`--abort-on-container-exit --exit-code-from <service>\`) so it completes before the lane starts and a non-zero one-shot fails \`up\` with its OWN exit code`,
  );
  assert.doesNotMatch(
    oneShotRegion,
    /--no-deps/,
    `${ONE_SHOT}: the one-shot start must NOT pass \`--no-deps\` — compose's own \`depends_on\` conditions (\`service_healthy\`, \`service_completed_successfully\`) are what start and wait on the one-shot's prerequisites, and a one-shot that skipped them would run against a database nobody waited for`,
  );
  assert.doesNotMatch(
    oneShotRegion,
    /wait-healthy\.sh/,
    `${ONE_SHOT}: the one-shot set is waited on, and it exits 0 by design — a health wait on it fails a lane that did nothing wrong`,
  );
  assert.doesNotMatch(
    oneShotRegion,
    /recreate-stale\.mjs/,
    `${ONE_SHOT}: the one-shot set is guarded by the stale-container guard, which belongs to the lane services that declare a build`,
  );

  // RULE 2 — PER LANE SERVICE, IN LANE ORDER: BUILD -> RECREATE -> WAIT.
  const LANE = "S8/S4/D7 rule 2 (build -> recreate -> wait, in lane order)";
  const laneAt = recipeLine(
    body,
    'for index in "$${!UP_LANE_SERVICE[@]}"',
    LANE,
    "`up` no longer walks the pair's lane, so the boot order is not the pair's",
  );
  const buildAt = recipeLine(
    body,
    '$(COMPOSE) up -d --build --no-deps --force-recreate "$${service}"',
    LANE,
    "`up` no longer builds-and-recreates a lane service that declares a build, so the running container can be the old bytes",
  );
  const guardAt = recipeLine(
    body,
    'node scripts/recreate-stale.mjs "$${service}"',
    LANE,
    "the stale-process guard is GONE and `up` would rebuild an image while running the old container — the stale-process defect is back",
  );
  const waitAt = recipeLine(
    body,
    './scripts/wait-healthy.sh "$${service}"',
    LANE,
    "the readiness wait is gone, so this rule has no position to guard",
  );

  assert.ok(
    laneAt < buildAt,
    `${LANE}: the build must happen INSIDE the lane loop`,
  );
  // A LANE START NEVER TOUCHES DEPENDENCIES. Without `--no-deps`, compose brings up the started
  // service's `depends_on` too: on the reference lane that re-creates and RE-RUNS the one-shot
  // migration (a double migration), restarts a database mid-lane, and re-evaluates
  // `service_completed_successfully` against a recreated one-shot container. The one-shot loop and
  // the lane order have already started everything a lane service needs.
  const laneStarts = body.filter((line) => isInvocation(line) && /up -d\b/.test(line));
  assert.equal(
    laneStarts.length,
    2,
    `S8/S4/D7 rule 2: the \`up\` recipe starts a lane service in ${laneStarts.length} line(s) and must do it in exactly two — the \`build\` branch and the plain branch — so this rule can see every start`,
  );
  for (const line of laneStarts) {
    assert.match(
      line,
      /--no-deps/,
      `S8/S4/D7 rule 2: a lane start must carry \`--no-deps\` — a start that walks \`depends_on\` re-creates and re-runs the one-shot migration after its loop already completed it, restarts a database mid-lane, and re-evaluates \`service_completed_successfully\` against a recreated container (saw: ${line.trim()})`,
    );
  }
  assert.ok(
    buildAt < guardAt,
    `${LANE}: the guard must come AFTER the build — a guard before the build recreates from an image that does not exist yet, which recreates nothing and hides the staleness`,
  );
  assert.ok(
    guardAt < waitAt,
    `${LANE}: the guard must come BEFORE the health wait — a guard after the wait measures the OLD bytes and declares them \`healthy\`, which is the false green this unit removes`,
  );

  // RULE 3 — ONLY A SERVICE THE RENDER SAYS DECLARES A `build:` IS STARTED WITH `--force-recreate` AND
  // GUARDED; one that declares none is started plain. The branch the two lines sit in IS the rule: a
  // guard moved out of the `build` branch would compare a pulled image with itself.
  const BUILD = "S8 rule 3 (only build-declaring services are force-recreated and guarded)";
  const buildIfAt = recipeLine(
    body,
    'if [ "$${UP_LANE_BUILD[$$index]}" = "1" ]; then',
    BUILD,
    "the `build` branch is gone, so every lane service is force-recreated and guarded whether or not it declares a build",
  );
  const elseAt = body.findIndex((line, index) => index > buildIfAt && line.trim().startsWith("else"));
  assert.ok(elseAt > buildIfAt, `${BUILD}: the \`build\` branch has no \`else\`, so a lane service that declares no build has no start of its own`);
  assert.ok(
    buildIfAt < buildAt && buildAt < elseAt,
    `${BUILD}: the \`up -d --build --force-recreate\` start must be INSIDE the \`build\` branch — a service that declares no build is started without it`,
  );
  assert.ok(
    buildIfAt < guardAt && guardAt < elseAt,
    `${BUILD}: \`recreate-stale.mjs\` must be INSIDE the \`build\` branch — a guard on a service that builds nothing can only compare a pulled image with itself`,
  );
  const plainStartAt = recipeLine(body, '$(COMPOSE) up -d --no-deps "$${service}"', BUILD, "a lane service that declares no build has no start at all (and its start must not walk `depends_on` either)");
  assert.ok(
    plainStartAt > elseAt,
    `${BUILD}: the plain \`up -d\` start must be in the \`else\` branch, or a service that declares no build is started with flags it never asked for`,
  );
  assert.doesNotMatch(
    body[plainStartAt],
    /--force-recreate|--build/,
    `${BUILD}: a service the render says declares no build is started WITHOUT --force-recreate and without --build`,
  );

  // RULE 4 — A SERVICE THE RENDER SAYS HAS NO HEALTHCHECK IS NEVER WAITED ON. The wait sits in the
  // `healthcheck` branch and nowhere else: `wait-healthy.sh` is invoked ONCE in the recipe.
  const HEALTH = "S8 rule 4 (only healthcheck-declaring services are waited on)";
  const healthIfAt = recipeLine(
    body,
    'if [ "$${UP_LANE_HEALTH[$$index]}" = "1" ]; then',
    HEALTH,
    "the `healthcheck` branch is gone, so `up` waits on every lane service and fails on one that declares no healthcheck",
  );
  assert.ok(
    healthIfAt < waitAt,
    `${HEALTH}: the health wait must be INSIDE the \`healthcheck\` branch — a lane service that declares no healthcheck is NAMED and never waited on, and waiting on it is a failure it cannot pass`,
  );
  const waits = body.filter((line) => isInvocation(line) && line.includes("wait-healthy.sh"));
  assert.equal(
    waits.length,
    1,
    `${HEALTH}: the \`up\` recipe invokes \`wait-healthy.sh\` ${waits.length} times and must invoke it exactly once — inside the lane loop's \`healthcheck\` branch`,
  );

  // RULE 5 — NO SLEEP, AND NO SERVICE NAME SPELLED. A sleep would fake readiness; a literal would make
  // one pair's stack the only one `up` can start, which is the defect this whole unit removes.
  const CLEAN = "S8/S2 rule 5 (no sleep, no service literal)";
  assert.doesNotMatch(
    recipe,
    /\bsleep\b/,
    `${CLEAN}: the \`up\` recipe sleeps — readiness is Docker's own health status through \`scripts/wait-healthy.sh\`, never a timer`,
  );
  assert.doesNotMatch(
    recipe,
    /db-llmwiki|provider-stub|migrate-llmwiki|postgres-agentdoc|llmwiki|agentdoc/,
    `${CLEAN}: the \`up\` recipe spells a reference-pair service or product name — WHAT it starts belongs to the pair's manifest and WHICH exist belongs to the render`,
  );
});

// ---------------------------------------------------------------------------------------
// THE `down` SENTENCE — the volumes it names are THIS pair's, derived, and never a literal
// ---------------------------------------------------------------------------------------

/** The two reference-pair volume VARIABLES: a name only one pair has, so it is spelled nowhere here. */
const REFERENCE_VOLUME_VARS = /\bRUN_VOLUME_(LLMWIKI|AGENTDOC)\b/;

const gitIn = (args, cwd) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function writeInto(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** The descriptor `scripts/pack.mjs` requires: the three classes and the seven roles. */
function fixturePackYaml() {
  return `version: 1
root: .
classes:
  - class: stack
    doctrine: "the files compose renders"
    shape: "One compose file, one include, two env files and one stub directory."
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
    shape: "One document."
    paths:
      - path: contracts/stack-api.json
        role: stack-api
  - class: closing
    doctrine: "what is built"
    shape: "One manifest."
    paths:
      - path: repositories/manifest.yaml
        role: manifest
`;
}

/**
 * A throwaway synthetic pair whose manifest declares THE VOLUME KEYS THIS CASE ASKS FOR.
 *
 * The `down` sentence is the subject, so the volume variable names are the fixture's: a pair built
 * with `RUN_VOLUME_ALPHA`/`RUN_VOLUME_ALPHAFE` can only be answered by a recipe that reads the
 * derivation, and one built with the reference pair's own two keys pins the sentence the reference
 * pair printed before this change, byte for byte, without reading that pair off this host.
 *
 * Its own scratch directory, removed in teardown; nothing is written inside the checkout.
 */
function buildVolumePair(t, { backendKey, backendVolume, frontendKey, frontendVolume }) {
  const base = mkdtempSync(path.join(os.tmpdir(), "down-sentence-case-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));

  const pairRoot = path.join(base, "pair");
  writeInto(pairRoot, "pack.yaml", fixturePackYaml());
  writeInto(pairRoot, "docker-compose.test.yml", "name: fixture\n");
  writeInto(pairRoot, "compose/backend.include.yml", "services: {}\n");
  writeInto(pairRoot, ".env.test.backend", "DATABASE_URL=postgres://fixture\n");
  writeInto(pairRoot, ".env.test.frontend", "DATABASE_URL=postgres://fixture_fe\n");
  writeInto(pairRoot, "stubs/provider/cassette.json", "{}\n");
  writeInto(pairRoot, "contracts/stack-api.json", "{}\n");
  writeInto(
    pairRoot,
    "repositories/manifest.yaml",
    `version: 1
lane: [fixture-db, fixture-api, fixture-worker]
collector: [fixture-db, fixture-api, fixture-worker]

components:
  backend:
    path: ${path.join(base, "components", "backend")}
    ref: fixture
    service: fixture-api
    database_service: fixture-db
    database: fixture
    suite_database: fixture_suite
    data_volume: ${backendVolume}
    volume_key: ${backendKey}
    port_env: FIXTURE_PORT
    port_from: RUN_BACKEND_PORT
    database_url_keys: [DATABASE_URL]

  frontend:
    path: ${path.join(base, "components", "frontend")}
    ref: fixture
    service: fixture-worker
    web_service: fixture-web
    database_service: fixture-fe-db
    database: fixture_fe
    data_volume: ${frontendVolume}
    volume_key: ${frontendKey}
    port_env: FIXTURE_WEB_PORT
    port_from: RUN_WEB_PORT
    database_url_keys: [DATABASE_URL]
`,
  );
  // `pack.yaml` is verified against the pair's OWN git index, so the fixture is a real repository.
  gitIn(["init", "-q"], pairRoot);
  gitIn(["-c", "user.email=case@example.com", "-c", "user.name=case", "add", "-A"], pairRoot);
  gitIn(["-c", "user.email=case@example.com", "-c", "user.name=case", "commit", "-q", "-m", "a synthetic pair"], pairRoot);

  return pairRoot;
}

/**
 * THE `down` RECIPE, DRIVEN AS A HUMAN DRIVES IT, and the sentence it would PRINT.
 *
 * `make -n down` expands the recipe with the real derivation and runs no compose act at all (the
 * assignment PREDICTS: `down` against a real pair would disturb a live stack); the message line it
 * prints is then RUN by bash, so what is asserted is the sentence a human reads and the exit status
 * of the command that writes it — not a paraphrase of the Makefile's text.
 */
function downSentence(pairRoot, overrides = {}) {
  const args = ["-n", "down", ...Object.entries(overrides).map(([key, value]) => `${key}=${value}`)];
  const dry = spawnSync("make", args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, TESTENV_PACK: pairRoot, RUN_ID: "default" },
  });
  assert.equal(dry.status, 0, `\`make -n down\` must expand the recipe: exit ${dry.status}\n${dry.stderr}`);

  const lines = dry.stdout.split("\n");
  assert.ok(
    lines.some((line) => line.includes("compose.sh down --remove-orphans")),
    `the \`down\` recipe must still remove the containers and the network — the act is what \`down\` IS, and naming the volumes is only its report:\n${dry.stdout}`,
  );
  const messageLine = lines.filter((line) => line.startsWith('echo "down:')).at(-1);
  assert.ok(messageLine !== undefined, `the \`down\` recipe printed no report sentence at all:\n${dry.stdout}`);

  const printed = spawnSync("bash", ["-c", messageLine], { encoding: "utf8" });
  return { status: printed.status, sentence: printed.stdout, expansion: dry.stdout };
}

/**
 * DOWN SENTENCE: the volumes the report names are THIS pair's derivation, for any pair.
 *
 * The defect: the recipe interpolated the two reference-pair variable names, which a second pair's
 * profile does not carry — so `down` reported `volumes kept (, )` on a pair whose volumes WERE kept.
 * Four rules, and each one is a thing a consumer of that line reads:
 *
 *   1. no reference-pair volume variable is spelled in the Makefile at all, in the recipe or in the
 *      export list: a name spelled here is a name only one pair has;
 *   2. a pair with different volume keys gets ITS OWN volume names, in the order the derivation
 *      produced them;
 *   3. the reference-shaped pair gets the SAME sentence, byte for byte, that the reference pair
 *      printed before this change — no consumer of that line loses information;
 *   4. an empty volume list degrades honestly, prints no empty parentheses, and does not make the
 *      recipe fail: `down`'s act is removing the containers and the network.
 */
test("DOWN SENTENCE: `down` names the volumes THIS pair's derivation produced, and degrades honestly when there are none", (t) => {
  const makefile = read("Makefile");
  assert.doesNotMatch(
    makefile,
    REFERENCE_VOLUME_VARS,
    "the Makefile spells a reference-pair volume variable: the `down` report and the profile export must read the volumes THIS pair's derivation produced, never a name only the reference pair has",
  );

  // (2) A SECOND PAIR: its own volume keys, its own names, in the derivation's order.
  const alpha = buildVolumePair(t, {
    backendKey: "RUN_VOLUME_ALPHA",
    backendVolume: "alpha-data",
    frontendKey: "RUN_VOLUME_ALPHAFE",
    frontendVolume: "alpha-fe-data",
  });
  const alphaSentence = downSentence(alpha);
  assert.equal(
    alphaSentence.status,
    0,
    "the `down` report must be a command that succeeds: naming the volumes is the report, and it must never make the recipe fail",
  );
  assert.equal(
    alphaSentence.sentence,
    "down: containers and network of 'testenv' removed, volumes kept (testenv_alpha-data, testenv_alpha-fe-data)\n",
    `a pair whose components declare RUN_VOLUME_ALPHA/RUN_VOLUME_ALPHAFE must be told ITS OWN volumes, in the order the derivation produced them (got: ${JSON.stringify(alphaSentence.sentence)})`,
  );

  // (3) THE REFERENCE-SHAPED PAIR: the sentence is unchanged for the pair this core was written on.
  const referenceShaped = buildVolumePair(t, {
    backendKey: "RUN_VOLUME_LLMWIKI",
    backendVolume: "llmwiki-data",
    frontendKey: "RUN_VOLUME_AGENTDOC",
    frontendVolume: "agentdoc-pgdata",
  });
  const referenceSentence = downSentence(referenceShaped);
  assert.equal(referenceSentence.status, 0, "the `down` report must be a command that succeeds");
  assert.equal(
    referenceSentence.sentence,
    "down: containers and network of 'testenv' removed, volumes kept (testenv_llmwiki-data, testenv_agentdoc-pgdata)\n",
    `the reference pair's sentence must be byte-identical to the one it printed before: the volumes and their order are what a consumer of that line reads (got: ${JSON.stringify(referenceSentence.sentence)})`,
  );

  // (4) NO VOLUMES: the list is emptied at the recipe's own interface — a manifest cannot yet declare
  // a component with no volume (`volume_key` is a required field of every component), so the empty
  // list is produced the way it really occurs, by the derivation answering no volume for this run.
  // What matters here is what the RECIPE does with an empty list: it must not fail, and it must not
  // print empty parentheses.
  const empty = downSentence(alpha, { VOLUME_VARS: "" });
  assert.equal(empty.status, 0, "an empty volume list must NOT make the report fail: `down` removes the containers and the network, and naming volumes is only the report");
  assert.doesNotMatch(
    empty.sentence,
    /\(\s*(,\s*)?\)|\(\s*,|\(,\s*\)/,
    `an empty volume list must never print empty parentheses: the report read ${JSON.stringify(empty.sentence)}`,
  );
  assert.match(
    empty.sentence,
    /none were kept/i,
    `an empty volume list must degrade honestly by saying none were kept: the report read ${JSON.stringify(empty.sentence)}`,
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
