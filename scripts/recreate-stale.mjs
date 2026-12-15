#!/usr/bin/env node
/**
 * @file scripts/recreate-stale.mjs
 * @description D7: recreate ONLY the containers whose running image id is not the id the rendered
 * model resolves — before readiness is waited on.
 *
 *   node scripts/recreate-stale.mjs <service>...
 *
 * ## The defect this closes, and why it outranks everything else in this feature
 *
 * `docker compose up --build` rebuilds an image and then does NOT replace a running container whose
 * only difference is that image. So `up --build` could rebuild both components, leave `server` and
 * `web` running the bytes that were built BEFORE the change, and let a certification read FRESH
 * stamps off the new images while the case ran against the OLD process — and report CERTIFIED. That is
 * a green measuring a process nobody verified, which is the exact lie this repository exists to
 * prevent. Silence about it is the defect: `up` said nothing, and everyone downstream believed it.
 *
 * ## It is a DECISION with injected readers, not a shell script
 *
 * The rule is small and provable, so it lives in a pure function — {@link stale} — and every effect is
 * a reader the caller may replace:
 *
 *   model(service)            the rendered compose model (`scripts/compose.sh config --format json`)
 *   resolvedImage(service, m) the `{ref, id}` of the image that model declares for the service, the id
 *                             asked of `scripts/image-door.sh id <ref>`
 *   containerOf(service)      the container running that service (`scripts/compose.sh ps -q <service>`,
 *                             or `null` when there is none)
 *   runningImage(container)   the image id that container really runs
 *                             (`docker inspect --format '{{.Image}}'`)
 *   recreate(service)         `scripts/compose.sh up -d --no-deps --force-recreate <service>`
 *
 * This repository has a `node --test` convention and none for shell, so a decision this load-bearing is
 * proven by `scripts/recreate-stale.test.mjs` with all five readers injected — no daemon, no checkout —
 * while the live before/after measurement belongs to the proof unit that runs the stack.
 *
 * NO image name and NO container name is spelled here: services come from the command line, and the
 * image a service should be running is whatever the render resolves. A pair that renames a service or
 * an image changes its compose file and this module follows.
 *
 * ## What it must NEVER do
 *
 * No `docker rm`, no `down`, no `-v`, no volume or network act, no rebuild, no `--no-cache`, and no
 * recreation of a service that is already current. The recreation goes through the compose door only,
 * ONE service at a time, with `--no-deps` so a database next to it cannot be restarted as a side
 * effect of a frontend container being out of date.
 *
 * ## It is loud, and it can go RED
 *
 * One line per service:
 *
 *   current <service> <id>
 *   recreated <service> <old id> -> <new id>
 *   absent <service> — no container is running for it, so there is nothing to recreate
 *
 * and exit 0 only when every service ends on the id the model resolves. After attempting a recreation
 * it re-reads the container and its image — compose makes a NEW container — and a service that STILL
 * answers a different id is a FAILURE naming the service and both ids, exit 1. A reader that cannot
 * answer is a failure too, with that reader's own sentence, and exit 1; an answer nobody could read is
 * never "current".
 *
 * Exit codes: 0 every service is current, 1 a service is still stale or a reader could not answer
 * (nothing was guessed), 2 misuse — no service given, or a name the rendered model does not declare —
 * and in both of those NOTHING was read and NOTHING was recreated.
 *
 * ## Where `up` calls it, and why exactly there
 *
 * After a group is built and started, and BEFORE `scripts/wait-healthy.sh` waits on it: readiness must
 * be measured on the container that now runs the new bytes, not on one that is about to be replaced.
 * Two groups build images in this lane and both get the guard — the `llmwiki` service, and the
 * frontend's `server` and `web`. The services that build nothing (`db-llmwiki`, `postgres-agentdoc`)
 * are not guarded: their image never moves with the tree, and the provider stub is recreated
 * unconditionally by `up` for a different reason (its mode file is read once at startup).
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMPOSE_DOOR = path.join(ROOT, "scripts", "compose.sh");
const IMAGE_DOOR = path.join(ROOT, "scripts", "image-door.sh");

/** The three decisions {@link stale} can answer. */
export const CURRENT = "current";
export const RECREATE = "recreate";
export const ABSENT = "absent";

