/**
 * @file scripts/certify.test.mjs
 * @description WHAT `certify` MUST REFUSE, proven offline: the tree identity, the two modes, the
 * image stamp, the feature name, and the record it writes.
 *
 * ## What this file is
 *
 * The unit proof of `scripts/certify.mjs`, run by node's own runner:
 *
 *   node --test scripts/certify.test.mjs
 *
 * Every case goes through the module's PUBLIC interface — the CLI `main(argv, io)` the house pattern
 * already uses — and asserts three things together, never fewer: the EXIT CODE, the decisive
 * SENTENCE, and, for a refusal, that NOTHING WAS WRITTEN (no `evidence/` directory was created).
 * A refusal that looked green because it wrote nothing, or a write that happened while the sentence
 * said "refused", would both be invisible to a case that only asserted one of the three.
 *
 * ## Why the identity and the stamp readers are INJECTED
 *
 * `certify` reads two things this test may not touch: the git identity of the two product checkouts
 * and the labels on the images a run built. Both arrive through `io`, so no case here needs Docker,
 * the network, or a writable product checkout. The ONE exception is deliberate and is the subject of
 * its own case: the identity PRIMITIVE (`scripts/repositories.mjs`'s `treeIdentity`) is proven against
 * a scratch `git` repository created in the system temp directory, because a hash this test invented
 * would prove nothing about the hash the tool actually computes.
 *
 * The pair directory is a fresh `mkdtemp` directory per case, removed in teardown: the record is
 * written there and nowhere else, and a refusal is proven by the absence of a file in it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { main, composeRecord, findScenarioArtifact, LOCAL_ONLY_REASON, NOT_COVERED } from "./certify.mjs";
import { treeIdentity, CLEAN_DIFF_HASH } from "./repositories.mjs";
import { parse, main as cliMain, FLAGS } from "./cli.mjs";

// ---------------------------------------------------------------------------------------
// Fixtures: the two identities a clean pair answers, and the stamps its images carry
// ---------------------------------------------------------------------------------------

const BACKEND_HEAD = "d5173379e8be41eb2ea8055755f735b78e8e915b";
const FRONTEND_HEAD = "eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5";
const BACKEND_DIRTY = "sha256:1111111111111111";
const FRONTEND_DIRTY = "sha256:2222222222222222";

/** One identity, in the shape the record carries and the mode decision reads. */
function component(name, head, overrides = {}) {
  return {
    name,
    path: `/somewhere/${name}`,
    head,
    branch: name === "backend" ? "detached" : "main",
    gitRef: name === "backend" ? "HEAD" : "main",
    dirty: false,
    changed: 0,
    untracked: 0,
    diffHash: CLEAN_DIFF_HASH,
    ...overrides,
  };
}

const CLEAN = () => [component("backend", BACKEND_HEAD), component("frontend", FRONTEND_HEAD)];

/** The images a run built: one per component, stamped with exactly that component's identity. */
function stampsFor(identities) {
  return identities.map((identity) => ({
    component: identity.name,
    image: `testenv/${identity.name}:local`,
    id: `sha256:${identity.name}-image`,
    head: identity.head,
    diff: identity.diffHash,
  }));
}

