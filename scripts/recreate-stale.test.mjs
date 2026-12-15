/**
 * @file scripts/recreate-stale.test.mjs
 * @description S4/D7: `up` recreates a container whose image id is not the id the rendered model
 * resolves — and this file proves the DECISION without a Docker daemon and without this repository.
 *
 * ## What this file is
 *
 *   node --test scripts/recreate-stale.test.mjs
 *
 * Every case injects ALL FIVE readers — `model`, `containerOf`, `runningImage`, `resolvedImage` and
 * `recreate` — so no case reaches `docker`, `scripts/compose.sh`, `scripts/image-door.sh` or a git
 * checkout. That is the whole point of the module being a decision with injected effects: the rule
 * ("recreate exactly the containers whose running image id differs from the resolved one, and say so")
 * is provable in milliseconds, and the live before/after measurement is a separate unit's proof.
 *
 * Each case asserts the EXIT CODE, the exact LINES the module prints, and WHICH readers were called —
 * the last one because "did nothing" and "did the right thing" are indistinguishable from an exit code,
 * and because a service that never reaches a reader must not have been read.
 *
 * The fixture models what Docker actually does: `--force-recreate` produces a NEW container id, so
 * `containerOf` answers a different container after a recreation, and that container may (default) or
 * may NOT (case d) run the resolved image.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ABSENT, CONTAINER_IMAGE_FORMAT, CURRENT, RECREATE, RECREATE_ARGS, main, stale } from "./recreate-stale.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const OLD_ID = `sha256:${"1".repeat(64)}`;
const NEW_ID = `sha256:${"2".repeat(64)}`;

/** The three services the frontend group and the backend service declare, as the model renders them. */
const MODEL = Object.freeze({
  services: {
    llmwiki: { image: "testenv/llmwiki:d5173379e8be-e3b0c44298fc1c14" },
    server: { image: "testenv/agentdoc-server:eb5a430c5dcd-e3b0c44298fc1c14" },
    web: { image: "testenv/agentdoc-web:eb5a430c5dcd-e3b0c44298fc1c14" },
  },
});

/**
 * A world with five injected readers and the call log they write.
 *
 * @param {object} options
 * @param {object} [options.containers] service -> container id, or null for "no container"
 * @param {object} [options.images] container id -> the image id that container currently runs
 * @param {object} [options.resolved] service -> {ref, id}; every other service resolves to NEW_ID
 * @param {object} [options.recreatedImages] service -> the image id its NEW container runs (default NEW_ID)
 * @param {object} [options.failures] reader name -> the Error that reader throws
 * @param {object} [options.model] the rendered model the `model` reader answers
 */
function world(options = {}) {
  const calls = [];
  const recreations = [];
  const containers = { llmwiki: "c-llmwiki", server: "c-server", web: "c-web", ...(options.containers ?? {}) };
  const images = { "c-llmwiki": NEW_ID, "c-server": NEW_ID, "c-web": NEW_ID, ...(options.images ?? {}) };
  const resolved = { ...(options.resolved ?? {}) };
  const recreatedImages = { ...(options.recreatedImages ?? {}) };
  const failures = { ...(options.failures ?? {}) };

  const resolvedIdOf = (service) => resolved[service]?.id ?? NEW_ID;

  const readers = {
    model: () => {
      calls.push("model");
      if (failures.model !== undefined) throw failures.model;
      return options.model ?? MODEL;
    },
    resolvedImage: (service) => {
      calls.push(`resolvedImage:${service}`);
      if (failures.resolvedImage !== undefined) throw failures.resolvedImage;
      return resolved[service] ?? { ref: MODEL.services[service]?.image ?? `unresolved/${service}`, id: NEW_ID };
    },
    containerOf: (service) => {
      calls.push(`containerOf:${service}`);
      if (failures.containerOf !== undefined) throw failures.containerOf;
      return containers[service] ?? null;
    },
    runningImage: (container) => {
      calls.push(`runningImage:${container}`);
      if (failures.runningImage !== undefined) throw failures.runningImage;
      const id = images[container];
      if (id === undefined) throw new Error(`the fixture has no image for the container '${container}'`);
      return id;
    },
    recreate: (service) => {
      calls.push(`recreate:${service}`);
      recreations.push(service);
      // Docker's own behaviour: a forced recreation makes a NEW container, and by default it runs the
      // image the model resolves. `recreatedImages` is how a case says "it came back on the old one".
      const next = `${containers[service] ?? `c-${service}`}-recreated`;
      containers[service] = next;
      images[next] = recreatedImages[service] ?? resolvedIdOf(service);
    },
  };

  return { calls, recreations, readers };
}

/** Run ONE invocation, with every reader injected and both streams captured. */
function run(argv, options = {}) {
  const { calls, recreations, readers } = world(options);
  const out = [];
  const err = [];
  const code = main(argv, {
    ...readers,
    out: { write: (chunk) => out.push(String(chunk)) },
    err: { write: (chunk) => err.push(String(chunk)) },
  });
  return { code, out: out.join(""), err: err.join(""), calls, recreations };
}

