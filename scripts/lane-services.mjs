#!/usr/bin/env node
/**
 * @file scripts/lane-services.mjs
 * @description THE UP PLAN: WHAT `up` starts, IN WHAT ORDER, and WHICH of those services it can wait on
 * — read from the pair's own declarations and ONE render, never spelled here.
 *
 *   node scripts/lane-services.mjs --shell    # the block the `up` recipe `eval`s
 *   node scripts/lane-services.mjs --json     # the same plan as a document
 *   node scripts/lane-services.mjs --help     # this page
 *
 * ## The defect this closes
 *
 * `up` used to spell the REFERENCE pair's service names, so a second pair whose compose declared other
 * names rendered fine, passed `doctor` as APT, and could not be brought up at all — and `certify`
 * reaches `up`, so certifying was blocked with it. The core invents no order and spells no name: the
 * pair declares both facts, and this file is the ONE derivation that reads them.
 *
 * ## The two facts, and where each one comes from
 *
 *   WHAT to start and IN WHAT ORDER — the pair's manifest, through the door that already exists and had
 *     no consumer: `scripts/pair.mjs --shell` emits `PAIR_LANE` and `PAIR_COLLECTOR`, and the pair's own
 *     `repositories/manifest.yaml` documents them as `lane` (the boot order: the containers `up` starts,
 *     in this order, and the ones it waits on Docker health for) and `collector` (the lane plus the
 *     one-shot migrate, which exits 0 by design and must never be judged unhealthy). THE ONE-SHOT SET IS
 *     DERIVED as `collector` minus `lane` and is never spelled.
 *
 *   WHICH exist, WHICH declare a `healthcheck` and WHICH declare a `build:` — ONE render through the
 *     compose door: `scripts/compose.sh config --format json`. `--services` is available through the
 *     same door but carries neither fact, so the JSON model is the source; a render starts nothing.
 *
 * THE RENDER HAPPENS HERE, WHEN THE PLAN IS ASKED FOR, and never in a `$(shell …)` at Makefile parse
 * time: a parse-time render would run for `doctor` and `down` too, and a verb that starts nothing must
 * not pay for a plan it never uses.
 *
 * ## The four rules the plan enforces, and each one's refusal or naming
 *
 *   * A LANE ENTRY THE RENDER DOES NOT DECLARE IS A FAILURE that NAMES BOTH — the manifest entry as the
 *     pair spelled it, and the rendered service set. Nothing is started and nothing is silently skipped:
 *     a lane the render cannot answer is the exact silent break this unit removes.
 *   * A RENDERED SERVICE ABSENT FROM `lane` is NOT started by `up`. When it is not in the one-shot set
 *     either, it is NAMED in one line, so a reader knows it exists and was not addressed.
 *   * A LANE SERVICE THAT DECLARES NO `healthcheck` IS NAMED AND NOT WAITED ON, and it is NEVER a
 *     failure — the one-shot service exits 0 by design, and `AGENTS.md` forbids faking readiness with a
 *     sleep, not naming a service the core cannot judge.
 *   * THE ONE-SHOT SET IS NAMED AND NEVER WAITED ON: it runs to completion BEFORE the lane, and
 *     compose's own `depends_on` conditions (`service_healthy`, `service_completed_successfully`) are
 *     what order the one-shot's prerequisites.
 *
 * ## What the recipe does with it, and why the split is where it is
 *
 * The plan carries DECISIONS (`build`, `healthcheck`) and the recipe carries ACTS: BUILD → RECREATE →
 * WAIT per lane service, in lane order, with `scripts/recreate-stale.mjs` between the start and the
 * health wait. A lane service the render says declares `build:` is started with `--force-recreate`,
 * because the core cannot know which service reads a mounted file once at startup and the pair declares
 * no such key; one that declares no `build:` is started without it. `scripts/recreate-stale.mjs` stays
 * in the path as the independent proof that the container which runs is the container built from the
 * image the render resolves, and its `stale()` decision is unchanged.
 *
 * ## Exit codes
 *
 *   0  the plan is on stdout
 *   1  the plan CANNOT BE DERIVED: the manifest or its `lane` cannot be read, the render failed or is
 *      not JSON, or a lane entry the render does not declare. NOTHING was derived, so STDOUT IS EMPTY —
 *      the recipe `eval`s this block, and a half-answered block is worse than no block at all.
 *   2  misuse: an argument this command does not take
 *
 * `scripts/compose.sh` and `scripts/pair.mjs` write their own refusals; this file keeps no second
 * vocabulary for them and forwards their sentence.
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { pairView } from "./pair.mjs";

/** This checkout. Derived from the file's own location, never from the caller's cwd. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMPOSE_DOOR = path.join(ROOT, "scripts", "compose.sh");

/** A refusal with the exit code it deserves: 1 an underivable plan, 2 misuse. */
export class Refusal extends Error {
  constructor(message, exitCode) {
    super(message);
    this.name = "Refusal";
    this.exitCode = exitCode;
  }
}