/** A scratch PAIR directory: `evidence/` is written here and nowhere else. */
function scratchPair(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** A scratch ARTIFACT directory tree shaped like a run's (`artifacts/<run>/<stamp>/scenario-*.xml`). */
function scratchArtifacts(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-artifacts-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** One call of the CLI, with captured streams: the exit code and both texts are the assertion surface. */
function call(argv, options = {}) {
  const out = [];
  const err = [];
  const code = main(argv, {
    out: { write: (chunk) => out.push(chunk) },
    err: { write: (chunk) => err.push(chunk) },
    ...options,
  });
  return { code, out: out.join(""), err: err.join("") };
}

/** The io a normal phase call gets: figures injected, the pair and the clock pinned. */
function io(pairRoot, identities, overrides = {}) {
  return {
    env: {},
    identities: () => identities,
    stamps: () => stampsFor(identities),
    tool: () => ({ commit: "0123456789abcdef0123456789abcdef01234567", branch: "feat/certify-working-tree" }),
    pairRoot: () => pairRoot,
    now: () => "2026-01-02T03:04:05Z",
    artifact: () => ({ path: "artifacts/testenv/20260102T030405Z/scenario-all-junit.xml", sha256: "sha256:abc123" }),
    ...overrides,
  };
}

/** The record on disk, parsed — the ONE way a case reads what was written. */
function recordAt(pairRoot, feature) {
  return JSON.parse(readFileSync(path.join(pairRoot, "evidence", feature, "certificate.json"), "utf8"));
}

function evidenceExists(pairRoot, feature) {
  return existsSync(path.join(pairRoot, "evidence", feature));
}

// ---------------------------------------------------------------------------------------
// S1 — the identity primitive is the repository's own, and it names a detached HEAD
// ---------------------------------------------------------------------------------------

test("S1: treeIdentity records head, branch, dirty, diffHash and untracked, and says 'detached'", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-identity-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "file.txt"), "one\n");
  git("add", "file.txt");
  git("commit", "-q", "-m", "the bytes");

  const clean = treeIdentity("backend", directory);
  assert.equal(clean.name, "backend");
  assert.equal(clean.dirty, false);
  assert.equal(clean.untracked, 0);
  assert.equal(clean.diffHash, CLEAN_DIFF_HASH, "a clean tree hashes the empty diff, which every clean tree shares");
  assert.match(clean.head, /^[0-9a-f]{40}$/);
  assert.equal(typeof clean.branch, "string");

  git("checkout", "-q", "--detach");
  assert.equal(treeIdentity("backend", directory).branch, "detached", "git answers the literal 'HEAD' for a detached checkout, and 'HEAD' is not a branch name");

  // TWO DIFFERENT uncommitted states of the SAME component must be distinguishable: that is the
  // two-agent case this feature exists for. The values are compared with each other, never pinned.
  writeFileSync(path.join(directory, "file.txt"), "one\ntwo\n");
  const first = treeIdentity("backend", directory);
  assert.equal(first.dirty, true);
  writeFileSync(path.join(directory, "file.txt"), "one\nthree\n");
  const second = treeIdentity("backend", directory);
  assert.notEqual(first.diffHash, second.diffHash, "two different uncommitted states must not share one diffHash");
  assert.notEqual(first.diffHash, CLEAN_DIFF_HASH);

  // An untracked path is counted, and it does not make the tracked diff hash move.
  writeFileSync(path.join(directory, "new.txt"), "untracked\n");
  const withUntracked = treeIdentity("backend", directory);
  assert.equal(withUntracked.untracked, 1);
  assert.equal(withUntracked.diffHash, second.diffHash);
});

// ---------------------------------------------------------------------------------------
// S3 — the two modes, and the refusal that is the whole point of the feature
// ---------------------------------------------------------------------------------------