/**
 * The compose argv that recreates ONE service, and nothing else.
 *
 * `--no-deps` is load-bearing: without it a frontend container that is out of date can bring its
 * database's dependencies along, and this module is authorized to move ONE container at a time.
 * Exported so a test can pin that it never grows a `-v`, a `down`, a `rm` or a rebuild flag.
 */
export const RECREATE_ARGS = Object.freeze(["up", "-d", "--no-deps", "--force-recreate"]);

/** The one `docker inspect` format this module spells: the image id a container really runs. */
export const CONTAINER_IMAGE_FORMAT = "{{.Image}}";

/** A refusal with the exit code it deserves: 1 a real failure, 2 misuse with nothing read. */
export class Refusal extends Error {
  constructor(message, exitCode) {
    super(message);
    this.name = "Refusal";
    this.exitCode = exitCode;
  }
}

/**
 * THE DECISION. Pure, and the only place "is this container stale?" is answered.
 *
 * @param {object} input
 * @param {string|null|undefined} input.running the image id the container runs, or `null`/absent when
 *   there is no container for the service
 * @param {string} input.resolved the image id the rendered model resolves for the service
 * @param {string} [input.service] the name to put in the refusal, when there is one to refuse
 * @returns {string} {@link CURRENT}, {@link RECREATE} or {@link ABSENT}
 * @throws {Refusal} exit 1 when the resolved id is not a value anybody could compare — an unreadable
 *   answer must never be able to look like "current", which is the silence this unit removes
 */
export function stale({ running, resolved, service = "(unnamed service)" }) {
  if (typeof resolved !== "string" || resolved.trim() === "") {
    throw new Refusal(
      `recreate-stale: no resolved image id was proven for '${service}' — an answer nobody could read is never 'current'`,
      1,
    );
  }
  if (running === null || running === undefined || running === "") return ABSENT;
  return running === resolved ? CURRENT : RECREATE;
}