/** The last non-empty line of a stream: the sentence a door wrote about its own failure. */
function lastLine(text) {
  return (
    String(text ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .pop() ?? ""
  );
}

/** One line of a process's own account of itself, for a message that must stay one sentence. */
function firstLine(error) {
  return lastLine(error instanceof Error ? error.message : String(error));
}

/**
 * THE REAL MODEL READER: `docker compose config --format json`, through the ONE compose door.
 *
 * A render starts nothing, and the model is the only place that says which services exist, which
 * declare a `healthcheck` and which declare a `build:` — with no service name spelled by this module.
 */
export function composeModel() {
  const asked = spawnSync(COMPOSE_DOOR, ["config", "--format", "json"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (asked.error !== undefined) {
    throw new Refusal(
      `lane-services: the compose render could not be run (${asked.error.message}) — nothing may be started against a render nobody read`,
      1,
    );
  }
  if (asked.status !== 0) {
    const sentence = lastLine(asked.stderr);
    throw new Refusal(
      `lane-services: the compose render exited ${asked.status}${sentence === "" ? "" : `: ${sentence}`} — nothing may be started against a render nobody read`,
      1,
    );
  }
  try {
    return JSON.parse(String(asked.stdout ?? ""));
  } catch (error) {
    throw new Refusal(
      `lane-services: the compose render is not JSON (${firstLine(error)}) — a model nobody could read does not say what exists`,
      1,
    );
  }
}

/** A service the render says declares a `build:` — the fact that decides `--force-recreate`. */
function declaresBuild(declared) {
  return declared?.build !== undefined && declared?.build !== null && declared?.build !== false;
}

/**
 * A service the render says declares a `healthcheck` — the fact that decides whether `up` may wait on it.
 *
 * Compose also spells "there is no healthcheck" as `disable: true` inside the block, and a disabled
 * healthcheck is one Docker will never report, so it is the same answer as no block at all.
 */
function declaresHealthcheck(declared) {
  return declared?.healthcheck !== undefined && declared?.healthcheck !== null && declared?.healthcheck.disable !== true;
}

/**
 * THE DERIVATION. Pure: the manifest's two lists and ONE rendered model in, the plan out.
 *
 * @param {object} input
 * @param {string[]} input.lane the pair's boot order, as the manifest declares it
 * @param {string[]} input.collector the lane plus the one-shot set, as the manifest declares it
 * @param {object} input.model the rendered compose model (`config --format json`)
 * @returns {{lane: {service: string, build: boolean, healthcheck: boolean}[], oneShot: string[], unaddressed: string[], notes: string[]}}
 * @throws {Refusal} exit 1 when the lane is empty, the render declares no service, or a lane entry the
 *   render does not declare
 */
export function deriveUpPlan({ lane, collector, model }) {
  const services = model?.services ?? {};
  const rendered = Object.keys(services);
  if (rendered.length === 0) {
    throw new Refusal(
      "lane-services: the rendered compose model declares no service at all, so there is no lane it could answer — nothing was started",
      1,
    );
  }
  const declaredLane = Array.isArray(lane) ? [...lane] : [];
  if (declaredLane.length === 0) {
    throw new Refusal(
      "lane-services: the pair's manifest declares no lane, so nothing says what `up` should start — a lane of zero services is never reported green, and nothing was started",
      1,
    );
  }

  // EVERY LANE ENTRY MUST BE ANSWERED BY THE RENDER, and the refusal names BOTH sides: the entry as the
  // pair spelled it and the set the render actually declares.
  const missing = declaredLane.filter((service) => services[service] === undefined);
  if (missing.length > 0) {
    const named = missing.map((service) => `'${service}'`).join(", ");
    throw new Refusal(
      `lane-services: the pair's lane declares ${named}, which the rendered compose model does not declare — the render declares: ${rendered
        .map((service) => `'${service}'`)
        .join(", ")}. Nothing was started`,
      1,
    );
  }

  const laneSet = new Set(declaredLane);
  const oneShot = (Array.isArray(collector) ? collector : []).filter((service) => !laneSet.has(service));
  const oneShotSet = new Set(oneShot);

  const laneEntries = declaredLane.map((service) => ({
    service,
    build: declaresBuild(services[service]),
    healthcheck: declaresHealthcheck(services[service]),
  }));

  // WHAT THE PLAN COULD NOT ADDRESS OR JUDGE, NAMED IN ONE LINE EACH so a reader is never left to infer
  // it from the absence of a command.
  const unaddressed = rendered.filter((service) => !laneSet.has(service) && !oneShotSet.has(service));
  const notes = [];
  for (const service of oneShot) {
    notes.push(
      `'${service}' is one-shot: the manifest declares it in collector and not in lane, so it runs to completion before the lane and is never waited on`,
    );
  }
  for (const entry of laneEntries) {
    if (!entry.healthcheck) {
      notes.push(`'${entry.service}' declares no healthcheck: it is named here and never waited on`);
    }
  }
  for (const service of unaddressed) {
    notes.push(`'${service}' is rendered by the compose model and is not in the pair's lane: up does not start it`);
  }

  return { lane: laneEntries, oneShot, unaddressed, notes };
}

/** One shell-safe single-quoted word, escaped the way `scripts/pair.mjs` escapes its own block. */
function quoted(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

/** One bash array assignment: the recipe `eval`s these, so an empty set is `()` and never a blank. */
function arrayAssignment(name, values) {
  return `${name}=(${values.map(quoted).join(" ")})`;
}

/**
 * THE SHELL BLOCK the `up` recipe `eval`s — the same shape `scripts/pack-path.mjs --shell` prints:
 * eval-able assignments and nothing else, so a value can never end the quoting early.
 */
export function asShell(plan) {
  return [
    arrayAssignment("UP_ONE_SHOT", plan.oneShot),
    arrayAssignment("UP_LANE_SERVICE", plan.lane.map((entry) => entry.service)),
    arrayAssignment("UP_LANE_BUILD", plan.lane.map((entry) => (entry.build ? "1" : "0"))),
    arrayAssignment("UP_LANE_HEALTH", plan.lane.map((entry) => (entry.healthcheck ? "1" : "0"))),
    arrayAssignment("UP_UNADDRESSED", plan.unaddressed),
    arrayAssignment("UP_NOTES", plan.notes),
  ].join("\n");
}

/** The page: what this command takes, what it answers, and what its exit codes mean. */
function usage(stream) {
  stream.write(
    [
      "usage: node scripts/lane-services.mjs --shell",
      "       node scripts/lane-services.mjs --json",
      "",
      "  --shell   print the up plan as eval-able bash array assignments (`UP_ONE_SHOT`, `UP_LANE_SERVICE`,",
      "            `UP_LANE_BUILD`, `UP_LANE_HEALTH`, `UP_UNADDRESSED`, `UP_NOTES`) for the `up` recipe",
      "  --json    print the same plan as a JSON document",
      "  --help    this page",
      "",
      "  WHAT `up` starts and IN WHAT ORDER comes from the pair's manifest (`lane`, and the one-shot set as",
      "  `collector` minus `lane`); WHICH services exist, WHICH declare a `healthcheck` and WHICH declare a",
      "  `build:` comes from ONE render through `scripts/compose.sh config --format json`.",
      "",
      "  exit 0  the plan is on stdout",
      "  exit 1  the plan cannot be derived — no lane, no rendered service, or a lane entry the render does",
      "          not declare (the sentence names both) — and STDOUT IS EMPTY, because the recipe `eval`s it",
      "  exit 2  misuse: an argument this command does not take",
      "",
    ].join("\n"),
  );
}

/**
 * The command itself: one flag, one plan, and an exit code that keeps a refusal out of the shell.
 *
 * `io.view` (the pair's vocabulary) and `io.model` (the render) are injectable so a probe can answer
 * either side without a pair or a daemon; the CLI reads both through their doors.
 *
 * @param {string[]} argv the arguments after the program name
 * @param {{out?: object, err?: object, view?: object, model?: () => object}} [io]
 * @returns {number} the exit code
 */
export function main(argv, io = {}) {
  const out = io.out ?? process.stdout;
  const err = io.err ?? process.stderr;
  const args = argv.slice();

  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    usage(out);
    return 0;
  }
  if (args.length !== 1 || (args[0] !== "--shell" && args[0] !== "--json")) {
    const offered = args.length === 0 ? "no argument" : `'${args[0]}'`;
    err.write(`lane-services: ${offered} is not an argument this command takes: it answers the up plan and takes exactly one flag\n`);
    usage(err);
    return 2;
  }

  try {
    const view = io.view ?? pairView();
    const model = (io.model ?? composeModel)();
    const plan = deriveUpPlan({ lane: view.lane, collector: view.collector, model });
    out.write(args[0] === "--shell" ? `${asShell(plan)}\n` : `${JSON.stringify(plan, null, 2)}\n`);
    return 0;
  } catch (error) {
    // Nothing is printed to stdout: the block is written only once the plan answered, above.
    err.write(`${error instanceof Refusal ? error.message : `lane-services: ${firstLine(error)}`}\n`);
    return error instanceof Refusal ? error.exitCode : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