test("S3(a): a clean pair without --working-tree is mode committed and publishable", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const planned = call(["plan"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(planned.code, 0, planned.err);
  assert.match(planned.out, /mode committed/);
  assert.match(planned.out, /publishable: true/);

  const recorded = call(["record", "--scenario-exit", "0"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 0, recorded.err);
  const record = recordAt(pair, "two-agents");
  assert.equal(record.mode, "committed");
  assert.equal(record.publishable.value, true);
  assert.equal(record.localOnly.value, false);
  assert.equal(record.verdict, "CERTIFIED");
  assert.deepEqual(
    record.components.map((entry) => [entry.name, entry.head, entry.branch]),
    [
      ["backend", BACKEND_HEAD, "detached"],
      ["frontend", FRONTEND_HEAD, "main"],
    ],
  );
});

test("S3(c): a dirty component without --working-tree is a VERDICT (1), naming it, its head, its diffHash and --working-tree", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  identities[0] = component("backend", BACKEND_HEAD, { dirty: true, changed: 2, diffHash: BACKEND_DIRTY });
  const refused = call(["plan"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" } }));
  // 1 AND NOT 2: the invocation is well formed and the SUBJECT is what is not certifiable as
  // committed. Calling that misuse would send a human to re-type a command that was already right.
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /refusing to name an uncommitted tree as if it were a commit/);
  assert.match(refused.err, /backend/);
  assert.ok(refused.err.includes(BACKEND_HEAD), "the refusal names the head it would have labelled as a commit");
  assert.ok(refused.err.includes(BACKEND_DIRTY), "the refusal names the diffHash of the bytes it would have mislabelled");
  assert.match(refused.err, /--working-tree/);
  assert.equal(evidenceExists(pair, "two-agents"), false, "a refusal writes nothing");
});

test("S3(d): a tree whose ONLY difference is an UNTRACKED path is uncommitted too, and the verdict names the flag", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-untracked-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "file.txt"), "one\n");
  git("add", "file.txt");
  git("commit", "-q", "-m", "the bytes");
  // The ONLY difference from HEAD is a path git does not track: no tracked edit at all.
  writeFileSync(path.join(directory, "untracked-only.txt"), "bytes no commit carries\n");

  const backend = treeIdentity("backend", directory);
  assert.equal(backend.dirty, false, "no TRACKED path differs — that is what makes this the untracked case");
  assert.equal(backend.untracked, 1);
  assert.equal(backend.diffHash, CLEAN_DIFF_HASH, "the tracked-diff hash cannot see an untracked file, which is exactly why `untracked` is its own field");

  const pair = scratchPair(t);
  const refused = call(["plan"], io(pair, [backend, component("frontend", FRONTEND_HEAD)], { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /refusing to name an uncommitted tree as if it were a commit/);
  assert.match(refused.err, /0 tracked and 1 untracked path\(s\) differ from that HEAD/, "the verdict names the untracked count beside the tracked one");
  assert.match(refused.err, /--working-tree/);
  assert.equal(evidenceExists(pair, "two-agents"), false, "a refusal writes nothing");
});

test("S3(b): a dirty component WITH --working-tree is LOCAL-ONLY, unpublishable, and carries the reason verbatim", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  identities[0] = component("backend", BACKEND_HEAD, { dirty: true, changed: 2, diffHash: BACKEND_DIRTY });
  identities[1] = component("frontend", FRONTEND_HEAD, { dirty: true, changed: 1, diffHash: FRONTEND_DIRTY });
  const env = { CERTIFY_FEATURE: "two-agents", CERTIFY_WORKING_TREE: "1" };

  const planned = call(["plan"], io(pair, identities, { env }));
  assert.equal(planned.code, 0, planned.err);
  assert.match(planned.out, /mode working-tree \(LOCAL-ONLY\)/);
  assert.match(planned.out, /publishable: false/);

  const recorded = call(["record", "--scenario-exit", "0"], io(pair, identities, { env }));
  assert.equal(recorded.code, 0, recorded.err);
  const record = recordAt(pair, "two-agents");
  assert.equal(record.mode, "working-tree");
  assert.equal(record.publishable.value, false);
  assert.equal(record.localOnly.value, true);
  assert.equal(record.publishable.reason, LOCAL_ONLY_REASON);
  assert.equal(record.localOnly.reason, LOCAL_ONLY_REASON);
  assert.equal(
    record.publishable.reason,
    "it describes bytes nobody else can reproduce, because they are not committed",
    "S3(b) states the reason verbatim, so the record must carry those words",
  );
  assert.equal(record.components[0].dirty, true);
  assert.equal(record.components[0].diffHash, BACKEND_DIRTY);
  assert.equal(record.components[1].diffHash, FRONTEND_DIRTY);
  assert.ok(record.components[0].diffHash !== CLEAN_DIFF_HASH, "the recorded diffHash is not the empty-diff value");
});

// ---------------------------------------------------------------------------------------
// S4 — the record lives in the PAIR, and the feature name cannot escape it
// ---------------------------------------------------------------------------------------

test("S4: invoked DIRECTLY, a feature name with a slash or a '..' is this program's own misuse (2)", (t) => {
  const pair = scratchPair(t);
  for (const name of ["bad/name", "..", "../escape", "with space", ""]) {
    const refused = call(["plan"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: name } }));
    assert.equal(refused.code, 2, `'${name}' must be misuse: ${refused.err}`);
    assert.match(refused.err, /feature/);
    assert.equal(existsSync(path.join(pair, "evidence")), false, `'${name}' created an evidence directory`);
  }
  const missing = call(["plan"], io(pair, CLEAN(), { env: {} }));
  assert.equal(missing.code, 2);
  assert.match(missing.err, /--feature is required/);
});

