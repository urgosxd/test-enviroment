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
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  main,
  composeRecord,
  findScenarioArtifact,
  LOCAL_ONLY_REASON,
  NOT_COVERED,
  PAIR_NAME,
  SCHEMA,
  builtRepositories,
  stampsFromImages,
  recordNamesUnder,
} from "./certify.mjs";
import { treeIdentity, headTreeHash, CLEAN_DIFF_HASH, CLEAN_UNTRACKED_DIGEST } from "./repositories.mjs";
import { tagOf } from "./image-tag.mjs";
import { parse, main as cliMain, commandHelp, FLAGS } from "./cli.mjs";

// ---------------------------------------------------------------------------------------
// Fixtures: the two identities a clean pair answers, and the stamps its images carry
// ---------------------------------------------------------------------------------------

const BACKEND_HEAD = "d5173379e8be41eb2ea8055755f735b78e8e915b";
const FRONTEND_HEAD = "eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5";
const PAIR_HEAD = "9a7c1f2e3d4b5a69788796a5b4c3d2e1f0011223";
const BACKEND_DIRTY = "sha256:1111111111111111";
const FRONTEND_DIRTY = "sha256:2222222222222222";
/** The CONTENT digest of a tree at HEAD — the field the pair is compared on, in place of the head. */
const TREE_DIGEST = `sha256:${"4".repeat(64)}`;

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
    untrackedDigest: CLEAN_UNTRACKED_DIGEST,
    diffHash: CLEAN_DIFF_HASH,
    headTreeHash: TREE_DIGEST,
    ...overrides,
  };
}

const CLEAN = () => [component("backend", BACKEND_HEAD), component("frontend", FRONTEND_HEAD)];

/** The THIRD tree: recorded exactly like a component, with its own name. */
const PAIR = (overrides = {}) => component(PAIR_NAME, PAIR_HEAD, { branch: "main", gitRef: "main", ...overrides });

/**
 * The images a run built: one per component, stamped with exactly that component's identity — and
 * NAMED after it too, because the tag is the identity as a docker tag.
 *
 * THE TAG IS DERIVED, NOT SPELLED FROM A LITERAL. This fixture used to render `:local` for every
 * image; now that the stamp comparison reads the tag, `:local` is a state the tool correctly REFUSES,
 * and a fixture that still produced it would be asserting a model the render can never produce. So
 * the tag comes from the ONE function, applied to the same three parts of the same identity the
 * labels carry — which is what the render itself does.
 */
function stampsFor(identities) {
  return identities.map((identity) => ({
    component: identity.name,
    image: `testenv/${identity.name}:${tagOf({ head: identity.head, diff: identity.diffHash, untracked: identity.untrackedDigest })}`,
    idInformational: `sha256:${identity.name}-image`,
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

/**
 * The io a normal phase call gets: figures injected, the pair and the clock pinned.
 *
 * THE RETENTION READERS ARE INJECTED HERE TOO, and for the same reason as the stamps: the prune asks
 * the image door and the pair's `evidence/` about real objects, and no case in this file may reach
 * Docker. The door answers "this pair owns no image" unless a case replaces it; the RECORD reader is
 * NOT injected, because it reads the scratch pair this helper already pins — so every case in this
 * file exercises the real reader against a real `evidence/` directory, and a case about records writes
 * them where the production code will look.
 */
function io(pairRoot, identities, overrides = {}) {
  return {
    env: {},
    identities: () => identities,
    pairIdentity: () => PAIR(),
    stamps: () => stampsFor(identities),
    tool: () => ({ commit: "0123456789abcdef0123456789abcdef01234567", branch: "feat/certify-working-tree" }),
    pairRoot: () => pairRoot,
    now: () => "2026-01-02T03:04:05Z",
    artifact: () => ({ path: "artifacts/testenv/20260102T030405Z/scenario-all-junit.xml", sha256: "sha256:abc123" }),
    model: () => ({ services: {} }),
    listImages: () => ({ ok: true, images: [] }),
    removeImage: () => ({ ok: true }),
    // THE CONTAINER READERS TOO, and for the same reason: the guard asks about REAL containers, and no
    // case in this file may reach a daemon. A model with no service (the default) asks nothing at all;
    // a model WITH services answers `absent` here, which is a printed line and not a refusal — and a
    // case about a running container injects its own readers (`fakeContainers`).
    containerOf: () => null,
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
  assert.match(clean.headTreeHash, /^sha256:[0-9a-f]{64}$/, "the identity carries the CONTENT of HEAD, not only the sha that names it");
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

test("S1: the two components' identities are INDEPENDENT — an untracked path in one leaves the other CLEAN", (t) => {
  // THE TWO-AGENT CASE BINDS TWO SEPARATE TREES, so the fact a reader relies on is that one tree's
  // uncommitted bytes cannot move the other's identity. A recorder that resolved both components
  // through ONE listing, or reused ONE digest, would still print two plausible identities — and would
  // certify a frontend it never looked at, which is the failure this case exists to make impossible.
  const makeRepo = (name) => {
    const directory = mkdtempSync(path.join(os.tmpdir(), `certify-independent-${name}-`));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    git("init", "-q");
    git("config", "user.email", "case@example.com");
    git("config", "user.name", "case");
    writeFileSync(path.join(directory, `${name}.txt`), `${name} bytes\n`);
    git("add", ".");
    git("commit", "-q", "-m", `the ${name} bytes`);
    return directory;
  };
  const backendDirectory = makeRepo("backend");
  const frontendDirectory = makeRepo("frontend");

  const backendBefore = treeIdentity("backend", backendDirectory);
  const frontendBefore = treeIdentity("frontend", frontendDirectory);
  for (const identity of [backendBefore, frontendBefore]) {
    assert.equal(identity.diffHash, CLEAN_DIFF_HASH, "a clean tree hashes the empty diff");
    assert.equal(identity.untrackedDigest, CLEAN_UNTRACKED_DIGEST, "and an empty untracked set has its constant digest");
  }

  // THE FRONTEND gains an untracked proof file — exactly the shape of the delivered two-agent case.
  writeFileSync(path.join(frontendDirectory, "PROOF-UNTRACKED.md"), "bytes no commit carries\n");
  const backendAfter = treeIdentity("backend", backendDirectory);
  const frontendAfter = treeIdentity("frontend", frontendDirectory);

  // THE FRONTEND MOVED, in the two fields that bind uncommitted bytes…
  assert.equal(frontendAfter.untracked, 1, "the frontend's count moved");
  assert.notEqual(frontendAfter.untrackedDigest, CLEAN_UNTRACKED_DIGEST, "and so did the digest that binds its content");
  // …AND THE BACKEND IS UNTOUCHED, at the clean constant of BOTH fields — not merely at a stable value.
  assert.deepEqual(
    { head: backendAfter.head, diffHash: backendAfter.diffHash, untracked: backendAfter.untracked, untrackedDigest: backendAfter.untrackedDigest },
    { head: backendBefore.head, diffHash: CLEAN_DIFF_HASH, untracked: 0, untrackedDigest: CLEAN_UNTRACKED_DIGEST },
    "an untracked path in the frontend must not move the backend's diffHash or untrackedDigest",
  );
  // AND THE TWO ARE NOT THE SAME REPOSITORY BY ACCIDENT: their content digests differ.
  assert.notEqual(backendAfter.headTreeHash, frontendAfter.headTreeHash, "two components are two trees, not one read twice");
});

test("S1: untrackedDigest moves when the CONTENT of an already-untracked file changes — the case a count cannot see", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-digest-content-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "file.txt"), "committed bytes\n");
  git("add", "file.txt");
  git("commit", "-q", "-m", "the bytes");

  // ONE untracked path — the state the two-agent case lives in, because their work is not committed.
  writeFileSync(path.join(directory, "untracked.txt"), "first bytes\n");
  const before = treeIdentity("backend", directory);
  assert.equal(before.untracked, 1);
  assert.notEqual(before.untrackedDigest, CLEAN_UNTRACKED_DIGEST, "a non-empty set is never the clean constant");

  // EDIT the file that is ALREADY untracked: the path is the same and the count is the same, so the
  // fields a count-based identity trusts are all identical — and this is exactly the edit that used to
  // slip past a record. The digest is the field that CAN see it.
  writeFileSync(path.join(directory, "untracked.txt"), "completely different bytes\n");
  const after = treeIdentity("backend", directory);
  assert.equal(after.head, before.head, "the tracked HEAD did not move");
  assert.equal(after.diffHash, before.diffHash, "no tracked diff moved");
  assert.equal(after.untracked, before.untracked, "the count is the same: it cannot see the edit");
  assert.notEqual(after.untrackedDigest, before.untrackedDigest, "the digest must move when the untracked bytes do");

  // Restoring the bytes restores the digest: it is a function of the content, not a counter.
  writeFileSync(path.join(directory, "untracked.txt"), "first bytes\n");
  assert.equal(treeIdentity("backend", directory).untrackedDigest, before.untrackedDigest);
});

test("S1: a clean tree's untrackedDigest is the DEFINED constant, and a .gitignore'd path never enters it", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-digest-clean-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, ".gitignore"), "artifacts/\nnode_modules/\nworkdir/\n");
  writeFileSync(path.join(directory, "file.txt"), "committed bytes\n");
  git("add", ".gitignore", "file.txt");
  git("commit", "-q", "-m", "the bytes");

  const clean = treeIdentity("backend", directory);
  assert.equal(clean.untracked, 0);
  assert.equal(clean.untrackedDigest, CLEAN_UNTRACKED_DIGEST, "a clean tree's identity is STABLE and comparable");

  // An IGNORED path is untracked by git and still not bytes this identity binds: the listing asks git
  // for the ones a commit would pick up, so build output cannot enter the identity of the code.
  mkdirSync(path.join(directory, "artifacts", "run"), { recursive: true });
  writeFileSync(path.join(directory, "artifacts", "run", "scenario-all-junit.xml"), "<testsuite/>\n");
  const withIgnored = treeIdentity("backend", directory);
  assert.equal(withIgnored.untracked, 0, "an ignored path is not an untracked path");
  assert.equal(withIgnored.untrackedDigest, CLEAN_UNTRACKED_DIGEST, "so it cannot move the digest either");

  // And an UNIGNORED path does move it, so the case above is not passing because nothing is listed.
  writeFileSync(path.join(directory, "notes.txt"), "a file a commit would pick up\n");
  assert.notEqual(treeIdentity("backend", directory).untrackedDigest, CLEAN_UNTRACKED_DIGEST);
});

test("S1: an untracked path with a LINE BREAK is refused BY NAME — component and path — and not mis-hashed", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-digest-break-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "file.txt"), "committed bytes\n");
  git("add", "file.txt");
  git("commit", "-q", "-m", "the bytes");

  const awkward = "bad\nname.txt";
  writeFileSync(path.join(directory, awkward), "bytes a commit would pick up\n");

  // GIT ITSELF CAN CARRY THIS PATH — `-z` is NUL-separated — so the refusal is the IDENTITY's, and it
  // exists because the identity publishes newline-delimited facts beside these two fields
  // (`changedPaths` from `git status --porcelain`, and the record's page). An identity whose halves
  // describe different sets is the defect this module exists to remove, so it refuses instead.
  const represented = execFileSync("git", ["-C", directory, "ls-files", "--others", "--exclude-standard", "-z"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    .split("\u0000")
    .filter((one) => one !== "");
  assert.deepEqual(represented, [awkward], "git's -z listing CAN carry the path: the refusal is the identity's, not git's");

  let refused;
  try {
    treeIdentity("backend", directory);
  } catch (error) {
    refused = error;
  }
  assert.ok(refused !== undefined, "the identity must REFUSE a path it cannot describe, not answer with a hash");
  assert.match(refused.message, /^backend: /, "the sentence names the COMPONENT");
  assert.ok(refused.message.includes('"bad\\nname.txt"'), `the sentence names the PATH, JSON-quoted so the break is visible: ${refused.message}`);
  assert.match(refused.message, /contains a line break/);
  assert.match(refused.message, /refuses it rather than mis-hash it/);

  // The path really was the reason: remove it and the same tree identifies again.
  rmSync(path.join(directory, awkward));
  const clean = treeIdentity("backend", directory);
  assert.equal(clean.untracked, 0);
  assert.equal(clean.untrackedDigest, CLEAN_UNTRACKED_DIGEST);
});

