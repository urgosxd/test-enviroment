/**
 * @file scripts/no-seeding-surface.test.mjs
 * @description S10 PIN plus the independent verifier's probes: the core no longer carries the seeding
 * mechanism — no tracked core file names the retired Stack-API surface, the `up` recipe neither
 * seeds nor writes `stack-id.txt` while the one-shot loop still propagates its own exit code, the
 * descriptor role vocabulary is exactly six roles and fails closed on an unknown or omitted role,
 * the lane exports one opaque `uniqueCaseToken` with no HTTP or declaration read and none of the
 * deleted stack helpers, and certify/citation/doctor name no seeded identity.
 *
 * ## Why these proofs live in ONE file
 *
 * This file spells the retired names to look for them, so it is the ONE path excluded from its own
 * scan (besides `odd/tasks/**` and `.atl/**`). Keeping the probe assertions here means the retro-
 * guard proof and the surface pin share the only allowed exclusion, instead of needing a second
 * allowlisted path in the tracked-file scan.
 *
 * ## Why this pin exists
 *
 * Removing a product model from the core is only durable if the literals cannot creep back. The
 * removed names are the pair-facing contract the core used to own: the seeding program, its
 * parser, its variables and the `stack-api` descriptor role. A sentence or a helper that mentions
 * one of them is the defect returning, so every tracked file is scanned line by line.
 *
 * ## What is excluded, and why exactly three things
 *
 *   * this file itself — it must spell the retired names to look for them;
 *   * `odd/tasks/**` — the ODD record quotes the human's assignment verbatim;
 *   * `.atl/**` — the generated skill registry, not source.
 *
 * Files are enumerated through `git ls-files`, the same index `scripts/pack.mjs` reads. A path that
 * is tracked but no longer exists on disk (deleted with `rm` before the commit) is SKIPPED, never
 * read as an empty green: an empty string would pretend the file was clean.
 *
 * ## How to run it — this repository ships no runner
 *
 *   node --test scripts/no-seeding-surface.test.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SELF = "scripts/no-seeding-surface.test.mjs";

/**
 * The retired names this surface must not mention. `INGEST_API_BASE_URL` is deliberately NOT here:
 * `scripts/run-profile.mjs` still reads that env var to compare a pair's rendered frontend model, so
 * a legitimate remaining use exists in the core and the identifier was dropped from the pin.
 */
const PINNED = [
  "seed-stack",
  "seedStack",
  "stack-api",
  "stack-api.json",
  "stackId",
  "stack-id",
  "STACK_IDS_FILE",
  "STACK_API_DECLARATION",
  "SEED_STACK_DOMAIN",
  "SEED_STACK_NAME",
  "SEEDER_OUTPUT_FILE",
  "PAIR_PATH_STACK_API",
  "parseStackApi",
  "loadStackApi",
  "uniqueStack",
  "uniqueStackIdentity",
  "MENTRA_TENANT_IDS",
  "domain_field",
  "id_field",
  "name_field",
  "conflict_status",
  "ok_status",
];

/** Tracked files through the repository's index, minus the three exclusions. */
function trackedFiles() {
  const listed = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((file) => file !== "");
  return listed.filter(
    (file) => file !== SELF && !file.startsWith("odd/tasks/") && !file.startsWith(".atl/"),
  );
}

/** The lines of ONE recipe, read the way `scripts/surface-sentences.test.mjs` reads them. */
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

/** Whether a recipe line actually RUNS something, as opposed to explaining it. */
function isInvocation(line) {
  const trimmed = line.trimStart();
  return !trimmed.startsWith("#") && !trimmed.startsWith("@#");
}

test("S10: no tracked core file mentions a retired seeding identifier", () => {
  for (const file of trackedFiles()) {
    const absolute = path.join(ROOT, file);
    // A path deleted from disk but still in the index (deleted with `rm`, not `git rm`) is skipped:
    // reading it as empty would be a silently green claim about a file nobody could read.
    if (!existsSync(absolute)) continue;
    const lines = readFileSync(absolute, "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      for (const identifier of PINNED) {
        assert.equal(
          line.includes(identifier),
          false,
          `${file}:${index + 1} names the retired seeding identifier '${identifier}': ${JSON.stringify(line.trim())} — the core must not know what a Stack, a domain or a seeding contract is`,
        );
      }
    }
  }
});