test("S4: the record carries the component identities, the tool commit, the scenario and notCovered with stable ids", (t) => {
  const pair = scratchPair(t);
  const recorded = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 0, recorded.err);
  const record = recordAt(pair, "two-agents");
  assert.equal(record.schema, "testenv/certificate/v1");
  assert.equal(record.feature, "two-agents");
  assert.equal(record.generatedAt, "2026-01-02T03:04:05Z");
  assert.equal(record.tool.commit, "0123456789abcdef0123456789abcdef01234567");
  assert.deepEqual(record.scenario, {
    exit: 0,
    artifact: "artifacts/testenv/20260102T030405Z/scenario-all-junit.xml",
    artifactSha256: "sha256:abc123",
    verdict: "the scenario's own runner exited 0",
  });
  assert.deepEqual(
    record.notCovered.map((entry) => entry.id),
    NOT_COVERED.map((entry) => entry.id),
    "notCovered ids are the module's stable ids, in a fixed order",
  );
  for (const entry of record.notCovered) assert.ok(entry.text.length > 0);
  assert.match(recorded.out, /sha256:/, "the command prints the JSON file's sha256 so a human can cite it");
});

// ---------------------------------------------------------------------------------------
// S2 — the image must prove it came from these bytes
// ---------------------------------------------------------------------------------------

test("S2: a stamp whose HEAD differs from the identity is refused (1), naming the component and both hashes", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const stamps = stampsFor(identities);
  stamps[0] = { ...stamps[0], head: "a".repeat(40) };
  const refused = call(["stamps"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" }, stamps: () => stamps }));
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /cannot prove this image came from these bytes/);
  assert.match(refused.err, /backend/);
  assert.ok(refused.err.includes("a".repeat(40)), "the sentence names the hash the IMAGE carries");
  assert.ok(refused.err.includes(BACKEND_HEAD), "the sentence names the hash the TREE resolved");
  assert.equal(evidenceExists(pair, "two-agents"), false, "a refusal writes nothing");
});

test("S2: a stamp whose diffHash differs from the identity is refused (1), naming both hashes", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const stamps = stampsFor(identities);
  stamps[1] = { ...stamps[1], diff: "sha256:ffffffffffffffff" };
  const refused = call(["stamps"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" }, stamps: () => stamps }));
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /cannot prove this image came from these bytes/);
  assert.match(refused.err, /frontend/);
  assert.ok(refused.err.includes("sha256:ffffffffffffffff"));
  assert.ok(refused.err.includes(CLEAN_DIFF_HASH));
});

test("S2: a missing label, or two distinct stamps for one component, are the same refusal (1)", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const env = { CERTIFY_FEATURE: "two-agents" };

  const unlabelled = stampsFor(identities).filter((entry) => entry.component !== "backend");
  const missing = call(["stamps"], io(pair, identities, { env, stamps: () => unlabelled }));
  assert.equal(missing.code, 1, missing.err);
  assert.match(missing.err, /cannot prove this image came from these bytes/);
  assert.match(missing.err, /no image carries a testenv\.stamp\.component label for backend/);
  assert.ok(missing.err.includes(BACKEND_HEAD));

  const two = [...stampsFor(identities), { component: "backend", image: "testenv/old:local", id: "sha256:stale", head: "b".repeat(40), diff: "sha256:cccccccccccccccc" }];
  const ambiguous = call(["stamps"], io(pair, identities, { env, stamps: () => two }));
  assert.equal(ambiguous.code, 1, ambiguous.err);
  assert.match(ambiguous.err, /cannot prove this image came from these bytes/);
  assert.match(ambiguous.err, /2 distinct stamps/);
  assert.ok(ambiguous.err.includes("b".repeat(40)) && ambiguous.err.includes(BACKEND_HEAD));
});