test("S1: the untracked COUNT and the untrackedDigest describe ONE set — git's own -z listing minus excludePaths", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-digest-one-set-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "file.txt"), "committed bytes\n");
  git("add", "file.txt");
  git("commit", "-q", "-m", "the bytes");

  const excluded = "excluded";
  mkdirSync(path.join(directory, excluded), { recursive: true });
  writeFileSync(path.join(directory, excluded, "inside.txt"), "the tool's own output\n");
  writeFileSync(path.join(directory, "a.txt"), "first untracked file\n");
  writeFileSync(path.join(directory, "b.txt"), "second untracked file\n");

  const identity = treeIdentity("pair", directory, { excludePaths: [excluded] });

  // THE SET, read here WITHOUT the module: git's own `-z` listing with the same exclusion.
  const listing = execFileSync(
    "git",
    ["-C", directory, "ls-files", "--others", "--exclude-standard", "-z", "--", ".", `:(exclude)${excluded}`],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  )
    .split("\u0000")
    .filter((one) => one !== "")
    .sort();
  assert.deepEqual(listing, ["a.txt", "b.txt"], "the excluded directory is not in the listing at all");
  assert.equal(identity.untracked, listing.length, "the COUNT is that listing's length");
  assert.notEqual(identity.untrackedDigest, CLEAN_UNTRACKED_DIGEST, "two untracked files are not the clean constant");

  // And the DIGEST is that same set, recomputed independently: (path, git blob sha) pairs, JSON-serialised.
  const blobs = execFileSync("git", ["-C", directory, "hash-object", "--", ...listing], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    .split("\n")
    .filter((one) => one !== "");
  const recomputed = `sha256:${createHash("sha256").update(JSON.stringify(listing.map((pathname, index) => [pathname, blobs[index]]))).digest("hex")}`;
  assert.equal(identity.untrackedDigest, recomputed, "one set decides both fields");

  // A file inside the EXCLUDED directory moves neither; a file outside it moves both.
  writeFileSync(path.join(directory, excluded, "more.txt"), "more of the tool's own output\n");
  const afterExcluded = treeIdentity("pair", directory, { excludePaths: [excluded] });
  assert.equal(afterExcluded.untracked, 2);
  assert.equal(afterExcluded.untrackedDigest, identity.untrackedDigest);

  writeFileSync(path.join(directory, "c.txt"), "a third untracked file\n");
  const afterIncluded = treeIdentity("pair", directory, { excludePaths: [excluded] });
  assert.equal(afterIncluded.untracked, 3);
  assert.notEqual(afterIncluded.untrackedDigest, identity.untrackedDigest);
});

test("S15: the pair's identity EXCLUDES its own evidence/ output, so record #2 cannot invalidate record #1", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-digest-pair-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  mkdirSync(path.join(directory, "scenarios"));
  writeFileSync(path.join(directory, "scenarios", "the-case.test.mjs"), "export const theCase = 1;\n");
  git("add", ".");
  git("commit", "-q", "-m", "the case lives in the pair");

  const excluded = { excludePaths: ["evidence"] };
  const before = treeIdentity(PAIR_NAME, directory, excluded);

  // The tool writes ITS OWN evidence into the pair. With the exclusion that is invisible to the
  // pair's identity; without it, the very act of recording moves the subject of the record.
  mkdirSync(path.join(directory, "evidence", "two-agents"), { recursive: true });
  writeFileSync(path.join(directory, "evidence", "two-agents", "certificate.json"), '{"schema":"testenv/certificate/v2"}\n');
  const after = treeIdentity(PAIR_NAME, directory, excluded);
  assert.equal(after.untracked, before.untracked, "the untracked count is unmoved by the tool's own output");
  assert.equal(after.untrackedDigest, before.untrackedDigest, "and so is the digest, which is the field that binds content");
  assert.equal(after.diffHash, before.diffHash);
  assert.equal(after.dirty, false);

  // The fixture is REAL: the same tree without the exclusion sees exactly those bytes.
  const without = treeIdentity(PAIR_NAME, directory);
  assert.equal(without.untracked, 1, "the evidence file IS untracked in the pair — the exclusion is what leaves it out");
  assert.notEqual(without.untrackedDigest, CLEAN_UNTRACKED_DIGEST);

  // A SECOND record moves neither field either: every feature would poison the next otherwise.
  writeFileSync(path.join(directory, "evidence", "two-agents", "certificate.txt"), "certificate\n");
  assert.equal(treeIdentity(PAIR_NAME, directory, excluded).untrackedDigest, after.untrackedDigest);

  // And if `evidence/` were ever TRACKED, it is left out of the diff and the changed paths too.
  git("add", "evidence");
  const stagedExcluded = treeIdentity(PAIR_NAME, directory, excluded);
  assert.equal(stagedExcluded.dirty, false, "a tracked evidence/ is not a change to the pair's code");
  assert.equal(stagedExcluded.changed, 0);
  assert.equal(stagedExcluded.diffHash, CLEAN_DIFF_HASH, "and it contributes nothing to the tracked diff");
  const stagedWithout = treeIdentity(PAIR_NAME, directory);
  assert.equal(stagedWithout.dirty, true, "the fixture is real: without the exclusion this is a change");
  assert.notEqual(stagedWithout.diffHash, CLEAN_DIFF_HASH);
});