/** The last non-empty line of a stream: the sentence a door or Docker wrote about its own failure. */
function lastLine(text) {
  return String(text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .pop() ?? "";
}

/** One line of a process's own account of itself, for a message that must stay one line. */
function firstLine(error) {
  return lastLine(error instanceof Error ? error.message : String(error));
}

/**
 * Run one door's subcommand, or answer WHY it could not. Nothing throws: a caller decides whether a
 * failure is a refusal, and every reason carries the command and the door's own sentence.
 */
function doorRun(bin, args, label) {
  const result = spawnSync(bin, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error !== undefined) return { ok: false, reason: `${label} could not be run (${result.error.message})` };
  if (result.status !== 0) {
    const sentence = lastLine(result.stderr);
    return { ok: false, reason: `${label} exited ${result.status}${sentence === "" ? "" : `: ${sentence}`}` };
  }
  return { ok: true, stdout: String(result.stdout ?? "") };
}

/** Compute once per process: two questions about "the model" must be answered by ONE render. */
function once(compute) {
  let computed = false;
  let cached;
  return () => {
    if (!computed) {
      cached = compute();
      computed = true;
    }
    return cached;
  };
}

/**
 * THE REAL MODEL READER: `docker compose config --format json`, through the ONE compose door.
 *
 * A render starts nothing, and the model is where the pair declares which image each service should be
 * running — the id to compare a container against, with no image name spelled by this module.
 */
export function composeModel() {
  const asked = doorRun(COMPOSE_DOOR, ["config", "--format", "json"], "scripts/compose.sh config --format json");
  if (asked.ok !== true) {
    throw new Refusal(
      `recreate-stale: the compose model could not be rendered (${asked.reason}) — nothing may be compared against an image id nobody resolved`,
      1,
    );
  }
  try {
    return JSON.parse(asked.stdout);
  } catch (error) {
    throw new Refusal(
      `recreate-stale: the compose model is not JSON (${firstLine(error)}) — a model nobody could read is not a set of current containers`,
      1,
    );
  }
}

/**
 * THE REAL CONTAINER READER: the container of one service, through the compose door.
 *
 * `null` means "no container", which is a real answer and not a failure — a service that has never
 * been started has nothing to recreate. More than one container for one service is a REFUSAL, not a
 * choice: this module moves one container at a time and will not guess which.
 */
export function containerOfService(service) {
  const asked = doorRun(COMPOSE_DOOR, ["ps", "-q", service], `scripts/compose.sh ps -q ${service}`);
  if (asked.ok !== true) {
    throw new Refusal(
      `recreate-stale: cannot read the container of '${service}' (${asked.reason}) — a door that cannot answer is not a current container`,
      1,
    );
  }
  const found = asked.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (found.length > 1) {
    throw new Refusal(
      `recreate-stale: '${service}' answers ${found.length} containers (${found.join(", ")}) — one service, one container, and this script will not guess which one runs`,
      1,
    );
  }
  return found[0] ?? null;
}

/**
 * THE REAL RUNNING-IMAGE READER: the image id the container really runs.
 *
 * This is a container inspect and it is the SECOND container read in this repository (the first is
 * `scripts/wait-healthy.sh`, which reads HEALTH). Neither compose door is its door — the image door
 * refuses anything that is not an image, by name — so it is the third kind of read that `Makefile`
 * declares, and no other docker command here reads a container.
 */
export function runningImageOf(container) {
  const asked = doorRun(
    "docker",
    ["inspect", "--format", CONTAINER_IMAGE_FORMAT, container],
    `docker inspect --format '${CONTAINER_IMAGE_FORMAT}' ${container}`,
  );
  if (asked.ok !== true) {
    throw new Refusal(
      `recreate-stale: cannot read the image id of the container '${container}' (${asked.reason}) — which bytes a container runs is not a guess`,
      1,
    );
  }
  const id = asked.stdout.trim();
  if (id === "") {
    throw new Refusal(
      `recreate-stale: the container '${container}' answered no image id — a container with no answerable id cannot be compared with anything`,
      1,
    );
  }
  return id;
}

/**
 * THE REAL RESOLVER: what the rendered model says this service should be running, as `{ref, id}`.
 *
 * The ref is the model's own `services.<service>.image`; the id is asked of the IMAGE DOOR by that
 * ref, so the tag a human reads and the id a container is compared against come from one place.
 */
export function resolvedImageOf(service, model) {
  const declared = model?.services?.[service] ?? null;
  if (declared === null) {
    throw new Refusal(`recreate-stale: the rendered model declares no service '${service}'`, 2);
  }
  const ref = typeof declared.image === "string" ? declared.image.trim() : "";
  if (ref === "") {
    throw new Refusal(
      `recreate-stale: the rendered model declares no image for '${service}' — a service with no image is not a stale container, it is a question with no answer`,
      1,
    );
  }
  const asked = doorRun(IMAGE_DOOR, ["id", ref], `scripts/image-door.sh id ${ref}`);
  if (asked.ok !== true) {
    throw new Refusal(
      `recreate-stale: the id of '${ref}' could not be resolved through scripts/image-door.sh (${asked.reason}) — an image nobody can identify proves nothing about the container that runs`,
      1,
    );
  }
  const id = asked.stdout.trim();
  if (id === "") {
    throw new Refusal(`recreate-stale: scripts/image-door.sh answered no id for '${ref}'`, 1);
  }
  return { ref, id };
}

/**
 * THE REAL EFFECT: recreate ONE service through the compose door, and nothing else.
 *
 * `--no-deps` keeps the blast radius at one container; `--build` is deliberately absent, because
 * rebuilding is the caller's act and this one only makes the container match the image that exists.
 */
export function recreateService(service) {
  const asked = doorRun(
    COMPOSE_DOOR,
    [...RECREATE_ARGS, service],
    `scripts/compose.sh ${RECREATE_ARGS.join(" ")} ${service}`,
  );
  if (asked.ok !== true) {
    throw new Refusal(
      `recreate-stale: compose could not recreate '${service}' (${asked.reason}) — the container that ran the old bytes is still what runs`,
      1,
    );
  }
}

const USAGE =
  "usage: node scripts/recreate-stale.mjs <service>... — the compose services to check; " +
  "this script recreates ONLY the containers whose running image id differs from the id the rendered model resolves";

/**
 * The command itself: validate the names, then one service at a time.
 *
 * @param {string[]} argv the service names
 * @param {object} [io] the five readers (`model`, `resolvedImage`, `containerOf`, `runningImage`,
 *   `recreate`) and the two streams (`out`, `err`); every one of them is replaced in the suite
 * @returns {number} the exit code
 */
export function main(argv, io = {}) {
  const out = io.out ?? process.stdout;
  const err = io.err ?? process.stderr;

  // THE MODEL IS RENDERED AT MOST ONCE, and not at all until a name has to be checked: every answer
  // below is about one render, so two readers cannot describe two different stacks.
  const model = io.model ?? once(composeModel);
  const readers = {
    containerOf: io.containerOf ?? containerOfService,
    runningImage: io.runningImage ?? runningImageOf,
    resolvedImage: io.resolvedImage ?? resolvedImageOf,
    recreate: io.recreate ?? recreateService,
  };

  try {
    const asked = argv.map((value) => String(value).trim()).filter((value) => value !== "");
    if (asked.length === 0) {
      throw new Refusal(`recreate-stale: no service was given — ${USAGE}`, 2);
    }
    // ONE SERVICE, ONE RECREATION: a name repeated on the command line is the same container, and
    // recreating it twice would restart it under the waiter's feet.
    const services = [...new Set(asked)];

    const rendered = model();
    const declared = Object.keys(rendered?.services ?? {});
    const unknown = services.filter((service) => !declared.includes(service));
    if (unknown.length > 0) {
      const named = unknown.map((service) => `'${service}'`).join(", ");
      throw new Refusal(
        `recreate-stale: ${named} ${unknown.length === 1 ? "is not a service" : "are not services"} of the rendered model — it declares: ${
          declared.length === 0 ? "no service at all" : declared.join(", ")
        }`,
        2,
      );
    }

    const failures = [];
    for (const service of services) {
      const resolved = readers.resolvedImage(service, rendered);
      const resolvedId = typeof resolved?.id === "string" ? resolved.id.trim() : "";
      const container = readers.containerOf(service);
      const hasContainer = container !== null && container !== undefined && container !== "";
      const running = hasContainer ? readers.runningImage(container) : null;
      const decision = stale({ running, resolved: resolvedId, service });

      if (decision === CURRENT) {
        out.write(`current ${service} ${running}\n`);
        continue;
      }
      if (decision === ABSENT) {
        out.write(`absent ${service} — no container is running for it, so there is nothing to recreate\n`);
        continue;
      }

      readers.recreate(service);

      // THE ASSERTION THIS WHOLE UNIT EXISTS FOR. A forced recreation makes a NEW container, so both
      // answers are read again: a service that comes back on the old image, or on no container at all,
      // is a FAILURE with both ids — never a silent green.
      const after = readers.containerOf(service);
      const afterHasContainer = after !== null && after !== undefined && after !== "";
      const afterId = afterHasContainer ? readers.runningImage(after) : null;
      if (afterId === null) {
        failures.push(
          `recreate-stale: '${service}' has NO container after it was recreated, so nothing proves which bytes run — it was expected to run image ${resolvedId}`,
        );
        continue;
      }
      if (afterId !== resolvedId) {
        failures.push(
          `recreate-stale: '${service}' STILL runs image ${afterId}, not the resolved ${resolvedId} — a recreated container on the old image would let \`up\` report a stack nobody verified`,
        );
        continue;
      }
      out.write(`recreated ${service} ${running} -> ${afterId}\n`);
    }

    if (failures.length > 0) {
      for (const sentence of failures) err.write(`${sentence}\n`);
      return 1;
    }
    return 0;
  } catch (error) {
    // A reader's own sentence is the sentence a human reads: the doors write their own refusals and
    // this file keeps no second vocabulary for them.
    err.write(`${error instanceof Refusal ? error.message : `recreate-stale: ${firstLine(error)}`}\n`);
    return error instanceof Refusal ? error.exitCode : 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`recreate-stale: ${firstLine(error)}\n`);
    process.exitCode = 1;
  }
}