const lines = (text) => text.split("\n").filter((line) => line !== "");

// ---------------------------------------------------------------------------------------
// THE DECISION, as a pure function
// ---------------------------------------------------------------------------------------

test("S4/D7: the decision answers current, recreate and absent, and never calls an unreadable id current", () => {
  assert.equal(stale({ running: NEW_ID, resolved: NEW_ID }), CURRENT);
  assert.equal(stale({ running: OLD_ID, resolved: NEW_ID }), RECREATE);
  assert.equal(stale({ running: null, resolved: NEW_ID }), ABSENT);
  assert.equal(stale({ resolved: NEW_ID }), ABSENT);
  // An id nobody could read is NOT "current": that is the silence this whole unit exists to remove.
  for (const resolved of ["", "   ", undefined, null, 42]) {
    assert.throws(() => stale({ running: OLD_ID, resolved, service: "web" }), /never 'current'|never "current"/);
  }
});

// ---------------------------------------------------------------------------------------
// a. current
// ---------------------------------------------------------------------------------------

test("S4/D7(a): a container already running the resolved image is NOT recreated, and the line says current", () => {
  const result = run(["web"]);
  assert.equal(result.code, 0);
  assert.deepEqual(lines(result.out), [`current web ${NEW_ID}`]);
  assert.equal(result.err, "");
  assert.deepEqual(result.recreations, []);
  assert.deepEqual(result.calls, ["model", "resolvedImage:web", "containerOf:web", "runningImage:c-web"]);
});

// ---------------------------------------------------------------------------------------
// b. stale
// ---------------------------------------------------------------------------------------

test("S4/D7(b): a container on a DIFFERENT image id is recreated exactly once, and the line names both ids", () => {
  const result = run(["web"], { images: { "c-web": OLD_ID } });
  assert.equal(result.code, 0);
  assert.deepEqual(lines(result.out), [`recreated web ${OLD_ID} -> ${NEW_ID}`]);
  assert.equal(result.err, "");
  assert.deepEqual(result.recreations, ["web"]);
  assert.deepEqual(result.calls.filter((call) => call === "recreate:web"), ["recreate:web"]);
});

// ---------------------------------------------------------------------------------------
// c. no container
// ---------------------------------------------------------------------------------------

test("S4/D7(c): a service with no container has nothing to recreate, and the line says so", () => {
  const result = run(["web"], { containers: { web: null } });
  assert.equal(result.code, 0);
  assert.equal(lines(result.out).length, 1);
  assert.match(result.out, /^absent web — no container is running for it, so there is nothing to recreate$/m);
  assert.deepEqual(result.recreations, []);
  assert.deepEqual(result.calls, ["model", "resolvedImage:web", "containerOf:web"]);
});

// ---------------------------------------------------------------------------------------
// d. recreated onto the OLD id anyway — the assertion this unit exists for
// ---------------------------------------------------------------------------------------

test("S4/D7(d): a recreation that leaves the OLD id behind is NON-ZERO, naming the service and both ids", () => {
  const result = run(["web"], { images: { "c-web": OLD_ID }, recreatedImages: { web: OLD_ID } });
  assert.equal(result.code, 1);
  assert.doesNotMatch(result.out, /^recreated web/m);
  assert.match(result.err, /^recreate-stale: 'web' STILL runs image /m);
  assert.ok(result.err.includes(OLD_ID), "the refusal names the id the container still runs");
  assert.ok(result.err.includes(NEW_ID), "the refusal names the id the model resolved");
  assert.deepEqual(result.recreations, ["web"]);
});

// ---------------------------------------------------------------------------------------
// e. a reader that cannot answer — three readers, three sentences
// ---------------------------------------------------------------------------------------

const READER_FAILURES = [
  [
    "model",
    "recreate-stale: the compose model could not be rendered (scripts/compose.sh config --format json exited 1: the pair descriptor cannot answer)",
  ],
  [
    "containerOf",
    "recreate-stale: cannot read the container of 'web' (scripts/compose.sh ps -q web exited 1: cannot connect to the Docker daemon)",
  ],
  [
    "resolvedImage",
    "scripts/image-door.sh: 'testenv/agentdoc-web:eb5a430c5dcd-e3b0c44298fc1c14' is not an image — no image, container, volume or network carries that name here, and this door acts on IMAGES only",
  ],
];