test("S3(d): a NON-EMPTY untrackedDigest alone makes the tree uncommitted, so an edit to an untracked file cannot be certified as a commit", (t) => {
  const pair = scratchPair(t);
  // A count of ZERO with a digest that is not the clean constant is the state a hand-built count would
  // describe as committed: the decision must read the digest and refuse.
  const identities = [component("backend", BACKEND_HEAD, { untracked: 0, untrackedDigest: "sha256:abc" }), component("frontend", FRONTEND_HEAD)];
  const refused = call(["plan"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /refusing to name an uncommitted tree/);
  assert.match(refused.err, /--working-tree/);
  assert.equal(evidenceExists(pair, "two-agents"), false);

  // The same identities WITH the claim are describable, which is what makes the refusal a verdict
  // about the subject and not a wall.
  const claimed = call(["plan"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents", CERTIFY_WORKING_TREE: "1" } }));
  assert.equal(claimed.code, 0, claimed.err);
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
  assert.equal(record.schema, SCHEMA);
  assert.equal(SCHEMA, "testenv/certificate/v3", "the pair's identity changed MEANING — from a commit to its content — so the format id moved with it");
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

test("S15: headTreeHash is the CONTENT of HEAD — it ignores the pair's own evidence/, and it moves with every other path", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-head-tree-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  mkdirSync(path.join(directory, "scenarios"), { recursive: true });
  writeFileSync(path.join(directory, "scenarios", "the-case.test.mjs"), "export const theCase = 1;\n");
  writeFileSync(path.join(directory, "notes.md"), "some other committed bytes\n");
  git("add", ".");
  git("commit", "-q", "-m", "the case lives in the pair");

  const excluded = { excludePaths: ["evidence"] };
  const base = headTreeHash(directory, excluded);
  assert.match(base, /^sha256:[0-9a-f]{64}$/, "the digest is written in the shape every other digest here uses");
  assert.equal(headTreeHash(directory, excluded), base, "the same content answers one digest, so the identity is stable and comparable");

  // THE POINT OF THE FIELD: this tool commits its record INTO the pair, so HEAD moves while the case
  // does not. Everything the record is compared on must stay put through that act.
  const headBefore = git("rev-parse", "HEAD");
  mkdirSync(path.join(directory, "evidence", "two-agents"), { recursive: true });
  writeFileSync(path.join(directory, "evidence", "two-agents", "certificate.json"), '{"schema":"testenv/certificate/v3"}\n');
  git("add", "evidence");
  git("commit", "-q", "-m", "evidence: two-agents");
  assert.notEqual(git("rev-parse", "HEAD"), headBefore, "committing the record DOES move HEAD — that is the defect this field exists for");
  assert.equal(headTreeHash(directory, excluded), base, "and the pair's CONTENT did not move, so its identity did not either");
  // The fixture is REAL: without the exclusion, the very same tree answers a different digest, because
  // those bytes are in HEAD now. The exclusion is what makes a published record unobservable here.
  assert.notEqual(headTreeHash(directory), base, "evidence/ IS part of HEAD after that commit — the exclusion is what leaves it out");

  // ONE BYTE COMMITTED INTO A TRACKED CASE PATH moves it. This is the case `head` used to cover, and it
  // is the one a committed rewrite leaves invisible to `diffHash` and to the untracked pair.
  writeFileSync(path.join(directory, "scenarios", "the-case.test.mjs"), "export const theCase = 2;\n");
  git("add", "scenarios");
  git("commit", "-q", "-m", "the case changed by one byte");
  const afterCaseByte = headTreeHash(directory, excluded);
  assert.notEqual(afterCaseByte, base, "a committed byte in the case file must move the pair's content digest");

  // AND IT IS SENSITIVE TO EVERY OTHER PATH: a NEW tracked file, and a DELETION.
  writeFileSync(path.join(directory, "extra.md"), "a new committed file\n");
  git("add", "extra.md");
  git("commit", "-q", "-m", "a new tracked file");
  const afterNewFile = headTreeHash(directory, excluded);
  assert.notEqual(afterNewFile, afterCaseByte, "a new tracked file outside evidence/ changes HEAD's content");

  git("rm", "-q", "notes.md");
  git("commit", "-q", "-m", "a deletion");
  const afterDeletion = headTreeHash(directory, excluded);
  assert.notEqual(afterDeletion, afterNewFile, "a DELETION changes HEAD's content too, and a digest that only added would miss it");

  // ONE OWNER OF "WHAT GIT SAYS": the identity carries the field, so a record cannot compute its own.
  assert.equal(treeIdentity("pair", directory, excluded).headTreeHash, afterDeletion);
});

test("S15: headTreeHash REFUSES a tree it cannot read HEAD for, naming the directory — never a hash of nothing", (t) => {
  // A DIGEST OF NOTHING IS THE WORST ANSWER HERE: it would compare EQUAL to another tree that could not
  // be read, so two unknown trees would certify each other. Each state is its own sentence, and each
  // sentence names the directory a human has to fix.
  const notACheckout = mkdtempSync(path.join(os.tmpdir(), "certify-head-tree-none-"));
  t.after(() => rmSync(notACheckout, { recursive: true, force: true }));
  assert.throws(
    () => headTreeHash(notACheckout),
    (error) => error.message.includes(notACheckout) && /is not a git checkout/.test(error.message),
    "a directory that is not a checkout is refused BY NAME",
  );

  const noCommits = mkdtempSync(path.join(os.tmpdir(), "certify-head-tree-empty-"));
  t.after(() => rmSync(noCommits, { recursive: true, force: true }));
  execFileSync("git", ["-C", noCommits, "init", "-q"], { stdio: ["ignore", "pipe", "pipe"] });
  assert.throws(
    () => headTreeHash(noCommits),
    (error) => error.message.includes(noCommits) && /HEAD of/.test(error.message) && /cannot be read/.test(error.message),
    "a checkout whose HEAD cannot be read is refused, not hashed as an empty tree",
  );

  const absent = path.join(os.tmpdir(), "certify-head-tree-absent-does-not-exist");
  assert.equal(existsSync(absent), false, "the fixture path must not exist, or the proof is void");
  assert.throws(
    () => headTreeHash(absent),
    (error) => error.message.includes(absent) && /does not exist/.test(error.message),
    "a directory that is absent is refused BY NAME",
  );
});

// ---------------------------------------------------------------------------------------
// S15 — THE PAIR IS A THIRD TREE, and its own record output is excluded from its identity
// ---------------------------------------------------------------------------------------

test("S15: the record carries the PAIR as a third identity, resolved like a component", (t) => {
  const pair = scratchPair(t);
  const recorded = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 0, recorded.err);
  const record = recordAt(pair, "two-agents");

  // The pair is OUTSIDE `components` on purpose: `components` is the two trees whose drift check is
  // LOCAL-ONLY-only, and the pair is compared in both modes, so one array could not state either rule.
  assert.equal(record.components.length, 2, "the two component identities stay two");
  assert.equal(record.pair.name, PAIR_NAME);
  for (const field of ["head", "branch", "dirty", "changed", "diffHash", "untracked", "untrackedDigest", "headTreeHash"]) {
    assert.ok(field in record.pair, `the pair is recorded exactly like a component, plus its content digest: ${field} is missing`);
  }
  // headTreeHash IS what the pair is compared on; `head` is printed for a human and compared by nothing.
  assert.equal(record.pair.head, PAIR_HEAD, "the pair's head is still in the record, because a human reads it");
  assert.match(String(record.pair.headInformational ?? ""), /informational/i);
  assert.deepEqual(record.pair.comparedFields, ["headTreeHash", "diffHash", "untracked", "untrackedDigest"]);
  assert.equal(record.pair.untrackedDigest, CLEAN_UNTRACKED_DIGEST);

  // The page states the three trees AND why the pair's identity ignores a directory a reader sees.
  const page = readFileSync(path.join(pair, "evidence", "two-agents", "certificate.txt"), "utf8");
  assert.match(page, /THREE trees/);
  assert.match(page, /pair/);
  assert.match(page, /EXCLUDED from this identity: evidence\//);
  assert.match(page, /writing record #2 would invalidate record #1/);
  assert.match(page, /headTreeHash/, "the page prints the field the record is COMPARED on");
  assert.match(page, /INFORMATIONAL/, "and says the head beside it is not compared, and why");
  assert.match(page, /survive its own publication/, "the invariant, in the record's own prose");
});

test("S15: headTreeHash carries each entry's MODE — a COMMITTED chmod moves it, an UNTRACKED one moves nothing", (t) => {
  // THIS IS WHAT MAKES THE `untracked-contents` LIMIT SENTENCE TRUE RATHER THAN PLAUSIBLE. The record
  // discloses that a file's MODE is not bound; that is a claim about an UNTRACKED path and it would be a
  // lie about a COMMITTED one, because git's `ls-tree` line begins with the mode and this digest hashes it.
  const directory = mkdtempSync(path.join(os.tmpdir(), "certify-head-tree-mode-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "script.sh"), "#!/bin/sh\necho hi\n");
  writeFileSync(path.join(directory, "notes.md"), "committed bytes\n");
  git("add", ".");
  git("commit", "-q", "-m", "the bytes, executable bit unset");
  // The fixture is only a fixture if git is WATCHING the exec bit: with core.fileMode false, a chmod is not
  // a change and this case would pass by measuring nothing.
  assert.equal(git("config", "core.fileMode"), "true", "this case needs git to track the mode bit");

  const excluded = { excludePaths: ["evidence"] };
  writeFileSync(path.join(directory, "untracked.sh"), "#!/bin/sh\necho untracked\n");
  const withUntracked = treeIdentity("pair", directory, excluded);

  // AN UNTRACKED PATH'S MODE IS NOT BOUND: the blob digest is content only, and HEAD does not carry the file
  // at all, so neither field moves. That is exactly what the record's limit sentence discloses.
  chmodSync(path.join(directory, "untracked.sh"), 0o755);
  const afterUntrackedChmod = treeIdentity("pair", directory, excluded);
  assert.equal(afterUntrackedChmod.untrackedDigest, withUntracked.untrackedDigest, "a mode is not content");
  assert.equal(afterUntrackedChmod.headTreeHash, withUntracked.headTreeHash, "and an untracked path is not in HEAD at all");

  // A COMMITTED PATH'S MODE IS BOUND: the chmod becomes a commit, and the content digest is the only field
  // here that can see it — `diffHash` is the CLEAN constant afterwards, because committing leaves no delta.
  chmodSync(path.join(directory, "script.sh"), 0o755);
  assert.notEqual(git("status", "--porcelain"), "", "git must have seen the mode change, or the case proves nothing");
  git("add", "script.sh");
  git("commit", "-q", "-m", "the same bytes, executable");
  const afterCommittedChmod = treeIdentity("pair", directory, excluded);
  assert.equal(afterCommittedChmod.diffHash, CLEAN_DIFF_HASH, "a committed chmod leaves a CLEAN tree: nothing in the diff");
  assert.equal(afterCommittedChmod.dirty, false);
  assert.notEqual(afterCommittedChmod.headTreeHash, withUntracked.headTreeHash, "so the MODE has to be carried by HEAD's content, and it is");

  // And the limit the record states is the one measured above: untracked modes unbound, and it says so.
  const entry = NOT_COVERED.find((item) => item.id === "untracked-contents");
  assert.match(entry.text, /UNTRACKED/, "the limit names the kind of path it is about");
  assert.match(entry.text, /MODE/);
  assert.match(entry.text, /headTreeHash/, "and states what DOES carry a committed path's mode");
});

test("S8: the certify page's field list is COMPLETE — it names every field the record's pair block prints", (t) => {
  // AN INCOMPLETE ENUMERATION IS THE DEFECT THIS PINS: a page listing the identity's fields and leaving one
  // out is a page a reader checks the record against and finds a field the program never mentioned. The list
  // is asserted structurally, against what `certify` actually WRITES, instead of against a second copy of it.
  const pair = scratchPair(t);
  const recorded = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 0, recorded.err);

  const page = readFileSync(path.join(pair, "evidence", "two-agents", "certificate.txt"), "utf8").split("\n");
  const start = page.findIndex((line) => line.startsWith("pair (the THIRD tree"));
  assert.ok(start !== -1, "the record's pair block must be there to be read");
  const summary = page[start + 1];
  const printed = new Set([
    ...[...summary.matchAll(/([A-Za-z]+)=/g)].map((match) => match[1]),
    ...page
      .slice(start + 2, start + 9)
      .map((line) => line.match(/^ {4}([A-Za-z]+):/)?.[1])
      .filter((name) => name !== undefined),
  ]);
  assert.ok(printed.size >= 8, `the pair block prints the identity: ${[...printed].join(",")}`);

  const help = commandHelp(parse(["certify", "--help"]).command);
  const sentence = help.split("\n").find((line) => line.includes("each recorded as"));
  assert.ok(sentence !== undefined, "the page states the identity's fields in one sentence");
  for (const field of printed) {
    assert.ok(sentence.includes(`\`${field}\``), `the page's field list is missing ${field}: ${sentence}`);
  }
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

test("S2: an image that carries ANOTHER identity's tag is refused (1) — the labels agree, the tag does not", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const stamps = stampsFor(identities);
  // THE IDENTITY'S OWN TAG, derived from the three fields the record carries.
  const resolved = tagOf({ head: identities[1].head, diff: identities[1].diffHash, untracked: identities[1].untrackedDigest });
  // THE IMAGE IS LABELLED WITH THE RIGHT BYTES (head and diff are the frontend's) AND NAMED BY A TAG
  // THAT IS NOT THIS IDENTITY'S. This is the hole the tag closes: the labels alone said the image was
  // ours, while its Name says it is a different tree's image — so a record citing the tag would cite
  // an image nobody built from these bytes.
  const foreign = tagOf({ head: "b".repeat(40), diff: identities[1].diffHash, untracked: identities[1].untrackedDigest });
  assert.notEqual(foreign, resolved, "the two tags must differ, or the case proves nothing");
  stamps[1] = { ...stamps[1], image: `testenv/frontend:${foreign}` };

  const refused = call(["stamps"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" }, stamps: () => stamps }));
  assert.equal(refused.code, 1, refused.err);
  assert.match(refused.err, /cannot prove this image came from these bytes/);
  assert.match(refused.err, /frontend/);
  // BOTH TAGS, and the identity's own three fields, because a mismatch without two values is an
  // assertion a reader cannot check.
  assert.ok(refused.err.includes(`'${foreign}'`), `the sentence must name the tag the IMAGE carries:\n${refused.err}`);
  assert.ok(refused.err.includes(`'${resolved}'`), `the sentence must name the tag the IDENTITY derives:\n${refused.err}`);
  assert.ok(refused.err.includes(FRONTEND_HEAD), `the sentence must name the identity's head:\n${refused.err}`);
  assert.ok(refused.err.includes(CLEAN_DIFF_HASH), `the sentence must name the identity's diffHash:\n${refused.err}`);
  assert.ok(refused.err.includes(CLEAN_UNTRACKED_DIGEST), `the sentence must name the identity's untrackedDigest:\n${refused.err}`);
  assert.match(refused.err, /not the bytes this phase resolved/);
  assert.equal(evidenceExists(pair, "two-agents"), false, "a refusal writes nothing");
});

test("S2: an image whose LABELS disagree AND whose tag is FOREIGN is refused by the LABEL sentence alone — the order is the rule", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const stamps = stampsFor(identities);
  const ownTag = tagOf({ head: identities[1].head, diff: identities[1].diffHash, untracked: identities[1].untrackedDigest });
  // BOTH FAULTS AT ONCE: the frontend's image carries a head and a diff that are NOT this phase's,
  // AND a name that belongs to some other tree. `compareStamps` claims an ORDER — no label, then two
  // distinct stamps, then a label mismatch, then a tag mismatch, each one `continue`ing — so the
  // general tag finding can never preempt the more specific label one. Until this case existed only
  // the tag-only failure was proven, which cannot show the order: it is the SECOND half, the case the
  // rule must EXCLUDE, that proves it.
  const foreign = tagOf({ head: "b".repeat(40), diff: "sha256:ffffffffffffffff", untracked: CLEAN_UNTRACKED_DIGEST });
  assert.notEqual(foreign, ownTag, "the two tags must differ, or the case proves nothing");
  stamps[1] = { ...stamps[1], head: "a".repeat(40), diff: "sha256:ffffffffffffffff", image: `testenv/frontend:${foreign}` };

  const refused = call(["stamps"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" }, stamps: () => stamps }));
  assert.equal(refused.code, 1, refused.err);
  // EXACTLY ONE problem: two findings for one image would make the specific sentence compete with the
  // general one for the reader's attention, which is the whole reason the order is declared.
  const problems = refused.err.trim().split("\n").filter((line) => line !== "");
  assert.equal(problems.length, 1, refused.err);
  // THE LABEL VOCABULARY, and both of ITS values: the image is STAMPED with a head and a diff, and
  // the sentence names the ones the image carries beside the ones the tree resolved.
  assert.match(problems[0], /is stamped head/);
  assert.ok(problems[0].includes("a".repeat(40)), problems[0]);
  assert.ok(problems[0].includes("sha256:ffffffffffffffff"), problems[0]);
  assert.ok(problems[0].includes(FRONTEND_HEAD), problems[0]);
  assert.ok(problems[0].includes(CLEAN_DIFF_HASH), problems[0]);
  // AND NOT THE TAG VOCABULARY from either side: not the phrase the tag sentence uses, not the tag the
  // IMAGE carries, not the tag the IDENTITY derives, and not the tag sentence's closing clause.
  assert.equal(problems[0].includes("carries the tag"), false, `the tag finding preempted the label finding:\n${problems[0]}`);
  assert.equal(problems[0].includes(`'${foreign}'`), false, `the sentence names the tag the image carries:\n${problems[0]}`);
  assert.equal(problems[0].includes(ownTag), false, `the sentence names the tag the identity derives:\n${problems[0]}`);
  assert.equal(problems[0].includes("not the bytes this phase resolved"), false, problems[0]);
  assert.equal(evidenceExists(pair, "two-agents"), false, "a refusal writes nothing");
});

test("S2 PRESERVE: an image whose tag AND labels both agree is ACCEPTED — the other half of that refusal", (t) => {
  const pair = scratchPair(t);
  const identities = CLEAN();
  const stamps = stampsFor(identities);
  // The rule is not "refuse every tag": the identity's own tag, on an image carrying the same labels,
  // is the state the render produces and it must pass.
  const tag = tagOf({ head: identities[0].head, diff: identities[0].diffHash, untracked: identities[0].untrackedDigest });
  assert.ok(stamps[0].image.endsWith(`:${tag}`), stamps[0].image);
  const accepted = call(["stamps"], io(pair, identities, { env: { CERTIFY_FEATURE: "two-agents" }, stamps: () => stamps }));
  assert.equal(accepted.code, 0, accepted.err);
  assert.match(accepted.out, /every declared component's image carries the stamp of the bytes this phase resolved/);
  assert.equal(accepted.err, "", "an accepted phase says nothing on stderr");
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

test("S14: the displacement refusal writes each sha256 EXACTLY once", (t) => {
  // THE DEFECT THIS PINS: `sha256()` already answers a `sha256:<hex>` string, and the sentence spelled
  // `sha256 ${value}`, so it read `already exists with sha256 sha256:c45fb7a8…` — the claimed value
  // was right and the label was printed twice, in the one sentence whose whole job is to let a reader
  // tell two hashes apart. A token-only count cannot see it (the hex is intact), so the label itself
  // is counted here.
  const pair = scratchPair(t);
  const directory = path.join(pair, "evidence", "two-agents");
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "certificate.json"), '{"schema":"testenv/certificate/v3","feature":"two-agents","verdict":"NOT CERTIFIED"}\n');

  const refused = call(["plan"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(refused.code, 1, refused.err);

  // TWO values, each a `sha256:<64 hex>` token, each appearing exactly ONCE.
  const tokens = [...refused.err.matchAll(/sha256:[0-9a-f]{64}/g)].map((match) => match[0]);
  assert.equal(tokens.length, 2, `the refusal names both values: ${refused.err}`);
  assert.notEqual(tokens[0], tokens[1], "and they are different values, or the sentence names one hash twice");
  for (const token of tokens) {
    assert.equal(refused.err.split(token).length - 1, 1, `${token} is written exactly once: ${refused.err}`);
  }
  // NO ORPHAN LABEL: the word `sha256` appears once per value — two in the sentence, not four.
  assert.equal((refused.err.match(/sha256/gi) ?? []).length, 2, `the label is written once per value: ${refused.err}`);
  assert.doesNotMatch(refused.err, /sha256\s+sha256:/i, `the prefix is not doubled: ${refused.err}`);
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
  for (const fact of [BACKEND_HEAD, FRONTEND_HEAD, PAIR_HEAD, CLEAN_DIFF_HASH, "scenario-all-junit.xml", "sha256:abc123"]) {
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
        "testenv: 'nonsense' is not a flag.\n  the flags are: --run-id, --scenario, --feature, --working-tree, --replace, --certificate, --sha256, --local-only, --json",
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

test("PRESERVE: a flag belongs to the verb that DECLARES it — and declaring it is only half the plumbing", () => {
  // THE SHARED PARSER, proven by hand by the independent verifier and pinned here because no other
  // committed test held it: `--json` is doctor's flag, and every verb that does not declare it REFUSES
  // it by name. The sentence names the verb AND the flag, so a reader is told both halves of the
  // mistake — an unknown-flag refusal that never said which verb would send them to the wrong page.
  assert.throws(() => parse(["up", "--json"]), /'up' does not take '--json'/);
  assert.throws(() => parse(["up", "--json"]), /up takes: --run-id/, "the refusal lists what that verb does take");

  // AND THE TABLE ALONE IS NOT THE PLUMBING: a FLAGS entry with no `parse()` line is silently dropped,
  // so what proves the line is there is the VALUE the child reads — not the entry, and not the page.
  assert.equal(parse(["doctor", "--json"]).env.DOCTOR_JSON, "1");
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
    pair: PAIR(),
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

// ---------------------------------------------------------------------------------------
// S2 — D5b: RETENTION IS GOVERNED BY THE RECORDS
//
// The prune is the FIRST destructive act `certify` performs, so every case here asserts the three
// things that make a deletion a record instead of a side effect: WHICH image went (by tag and id, on
// the run's own output), WHICH image stayed, and that a prune which cannot read every record removes
// NOTHING AT ALL — not the images it could have proven safe.
//
// No case touches Docker and no case touches the real pair: the door arrives through `io` as a fake
// that answers the door's OWN interface (`listImages` / `removeImage`), and the records are real files
// under a scratch pair's `evidence/`, read by the real reader.
// ---------------------------------------------------------------------------------------

// THE RUN'S OWN TAGS ARE DERIVED FROM THE IDENTITY ITS LABELS CARRY, not spelled: a tag is the whole
// identity (`<head12>-<diff16>-<untracked12>`), and the certificate phase now compares the tag as well
// as the labels, so a fixture whose name and labels disagreed would be asserting an image this run
// never builds.
const OWN_TAG_BACKEND = tagOf({ head: BACKEND_HEAD, diff: CLEAN_DIFF_HASH, untracked: CLEAN_UNTRACKED_DIGEST });
const OWN_TAG_FRONTEND = tagOf({ head: FRONTEND_HEAD, diff: CLEAN_DIFF_HASH, untracked: CLEAN_UNTRACKED_DIGEST });
/** An OLD identity of this pair's own repository: an image no record names, which the prune may remove. */
const OWN_STALE_TAG = "0123456789ab-deadbeefdeadbeef-cafebabecafe";

/**
 * A RENDERED compose model in the shape the prune reads: every service that declares a `build` is this
 * pair's, `llmwiki` and `migrate-llmwiki` are ONE repository under two services, and `db-llmwiki` is a
 * PULLED image that declares no build — so it is never a candidate, whatever no record says.
 */
const MODEL = () => ({
  services: {
    "db-llmwiki": { image: "pgvector/pgvector:pg16" },
    llmwiki: { build: ".", image: `testenv/llmwiki:${OWN_TAG_BACKEND}` },
    "migrate-llmwiki": { build: ".", image: `testenv/llmwiki:${OWN_TAG_BACKEND}` },
    server: { build: "../AgentDocumentor", image: `testenv/agentdoc-server:${OWN_TAG_FRONTEND}` },
    web: { build: "../AgentDocumentor", image: `testenv/agentdoc-web:${OWN_TAG_FRONTEND}` },
  },
});

/** The repositories that model says this pair BUILDS: two services of one component are one repository. */
const OWN_REPOSITORIES = ["testenv/agentdoc-server", "testenv/agentdoc-web", "testenv/llmwiki"];

const imageId = (letter) => `sha256:${letter.repeat(64)}`;

/** One image as the door's `list` answers it: its repository, its ref, its id, its labels. */
function doorImage(repository, tag, id, labels = {}) {
  return { repository, image: `${repository}:${tag}`, id, labels };
}

/** The images THIS run just verified: stamped like real ones, and inside the pair's own repositories. */
const RUN_IMAGES = () => [
  doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("d"), {
    "testenv.stamp.component": "backend",
    "testenv.stamp.head": BACKEND_HEAD,
    "testenv.stamp.diff": CLEAN_DIFF_HASH,
  }),
  doorImage("testenv/agentdoc-web", OWN_TAG_FRONTEND, imageId("e"), {
    "testenv.stamp.component": "frontend",
    "testenv.stamp.head": FRONTEND_HEAD,
    "testenv.stamp.diff": CLEAN_DIFF_HASH,
  }),
];

/** The stamps of those images, as the phase resolves them from the labels. */
const RUN_STAMPS = () =>
  RUN_IMAGES().map((one) => ({
    component: one.labels["testenv.stamp.component"],
    image: one.image,
    idInformational: one.id,
    head: one.labels["testenv.stamp.head"],
    diff: one.labels["testenv.stamp.diff"],
  }));

/**
 * A fake daemon behind the door's REAL interface: it answers only for the repositories it is asked
 * about — exactly as `docker image ls --filter reference=<repository>:*` does — and it RECORDS what it
 * was asked and what it removed, so "never a candidate" is a fact about the question and not about the
 * answer.
 */
function fakeDoor(images) {
  const asked = [];
  const removed = [];
  return {
    asked,
    removed,
    listImages: (repositories) => {
      asked.push([...repositories]);
      return { ok: true, images: images.filter((one) => repositories.includes(one.repository)) };
    },
    removeImage: (id) => {
      removed.push(id);
      return { ok: true };
    },
  };
}

/** A record where the pair keeps it. A string is written verbatim, so an unreadable one can be a fixture. */
function writeRecord(pair, feature, record) {
  const directory = path.join(pair, "evidence", feature);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "certificate.json"), typeof record === "string" ? record : JSON.stringify(record, null, 2));
}

/** A record that names exactly these images, in the shape the pair's own records carry. */
const recordNaming = (images) => ({ schema: SCHEMA, feature: "an-older-feature", images });

/** One `record` run whose prune answers through the fake door. */
function pruneRun(t, { images, records = {}, doorOverrides = {}, ioOverrides = {}, scenarioExit = "0" }) {
  const pair = scratchPair(t);
  for (const [feature, record] of Object.entries(records)) writeRecord(pair, feature, record);
  if (Object.keys(records).length === 0) mkdirSync(path.join(pair, "evidence"), { recursive: true });
  const door = fakeDoor(images);
  const run = call(
    ["record", "--scenario-exit", scenarioExit],
    io(pair, CLEAN(), {
      env: { CERTIFY_FEATURE: "two-agents" },
      model: MODEL,
      listImages: door.listImages,
      removeImage: door.removeImage,
      ...doorOverrides,
      ...ioOverrides,
    }),
  );
  return { pair, door, run };
}

test("S2/D5b(a): an image this pair built that NO record names is REMOVED, and the removal is PRINTED with its tag and its id", (t) => {
  const stale = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("a"));
  const { pair, door, run } = pruneRun(t, { images: [stale], records: { "an-older-feature": recordNaming([]) } });

  assert.equal(run.code, 0, run.err);
  // THE ONE DELETION, by id: the door is the only thing that removes, and it was asked for this one.
  assert.deepEqual(door.removed, [stale.id], "the unnamed image is the one removed");
  // AND IT IS LOUD: the tag and the id, because an image id alone is unreadable to a human and a tag
  // alone does not say which build of it.
  assert.ok(run.out.includes(`certify: removed ${stale.image} id=${stale.id}`), `the removal names the tag and the id: ${run.out}`);
  assert.match(run.out, /certify: pruned 1 of 1 image\(s\) that no record names/, "and the closing line states the count");
  // The record of THIS run is still written: the prune is not a refusal about the certification.
  assert.equal(recordAt(pair, "two-agents").verdict, "CERTIFIED");
});

test("S2/D5b(b): an image a record names SURVIVES on the same run, and the TAG is the name that protects it — a different id under it does not endanger it", (t) => {
  const named = doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("b"));
  const unnamed = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("c"));

  // ONE NAMED, ONE UNNAMED, IN THE SAME LIST: the named one protects itself and nothing protects the
  // other. Half of this pair of facts would prove only a wish (S2 rules: prove an exclusion with the
  // case it must exclude AND the case it must not).
  const first = pruneRun(t, {
    images: [named, unnamed],
    records: { "an-older-feature": recordNaming([{ component: "backend", image: named.image, id: named.id }]) },
  });
  assert.equal(first.run.code, 0, first.run.err);
  assert.deepEqual(first.door.removed, [unnamed.id], "the record names the first image by its id, so only the second goes");
  assert.equal(first.run.out.includes(named.id), false, "the surviving image is not printed as removed");
  assert.ok(first.run.out.includes(`certify: removed ${unnamed.image} id=${unnamed.id}`));
  assert.match(first.run.out, /certify: pruned 1 of 1 image/);

  // AN OLDER RECORD MAY CARRY ONLY `image`, and it still names it: a reader that demanded `id` would
  // drop the protection of every record written before ids were there.
  const second = pruneRun(t, {
    images: [named, unnamed],
    records: { "an-older-feature": recordNaming([{ component: "backend", image: named.image }]) },
  });
  assert.equal(second.run.code, 0, second.run.err);
  assert.deepEqual(second.door.removed, [unnamed.id], "a record carrying only the image ref still names it");

  // A RECORD THAT CARRIES BOTH NAMES PROTECTS BOTH. THIS is the reader's breadth, and it is not visible
  // in either run above: a record written by THIS program carries `id` AND `image`, and a reader that
  // fell back from the id to the ref (`else if`) protected only the id — so an image re-tagged onto the
  // ref the record names was removable, while `certify --help` promises that an image any record names
  // is never removed. The two names are read INDEPENDENTLY, and this is the case that says so: the same
  // ref as the recorded image, a different id.
  const retagged = doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("d"));
  const third = pruneRun(t, {
    images: [named, retagged],
    records: { "an-older-feature": recordNaming([{ component: "backend", image: named.image, id: named.id, head: BACKEND_HEAD, diff: CLEAN_DIFF_HASH }]) },
  });
  assert.equal(third.run.code, 0, third.run.err);
  assert.notEqual(retagged.id, named.id, "the fixture is real: the second image is different bytes under the recorded ref");
  assert.deepEqual(third.door.removed, [], "a record carrying BOTH names protects BOTH: the id it names and the ref it names");
  assert.match(third.run.out, /certify: retained every image/);
});

test("S2/D5b(c): ONE unreadable record makes the prune remove NOTHING, name that record, and leave the verdict alone", (t) => {
  const safe = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("a"));
  const named = doorImage("testenv/agentdoc-web", OWN_TAG_FRONTEND, imageId("b"));

  // TWO SHAPES OF UNREADABLE, and both are the same answer: a record nobody can parse might name any
  // image, so not even the ones this run could prove safe may go.
  for (const [label, broken] of [
    ["invalid JSON", "{ this is not json"],
    ["no images array", { schema: SCHEMA, feature: "broken", images: "none" }],
  ]) {
    const { pair, door, run } = pruneRun(t, {
      images: [safe, named],
      records: {
        "an-older-feature": recordNaming([{ component: "frontend", image: named.image, id: named.id }]),
        broken: broken,
      },
    });

    assert.equal(run.code, 0, `${label}: ${run.err}`);
    assert.deepEqual(door.removed, [], `${label}: the prune must remove NOTHING, not even the provably-safe image`);
    assert.ok(
      run.out.includes("evidence/broken/certificate.json"),
      `${label}: the skip line names the unreadable record: ${run.out}`,
    );
    assert.equal(run.out.match(/NO image was pruned/g)?.length, 1, `${label}: ONE line says no pruning happened: ${run.out}`);
    assert.match(run.out, /an unreadable record might name any image/);
    // THE CERTIFICATE IS STILL WRITTEN, AND THE EXIT CODE IS UNCHANGED: an unreadable record is not a
    // refusal of the certification — it is a reason for this run not to delete anything.
    assert.equal(recordAt(pair, "two-agents").verdict, "CERTIFIED");
    assert.ok(run.out.includes("certify: recorded evidence/two-agents/certificate.json"));
  }
});

test("S2/D5b(d): an image OUTSIDE the pair's built repositories is never a candidate, however unknown to the records", (t) => {
  const database = doorImage("pgvector/pgvector", "pg16", imageId("f"));
  const stale = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("a"));
  const { door, run } = pruneRun(t, { images: [database, stale], records: { "an-older-feature": recordNaming([]) } });

  assert.equal(run.code, 0, run.err);
  // THE PROOF IS THE QUESTION, not the answer: the door was asked about this pair's own build
  // repositories, derived from the rendered model, and about nothing else.
  assert.deepEqual(door.asked, [OWN_REPOSITORIES], "the repositories come from every service that declares a build");
  assert.equal(door.asked.flat().includes("pgvector/pgvector"), false, "a PULLED image's repository is never asked about");
  assert.deepEqual(door.removed, [stale.id], "and the only removal is the pair's own unnamed image");
});

test("S2/D5b(e): the images THIS run just verified are EXEMPT, because the record names them only after it exists", (t) => {
  // NO RECORD NAMES THEM YET — that is the state the whole exemption exists for — and they are inside
  // the pair's built repositories, so a prune that read only the records would delete the very images
  // the record it is about to write names.
  const { pair, door, run } = pruneRun(t, {
    images: RUN_IMAGES(),
    records: { "an-older-feature": recordNaming([]) },
    ioOverrides: { stamps: RUN_STAMPS },
  });

  assert.equal(run.code, 0, run.err);
  assert.deepEqual(door.asked, [OWN_REPOSITORIES], "they WERE candidates: the door was asked about their repositories");
  assert.deepEqual(door.removed, [], "and the run's own images are the ones it may not remove");
  assert.match(run.out, /certify: retained every image/, "the run that removes nothing because everything is spoken for says so");
  // The exemption is the record's own subject: the images the prune spared ARE the images the record
  // names — and the value it records about each one is INFORMATIONAL, so the case compares the field the
  // record actually carries.
  assert.deepEqual(
    recordAt(pair, "two-agents").images.map((image) => image.idInformational),
    RUN_STAMPS().map((image) => image.idInformational),
  );
});

test("S2/D5b(f): an evidence directory that cannot be listed skips the WHOLE prune, with its own line", (t) => {
  const stale = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("a"));
  const { pair, door, run } = pruneRun(t, {
    images: [stale],
    records: { "an-older-feature": recordNaming([]) },
    doorOverrides: { recordNames: () => ({ ok: false, reason: "evidence/ cannot be listed (EACCES: permission denied, scandir '<pair>/evidence>')" }) },
  });

  assert.equal(run.code, 0, run.err);
  assert.deepEqual(door.removed, [], "a directory nobody could look at removes nothing");
  assert.ok(run.out.includes("certify: retained — NO image was pruned: evidence/ cannot be listed"), `the failure has its own line: ${run.out}`);
  assert.equal(recordAt(pair, "two-agents").verdict, "CERTIFIED", "and the record is still written");

  // AND THE REAL READER ANSWERS THAT WAY TOO: a path that is not a directory is not an empty one.
  const notADirectory = path.join(scratchPair(t), "evidence");
  writeFileSync(notADirectory, "not a directory\n");
  const reader = recordNamesUnder(notADirectory, "evidence");
  assert.equal(reader.ok, false, `a path that cannot be listed is retryable failure, never an empty record set: ${JSON.stringify(reader)}`);
  assert.match(reader.reason, /^evidence\/ cannot be listed/);
});

test("S2/D5b: the pair's repositories come from the RENDERED MODEL, and the stamps are READ THROUGH the door", () => {
  // ONE SOURCE FOR "WHICH IMAGES ARE THIS PAIR'S": every service that declares a build, and the
  // repository its `image:` renders — never a repository name spelled in the core.
  assert.deepEqual(builtRepositories(MODEL()), OWN_REPOSITORIES);
  assert.equal(builtRepositories({ services: { "db-llmwiki": { image: "postgres:16" } } }).length, 0, "a service that does not build owns no image");

  // THE STAMPS ARRIVE THROUGH THE SAME DOOR: `list` answers ref, id and labels, and the reader takes
  // the component and the two stamp halves from the LABELS — one door for listing, inspecting and
  // removing, so there is no second place to look at an image.
  const asked = [];
  const entries = stampsFromImages(MODEL(), (repositories) => {
    asked.push([...repositories]);
    return { ok: true, images: RUN_IMAGES() };
  });
  assert.deepEqual(asked, [OWN_REPOSITORIES]);
  assert.deepEqual(
    entries.map((entry) => [entry.component, entry.image, entry.idInformational]),
    [
      ["backend", `testenv/llmwiki:${OWN_TAG_BACKEND}`, imageId("d")],
      ["backend", `testenv/llmwiki:${OWN_TAG_BACKEND}`, imageId("d")],
      ["frontend", `testenv/agentdoc-web:${OWN_TAG_FRONTEND}`, imageId("e")],
    ],
    "one entry per BUILD SERVICE, in the model's order, and no entry for a repository the model does not declare a build for",
  );
  assert.deepEqual(entries[2].head, FRONTEND_HEAD);
  assert.deepEqual(entries[2].diff, CLEAN_DIFF_HASH);

  // AN IMAGE THE MODEL DECLARES BUT THE DAEMON DOES NOT HAVE contributes NO entry — which is not a
  // silent pass: the component then has no stamp and the existing refusal names it.
  assert.deepEqual(stampsFromImages(MODEL(), () => ({ ok: true, images: [] })), []);

  // AND A DOOR THAT CANNOT ANSWER IS A REFUSAL, not an empty set: "no image carried a label" would be
  // a sentence about the images when the truth is a sentence about the door.
  assert.throws(
    () => stampsFromImages(MODEL(), () => ({ ok: false, reason: "the image door could not be listed (exit 1)" })),
    (error) => /cannot prove this image came from these bytes/.test(error.message) && /the image door could not be listed/.test(error.message),
  );
});

// ---------------------------------------------------------------------------------------
// S2/D5b — the two durable probes, and each one pins a fact the other cases cannot see
//
// The order probe is the one that goes RED if the prune is ever moved above the stamp comparison: a
// deletion performed on behalf of a run whose images could not be proven would be a deletion with no
// record behind it, and every other case in this file would still pass.
// ---------------------------------------------------------------------------------------

test("S2/D5b ORDER: a run whose stamps cannot be proven asks the door for NOTHING and removes NOTHING", (t) => {
  // THE STATE: a stale, unnamed image sits in the pair's own repository and would be pruned by any
  // well-formed run — and the stamps cannot be proven, because this run's images carry no label at all.
  const stale = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("a"));
  const { pair, door, run } = pruneRun(t, {
    images: [stale],
    records: { "an-older-feature": recordNaming([]) },
    ioOverrides: { stamps: () => [] },
  });

  assert.equal(run.code, 1, run.err);
  assert.match(run.err, /cannot prove this image came from these bytes/);
  // THE PROOF IS THE QUESTION, NOT THE ANSWER: the door was never asked about anything, so no image
  // could have been considered — which is what "before the prune" means for an act that deletes.
  assert.deepEqual(door.asked, [], "the prune must not even LIST when the stamps were not proven");
  assert.deepEqual(door.removed, [], "and nothing may be removed for a run that writes no record");
  assert.equal(evidenceExists(pair, "two-agents"), false, "no record was written, so nothing was deleted for it");
});

test("S2/D5b: an entry the door lists WITHOUT an id is never handed to remove", (t) => {
  // THE DEFENSIVE GUARD, pinned: `remove` takes an id, and an entry whose id did not arrive is not a
  // candidate — the door's refusal would be a refusal at best and a guess at worst, and a deletion is
  // not something this program may attempt on a guess. It is the "retained" branch that says so.
  const withoutId = { repository: "testenv/llmwiki", image: `testenv/llmwiki:${OWN_STALE_TAG}`, id: "", labels: {} };
  const { door, run } = pruneRun(t, { images: [withoutId], records: { "an-older-feature": recordNaming([]) } });

  assert.equal(run.code, 0, run.err);
  assert.deepEqual(door.removed, [], "an entry with no id is never handed to remove");
  assert.match(run.out, /certify: retained every image/, "and the run says it retained everything rather than staying silent");
});

// ---------------------------------------------------------------------------------------
// S2/T2 — the record's image id is INFORMATIONAL, and the prune NAMES an image by its TAG
//
// The decision is one sentence: "A record's image requirement is the TAG plus its STAMP, never the
// docker image id." Two consequences live in the record and in the prune, and the prune one is the one
// that would silently undo the decision: protecting by id would delete the very image a live record
// cites the moment Docker rebuilt it.
// ---------------------------------------------------------------------------------------

test("S2/T2(g): the record's images carry `idInformational` and NO `id` — the schema says what the value is", (t) => {
  const pair = scratchPair(t);
  const recorded = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 0, recorded.err);

  const record = recordAt(pair, "two-agents");
  assert.equal(record.images.length, CLEAN().length, "one entry per component, as the stamps resolved them");
  for (const image of record.images) {
    assert.equal("id" in image, false, `the field that used to name the bytes is GONE: ${JSON.stringify(image)}`);
    assert.match(image.idInformational, /^sha256:.+$/, "and the image's own id is still recorded, under the name that says what it is");
  }

  // AND THE PAGE BESIDE IT SAYS THE SAME: the value is printed with its label, so a human reading the
  // certificate.txt is told what the id is for before they are told what it is.
  const page = readFileSync(path.join(pair, "evidence", "two-agents", "certificate.txt"), "utf8");
  assert.match(page, /idInformational=/, "the page prints it under the same name");
  assert.match(page, /INFORMATIONAL: nothing compares it/, "and says no check reads it");
});

test("S2/T2(h): `notCovered` carries `image-id` exactly once, after every existing id in its own order, and says a rebuilt id is one identity", (t) => {
  // THE IDS ARE THE CONTRACT, so the order is asserted as a whole: a reader who names `component-suites`
  // must still mean the same sentence, and the new entry must not displace any of them.
  assert.deepEqual(
    NOT_COVERED.map((entry) => entry.id),
    ["component-suites", "contracts", "case-report-is-the-authority", "real-vendor", "untracked-contents", "three-trees", "image-id"],
    "every existing id keeps its place, and the new one is appended",
  );
  const entry = NOT_COVERED.filter((item) => item.id === "image-id");
  assert.equal(entry.length, 1, "said once, not twice");
  assert.match(entry[0].text, /INFORMATIONAL/, "the entry labels the id for what it is");
  assert.match(entry[0].text, /nothing in this repository compares it/i, "and says no check reads it");
  assert.match(entry[0].text, /rebuild/i, "the reason a new id is EXPECTED is in the sentence");
  assert.match(entry[0].text, /one identity/i, "including the fact that two builds of one tag are one identity");
  assert.match(entry[0].text, /daemon holds/, "and what is NOT covered: which physical image a reader's daemon has");

  // READ FROM THE RECORD A HUMAN GETS, not only from the module: both renderings carry it.
  const pair = scratchPair(t);
  const recorded = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 0, recorded.err);
  const record = recordAt(pair, "two-agents");
  assert.equal(record.notCovered.filter((item) => item.id === "image-id").length, 1, "the record carries it exactly once");
  assert.equal(readFileSync(path.join(pair, "evidence", "two-agents", "certificate.txt"), "utf8").includes("image-id"), true);
});

test("S2/T2(i): the PRUNE names an image by its TAG — two records naming one tag with different ids keep the image under it", (t) => {
  // THE CASE THAT WOULD SILENTLY UNDO THE DECISION: an image under a live record's tag, whose id is not
  // any id a record carries, because Docker rebuilt identical bytes. A prune that protected by ID would
  // delete exactly the image the record cites.
  const older = doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("1"));
  const newer = doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("2"));
  const rebuilt = doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("3"));
  const stale = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("4"));
  const { pair, door, run } = pruneRun(t, {
    images: [rebuilt, stale],
    records: {
      "an-older-feature": recordNaming([{ component: "backend", image: older.image, id: older.id }]),
      "a-newer-feature": recordNaming([{ component: "backend", image: newer.image, id: newer.id }]),
    },
  });

  assert.equal(run.code, 0, run.err);
  // THE FIXTURE IS THE DECISION'S OWN STATE: one tag, three different ids, and none of them shared.
  assert.equal(older.image, newer.image, "both records name the SAME tag, which is what an image requirement is");
  assert.equal(rebuilt.image, older.image);
  assert.notEqual(older.id, newer.id, "the two records carry different ids");
  assert.notEqual(rebuilt.id, older.id, "and the image under that tag carries a third one: Docker rebuilt it");
  assert.notEqual(rebuilt.id, newer.id);
  // THE HALF THAT MUST BE EXCLUDED, on the same run and in the same repository: a tag no record names is
  // still a candidate, so the survival above is the TAG's doing and not a prune that stopped working.
  assert.deepEqual(door.removed, [stale.id], "only the image under the tag no record names was removed");
  assert.equal(run.out.includes(rebuilt.id), false, "the image a record cites by tag is not printed as removed");

  // AND THE INVERSE, which is the other half of the same rule: an id a record carries is NOT a name, so
  // it does not protect other bytes that happen to wear that id. A record that carries a tag is read by
  // its tag and by nothing else — that is what "the TAG is the naming authority" means.
  const tagged = doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("5"));
  const retagged = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("6"));
  const inverse = pruneRun(t, {
    images: [tagged, retagged],
    records: { "an-older-feature": recordNaming([{ component: "backend", image: tagged.image, id: retagged.id }]) },
  });
  assert.equal(inverse.run.code, 0, inverse.run.err);
  assert.notEqual(tagged.id, retagged.id, "the fixture is real: two images, and the record carries the second one's id");
  assert.deepEqual(inverse.door.removed, [retagged.id], "the id in the record does not protect bytes under another tag");

  // AND AN OLDER RECORD THAT CARRIES ONLY AN ID still protects the image it names: the fallback is read,
  // so a record written before the tag rule is not endangered by it.
  const onlyId = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("7"));
  const legacy = pruneRun(t, {
    images: [onlyId],
    records: { "an-older-feature": recordNaming([{ component: "backend", id: onlyId.id }]) },
  });
  assert.equal(legacy.run.code, 0, legacy.run.err);
  assert.deepEqual(legacy.door.removed, [], "a record that carries only an id still protects the image that id names");
  assert.match(legacy.run.out, /certify: retained every image/);
});