test("S10: the `up` recipe invokes no seeding step, writes no stack-id.txt, and its one-shot loop still propagates its exit code", () => {
  const body = recipeOf(
    readFileSync(path.join(ROOT, "Makefile"), "utf8"),
    "up: repos",
    "the Makefile has no `up: repos` target, so what `up` runs cannot be read at all",
    "the `up` recipe is empty — a recipe that runs nothing proves no rule",
  );

  for (const line of body.filter(isInvocation)) {
    assert.doesNotMatch(
      line,
      /seed-stack|STACK_API_DECLARATION/,
      `the \`up\` recipe still invokes a seeding step: ${JSON.stringify(line.trim())} — a pair seeds itself through the one-shots its collector declares, and the core runs them without interpreting the result`,
    );
    assert.doesNotMatch(
      line,
      /stack-id\.txt/,
      `the \`up\` recipe still writes stack-id.txt: ${JSON.stringify(line.trim())} — \`up\` writes no identity file, because the run identity is already RUN_ID/RUN_PROJECT and the artifact directory`,
    );
  }

  const loopAt = body.findIndex((line) => line.includes('for one_shot in "$${UP_ONE_SHOT[@]}"'));
  assert.notEqual(
    loopAt,
    -1,
    "the `up` recipe has no one-shot loop, so a pair has no agnostic way to seed itself before the lane",
  );
  const loopEnd = body.findIndex((line, index) => index > loopAt && line.includes("done;"));
  assert.ok(loopEnd > loopAt, "the one-shot loop is never closed");
  const loop = body.slice(loopAt, loopEnd).join("\n");
  assert.match(
    loop,
    /exit "\$\$\{one_shot_code\}"/,
    "the one-shot loop no longer propagates the one-shot's own exit code, so a failed self-seed would not fail `up`",
  );
  assert.match(
    loop,
    /--exit-code-from "\$\$\{one_shot\}"/,
    "the one-shot loop no longer asks compose for the one-shot's own exit code",
  );
});

// ---------------------------------------------------------------------------------------
// Independent verifier probes (S2/S3/S7/S8), merged here so one file owns the retired names
// ---------------------------------------------------------------------------------------

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const ROLES = ["compose-file", "compose-dir", "env-backend", "env-frontend", "stubs-dir", "manifest"];

function packYaml({ extra = "", dropManifest = false } = {}) {
  return `version: 1
root: .
classes:
  - class: stack
    doctrine: "d"
    shape: "s"
    paths:
      - path: docker-compose.test.yml
        role: compose-file
      - path: compose/
        role: compose-dir
      - path: .env.test.backend
        role: env-backend
      - path: .env.test.frontend
        role: env-frontend${extra}
  - class: boundary
    doctrine: "d"
    shape: "s"
    paths:
      - path: stubs/
        role: stubs-dir
  - class: closing
    doctrine: "d"
    shape: "s"
    paths:${dropManifest ? "" : `
      - path: repositories/manifest.yaml
        role: manifest`}
`;
}

function makePair(t, yaml) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "nostack-probe-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const sub of ["compose", "stubs", "repositories", "contracts"]) mkdirSync(path.join(dir, sub), { recursive: true });
  writeFileSync(path.join(dir, "pack.yaml"), yaml);
  writeFileSync(path.join(dir, "docker-compose.test.yml"), "name: probe\n");
  writeFileSync(path.join(dir, "compose", "x.txt"), "x\n");
  writeFileSync(path.join(dir, ".env.test.backend"), "A=1\n");
  writeFileSync(path.join(dir, ".env.test.frontend"), "B=1\n");
  writeFileSync(path.join(dir, "stubs", "s.txt"), "s\n");
  writeFileSync(path.join(dir, "repositories", "manifest.yaml"), "version: 1\n");
  writeFileSync(path.join(dir, "contracts", "stack-api.json"), "{}\n");
  git(dir, "init", "-q");
  git(dir, "-c", "user.email=p@example.com", "-c", "user.name=p", "add", "-A");
  git(dir, "-c", "user.email=p@example.com", "-c", "user.name=p", "commit", "-q", "-m", "probe");
  return dir;
}