test("S2: a component the manifest does not declare is ignored, not compared", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const stamps = [...stampsFor(identities), { component: "provider-stub", image: "testenv/provider-stub:local", id: "sha256:stub", head: "unknown", diff: "unknown" }];
  const accepted = call(["stamps"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" }, stamps: () => stamps }));
  assert.equal(accepted.code, 0, accepted.err);
  assert.match(accepted.out, /every declared component's image carries the stamp of the bytes this phase resolved/);
});

test("S2: record re-verifies the stamps, so a tree that moved between the phases is caught", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const stamps = stampsFor(identities);
  stamps[0] = { ...stamps[0], diff: "sha256:9999999999999999" };
  const refused = call(["record", "--scenario-exit", "0"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" }, stamps: () => stamps }));
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /cannot prove this image came from these bytes/);
  assert.equal(evidenceExists(pair, "two-agents"), false, "no record is written when the bytes cannot be proven");
});

// ---------------------------------------------------------------------------------------
// S4 — the displacement is an ACT, and the record is the evidence of a red run too
// ---------------------------------------------------------------------------------------

test("S14: an existing certificate.json with different bytes is refused (1), naming both sha256s and touching nothing", (t) => {
  const pair = scratchPair(t);
  const directory = path.join(pair, "evidence", "two-agents");
  const file = path.join(directory, "certificate.json");
  mkdirSync(directory, { recursive: true });
  const previous = '{"schema":"testenv/certificate/v1","feature":"two-agents","verdict":"CERTIFIED"}\n';
  writeFileSync(file, previous);

  // THE STATE BEFORE, captured so "nothing was touched" is a comparison and not a claim.
  const sha256Of = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  const bytesBefore = readFileSync(file, "utf8");
  const hashBefore = sha256Of(bytesBefore);
  const filesBefore = readdirSync(directory).sort();

  const refused = call(["plan"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  // A displacement is a verdict about the SUBJECT TOO: the invocation is right, the existing record
  // is what stands in the way. Exit 1, and the file is untouched.
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /already exists with sha256/);
  assert.match(refused.err, /--replace/);
  const hashes = [...refused.err.matchAll(/sha256:[0-9a-f]{64}/g)].map((match) => match[0]);
  assert.equal(hashes.length, 2, `the refusal names BOTH hashes: ${refused.err}`);
  assert.notEqual(hashes[0], hashes[1]);

  // THE HALF THAT PROVES THE REFUSAL IS NOT A WRITE THAT GOT INTERRUPTED: the bytes it refused to
  // displace are the same bytes afterwards, the hash it NAMED is the file it refused, and no second
  // file appeared beside it (a ``certificate.txt`` would mean half a record was written anyway).
  assert.equal(readFileSync(file, "utf8"), bytesBefore, "the existing record is untouched");
  assert.equal(sha256Of(readFileSync(file, "utf8")), hashBefore, "the file's sha256 is unchanged by the refused displacement");
  assert.equal(hashes[0], hashBefore, "the first hash the refusal prints IS this file's sha256");
  assert.deepEqual(readdirSync(directory).sort(), filesBefore, "the evidence directory's file list is unchanged");
});

test("S4: with --replace the existing record is displaced, and an identical record needs no flag", (t) => {
  const pair = scratchPair(t);
  const directory = path.join(pair, "evidence", "two-agents");
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "certificate.json"), '{"schema":"testenv/certificate/v1","verdict":"NOT CERTIFIED"}\n');

  const replaced = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents", CERTIFY_REPLACE: "1" } }));
  assert.equal(replaced.code, 0, replaced.err);
  assert.equal(recordAt(pair, "two-agents").verdict, "CERTIFIED");

  // THE CASE IT MUST NOT REFUSE, without which the refusal above proves only half of the rule: a
  // record whose bytes are exactly what this run would write is a no-op, not a displacement.
  const bytes = readFileSync(path.join(directory, "certificate.json"), "utf8");
  const unchanged = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(unchanged.code, 0, unchanged.err);
  assert.equal(readFileSync(path.join(directory, "certificate.json"), "utf8"), bytes);
});

test("S4: a red scenario still writes a record, verdict NOT CERTIFIED, and the command exits 1", (t) => {
  const pair = scratchPair(t);
  const recorded = call(["record", "--scenario-exit", "1"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 1, recorded.err);
  const record = recordAt(pair, "two-agents");
  assert.equal(record.verdict, "NOT CERTIFIED");
  assert.equal(record.scenario.exit, 1);
});

test("S4: no scenario artifact means no record at all (refusal, nothing written)", (t) => {
  const pair = scratchPair(t);
  const refused = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" }, artifact: () => null }));
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /no scenario report was produced this run/);
  assert.equal(evidenceExists(pair, "two-agents"), false);
});

test("S4: certificate.txt carries the same facts as prose and ENDS with the one-line verdict", (t) => {
  const pair = scratchPair(t);
  const recorded = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 0, recorded.err);
  const text = readFileSync(path.join(pair, "evidence", "two-agents", "certificate.txt"), "utf8");
  const lines = text.split("\n").filter((line) => line !== "");
  assert.equal(lines[lines.length - 1], "verdict: CERTIFIED", "the last line of the page is the verdict");
  for (const fact of [BACKEND_HEAD, FRONTEND_HEAD, CLEAN_DIFF_HASH, "scenario-all-junit.xml", "sha256:abc123"]) {
    assert.ok(text.includes(fact), `certificate.txt carries ${fact}`);
  }
});