test("S2/T2(l): `recordNamesUnder` reads `idInformational` for NOTHING — the tag names, and the protected set stays EMPTY", (t) => {
  // THE FIELD THE RECORD NOW CARRIES MUST NOT BECOME A NAME BY ACCIDENT. A record written after the
  // rename carries the tag AND `idInformational`; a reader that read THAT field into its protected set
  // would make a value nothing compares into a reason to keep an image — and, worse, would let a record
  // edited to drop its refs protect bytes no tag names. So the reader is asked directly: one entry
  // carrying a tag, one ref-less entry carrying only `idInformational`.
  const pair = scratchPair(t);
  const tagged = doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("a"));
  writeRecord(
    pair,
    "a-record",
    recordNaming([
      { component: "backend", image: tagged.image, idInformational: imageId("b") },
      { component: "frontend", idInformational: imageId("c") },
    ]),
  );

  const reader = recordNamesUnder(path.join(pair, "evidence"));
  assert.equal(reader.ok, true, JSON.stringify(reader));
  assert.equal(reader.records, 1);
  assert.deepEqual([...reader.names], [tagged.image], "the names set is the TAG alone");
  assert.deepEqual([...reader.protectedIds], [], "an entry carrying `idInformational` and no ref protects NOTHING: the field is never read");

  // AND NO REMOVAL CAN DEPEND ON IT. On a real prune, the image whose id IS the value the record carries
  // under `idInformational` is still a candidate, while the tag the same record names survives — so the
  // field protects nothing end to end and not merely in the reader's return value.
  const underTheField = doorImage("testenv/llmwiki", OWN_STALE_TAG, imageId("d"));
  const underTheTag = doorImage("testenv/llmwiki", OWN_TAG_BACKEND, imageId("e"));
  const pruned = pruneRun(t, {
    images: [underTheField, underTheTag],
    records: {
      "a-record": recordNaming([
        { component: "backend", image: underTheTag.image },
        { component: "frontend", idInformational: underTheField.id },
      ]),
    },
  });
  assert.equal(pruned.run.code, 0, pruned.run.err);
  assert.deepEqual(pruned.door.removed, [underTheField.id], "the id under `idInformational` protects nothing; the tag does");
  assert.equal(pruned.run.out.includes(underTheTag.id), false, "and the image the tag names is never printed as removed");
});