for (const [reader, sentence] of READER_FAILURES) {
  test(`S4/D7(e): a failing '${reader}' reader exits NON-ZERO with its own sentence and NEVER says current`, () => {
    const result = run(["web"], { failures: { [reader]: new Error(sentence) } });
    assert.equal(result.code, 1);
    assert.ok(result.err.includes(sentence), `the refusal carries the reader's own sentence: ${result.err}`);
    assert.doesNotMatch(`${result.out}${result.err}`, /current/);
    assert.deepEqual(result.recreations, []);
    // Only the readers BEFORE the failing one ran: nothing was answered on its behalf.
    assert.equal(result.calls[result.calls.length - 1], result.calls.find((call) => call.startsWith(reader)) ?? result.calls[result.calls.length - 1]);
    assert.ok(!result.calls.some((call) => call.startsWith("recreate")));
  });
}

test("S4/D7(e): an unresolvable image id is refused rather than compared with what runs", () => {
  const result = run(["web"], { resolved: { web: { ref: "testenv/agentdoc-web:nothing", id: "" } } });
  assert.equal(result.code, 1);
  assert.match(result.err, /never 'current'/);
  assert.doesNotMatch(`${result.out}${result.err}`, /^current /m);
  // Both ids WERE read — the decision needs them — and the refusal happens instead of a comparison:
  // nothing was recreated and nothing was called current.
  assert.deepEqual(result.calls, ["model", "resolvedImage:web", "containerOf:web", "runningImage:c-web"]);
  assert.deepEqual(result.recreations, []);
});

// ---------------------------------------------------------------------------------------
// f. one run, several services: only the stale ones move
// ---------------------------------------------------------------------------------------

test("S4/D7(f): a subset stale and a subset current in ONE invocation recreates only the stale ones", () => {
  const result = run(["llmwiki", "server", "web"], { images: { "c-server": OLD_ID } });
  assert.equal(result.code, 0);
  assert.deepEqual(lines(result.out), [
    `current llmwiki ${NEW_ID}`,
    `recreated server ${OLD_ID} -> ${NEW_ID}`,
    `current web ${NEW_ID}`,
  ]);
  assert.deepEqual(result.recreations, ["server"]);
  assert.deepEqual(result.calls.filter((call) => call.startsWith("recreate")), ["recreate:server"]);
});

// ---------------------------------------------------------------------------------------
// g. PRESERVE: the argument handling, and the readers a refused service never reaches
// ---------------------------------------------------------------------------------------

test("S4/D7(g): no service given is a refusal naming usage, and no reader runs at all", () => {
  const result = run([]);
  assert.equal(result.code, 2);
  assert.match(result.err, /^recreate-stale: no service was given — usage: /);
  assert.equal(result.out, "");
  assert.deepEqual(result.calls, []);
});

test("S4/D7(g): an unknown service name is refused, naming it and the services the model declares", () => {
  const result = run(["web", "postgres-agentdoc"]);
  assert.equal(result.code, 2);
  assert.match(result.err, /'postgres-agentdoc'/);
  assert.match(result.err, /it declares: llmwiki, server, web/);
  // The name is validated against the render, so no per-service reader — not even for the KNOWN one —
  // was asked about a stack this invocation may not proceed with.
  assert.deepEqual(result.calls, ["model"]);
  assert.equal(result.out, "");
  assert.deepEqual(result.recreations, []);
});

test("S4/D7(g): a repeated service name is recreated once, not once per mention", () => {
  const result = run(["web", "web"], { images: { "c-web": OLD_ID } });
  assert.equal(result.code, 0);
  assert.deepEqual(result.recreations, ["web"]);
  assert.equal(lines(result.out).length, 1);
});

// ---------------------------------------------------------------------------------------
// WHAT IT MUST NEVER DO, pinned on the argv it would actually run
// ---------------------------------------------------------------------------------------

test("S4/D7: the recreation is compose's, one service, `--no-deps`, and nothing destructive", () => {
  assert.deepEqual([...RECREATE_ARGS], ["up", "-d", "--no-deps", "--force-recreate"]);
  // `--no-deps` is the one that cannot be dropped without a database being restarted as a side effect.
  assert.ok(RECREATE_ARGS.includes("--no-deps"));
  for (const forbidden of ["-v", "--volumes", "down", "rm", "--no-cache", "--pull"]) {
    assert.ok(!RECREATE_ARGS.includes(forbidden), `the recreation argv must never carry '${forbidden}'`);
  }
  // The container's image id is read with the one format this module spells, and it is the image.
  assert.equal(CONTAINER_IMAGE_FORMAT, "{{.Image}}");
  // No deletion, no teardown and no rebuild anywhere in the module's own CODE — the header may say
  // what it never does, so comments are stripped before the scan rather than the rule being relaxed.
  const code = readFileSync(path.join(ROOT, "scripts", "recreate-stale.mjs"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, ""))
    .join("\n");
  for (const forbidden of [/\bdocker\s+rm\b/, /\bdocker\s+volume\b/, /\bdocker\s+network\b/, /"\s*down"\s*,/, /--no-cache/, /--pull\b/]) {
    assert.doesNotMatch(code, forbidden, `scripts/recreate-stale.mjs must never spell ${forbidden}`);
  }
});