// ---------------------------------------------------------------------------------------
// The artifact finder: the runner's OWN report, the most recent this run produced
// ---------------------------------------------------------------------------------------

test("the scenario artifact is the most recent scenario-*.xml under the run's artifact directory", (t) => {
  const root = scratchArtifacts(t);
  const artifactsPath = "artifacts/testenv";
  assert.equal(findScenarioArtifact({ root, artifactsPath }), null, "a run that produced nothing finds nothing");

  const older = path.join(root, artifactsPath, "20260101T000000Z");
  const newer = path.join(root, artifactsPath, "20260102T000000Z");
  mkdirSync(older, { recursive: true });
  mkdirSync(newer, { recursive: true });
  writeFileSync(path.join(older, "scenario-all-junit.xml"), "<testsuite name=\"scenarios\"/>\n");
  writeFileSync(path.join(newer, "scenario-all-junit.xml"), "<testsuite name=\"scenarios\"><testcase/></testsuite>\n");
  // A file that is NOT the runner's report is not a candidate, whatever its name.
  writeFileSync(path.join(newer, "stack-id.txt"), "11111111-1111-1111-1111-111111111111\n");
  utimesSync(path.join(older, "scenario-all-junit.xml"), new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z"));
  utimesSync(path.join(newer, "scenario-all-junit.xml"), new Date("2026-01-02T00:00:00Z"), new Date("2026-01-02T00:00:00Z"));

  const found = findScenarioArtifact({ root, artifactsPath });
  assert.equal(found.path, "artifacts/testenv/20260102T000000Z/scenario-all-junit.xml");
  assert.match(found.sha256, /^sha256:[0-9a-f]{64}$/);
  assert.ok(readFileSync(path.join(newer, "scenario-all-junit.xml"), "utf8").includes("<testcase/>"));
});

// ---------------------------------------------------------------------------------------
// S7/S8 — the surface: the phases, and the flags the CLI carries for them
// ---------------------------------------------------------------------------------------

test("S7: certify has exactly three phases, and an unknown one is misuse (2)", () => {
  const refused = call(["promote"], { env: {} });
  assert.equal(refused.code, 2, refused.err);
  assert.match(refused.err, /not a phase/);
  assert.match(refused.err, /plan, stamps, record/);
});

test("S7: record refuses a --scenario-exit it cannot read (2), before anything is written", (t) => {
  const pair = scratchPair(t);
  for (const args of [["record"], ["record", "--scenario-exit", "green"], ["record", "--scenario-exit"], ["record", "--scenario-exit", "0", "--scenario-exit", "0"], ["record", "--nope"]]) {
    const refused = call(args, io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
    assert.equal(refused.code, 2, `'${args.join(" ")}' must be misuse: ${refused.err}`);
    assert.match(refused.err, /scenario-exit|not take/);
    assert.equal(evidenceExists(pair, "two-agents"), false);
  }
});

test("S8: the CLI parses certify's flags, and a BOOLEAN flag takes no value and is said once", () => {
  const dispatch = parse(["certify", "--feature", "two-agents", "--working-tree", "--replace"]);
  assert.equal(dispatch.kind, "dispatch");
  assert.equal(dispatch.command.name, "certify");
  assert.equal(dispatch.command.target, "certify");
  // NO misuse claim: a `certify` that ran and refused is a verdict reported as exit 1, because GNU
  // make reports every failed recipe as 2 and this verb cannot tell the two apart from there.
  assert.equal(dispatch.command.refusalIsMisuse, undefined);
  assert.equal(dispatch.env.CERTIFY_FEATURE, "two-agents");
  assert.equal(dispatch.env.CERTIFY_WORKING_TREE, "1");
  assert.equal(dispatch.env.CERTIFY_REPLACE, "1");

  // A boolean flag is a MODE, claimed by being present: a value is a second spelling of the same
  // decision, and saying it twice is two decisions about one flag.
  assert.throws(() => parse(["certify", "--working-tree=1"]), /takes no value/);
  assert.throws(() => parse(["certify", "--replace", "--replace"]), /given twice/);
  assert.throws(() => parse(["certify", "--feature"]), /needs a value/);
  assert.throws(() => parse(["certify", "--scenario", "x"]), /does not take/);
  assert.throws(() => parse(["certify", "--working-tree", "--feature", "f", "extra"]), /unexpected argument/);

  // The absent form sets NOTHING: a mode nobody claimed is not a mode the child may read as claimed.
  const bare = parse(["certify", "--feature", "f"]);
  assert.equal("CERTIFY_WORKING_TREE" in bare.env, false);
  assert.equal("CERTIFY_REPLACE" in bare.env, false);
});

// ---------------------------------------------------------------------------------------
// THE LINE BETWEEN 1 AND 2 IS THE INVOCATION: misuse exits 2 with NO child process, a verdict about
// the subject exits 1 with an accurate sentence. Both halves are proven through the CLI, because
// that is the door a human uses, and GNU make cannot tell the two apart on its own.
// ---------------------------------------------------------------------------------------

test("S3(c)/S7: via the CLI, --feature bad/name is misuse (2) and NO child process is started", async () => {
  const calls = [];
  const out = [];
  const err = [];
  const code = await cliMain(["certify", "--feature", "bad/name"], {
    out: { write: (chunk) => out.push(chunk) },
    err: { write: (chunk) => err.push(chunk) },
    env: {},
    run: (call) => {
      calls.push(call);
      return { status: 0 };
    },
  });
  assert.equal(code, 2, err.join(""));
  assert.equal(calls.length, 0, "a malformed invocation must not reach make, and must not reach certify either");
  assert.equal(out.join(""), "", "nothing was started, so nothing was written");
  assert.match(err.join(""), /--feature 'bad\/name' is not a usable feature name/);
  assert.match(err.join(""), /can never escape the pair's evidence\//);
  assert.match(err.join(""), /nothing was started/);
});

test("S3(c)/S7: via the CLI, certify WITHOUT --feature is misuse (2) and NO child process is started", async () => {
  // A certificate IS its feature: `evidence/<feature>/` is what names the record. The phase refuses
  // that as misuse with its own exit 2 (`checkFeature()`), so the CLI must answer the same thing —
  // and it must answer it BEFORE make exists, because a failed recipe comes back as exit 2 and would
  // otherwise be reported as the verdict exit 1 with the sentence "your input was valid".
  const calls = [];
  const out = [];
  const err = [];
  const code = await cliMain(["certify", "--working-tree"], {
    out: { write: (chunk) => out.push(chunk) },
    err: { write: (chunk) => err.push(chunk) },
    env: {},
    run: (call) => {
      calls.push(call);
      return { status: 0 };
    },
  });
  assert.equal(code, 2, err.join(""));
  assert.equal(calls.length, 0, "nothing may be started without a subject to certify");
  assert.equal(out.join(""), "");
  assert.match(err.join(""), /certify needs --feature <name>/);
  assert.match(err.join(""), /evidence\/<feature>\//);
  assert.match(err.join(""), /nothing was started/);
  assert.doesNotMatch(err.join(""), /your input was valid and the recipe ran/);
});

test("S3(c)/S7: a certify that RAN and refused is reported by the CLI as exit 1, never as REFUSED/misuse", async () => {
  // The recipe reports any failed step as exit 2, which is GNU make's habit and not a fact about the
  // invocation. The verb must not claim it can tell them apart: a clean invocation whose subject is
  // uncertifiable (a dirty tree, a mismatched stamp, NOT CERTIFIED) comes back as 1.
  const calls = [];
  const out = [];
  const err = [];
  const code = await cliMain(["certify", "--feature", "two-agents"], {
    out: { write: (chunk) => out.push(chunk) },
    err: { write: (chunk) => err.push(chunk) },
    env: {},
    run: (call) => {
      calls.push(call);
      return { status: 2 };
    },
  });
  assert.equal(code, 1, err.join(""));
  assert.equal(calls.length, 1, "a well-formed invocation DOES run, and that is why its failure is not misuse");
  assert.equal(calls[0].args.join(" "), "--no-print-directory certify");
  assert.doesNotMatch(err.join(""), /REFUSED/, "the CLI must not fold a verdict into a misuse refusal");
  assert.match(err.join(""), /That is exit 1, not 2: your input was valid and the recipe ran/);
});

// ---------------------------------------------------------------------------------------
// PRESERVE — the flags and commands that existed before this verb keep their own behaviour
// ---------------------------------------------------------------------------------------

test("PRESERVE: --run-id and --scenario behave exactly as they did", () => {
  // `--run-id` with a USABLE id is validated by `scripts/run-profile.mjs`'s own `profile()`, which
  // reads the pair's manifest — so that one case belongs to the differential check run against the
  // base commit with the pair selected (it needs a real descriptor, and this file may not touch one).
  // Everything below is decided before that derivation and is therefore provable offline.
  assert.equal(parse(["scenario", "--scenario", "frontend-ingest-agrees-with-backend"]).env.SCENARIO, "frontend-ingest-agrees-with-backend");
  assert.throws(() => parse(["up", "--run-id"]), /needs a value/);
  assert.throws(() => parse(["up", "--run-id", "a", "--run-id", "b"]), /given twice/);
  assert.throws(() => parse(["down", "--scenario", "x"]), /does not take/);
  assert.throws(() => parse(["up", "--run-id", "not a run id"]), /is not usable/);
  assert.throws(() => parse(["scenario", "--scenario", "bad/name"]), /not a usable case name/);
  assert.throws(() => parse(["upx"]), /is not a command/);
  // The verb list a typo is answered with grows with the surface: the refusal now NAMES `certify`,
  // which is the point of a suggestion list. Exit code and "nothing started" are unchanged.
  assert.throws(() => parse(["upx"]), /certify/);
  // A CONSEQUENCE OF THE TABLE GROWING, pinned so it cannot drift silently: `--working-tree` is now a
  // flag the CLI knows and `up` does not take, so the sentence is the per-command one `up --scenario x`
  // already produced — not the "is not a flag" one. Same exit code (2), same nothing started.
  assert.throws(() => parse(["up", "--working-tree"]), /does not take '--working-tree'/);
  assert.throws(() => parse(["up", "--nonsense"]), /is not a flag/);
  // THE FLAG LIST IS PINNED AS EXACT TEXT: this sentence names every flag the CLI knows, so a flag
  // added to the table without anybody deciding that a human should read it must go red here. This
  // sentence is the PARSER'S OWN ENUMERATION, so it grows every time the surface does — `certify`'s
  // three flags did, and `citation`'s three did — and the pin exists to make that growth a reviewed
  // line instead of a surprise. The structural assertion below is the rule behind this string.
  assert.throws(
    () => parse(["up", "--nonsense"]),
    {
      message:
        "testenv: 'nonsense' is not a flag.\n  the flags are: --run-id, --scenario, --feature, --working-tree, --replace, --certificate, --sha256, --local-only",
    },
  );
  // AND THE SENTENCE IS THE WHOLE TABLE, in the table's own order. The pin above is one string; this is
  // the rule that string obeys, so the enumeration cannot become an INCOMPLETE list without going red —
  // and it keeps holding for the next verb's flags instead of needing the pin re-read by hand each time.
  const unknownFlag = (() => {
    try {
      parse(["up", "--nonsense"]);
      return null;
    } catch (error) {
      return error;
    }
  })();
  assert.ok(unknownFlag !== null, "an unknown flag must be refused, not accepted");
  assert.deepEqual(
    unknownFlag.message.split("\n")[1].slice("  the flags are: ".length).split(", ").map((label) => label.slice(2)),
    Object.keys(FLAGS),
    "the flag list names every flag in the table, in the table's own order",
  );
  assert.equal(parse(["--help"]).kind, "help");
  assert.equal(parse(["help", "up"]).kind, "help-command");
  assert.equal(parse(["up", "--help"]).kind, "help-command");
});

// ---------------------------------------------------------------------------------------
// The record's composer is one function: the JSON and the page cannot disagree
// ---------------------------------------------------------------------------------------

test("composeRecord renders one record twice, and the page ends with the verdict line", () => {
  const identities = CLEAN();
  const composed = composeRecord({
    feature: "two-agents",
    decision: { mode: "working-tree", localOnly: true, publishable: false },
    identities,
    tool: { commit: "0".repeat(40), branch: "main" },
    images: stampsFor(identities),
    scenario: { exit: 0, artifact: "artifacts/a/scenario-all-junit.xml", artifactSha256: "sha256:f", verdict: "the scenario's own runner exited 0" },
    generatedAt: "2026-01-02T03:04:05Z",
  });
  const parsed = JSON.parse(composed.json);
  const lines = composed.text.split("\n").filter((line) => line !== "");
  assert.equal(lines[lines.length - 1], `verdict: ${parsed.verdict}`);
  assert.ok(composed.text.includes(parsed.feature));
  for (const image of parsed.images) assert.ok(composed.text.includes(image.image));
});