// ---------------------------------------------------------------------------------------
// S3 — the container that RUNS must be the container of the image this run stamped
//
// `certify` reads a stamp off an IMAGE, and an image is not a process: `up` was proven to recreate a
// stale container (D7), and a certification could still read FRESH labels off the new images while the
// scenario ran against the OLD process. So the phases read each build service's RUNNING container and
// compare its image id with the image this run stamped — with `scripts/recreate-stale.mjs`'s own
// readers and its `stale()` decision, never a second implementation.
//
// No case touches Docker: the three effects (the container read, the running-image read and the
// recreation) arrive through `io`, exactly as the module's own suite injects them.
// ---------------------------------------------------------------------------------------

/**
 * The stamps of THIS pair's four BUILD services, as `stampsFromImages` resolves them from the door:
 * `llmwiki` and `migrate-llmwiki` are one component's image under two service names, and `server` and
 * `web` are the other's.
 */
const GUARD_STAMPS = () => [
  { component: "backend", image: `testenv/llmwiki:${OWN_TAG_BACKEND}`, idInformational: imageId("d"), head: BACKEND_HEAD, diff: CLEAN_DIFF_HASH },
  { component: "backend", image: `testenv/llmwiki:${OWN_TAG_BACKEND}`, idInformational: imageId("d"), head: BACKEND_HEAD, diff: CLEAN_DIFF_HASH },
  { component: "frontend", image: `testenv/agentdoc-server:${OWN_TAG_FRONTEND}`, idInformational: imageId("e"), head: FRONTEND_HEAD, diff: CLEAN_DIFF_HASH },
  { component: "frontend", image: `testenv/agentdoc-web:${OWN_TAG_FRONTEND}`, idInformational: imageId("e"), head: FRONTEND_HEAD, diff: CLEAN_DIFF_HASH },
];