test("S7: ROLES keeps exactly the six roles, and load() fails closed on an unknown and on an omitted role", async (t) => {
  const { ROLES: declared, load } = await import("./pack.mjs");
  assert.deepEqual([...declared], ROLES);

  const clean = makePair(t, packYaml());
  assert.deepEqual(load(ROOT, { env: { TESTENV_PACK: clean } }).problems, [], "a six-role descriptor loads with no problem");

  const unknown = makePair(t, packYaml({ extra: `
      - path: contracts/stack-api.json
        role: stack-api` }));
  const unknownProblems = load(ROOT, { env: { TESTENV_PACK: unknown } }).problems.join("\n");
  assert.match(unknownProblems, /role "stack-api".*not one of the 6 roles/, `an unknown role is refused by name: ${unknownProblems}`);

  const omitted = makePair(t, packYaml({ dropManifest: true }));
  const omittedProblems = load(ROOT, { env: { TESTENV_PACK: omitted } }).problems.join("\n");
  assert.match(omittedProblems, /role "manifest" is declared by NO class.*fails CLOSED/, `an omitted role fails closed: ${omittedProblems}`);
});

test("S2/S7: the up recipe invokes no seeding step, writes no stack-id.txt, and propagates the one-shot exit code", () => {
  assert.equal(existsSync(path.join(ROOT, "scripts", "seed-stack.mjs")), false, "scripts/seed-stack.mjs must not exist");
  const lines = readFileSync(path.join(ROOT, "Makefile"), "utf8").split("\n");
  const start = lines.indexOf("up: repos");
  assert.notEqual(start, -1, "the Makefile has the `up: repos` target");
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("\t")) break;
    body.push(line);
  }
  const invoked = body.filter((line) => !/^\s*@?#/.test(line));
  for (const line of invoked) {
    assert.doesNotMatch(line, /seed-stack|STACK_API_DECLARATION|stack-id\.txt/, `the up recipe must not seed or write an id: ${JSON.stringify(line.trim())}`);
  }
  const loop = body.join("\n");
  assert.match(loop, /exit "\$\$\{one_shot_code\}"/, "a non-zero one-shot exit propagates its own code out of the recipe");
  assert.match(loop, /one-shot\.log/, "the one-shot's combined output is still captured for the operator");
});

test("S3/S8: the lane exports uniqueCaseToken (no HTTP, no declaration) and no deleted stack helper", async () => {
  const lane = await import("../scenarios/lib/lane.mjs");
  assert.equal(typeof lane.uniqueCaseToken, "function");
  assert.equal(lane.uniqueStack, undefined, "uniqueStack must be gone");
  assert.equal(lane.uniqueStackIdentity, undefined, "uniqueStackIdentity must be gone");
  const source = readFileSync(path.join(ROOT, "scenarios", "lib", "lane.mjs"), "utf8");
  const at = source.indexOf("export function uniqueCaseToken");
  assert.notEqual(at, -1);
  const end = source.indexOf("\n}\n", at);
  const fn = source.slice(at, end);
  assert.doesNotMatch(fn, /http\(|resolvePairPath|loadStackApi|parseStackApi/, "uniqueCaseToken issues no HTTP and reads no declaration");
  assert.throws(() => lane.uniqueCaseToken(""), (error) => error.name === "LaneRefusal" && /uniqueCaseToken\(\) needs a label/.test(error.message));
});

test("S3/S8: certify, citation and doctor name no Stack id and no seeded identity file", () => {
  for (const file of ["scripts/certify.mjs", "scripts/citation.mjs", "scripts/doctor.mjs"]) {
    const text = readFileSync(path.join(ROOT, file), "utf8");
    assert.doesNotMatch(text, /stack-id|stackId|Stack API|SEED_STACK_|STACK_IDS_FILE/, `${file} must not name the retired seeded identity`);
  }
});