/**
 * A fake for the container layer: which container runs each service, which image that container runs,
 * and what a recreation does to it.
 *
 * `after` is the SECOND answer a service gives once it has been recreated, because compose makes a NEW
 * container — a fake that answered the same ids twice could not tell a real re-read from no re-read at
 * all. A service absent from the plan answers NO container, which is the `migrate-llmwiki` case.
 */
function fakeContainers(plan) {
  const recreated = [];
  const current = new Map();
  const imageOfContainer = new Map();
  for (const [service, entry] of Object.entries(plan)) {
    current.set(service, { container: entry.container ?? null, image: entry.image ?? null });
    if (entry.container !== undefined) imageOfContainer.set(entry.container, entry.image);
    if (entry.after !== undefined) imageOfContainer.set(entry.after.container, entry.after.image);
  }
  return {
    recreated,
    containerOf: (service) => current.get(service)?.container ?? null,
    runningImage: (container) => imageOfContainer.get(container),
    recreateContainer: (service) => {
      recreated.push(service);
      const after = plan[service]?.after;
      if (after !== undefined) current.set(service, { container: after.container, image: after.image });
    },
  };
}

/** One phase call whose model, stamps and container readers are the guard's own fixtures. */
function guardRun(pair, fake, argv, overrides = {}) {
  return call(
    argv,
    io(pair, CLEAN(), {
      env: { CERTIFY_FEATURE: "two-agents" },
      model: MODEL,
      stamps: GUARD_STAMPS,
      containerOf: fake.containerOf,
      runningImage: fake.runningImage,
      recreateContainer: fake.recreateContainer,
      ...overrides,
    }),
  );
}

/** The plan in which every build service except the one-shot one is current. */
const ALL_CURRENT = (overrides = {}) => ({
  llmwiki: { container: "c-llmwiki", image: imageId("d") },
  server: { container: "c-server", image: imageId("e") },
  web: { container: "c-web", image: imageId("e") },
  ...overrides,
});

test("S3/T3(a): a container that runs the stamped image is CURRENT — both phases are green and the record is written", (t) => {
  const pair = scratchPair(t);
  const fake = fakeContainers(ALL_CURRENT());

  const stamped = guardRun(pair, fake, ["stamps"]);
  assert.equal(stamped.code, 0, stamped.err);
  assert.equal(stamped.err, "", "a phase whose containers are current says nothing on stderr");
  // ONE LINE PER SERVICE, naming the service and the id it RUNS: a green that did not print what it
  // measured would be a claim about a container nobody can check.
  assert.ok(stamped.out.includes(`certify: current llmwiki — its container c-llmwiki runs ${imageId("d")}`), stamped.out);
  assert.ok(stamped.out.includes(`certify: current web — its container c-web runs ${imageId("e")}`), stamped.out);
  assert.deepEqual(fake.recreated, [], "nothing was stale, so nothing may be recreated");

  const recorded = guardRun(pair, fake, ["record", "--scenario-exit", "0"]);
  assert.equal(recorded.code, 0, recorded.err);
  assert.equal(recordAt(pair, "two-agents").verdict, "CERTIFIED", "the record describes bytes whose containers were proven to run them");
  assert.match(recorded.out, /certify: current llmwiki/);
  assert.deepEqual(fake.recreated, [], "and the record phase recreated nothing either");
});

test("S3/T3(b): STALE in `stamps` is recreated through the guard, RE-READ, and the phase proceeds", (t) => {
  const pair = scratchPair(t);
  const fake = fakeContainers(
    ALL_CURRENT({
      llmwiki: { container: "c-old", image: imageId("a"), after: { container: "c-new", image: imageId("d") } },
    }),
  );

  const stamped = guardRun(pair, fake, ["stamps"]);
  assert.equal(stamped.code, 0, `${stamped.err}${stamped.out}`);
  assert.deepEqual(fake.recreated, ["llmwiki"], "only the stale container is recreated, and only through the guard");
  assert.ok(stamped.out.includes("certify: recreated llmwiki — container c-old"), stamped.out);
  assert.ok(stamped.out.includes(imageId("a")) && stamped.out.includes(imageId("d")), `the line names BOTH ids: ${stamped.out}`);
  assert.ok(stamped.out.includes("c-new"), "and the container that now runs them");
  assert.match(stamped.out, /every declared component's image carries the stamp of the bytes this phase resolved/);

  // THE RE-READ WAS REAL: the recreation changed what the service answers, so the `record` phase that
  // runs after the scenario sees a CURRENT container — and writes the record the run exists for.
  const recorded = guardRun(pair, fake, ["record", "--scenario-exit", "0"]);
  assert.equal(recorded.code, 0, recorded.err);
  assert.match(recorded.out, /certify: current llmwiki/);
  assert.deepEqual(fake.recreated, ["llmwiki"], "and it recreated nothing a second time");
  assert.equal(recordAt(pair, "two-agents").verdict, "CERTIFIED");
});

test("S3/T3(c): STALE and STILL stale after the recreate is REFUSED (1) — component, container and stamped tag and id, and NO record", (t) => {
  const pair = scratchPair(t);
  // THE RE-READ ANSWERS A NEW CONTAINER ON THE OLD IMAGE: the recreation happened and did not fix what
  // it was for, which is exactly the state a green must never be issued over.
  const fake = fakeContainers(
    ALL_CURRENT({
      llmwiki: { container: "c-old", image: imageId("a"), after: { container: "c-still", image: imageId("a") } },
    }),
  );
  const listingBefore = readdirSync(pair).sort();

  const stamped = guardRun(pair, fake, ["stamps"]);
  assert.equal(stamped.code, 1, stamped.out);
  assert.deepEqual(fake.recreated, ["llmwiki"], "the guard DID recreate: the refusal is about the re-read, not about skipping the act");
  // THE SENTENCE NAMES ITS OWN SUBJECT — the component, the container's id, and the STAMPED tag and id —
  // because a refusal a human cannot act on is a refusal that reads like a crash.
  assert.match(stamped.err, /refusing to certify a container that runs other bytes/);
  assert.ok(stamped.err.includes("backend"), `the component: ${stamped.err}`);
  assert.ok(stamped.err.includes("c-old"), `the container that ran the old bytes: ${stamped.err}`);
  assert.ok(stamped.err.includes(`testenv/llmwiki:${OWN_TAG_BACKEND}`), `the stamped tag: ${stamped.err}`);
  assert.ok(stamped.err.includes(`id=${imageId("d")}`), `the stamped id: ${stamped.err}`);
  assert.ok(stamped.err.includes(imageId("a")), `the id it really runs: ${stamped.err}`);
  // AND NOTHING WAS WRITTEN: the pair's directory is the state it was, so no record describes the
  // containers this refusal named.
  assert.deepEqual(readdirSync(pair).sort(), listingBefore, "a refusal writes nothing into the pair");
  assert.equal(evidenceExists(pair, "two-agents"), false);
});

test("S3/T3(d): ABSENT is a PRINTED line, never a refusal — the one-shot `migrate-llmwiki` case", (t) => {
  const pair = scratchPair(t);
  // `migrate-llmwiki` HAS NO ENTRY IN THE PLAN: it ran the migrations and exited, which is a healthy
  // lane and not a hole. Refusing it would break every certify run of this pair.
  const fake = fakeContainers(ALL_CURRENT());

  const stamped = guardRun(pair, fake, ["stamps"]);
  assert.equal(stamped.code, 0, `an absent container must never be a refusal: ${stamped.err}`);
  assert.equal(stamped.err, "");
  assert.ok(stamped.out.includes("certify: absent migrate-llmwiki"), stamped.out);
  assert.match(stamped.out, /no container runs for it/);
  assert.match(stamped.out, /one-shot service exits after its work/, "the line says WHY there is nothing to compare");
  assert.deepEqual(fake.recreated, [], "there is nothing to recreate for a service with no container");

  // AND THE SAME IN `record`: the phase that writes the record must not treat it as a refusal either.
  const recorded = guardRun(pair, fake, ["record", "--scenario-exit", "0"]);
  assert.equal(recorded.code, 0, recorded.err);
  assert.ok(recorded.out.includes("certify: absent migrate-llmwiki"), recorded.out);
  assert.equal(recordAt(pair, "two-agents").verdict, "CERTIFIED");
});

test("S3/T3(e): `record` — the scenario ALREADY RAN — REFUSES a stale container and NEVER recreates, and no record is written", (t) => {
  const pair = scratchPair(t);
  // THE RE-READ WOULD ANSWER A CURRENT CONTAINER, so this case can only pass if the phase refused to
  // recreate AT ALL: a `record` that recreated would swap the container the scenario measured for one it
  // never touched, and every other case in this file would still be green.
  const fake = fakeContainers(
    ALL_CURRENT({
      llmwiki: { container: "c-old", image: imageId("a"), after: { container: "c-new", image: imageId("d") } },
    }),
  );

  const refused = guardRun(pair, fake, ["record", "--scenario-exit", "0"]);
  assert.equal(refused.code, 1, refused.out);
  assert.deepEqual(fake.recreated, [], "`record` must NEVER recreate: the scenario has already run");
  assert.match(refused.err, /refusing to certify a container that runs other bytes/);
  assert.match(refused.err, /does NOT recreate/, "the sentence says which phase it is and why it stops");
  assert.match(refused.err, /the scenario has already run/);
  assert.ok(refused.err.includes("c-old"), `the container: ${refused.err}`);
  assert.ok(refused.err.includes(`id=${imageId("d")}`), `the stamped id: ${refused.err}`);
  assert.equal(evidenceExists(pair, "two-agents"), false, "a stale container writes NO record");
});

// ---------------------------------------------------------------------------------------
// S3/T3 — the independent verifier's probes, each pinning ONE thing a green can hide
//
// These are green on first run: every one of them pins behaviour this unit already ships, so there
// is no honest RED to stage for them. The two that pin an ORDER rather than a sentence (v6 and the
// `not measured` line) are proven LOAD-BEARING by mutation instead, and the mutation is recorded in
// the task document's T3 evidence.
// ---------------------------------------------------------------------------------------

/** The line kinds the container guard prints, one per service it looked at. */
const CONTAINER_LINE = /^certify: (current|absent|recreated|not measured) /;

/** The service name a container line is about — the token right after the line's own kind. */
const containerLines = (output) => output.split("\n").filter((line) => CONTAINER_LINE.test(line));

const serviceOfContainerLine = (line) => line.replace(CONTAINER_LINE, "").split(" ")[0];

test("S3/T3(v1): every BUILD service gets exactly ONE container line and a PULLED service gets NONE — four lines, and `db-llmwiki` absent", (t) => {
  const pair = scratchPair(t);
  const fake = fakeContainers(ALL_CURRENT());

  const stamped = guardRun(pair, fake, ["stamps"]);
  assert.equal(stamped.code, 0, stamped.err);

  const lines = containerLines(stamped.out);
  assert.equal(lines.length, 4, `one line per BUILD service and not one more: ${stamped.out}`);
  assert.deepEqual(
    lines.map(serviceOfContainerLine).sort(),
    ["llmwiki", "migrate-llmwiki", "server", "web"],
    "this pair's four building services, each named once",
  );
  // THE PULLED SERVICE IS OUT OF REACH BY CONSTRUCTION: `pgvector/pgvector` never moves with the tree,
  // so there is nothing to compare and nothing to say — a line about it would be a measurement nobody
  // could act on, and its absence is what proves the `build` filter is what selects.
  assert.equal(stamped.out.includes("db-llmwiki"), false, `a pulled service has no container line at all: ${stamped.out}`);
});

test("S3/T3(v2): the `recreated` line names BOTH ids and BOTH containers — the re-read is a REAL second read", (t) => {
  const pair = scratchPair(t);
  const fake = fakeContainers(
    ALL_CURRENT({
      llmwiki: { container: "c-old", image: imageId("a"), after: { container: "c-new", image: imageId("d") } },
    }),
  );

  const stamped = guardRun(pair, fake, ["stamps"]);
  assert.equal(stamped.code, 0, `${stamped.err}${stamped.out}`);

  const lines = stamped.out.split("\n").filter((line) => line.startsWith("certify: recreated "));
  assert.equal(lines.length, 1, `exactly one line reports the recreation: ${stamped.out}`);
  for (const part of ["llmwiki", "c-old", imageId("a"), "c-new", imageId("d")]) {
    assert.ok(lines[0].includes(part), `the line names ${part}: ${lines[0]}`);
  }
  // A LINE THAT NAMED ONE CONTAINER COULD BE PRINTED WITHOUT EVER READING AGAIN: the second container
  // is an answer only a real re-read can give, and the fake changed what the service answers.
  assert.notEqual(fake.containerOf("llmwiki"), "c-old", "the service answers the NEW container once it was recreated");
  assert.equal(fake.runningImage("c-new"), imageId("d"), "and the new container runs the image this run stamped");
});

test("S3/T3(v3): STILL stale after the recreate REFUSES with component, container id, stamped TAG and stamped ID, suppresses the green sentence, and writes NO record", (t) => {
  const pair = scratchPair(t);
  const fake = fakeContainers(
    ALL_CURRENT({
      llmwiki: { container: "c-old", image: imageId("a"), after: { container: "c-still", image: imageId("a") } },
    }),
  );

  const stamped = guardRun(pair, fake, ["stamps"]);
  assert.equal(stamped.code, 1, `a re-read that did not fix the container is a refusal: ${stamped.out}`);
  assert.deepEqual(fake.recreated, ["llmwiki"], "the guard DID recreate, so the refusal is about the re-read and not about skipping the act");
  for (const part of ["backend", "c-old", `testenv/llmwiki:${OWN_TAG_BACKEND}`, `id=${imageId("d")}`, imageId("a")]) {
    assert.ok(stamped.err.includes(part), `the refusal names ${part}: ${stamped.err}`);
  }
  // THE GREEN SENTENCE IS THE THING THAT MUST BE SUPPRESSED: it is the sentence a run prints when the
  // phase PROVED the containers, and printing it beside a refusal would be the claim the refusal denies.
  assert.equal(
    stamped.out.includes("every declared component's image carries the stamp of the bytes this phase resolved"),
    false,
    `a refusal suppresses the green sentence: ${stamped.out}`,
  );

  // AND NO RECORD, IN EITHER PHASE: the state the refusal named is still the state `record` meets.
  const recorded = guardRun(pair, fake, ["record", "--scenario-exit", "0"]);
  assert.equal(recorded.code, 1, `the record phase meets the same stale container: ${recorded.out}`);
  assert.equal(evidenceExists(pair, "two-agents"), false, "no record describes the stale container this run refused");
});

test("S3/T3(v4): `absent` is a LINE in BOTH phases, never a refusal, nothing is recreated, and the record is still written", (t) => {
  const pair = scratchPair(t);
  const fake = fakeContainers(ALL_CURRENT());

  const stamped = guardRun(pair, fake, ["stamps"]);
  assert.equal(stamped.code, 0, `an absent container is correct, not a hole: ${stamped.err}`);
  assert.equal(stamped.err, "", "nothing is refused, so nothing is written on stderr");
  assert.match(stamped.out, /^certify: absent migrate-llmwiki — no container runs for it/m, stamped.out);

  const recorded = guardRun(pair, fake, ["record", "--scenario-exit", "0"]);
  assert.equal(recorded.code, 0, `the phase that writes the record must not treat it as a refusal either: ${recorded.err}`);
  assert.equal(recorded.err, "");
  assert.match(recorded.out, /^certify: absent migrate-llmwiki — no container runs for it/m, recorded.out);
  assert.deepEqual(fake.recreated, [], "a service with no container has nothing to recreate");
  assert.equal(recordAt(pair, "two-agents").verdict, "CERTIFIED", "the record is still written");
});

test("S3/T3(v5): a stale container in `record` writes NO record and recreates NOTHING even when a recreate WOULD fix it", (t) => {
  const pair = scratchPair(t);
  // THE RE-READ WOULD ANSWER A CURRENT CONTAINER — the recreate would SUCCEED — so this case can only
  // pass if `record` refused to recreate at all. `recreated === []` is that assertion.
  const fake = fakeContainers(
    ALL_CURRENT({
      llmwiki: { container: "c-old", image: imageId("a"), after: { container: "c-new", image: imageId("d") } },
    }),
  );
  const listingBefore = readdirSync(pair).sort();

  const refused = guardRun(pair, fake, ["record", "--scenario-exit", "0"]);
  assert.equal(refused.code, 1, refused.out);
  assert.deepEqual(fake.recreated, [], "`recreated === []`: the scenario already ran, so nothing may be swapped");
  assert.match(refused.err, /refusing to certify a container that runs other bytes/);
  assert.equal(refused.out.includes("certify: current llmwiki"), false, "no green is printed for the container it refused");
  assert.deepEqual(readdirSync(pair).sort(), listingBefore, "nothing was written into the pair");
  assert.equal(evidenceExists(pair, "two-agents"), false, "and therefore no record exists");
});

test("S3/T3(v6): THE ORDER — a STAMP mismatch wins over the container finding in BOTH phases, so no container line prints and nothing is recreated", (t) => {
  // THE CASE THAT PINS THE GUARD'S POSITION. `stamps` and `record` both run `compareStamps` FIRST and
  // `proveRunningContainers` after it. Nothing else in this file fails if those two swap places unless
  // one call presents BOTH findings at once — a stamp that does not match AND a stale container — which
  // is what this case does, in both phases.
  const mismatchedStamps = () =>
    GUARD_STAMPS().map((entry) => (entry.component === "backend" ? { ...entry, head: "0".repeat(40) } : entry));

  for (const argv of [["stamps"], ["record", "--scenario-exit", "0"]]) {
    const pair = scratchPair(t);
    // THE CONTAINER IS STALE AND A RECREATE WOULD FIX IT, so a guard that ran first would happily
    // recreate, print its line, and let the run continue to the stamp refusal — which is the defect.
    const fake = fakeContainers(
      ALL_CURRENT({
        llmwiki: { container: "c-old", image: imageId("a"), after: { container: "c-new", image: imageId("d") } },
      }),
    );

    const result = guardRun(pair, fake, argv, { stamps: mismatchedStamps });
    assert.equal(result.code, 1, `${argv[0]} must refuse a stamp that is not these bytes: ${result.out}`);
    assert.match(result.err, /cannot prove this image came from these bytes/, `the stamp sentence is the one that wins: ${result.err}`);
    assert.equal(
      result.err.includes("refusing to certify a container that runs other bytes"),
      false,
      `the container finding is NOT reached: ${result.err}`,
    );
    assert.deepEqual(containerLines(result.out), [], `no container line is printed when the stamp already refused: ${result.out}`);
    assert.deepEqual(fake.recreated, [], "nothing is recreated for an image that is not the bytes this run resolved");
    assert.equal(evidenceExists(pair, "two-agents"), false, "and nothing is written");
  }
});

test("S3/T3(f): a build service whose rendered ref carries no stamp of this run is a `not measured` LINE, never a refusal", (t) => {
  // THE FOURTH LINE KIND. The guard compares a running container against the image THIS RUN stamped,
  // and a service can declare a `build` whose rendered ref no stamp of this run names — then there is
  // nothing to compare against, and the honest answer is a printed measurement, not a second, differently
  // worded refusal: `compareStamps` is what refuses a declared COMPONENT, and this is not one.
  const pair = scratchPair(t);
  const fake = fakeContainers(ALL_CURRENT());
  const unstamped = () => ({
    services: {
      ...MODEL().services,
      extra: { build: "./extra", image: `testenv/extra:${OWN_STALE_TAG}` },
    },
  });

  const stamped = guardRun(pair, fake, ["stamps"], { model: unstamped });
  assert.equal(stamped.code, 0, `a service nobody stamped is not a refusal here: ${stamped.err}`);
  assert.equal(stamped.err, "", "nothing is refused, so nothing is written on stderr");

  const lines = stamped.out.split("\n").filter((line) => line.startsWith("certify: not measured "));
  assert.equal(lines.length, 1, `exactly one not measured line: ${stamped.out}`);
  assert.ok(lines[0].includes("extra"), `it names the service: ${lines[0]}`);
  assert.ok(lines[0].includes(`testenv/extra:${OWN_STALE_TAG}`), `and the ref no stamp of this run names: ${lines[0]}`);
  assert.equal(lines[0].includes("refusing"), false, "the line is a measurement, never a refusal");
  assert.deepEqual(fake.recreated, [], "a service that was not measured is not recreated either");
  assert.match(
    stamped.out,
    /every declared component's image carries the stamp of the bytes this phase resolved/,
    "the phase still certifies every component it DID measure",
  );
});

test("S3/D3: no `notCovered` entry again asserts that no browser ran, and the `browser-flow` id never returns", (t) => {
  // THE SENTENCE THIS PINS: a browser case is a CASE — the lane already runs `node:test` files and
  // Playwright is a Node library, so a pair's case may launch Chromium itself. The record's static
  // claim that "no browser ran" was therefore a FALSE STATEMENT inside a certificate, and the id that
  // carried it must not come back.
  const DENIES_A_BROWSER = /no browser\s+(ran|run|runs)\b/i;

  assert.equal(
    NOT_COVERED.some((entry) => entry.id === "browser-flow"),
    false,
    `the browser-flow id is GONE from NOT_COVERED: ${JSON.stringify(NOT_COVERED.map((entry) => entry.id))}`,
  );
  for (const entry of NOT_COVERED) {
    assert.equal(DENIES_A_BROWSER.test(entry.text), false, `no entry may assert that no browser ran: ${entry.id}: ${entry.text}`);
  }

  // THE REPLACEMENT: one entry saying what the certificate CAN keep — the attached report is the
  // authority on which cases ran and their verdict — and nothing in it inspects a case's technology.
  const replacement = NOT_COVERED.filter((entry) => entry.id === "case-report-is-the-authority");
  assert.equal(replacement.length, 1, "the new id is carried exactly once");
  assert.match(replacement[0].text, /attached report is the authority/i, "it names the attached report as the authority");
  assert.match(replacement[0].text, /which cases ran and their verdict/i, "on which cases ran and their verdict");
  assert.match(replacement[0].text, /inspects which technology a case used/i, "and says nothing inspects a case's technology");

  // AND THE SAME ABSENCE IN WHAT A HUMAN READS, not only in the module: the composed record's list and
  // the `certificate.txt` page beside it deny a browser nowhere.
  const pair = scratchPair(t);
  const recorded = call(["record", "--scenario-exit", "0"], io(pair, CLEAN(), { env: { CERTIFY_FEATURE: "two-agents" } }));
  assert.equal(recorded.code, 0, recorded.err);
  const record = recordAt(pair, "two-agents");
  assert.equal(record.notCovered.some((entry) => entry.id === "browser-flow"), false, "the record carries no browser-flow entry");
  for (const entry of record.notCovered) {
    assert.equal(DENIES_A_BROWSER.test(entry.text), false, `the record may not assert that no browser ran: ${entry.id}: ${entry.text}`);
  }
  assert.equal(
    record.notCovered.filter((entry) => entry.id === "case-report-is-the-authority").length,
    1,
    "the record carries the replacement exactly once",
  );
  const page = readFileSync(path.join(pair, "evidence", "two-agents", "certificate.txt"), "utf8");
  assert.equal(DENIES_A_BROWSER.test(page), false, "certificate.txt denies a browser nowhere");
  assert.match(page, /case-report-is-the-authority: .*attached report is the authority/i, "and prints the replacement's sentence");
});
