/**
 * @file scripts/citation.test.mjs
 * @description WHAT `citation` MUST REFUSE, proven offline: the seven checks, their ORDER, and the fact
 * that citing a record writes nothing at all.
 *
 * ## The seventh check, and why the COUNT moved
 *
 * Check 6 is the presence of the bytes a LOCAL-ONLY record names — asked through the image door, by the
 * `sha256:` id the record carries — and the tree comparison that used to be check 6 is check 7. The
 * ORDER is the reason: a record whose image is gone verifies nothing whatever its trees say, so its
 * absence is a stronger and earlier finding than drift. Every case whose subject is a tree moved with
 * it, and no assertion was loosened to fit the new number.
 *
 * ## What this file is
 *
 *   node --test scripts/citation.test.mjs
 *
 * Every case goes through the module's public door — `main(argv, io)` — and asserts three things
 * together, never fewer: the EXIT CODE, the decisive SENTENCE, and, through {@link fingerprint}, that
 * the record's bytes AND its pair directory's file list are unchanged. A citation is a READ; a case
 * that only checked the exit code would not notice a citation that answered correctly and wrote a
 * marker beside the record it had just declared citable.
 *
 * ## Why the records are built with `certify`'s own composer
 *
 * `composeRecord` is the WRITER of the format. Building every fixture with it — instead of
 * hand-spelling a record here — is what proves this reader consumes EXACTLY what that writer writes:
 * a field renamed on either side goes red here, which is the only way a coupling like this can be kept
 * honest. A hand-written fixture would agree with the reader by construction and prove nothing.
 *
 * ## What is injected, and the two places it is not
 *
 * The identity reader, the machinery check and the file reader arrive through `io`, so no case here
 * needs the pair's product checkouts, a real core history, or a permission bit. The two deliberate
 * exceptions are the ones that must not be faked:
 *
 *   * the machinery check — an EQUALITY between the record's `tool.commit` and this HEAD — is proven
 *     against a scratch `git` repository: commit A, a record naming A, then ONE commit past A, so the
 *     case also shows what the OLD ancestry rule would have permitted and refused to;
 *   * the drift check is proven with an UNTRACKED-ONLY difference, because that is the exact case a
 *     `head` + `diffHash` comparison would silently get wrong (an untracked file the build reads moves
 *     no tracked diff at all).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { machineryOf, compareIdentities, main as citeMain } from "./citation.mjs";
import { composeRecord, LOCAL_ONLY_REASON, MODE_COMMITTED, MODE_WORKING_TREE, NOT_COVERED, PAIR_NAME, SCHEMA } from "./certify.mjs";
import { CLEAN_DIFF_HASH, CLEAN_UNTRACKED_DIGEST, treeIdentity } from "./repositories.mjs";
import { commandHelp, helpText, main as cliMain, parse } from "./cli.mjs";

// ---------------------------------------------------------------------------------------
// Fixtures: the two identities a pair answers, in the shape `certify` records them
// ---------------------------------------------------------------------------------------

const TOOL = Object.freeze({ commit: "0123456789abcdef0123456789abcdef01234567", branch: "feat/certify-working-tree" });
const HEAD_NOW = "7".repeat(40);
const BACKEND_HEAD = "d5173379e8be41eb2ea8055755f735b78e8e915b";
const FRONTEND_HEAD = "eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5";
const PAIR_HEAD = "9a7c1f2e3d4b5a69788796a5b4c3d2e1f0011223";
const BACKEND_DIRTY = "sha256:1111111111111111";
const FRONTEND_DIRTY = "sha256:2222222222222222";
const PAIR_DIRTY = "sha256:3333333333333333";
/** The pair's CONTENT digest — what the pair is compared on, in place of the head it is published over. */
const PAIR_TREE = `sha256:${"4".repeat(64)}`;
const PAIR_TREE_MOVED = `sha256:${"5".repeat(64)}`;

const CITABLE_LINE = "citation: CITABLE";

/**
 * ONE image a record NAMES, as `certify` records it: the `sha256:` id is the bytes, the ref is a name.
 *
 * It exists because a LOCAL-ONLY record with NO named image is itself a refusal since S3/D6, so every
 * fixture in this file that must reach the tree checks names this image. The refusal of a record that
 * names none is case (d)'s own subject and builds its own fixture.
 */
const RECORDED_IMAGE = Object.freeze({
  component: "backend",
  image: "testenv/llmwiki:d5173379e8be-e3b0c44298fc1c14",
  id: `sha256:${"a".repeat(64)}`,
  head: BACKEND_HEAD,
  diff: CLEAN_DIFF_HASH,
});

/** One identity, exactly as `scripts/repositories.mjs`'s `treeIdentity` answers it. */
function component(name, head, overrides = {}) {
  return {
    name,
    path: `/somewhere/${name}`,
    head,
    branch: name === "backend" ? "detached" : "main",
    gitRef: name === "backend" ? "HEAD" : "main",
    dirty: false,
    changed: 0,
    changedPaths: [],
    untracked: 0,
    untrackedDigest: CLEAN_UNTRACKED_DIGEST,
    diffHash: CLEAN_DIFF_HASH,
    // The CONTENT of HEAD. A component's comparison does not read it (a component's head is a stable
    // fact about a tree this environment never writes to); the PAIR's does, and for the opposite
    // reason. It is in the fixture for both so a case can move one and see which rule applies.
    headTreeHash: PAIR_TREE,
    ...overrides,
  };
}

const CLEAN = () => [component("backend", BACKEND_HEAD), component("frontend", FRONTEND_HEAD)];
const LOCAL = () => [
  component("backend", BACKEND_HEAD, { dirty: true, changed: 2, diffHash: BACKEND_DIRTY }),
  component("frontend", FRONTEND_HEAD, { dirty: true, changed: 1, diffHash: FRONTEND_DIRTY }),
];

/** The THIRD tree. Recorded exactly like a component, under its own name. */
const PAIR = (overrides = {}) => component(PAIR_NAME, PAIR_HEAD, { branch: "main", gitRef: "main", ...overrides });

function sha256Of(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function scratchRoot(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "citation-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/**
 * A record PAIR on disk, written by `certify`'s own composer: `certificate.json` and
 * `certificate.txt`, in `evidence/<feature>/`, exactly where `certify` puts them.
 */
function writePair(root, { feature = "two-agents", identities = CLEAN(), pair = PAIR(), mode = MODE_COMMITTED, scenarioExit = 0, tool = TOOL, images } = {}) {
  const localOnly = mode === MODE_WORKING_TREE;
  // A LOCAL-ONLY record NAMES the image its run built, and a publishable one needs to name nothing.
  // The default follows the mode for one reason only: since S3/D6 a LOCAL-ONLY record that names no
  // image is REFUSED at check 6, so a fixture that named none would answer check 6 instead of the
  // subject of every other case in this file. That refusal has its own fixture in case (d).
  const recordedImages = images ?? (localOnly ? [RECORDED_IMAGE] : []);
  const composed = composeRecord({
    feature,
    decision: { mode, localOnly, publishable: !localOnly },
    identities,
    pair,
    tool,
    images: recordedImages,
    scenario: {
      exit: scenarioExit,
      artifact: "artifacts/testenv/20260102T030405Z/scenario-all-junit.xml",
      artifactSha256: `sha256:${"a".repeat(64)}`,
      verdict: `the scenario's own runner exited ${scenarioExit}`,
    },
    generatedAt: "2026-01-02T03:04:05Z",
  });
  const directory = path.join(root, "evidence", feature);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "certificate.json"), composed.json);
  writeFileSync(path.join(directory, "certificate.txt"), composed.text);
  return { directory, json: path.join(directory, "certificate.json"), txt: path.join(directory, "certificate.txt") };
}

/** The pair directory's file list AND every byte in it: the assertion surface for "nothing was written". */
function fingerprint(directory) {
  const entries = existsSync(directory) ? readdirSync(directory, { withFileTypes: true }) : [];
  const files = entries.map((entry) => `${entry.isDirectory() ? "dir:" : "file:"}${entry.name}`).sort();
  const bytes = {};
  for (const entry of entries) {
    if (entry.isFile()) bytes[entry.name] = readFileSync(path.join(directory, entry.name), "utf8");
  }
  return { files, bytes };
}

/**
 * One citation, both streams captured, the pair fingerprinted before and AFTER.
 *
 * The fingerprint is asserted on EVERY case that names a pair directory, which is what makes "a
 * citation is a read" a measurement instead of a claim.
 */
function citation(argv, { watch, env = {}, identities, pair, machinery, readBytes, imageOnHost } = {}) {
  const before = watch === undefined ? undefined : fingerprint(watch);
  const out = [];
  const err = [];
  // THE DAEMON IS NEVER ASKED BY A UNIT CASE: the presence reader is injected on EVERY case, and its
  // calls are returned so a case can assert it was never CALLED at all — which is how the publishable
  // path is proven, not merely described.
  const imageCalls = [];
  const io = {
    env,
    out: { write: (chunk) => out.push(chunk) },
    err: { write: (chunk) => err.push(chunk) },
    identities: () => (identities === undefined ? CLEAN() : identities),
    // The pair is resolved in BOTH modes, so every case names one; the default is the clean fixture.
    pairIdentity: () => (pair === undefined ? PAIR() : pair),
  };
  // `machinery: null` means "use the program's REAL reader" — the default a human gets — which is what
  // the sha-guard case needs: the guard must hold without an injected answer.
  if (machinery !== null) {
    io.machinery = machinery ?? (() => ({ same: true, head: TOOL.commit, detail: "it IS this checkout's HEAD" }));
  }
  if (readBytes !== undefined) io.readBytes = readBytes;
  io.imageOnHost = (id) => {
    imageCalls.push(id);
    return imageOnHost === undefined ? { present: true, heard: id } : imageOnHost(id);
  };

  const code = citeMain(argv, io);
  if (before !== undefined) {
    assert.deepEqual(fingerprint(watch), before, "a citation is a READ: the record's bytes and the pair directory's file list are unchanged");
  }
  const text = out.join("");
  const lines = text.split("\n").filter((line) => line !== "");
  return { code, out: text, err: err.join(""), lines, last: lines[lines.length - 1], imageCalls };
}

/** Every refusal: exit 1, one REFUSED line naming its check, and a paste-ready verdict line. */
function assertRefused(result, check, patterns) {
  assert.equal(result.code, 1, `expected a verdict (1), got ${result.code}: ${result.out}${result.err}`);
  assert.equal(result.err, "", "a verdict's block is ONE stream: nothing is written to stderr");
  assert.match(result.lines[result.lines.length - 2], new RegExp(`^REFUSED ${check}\\. `), `the failing check is named: ${result.out}`);
  assert.match(result.last, /^citation: REFUSED - /, `the final line is the verdict alone: ${result.last}`);
  for (const pattern of patterns) {
    assert.match(result.out, pattern);
    assert.match(result.last, pattern, "the verdict line is self-contained: a reader who pastes it must not need the block above it");
  }
}

// ---------------------------------------------------------------------------------------
// S5 — checks 1..6 in order, and the block a human pastes into a report
// ---------------------------------------------------------------------------------------

test("S5: a publishable CERTIFIED record passes all seven checks in order and ends with 'citation: CITABLE'", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });

  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.err, "");
  assert.equal(result.last, CITABLE_LINE, "the last line is the verdict ALONE, which is what a human pastes");
  const passes = result.lines.filter((line) => line.startsWith("PASS "));
  assert.equal(passes.length, 7, `one line per check: ${result.out}`);
  for (let check = 1; check <= 7; check += 1) assert.match(passes[check - 1], new RegExp(`^PASS ${check}\\. `));
  // Check 2 without a --sha256 still makes the act reproducible: the file's own sha256 is printed.
  assert.match(result.out, new RegExp(sha256Of(readFileSync(pair.json)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  // Check 7 for a publishable record is a PASS and not a skip: the trees are simply not its subject.
  assert.match(result.out, /publishable[\s\S]*commit SHAs/);
});

test("S5: a missing certificate file is REFUSED naming the file (1)", (t) => {
  const root = scratchRoot(t);
  const absent = path.join(root, "evidence", "gone", "certificate.json");
  const result = citation([], { watch: path.join(root, "evidence"), env: { CITATION_CERTIFICATE: absent } });
  assertRefused(result, 1, [/does not exist or cannot be read/, new RegExp(absent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))]);
  assert.equal(existsSync(path.join(root, "evidence", "gone")), false, "a refusal creates nothing");
});

test("S5: a file that exists but cannot be read is REFUSED too, and the sentence says so (1)", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);
  const unreadable = () => {
    const error = new Error(`EACCES: permission denied, open '${pair.json}'`);
    error.code = "EACCES";
    throw error;
  };
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, readBytes: unreadable });
  assertRefused(result, 1, [/cannot be read/, /EACCES/]);
});

test("S5: naming a record's .txt hashes ITS bytes and takes the FACTS from the certificate.json beside it", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);
  const named = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.txt } });
  assert.equal(named.code, 0, named.out + named.err);
  assert.equal(named.last, CITABLE_LINE);
  assert.match(named.out, /^PASS 1\..*certificate\.json beside it/m, "the facts come from the sibling");
  assert.match(named.out, new RegExp(sha256Of(readFileSync(pair.txt)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "the hash is of the file the human NAMED");
  assert.doesNotMatch(named.out, new RegExp(sha256Of(readFileSync(pair.json)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "and not of the sibling");

  // THE DECISIVE HALF: change only the SIBLING's verdict and the .txt facts must follow it, because a
  // page that disagreed with its record would be a second answer to one question.
  const document = JSON.parse(readFileSync(pair.json, "utf8"));
  writeFileSync(pair.json, `${JSON.stringify({ ...document, verdict: "NOT CERTIFIED" }, null, 2)}\n`);
  const followed = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.txt } });
  assertRefused(followed, 3, [/NOT CERTIFIED/]);
});

test("S5: a .txt with no sibling certificate.json is REFUSED — a record is a pair, and half of one is not a record (1)", (t) => {
  const root = scratchRoot(t);
  const directory = path.join(root, "evidence", "half");
  mkdirSync(directory, { recursive: true });
  const half = path.join(directory, "certificate.txt");
  writeFileSync(half, "certificate — half\nverdict: CERTIFIED\n");
  const result = citation([], { watch: directory, env: { CITATION_CERTIFICATE: half } });
  assertRefused(result, 1, [/certificate\.json/, /a record is a PAIR/, /citing half of one is not citing a record/]);
});

test("S5: a JSON document that is not a record, and a record of another schema, are REFUSED naming what they carry (1)", (t) => {
  const root = scratchRoot(t);
  const directory = path.join(root, "evidence", "noise");
  mkdirSync(directory, { recursive: true });

  const notJson = path.join(directory, "certificate.json");
  writeFileSync(notJson, "certificate - not JSON at all\n");
  assertRefused(citation([], { watch: directory, env: { CITATION_CERTIFICATE: notJson } }), 1, [/not a JSON document/]);

  writeFileSync(notJson, `${JSON.stringify({ schema: "testenv/certificate/v99", verdict: "CERTIFIED" }, null, 2)}\n`);
  assertRefused(citation([], { watch: directory, env: { CITATION_CERTIFICATE: notJson } }), 1, [
    /testenv\/certificate\/v99/,
    new RegExp(SCHEMA.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  ]);
});

test("S15: a record of the OLDER schema is refused in ONE generic sentence — the schema found, the schema written, and that the identity changed", (t) => {
  const root = scratchRoot(t);
  const directory = path.join(root, "evidence", "older-shape");
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, "certificate.json");
  // A REAL v2 record: the three-tree format this repository wrote BEFORE the pair's identity became
  // its CONTENT. It is not a stranger — it is this format one version ago — and the pair's block now
  // means something different, so comparing it against a content digest would compare two different
  // facts and call them one. One sentence: what it carries, what this repository writes, and what to do.
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        schema: "testenv/certificate/v2",
        feature: "older-shape",
        mode: MODE_COMMITTED,
        publishable: { value: true, reason: "clean" },
        localOnly: { value: false, reason: "clean" },
        tool: TOOL,
        components: CLEAN(),
        pair: PAIR(),
        images: [],
        scenario: { exit: 0 },
        verdict: "CERTIFIED",
        notCovered: [],
      },
      null,
      2,
    )}\n`,
  );

  const result = citation([], { watch: directory, env: { CITATION_CERTIFICATE: file } });
  assertRefused(result, 1, [
    /testenv\/certificate\/v2/,
    new RegExp(SCHEMA.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    /identity changed/i,
    /re-certify/,
  ]);
  // ONE sentence and the verdict, nothing measured after it — and no clause accumulated per old version:
  // the subject's identity changed, which is true of every schema this repository has written so far.
  assert.equal(result.lines.length, 2, `one refusal and the verdict, nothing measured after it: ${result.out}`);
  assert.doesNotMatch(result.out, /THIRD tree/, "the migration sentence does not accumulate a clause per old version");
});

test("S5: --sha256 accepts the BARE hex and the sha256:-prefixed form, and a real mismatch prints two distinguishable values (1)", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);
  const actual = sha256Of(readFileSync(pair.json));
  const bare = actual.slice("sha256:".length);

  // THE BUG THIS CASE PINS: a bare value used to refuse while printing the SAME hash twice —
  // `--sha256 <hex> does not match ... whose sha256 is sha256:<hex>` — a self-contradictory sentence.
  const bareResult = citation(["--sha256", bare], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });
  assert.equal(bareResult.code, 0, bareResult.out + bareResult.err);
  assert.equal(bareResult.last, CITABLE_LINE);
  assert.match(bareResult.out, /^PASS 2\..*matches/m);
  assert.match(bareResult.out, /prefix is optional/);
  assert.match(bareResult.out, /hex case is ignored/);

  const prefixed = citation(["--sha256", actual], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });
  assert.equal(prefixed.code, 0, prefixed.out + prefixed.err);
  assert.equal(prefixed.last, CITABLE_LINE);

  // THE CASE IS NOT PART OF A HEX VALUE: `1BC38700…` IS `1bc38700…`, so an uppercased spelling (with the
  // prefix in either case, or none) is the same claim and must not refuse as a mismatch.
  for (const spelling of [bare.toUpperCase(), `SHA256:${bare.toUpperCase()}`, `sha256:${bare.toUpperCase()}`, `SHa256:${bare}`]) {
    const upper = citation(["--sha256", spelling], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });
    assert.equal(upper.code, 0, `'${spelling}' is the file's hash: ${upper.out}${upper.err}`);
    assert.equal(upper.last, CITABLE_LINE);
    assert.match(upper.out, /the hex case is ignored/);
  }

  // A REAL mismatch, and the sentence must let a reader see WHICH value is wrong: the bare value they
  // gave is echoed as given, the normalised reading is named, and the file's hash is named separately.
  const wrongBare = "f".repeat(64);
  const refused = citation(["--sha256", wrongBare], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });
  assertRefused(refused, 2, [new RegExp(wrongBare), new RegExp(actual.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), /the file's own hash is/]);
  const line = refused.lines.find((one) => one.startsWith("REFUSED 2."));
  assert.ok(line.includes(wrongBare) && line.includes(actual), `both values are in the refusal: ${line}`);
  assert.ok(!line.includes(`'${wrongBare}' does not match the bytes of ${pair.json}: the value you gave reads as sha256:${wrongBare}, and the file's own hash is sha256:${wrongBare}`), "the refusal cannot print one value as two");
});

test("S5: --sha256 matching the named bytes passes, and a mismatch is REFUSED naming BOTH values (1)", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);
  const actual = sha256Of(readFileSync(pair.json));

  const matched = citation(["--sha256", actual], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });
  assert.equal(matched.code, 0, matched.out + matched.err);
  assert.equal(matched.last, CITABLE_LINE);
  assert.match(matched.out, /^PASS 2\..*matches/m);

  const wrong = `sha256:${"f".repeat(64)}`;
  const refused = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json, CITATION_SHA256: wrong } });
  assertRefused(refused, 2, [new RegExp(wrong), new RegExp(actual.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))]);
});

test("S5: a verdict that is not CERTIFIED is REFUSED naming the verdict the record carries (1)", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { scenarioExit: 1 });
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });
  assertRefused(result, 3, [/NOT CERTIFIED/, /red run/]);
});

test("S5: a tool.commit that is NOT this HEAD is REFUSED — one equality, naming both shas (1)", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);
  const result = citation([], {
    watch: pair.directory,
    env: { CITATION_CERTIFICATE: pair.json },
    machinery: () => ({ same: false, head: HEAD_NOW, detail: "it is not this checkout's HEAD" }),
  });
  assertRefused(result, 4, [
    new RegExp(TOOL.commit),
    new RegExp(HEAD_NOW),
    /THIS machinery at/,
    /DIFFERENT sha/,
    /cannot outlive the code that produced it/,
  ]);
});

test("S5: a LOCAL-ONLY record is REFUSED without --local-only, naming the record's own reason and whose flag it is (1)", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL() });
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: LOCAL() });
  assertRefused(result, 5, [
    new RegExp(LOCAL_ONLY_REASON.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    /the human's to give/,
    /never adds it/,
  ]);
  // THE CLAIM IS THEIRS: without the flag, the drift check below never even runs, so a drifted tree
  // cannot be the reason a LOCAL-ONLY record was refused here.
  assert.doesNotMatch(result.out, /^REFUSED 6\./m);
});

test("S5: the same LOCAL-ONLY record is CITABLE with --local-only, whether the flag comes as an argument or through the CLI's environment", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL() });

  const byArgument = citation(["--certificate", pair.json, "--local-only"], { watch: pair.directory, identities: LOCAL() });
  assert.equal(byArgument.code, 0, byArgument.out + byArgument.err);
  assert.equal(byArgument.last, CITABLE_LINE);
  assert.match(byArgument.out, /^PASS 5\..*--local-only was given/m);

  const byEnvironment = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json, CITATION_LOCAL_ONLY: "1" }, identities: LOCAL() });
  assert.equal(byEnvironment.code, 0, byEnvironment.out + byEnvironment.err);
  assert.equal(byEnvironment.last, CITABLE_LINE);
});

test("S5: drift by diffHash is REFUSED naming the component, the recorded value and the current value (1)", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL() });
  const moved = LOCAL();
  moved[0] = { ...moved[0], diffHash: "sha256:9999999999999999" };
  const result = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: moved });
  assertRefused(result, 7, [/backend/, new RegExp(BACKEND_DIRTY), /sha256:9999999999999999/]);
});

test("S5: drift by head is REFUSED naming both heads (1)", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL() });
  const moved = LOCAL();
  moved[1] = { ...moved[1], head: "3".repeat(40) };
  const result = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: moved });
  assertRefused(result, 7, [/frontend/, new RegExp(FRONTEND_HEAD), new RegExp("3".repeat(40))]);
});

test("S5: a COMPONENT's drift explains the COMPONENT's own rule, and never borrows the PAIR's", (t) => {
  // THE DEFECT THIS PINS, measured live before the fix: `citation --local-only` on a record whose
  // frontend `untrackedDigest` had drifted printed `frontend: untrackedDigest was … — the pair is
  // compared by its CONTENT …`. The verdict was right and the EXPLANATION was about a different tree,
  // which is the one kind of wrong sentence a reader cannot check: it is true, and it is not about
  // their subject. Each subject gets its own rule, and this case asserts BOTH HALVES — the right rule
  // present AND the other one absent — because a probe that only checked the presence would go green
  // on the very sentence that shipped (it named `untrackedDigest` too).
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL() });
  const moved = LOCAL();
  moved[1] = { ...moved[1], untrackedDigest: `sha256:${"7".repeat(64)}` };
  const result = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: moved });

  // PRESENT: the component, the field that moved, and the COMPONENT rule — the four fields a
  // component's identity is, and the reason its drift refuses a LOCAL-ONLY record.
  assertRefused(result, 7, [/frontend: untrackedDigest was/, /a COMPONENT is compared on its OWN tree identity/, /`diffHash`/, /`untrackedDigest`/]);
  // ABSENT: every phrase that belongs to the PAIR's rule. Each one was in the shipped sentence.
  for (const pairPhrase of [/compared by its CONTENT/, /publishes records INTO the pair/, /survive its own publication/, /headTreeHash/]) {
    assert.doesNotMatch(result.out, pairPhrase, `a COMPONENT's drift must not borrow the PAIR's explanation: ${result.out}`);
  }

  // AND WHEN BOTH SUBJECTS MOVED, each keeps its own rule — neither sentence swallows the other.
  const both = citation(["--local-only"], {
    watch: pair.directory,
    env: { CITATION_CERTIFICATE: pair.json },
    identities: moved,
    pair: PAIR({ headTreeHash: PAIR_TREE_MOVED }),
  });
  assertRefused(both, 7, [/frontend: untrackedDigest was/, /a COMPONENT is compared on its OWN tree identity/, /pair: headTreeHash was/, /compared by its CONTENT/]);
});

test("S5: drift by the UNTRACKED COUNT ALONE is REFUSED — the case a head+diffHash comparison would pass", (t) => {
  const root = scratchRoot(t);
  const recorded = LOCAL();
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: recorded });

  // The current tree differs from the recorded one ONLY by a file git does not track. Adding it moves
  // NO tracked diff, so `head` and `diffHash` are IDENTICAL — asserted here, because that identity is
  // what makes this case the one that would otherwise be declared citable.
  const moved = LOCAL();
  moved[0] = { ...moved[0], untracked: 1 };
  assert.equal(moved[0].head, recorded[0].head);
  assert.equal(moved[0].diffHash, recorded[0].diffHash);
  assert.notEqual(moved[0].untracked, recorded[0].untracked);

  const result = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: moved });
  assertRefused(result, 7, [/backend/, /untracked/, /was 0/, /is now 1/]);

  // The comparison is this module's own literal rule, so it is also proven where it lives.
  const problems = compareIdentities(recorded, moved);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /backend: untracked/);
});

test("S5: the untracked-only drift, end to end on a REAL repository — the two fields agree, the COUNT moves", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "citation-untracked-real-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "file.txt"), "committed bytes\n");
  git("add", "file.txt");
  git("commit", "-q", "-m", "the bytes");

  // The record is made against a CLEAN tree; then ONE UNTRACKED path appears and nothing else changes.
  const recorded = treeIdentity("backend", directory);
  assert.equal(recorded.untracked, 0);
  assert.equal(recorded.diffHash, CLEAN_DIFF_HASH);
  writeFileSync(path.join(directory, "untracked.txt"), "bytes no commit carries\n");
  const moved = treeIdentity("backend", directory);

  // The fields a two-field comparison trusts are IDENTICAL — which is exactly why this case is the one
  // that would otherwise be declared citable, and why the comparison has to include `untracked` AND the
  // digest that binds the new file's contents.
  assert.equal(moved.head, recorded.head, "the tracked HEAD did not move");
  assert.equal(moved.diffHash, recorded.diffHash, "the tracked diff did not move: that is what makes this case invisible to it");
  assert.equal(moved.untracked, 1, "the count did move");
  assert.notEqual(moved.untrackedDigest, recorded.untrackedDigest, "and so did the digest, because a new path is new content");

  const problems = compareIdentities([recorded], [moved]);
  assert.equal(problems.length, 2, `two differences, both named: ${problems.join("; ")}`);
  assert.equal(problems[0], "backend: untracked was 0 in the record and is now 1");
  assert.match(problems[1], /^backend: untrackedDigest was sha256:[0-9a-f]{64} in the record and is now sha256:[0-9a-f]{64}$/);

  // And the record is refused through the program's door, with those REAL identities.
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: [recorded, LOCAL()[1]] });
  const result = citation(["--local-only"], {
    watch: pair.directory,
    env: { CITATION_CERTIFICATE: pair.json },
    identities: [moved, LOCAL()[1]],
  });
  assertRefused(result, 7, [/backend/, /untracked was 0 in the record and is now 1/]);
});

test("S6: the record discloses what the identity does NOT bind — a file's mode and its timestamps — under a stable id", (t) => {
  const entry = NOT_COVERED.find((item) => item.id === "untracked-contents");
  assert.ok(entry !== undefined, "the record must carry this limit under a stable id");
  assert.equal(NOT_COVERED.filter((item) => item.id === "untracked-contents").length, 1, "said once, not twice");
  assert.match(entry.text, /CONTENT/, "the entry says what IS bound, so the id cannot be read as its old claim");
  assert.match(entry.text, /untrackedDigest/, "and by which field");
  assert.match(entry.text, /MODE/, "and names what it does NOT bind");
  assert.match(entry.text, /timestamps/, "including the half a reader would assume it covers");

  // Read from the RECORD a human gets, not only from the module: the page and the JSON both carry it.
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL() });
  const record = JSON.parse(readFileSync(pair.json, "utf8"));
  assert.ok(
    record.notCovered.some((item) => item.id === "untracked-contents"),
    "a record built by certify carries the limit, so a reader of the record cannot be misled by omitting it",
  );
  assert.ok(readFileSync(pair.txt, "utf8").includes("untracked-contents"), "and so does the page beside it");
});

test("S5: a publishable record STAYS citable while the current trees are dirty — it names commits, not trees", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);
  const dirtyNow = LOCAL();
  dirtyNow[0] = { ...dirtyNow[0], untracked: 3 };
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: dirtyNow });
  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.last, CITABLE_LINE);
  assert.match(result.out, /^PASS 7\..*publishable/m);
});

test("S15: the PAIR is compared in BOTH modes — the case file moving by one byte refuses a LOCAL-ONLY record AND a publishable one", (t) => {
  // A publishable record names two immutable component commits, so WHERE the components are now cannot
  // invalidate it. The pair is different: the case file the certificate asserts lives there, so the
  // pair is compared in both modes. That asymmetry is the rule, and these two cases are its two halves.
  for (const mode of [MODE_COMMITTED, MODE_WORKING_TREE]) {
    const root = scratchRoot(t);
    const identities = mode === MODE_WORKING_TREE ? LOCAL() : CLEAN();
    const recordedPair = PAIR();
    const pair = writePair(root, { mode, identities, pair: recordedPair });

    // THE CASE MOVED BY ONE BYTE: the pair's tracked diff is a different hash and nothing else changed.
    const movedPair = PAIR({ dirty: true, changed: 1, diffHash: PAIR_DIRTY });
    assert.equal(movedPair.head, recordedPair.head, "the pair is still at the same HEAD");
    const result = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities, pair: movedPair });

    assertRefused(result, 7, [/pair/, new RegExp(PAIR_DIRTY), new RegExp(CLEAN_DIFF_HASH)]);
    assert.match(result.out, /compared in BOTH modes/);
    // REFUSAL (b) IS NOT WEAKENED BY THE CONTENT RULE: an UNCOMMITTED byte in a tracked case path is
    // still caught by `diffHash`, and that is a different field from the one that binds HEAD's content.
    assert.match(result.out, /pair: diffHash was/, "the tracked diff is what sees an uncommitted byte");
  }
});

test("S15: a COMMITTED byte in a tracked case path moves headTreeHash, and the pair refuses in BOTH modes", (t) => {
  // THE REASON `head` CANNOT SIMPLY BE DROPPED, as one case: a COMMITTED rewrite of the pair's case
  // file leaves the pair CLEAN — empty tracked diff, empty untracked set, the clean digest — so every
  // other compared field is unchanged. The head pins the CONTENT of a clean tree, and `headTreeHash` is
  // that content without the commit sha that publishing a record moves.
  for (const mode of [MODE_COMMITTED, MODE_WORKING_TREE]) {
    const root = scratchRoot(t);
    const identities = mode === MODE_WORKING_TREE ? LOCAL() : CLEAN();
    const pair = writePair(root, { mode, identities, pair: PAIR() });
    // A committed rewrite moves the pair's head TOO, and the head is not compared — so the sentence must
    // name the CONTENT field that moved, or a reader would be told about a field nobody checked.
    const movedPair = PAIR({ head: "0".repeat(40), headTreeHash: PAIR_TREE_MOVED });
    const result = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities, pair: movedPair });

    assertRefused(result, 7, [/pair/, /headTreeHash/, new RegExp(PAIR_TREE_MOVED)]);
    assert.doesNotMatch(
      result.out,
      /pair: head was/,
      "the pair's head is INFORMATIONAL: a moved head is not what refuses a citation, in either mode",
    );
  }
});

test("S15: the pair's compared fields are the FOUR content fields — an uncommitted byte still refuses through diffHash", (t) => {
  // The pair is compared on headTreeHash, diffHash, untracked and untrackedDigest, and on nothing else.
  // A field list that lost `diffHash` would let an uncommitted edit to the case file pass; one that lost
  // the untracked pair would let a new case file pass. Both are asserted here, on a LOCAL-ONLY record
  // whose only difference from the current pair is the one named.
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL(), pair: PAIR() });

  for (const [field, value] of [
    ["diffHash", PAIR_DIRTY],
    ["untrackedDigest", `sha256:${"6".repeat(64)}`],
    ["untracked", 1],
    ["headTreeHash", PAIR_TREE_MOVED],
  ]) {
    const movedPair = PAIR({ [field]: value });
    const result = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: LOCAL(), pair: movedPair });
    assertRefused(result, 7, [/pair/, new RegExp(`pair: ${field} was`)]);
  }
});

test("S15: pair.head is INFORMATIONAL — the record says so, and a head that differs by one character still cites", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);

  // THE RECORD ITSELF states which fields the pair is compared on, because a reader who sees `head`
  // beside `headTreeHash` has to be told which of the two the citation reads.
  const record = JSON.parse(readFileSync(pair.json, "utf8"));
  assert.equal(record.pair.head, PAIR_HEAD, "the pair's head is still recorded: a human reads it");
  assert.match(String(record.pair.headInformational ?? ""), /informational/i, "and the record says what it is");
  assert.match(String(record.pair.headInformational ?? ""), /never compared/i, "and that the comparison does not read it");
  assert.deepEqual(
    record.pair.comparedFields,
    ["headTreeHash", "diffHash", "untracked", "untrackedDigest"],
    "the pair's compared fields are the content fields, and `head` is not one of them",
  );
  const page = readFileSync(pair.txt, "utf8");
  assert.match(page, /headTreeHash/, "the page prints the field the record is compared on");
  assert.match(page, /INFORMATIONAL/, "and says the head beside it is not compared");

  // THE ASSERTION THE WHOLE UNIT TURNS ON: ONE character of the head differs and NOTHING the pair is
  // compared on moved, so the identity is EQUAL and the record is citable.
  const oneCharacterOff = PAIR({ head: `${PAIR_HEAD.slice(0, -1)}${PAIR_HEAD.endsWith("3") ? "4" : "3"}` });
  assert.notEqual(oneCharacterOff.head, PAIR_HEAD);
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, pair: oneCharacterOff });
  assert.equal(result.code, 0, `the comparison must not read pair.head: ${result.out}${result.err}`);
  assert.equal(result.last, CITABLE_LINE);
  assert.match(result.out, /never compared/i);
});

test("S15: the record cannot REDUCE what is compared — its own comparedFields is PRINTED and never OBEYED", (t) => {
  // THE ADVISORY THIS PINS: the record carries `comparedFields`, so a record could be hand-edited to narrow
  // the check. It cannot, and that is by construction — the rule lives in `scripts/certify.mjs`'s constants,
  // because a record is a file this program did not write. `comparedFields` exists so a READER is told what
  // the citation does, never so the citation can be told what to do. Both directions are proven here.
  const root = scratchRoot(t);
  const pair = writePair(root);
  assert.match(readFileSync(pair.txt, "utf8"), /compared fields: headTreeHash, diffHash, untracked, untrackedDigest/, "the record prints its own list");

  const document = JSON.parse(readFileSync(pair.json, "utf8"));
  // THE FORGED LIST: ONLY `head` — the one field the pair is deliberately NOT compared on. If the reader
  // obeyed it, a moved head would refuse and a moved content digest would be ignored.
  writeFileSync(pair.json, `${JSON.stringify({ ...document, pair: { ...document.pair, comparedFields: ["head"] } }, null, 2)}\n`);
  assert.deepEqual(JSON.parse(readFileSync(pair.json, "utf8")).pair.comparedFields, ["head"], "the forgery is on disk");

  // DIRECTION 1 — the forged list cannot NARROW the check: with only `head` listed, a head that differs by
  // one character and every content field matching is still CITABLE. Obeying the list would have refused.
  const oneCharacterOff = PAIR({ head: `${PAIR_HEAD.slice(0, -1)}${PAIR_HEAD.endsWith("3") ? "4" : "3"}` });
  assert.notEqual(oneCharacterOff.head, PAIR_HEAD);
  const obeyed = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, pair: oneCharacterOff });
  assert.equal(obeyed.code, 0, `the record's own field list was obeyed: ${obeyed.out}${obeyed.err}`);
  assert.equal(obeyed.last, CITABLE_LINE);

  // DIRECTION 2 — nor can it REMOVE a check: the content digest moving refuses, NAMING `headTreeHash`, even
  // though the record does not list it at all. A record cannot buy itself a citation by editing a list.
  const movedContent = PAIR({ headTreeHash: PAIR_TREE_MOVED });
  const refused = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, pair: movedContent });
  assertRefused(refused, 7, [/pair: headTreeHash was/, new RegExp(PAIR_TREE_MOVED)]);
  assert.doesNotMatch(refused.out, /pair: head was/, "`head` is still not compared, whatever the record claims");

  // AND THE SAME WITH A LIST THAT CLAIMS NOTHING AT ALL: an empty list is not an exemption either.
  writeFileSync(pair.json, `${JSON.stringify({ ...document, pair: { ...document.pair, comparedFields: [] } }, null, 2)}\n`);
  const empty = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, pair: movedContent });
  assertRefused(empty, 7, [/pair: headTreeHash was/]);
});

test("S15: a record SURVIVES ITS OWN PUBLICATION — committing the evidence moves the pair's head, and nothing it is compared on", (t) => {
  // THE DEFECT THIS UNIT FIXES, measured on a REAL pair repository. `certify` writes its record INTO the
  // pair, so the act of publishing a record moves the head the record names — and re-certifying cannot
  // fix it, because re-certifying would write a record naming the PRE-commit head and committing that
  // record would move it again. There is no fixpoint; a record that cannot survive being written down is
  // not a record. So the pair is compared on its CONTENT, and this case is that invariant.
  const root = mkdtempSync(path.join(os.tmpdir(), "citation-fixpoint-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  mkdirSync(path.join(root, "scenarios"), { recursive: true });
  writeFileSync(path.join(root, "scenarios", "the-case.test.mjs"), "export const theCase = 1;\n");
  git("add", ".");
  git("commit", "-q", "-m", "the case lives in the pair");
  const headBefore = git("rev-parse", "HEAD");

  const excluded = { excludePaths: ["evidence"] };
  const recordedPair = treeIdentity(PAIR_NAME, root, excluded);
  const pair = writePair(root, { pair: recordedPair });

  const before = citation([], { env: { CITATION_CERTIFICATE: pair.json }, pair: recordedPair });
  assert.equal(before.code, 0, `a fresh record must be citable: ${before.out}${before.err}`);
  assert.equal(before.last, CITABLE_LINE);

  // PUBLISH IT — the plain act of committing a record into the pair, which is what the pair is for.
  git("add", "evidence");
  git("commit", "-q", "-m", "evidence: two-agents");
  assert.notEqual(git("rev-parse", "HEAD"), headBefore, "committing the record DOES move the pair's head: the premise of the defect");

  const afterPair = treeIdentity(PAIR_NAME, root, excluded);
  assert.notEqual(afterPair.head, recordedPair.head, "so the head the record names is now a different sha");
  for (const field of ["diffHash", "untracked", "untrackedDigest"]) {
    assert.equal(afterPair[field], recordedPair[field], `${field} is a compared field of the pair and it did not move`);
  }
  if ("headTreeHash" in recordedPair) {
    assert.equal(
      afterPair.headTreeHash,
      recordedPair.headTreeHash,
      "headTreeHash is the pair's CONTENT, and the record's own bytes are excluded from it",
    );
  }

  // THE INVARIANT, through the program's own door: the record is STILL CITABLE after being committed.
  const after = citation([], { env: { CITATION_CERTIFICATE: pair.json }, pair: afterPair });
  assert.equal(after.code, 0, `a record must survive its own publication: ${after.out}${after.err}`);
  assert.equal(after.last, CITABLE_LINE);
});

test("S5: the ORDER is part of the rule — a record failing two checks names the EARLIER one", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { scenarioExit: 1, mode: MODE_WORKING_TREE, identities: LOCAL() });
  // Fails check 3 (verdict), check 4 (machinery) and check 5 (no --local-only) at once.
  const result = citation([], {
    watch: pair.directory,
    env: { CITATION_CERTIFICATE: pair.json },
    identities: [component("backend", "1".repeat(40)), component("frontend", "2".repeat(40))],
    machinery: () => ({ same: false, head: HEAD_NOW, detail: "it is not this checkout's HEAD" }),
  });
  assertRefused(result, 3, [/NOT CERTIFIED/]);
  assert.doesNotMatch(result.out, /^REFUSED [4567]\./m);
  assert.doesNotMatch(result.out, /^PASS 3\./m, "the checks after the failing one are not run, so they print nothing");

  // Check 1 precedes check 2: a file that does not exist is refused as a missing record, not as a
  // hash mismatch.
  const missing = citation(["--sha256", "sha256:00"], { watch: path.join(root, "evidence"), env: { CITATION_CERTIFICATE: path.join(root, "evidence", "none", "certificate.json") } });
  assertRefused(missing, 1, [/does not exist or cannot be read/]);
});

test("S5: a refusal KEEPS a PASS line for every check that ran, above the REFUSED line", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL() });
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: LOCAL() });
  assertRefused(result, 5, [new RegExp(LOCAL_ONLY_REASON.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))]);

  // THE BLOCK A HUMAN PASTES, in shape: how far the checks got, where they stopped, and the verdict.
  // The four checks before check 5 PASSED and the reader must be able to see that — a refusal whose
  // block began at `REFUSED 5.` would silently hide that the record was readable, its hash matched, its
  // verdict was green and its machinery was here.
  const shape = result.lines.map((line) => line.match(/^(?:PASS|REFUSED) \d\./)?.[0] ?? "verdict");
  assert.deepEqual(shape, ["PASS 1.", "PASS 2.", "PASS 3.", "PASS 4.", "REFUSED 5.", "verdict"]);

  // THE OTHER HALF, without which the rule could be "print a line for every check" instead of "for
  // every check that RAN": a record that cannot be read has no PASS lines at all, because none ran.
  const unreadable = citation([], {
    watch: path.join(root, "evidence"),
    env: { CITATION_CERTIFICATE: path.join(root, "evidence", "none", "certificate.json") },
  });
  assertRefused(unreadable, 1, [/does not exist or cannot be read/]);
  const nothingRan = unreadable.lines.map((line) => line.match(/^(?:PASS|REFUSED) \d\./)?.[0] ?? "verdict");
  assert.deepEqual(nothingRan, ["REFUSED 1.", "verdict"], "no check passed, so no PASS line is printed");
});

test("S5: a tool.commit that is not a sha is refused BEFORE git is invoked at all", (t) => {
  // `dir` DOES NOT EXIST. If the guard ran after a `git rev-parse`, that call would throw and this case
  // would fail with a git error instead of the guard's own sentence — so an answer here IS the proof
  // that nothing was spawned. A record is a file this program did not write, so a value that looks like
  // an option (`--output=/tmp/pwn`) must never reach a git command line.
  const nowhere = path.join(os.tmpdir(), "citation-no-such-checkout");
  assert.equal(existsSync(nowhere), false, "the fixture directory must not exist, or the proof is void");
  for (const commit of ["--output=/tmp/pwn", "-x", "HEAD; echo pwned", "zzzzzzz", "", " HEAD", "../HEAD"]) {
    const answer = machineryOf(commit, { dir: nowhere });
    assert.equal(answer.same, false, `'${commit}' must not be this HEAD`);
    assert.equal(answer.head, "(not read)", `'${commit}': no HEAD was read, so the answer must not claim one`);
    assert.match(answer.detail, /is not a commit sha/, `'${commit}' is refused as its own state`);
    assert.match(answer.detail, /git was not invoked/, `'${commit}': the guard runs before git, and says so`);
  }

  // And through the program's own door, with the REAL machinery reader and no injection: the record's
  // `--output=/tmp/pwn` is refused as a bad sha, and no file appears where a git option would have put it.
  const root = scratchRoot(t);
  const pair = writePair(root, { tool: { commit: "--output=/tmp/pwn", branch: "main" } });
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, machinery: null });
  assertRefused(result, 4, [/--output=\/tmp\/pwn/, /is not a commit sha/]);
  assert.equal(existsSync("/tmp/pwn"), false, "a value from a record was never handed to git");
});

// ---------------------------------------------------------------------------------------
// S5(c) — the real machinery check (an EQUALITY with this HEAD), on a scratch repository
// ---------------------------------------------------------------------------------------

test("S5: tool.commit must EQUAL HEAD — a scratch repository, one commit later (an ancestry rule would have permitted it)", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "citation-git-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "machinery.mjs"), "export const version = 1;\n");
  git("add", "machinery.mjs");
  git("commit", "-q", "-m", "the machinery the record names");
  const recorded = git("rev-parse", "HEAD");

  const atHead = machineryOf(recorded, { dir: directory });
  assert.equal(atHead.same, true, `at ${recorded} the record's own commit IS this HEAD`);
  assert.equal(atHead.head, recorded);

  // ONE COMMIT LATER, and the machinery is a DIFFERENT sha. THIS IS THE CASE THE ANCESTRY RULE ALLOWED:
  // the commit below descends from `recorded`, so `merge-base --is-ancestor` would have said YES — and a
  // record cannot outlive the code that produced it, so the answer here must be NO.
  writeFileSync(path.join(directory, "machinery.mjs"), "export const version = 2;\n");
  git("add", "machinery.mjs");
  git("commit", "-q", "-m", "a later commit that REWRITES what the machinery does");
  const later = git("rev-parse", "HEAD");
  assert.notEqual(later, recorded);
  assert.doesNotThrow(
    () => execFileSync("git", ["-C", directory, "merge-base", "--is-ancestor", recorded, "HEAD"], { stdio: ["ignore", "pipe", "pipe"] }),
    "the ancestry rule would have ANSWERED YES here — which is the sentence this case exists to pin",
  );

  const moved = machineryOf(recorded, { dir: directory });
  assert.equal(moved.same, false, "the recorded machinery is NOT this HEAD, though it is an ancestor of it");
  assert.equal(moved.head, later);

  // The whole check, through the module's own door, with the REAL reader and the real checkout.
  const root = mkdtempSync(path.join(os.tmpdir(), "citation-real-machinery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pair = writePair(root, { tool: { commit: recorded, branch: "main" } });
  const result = citation([], {
    watch: pair.directory,
    env: { CITATION_CERTIFICATE: pair.json },
    machinery: (commit) => machineryOf(commit, { dir: directory }),
  });
  assertRefused(result, 4, [new RegExp(recorded), new RegExp(later), /DIFFERENT sha/, /cannot outlive the code that produced it/]);
});

// ---------------------------------------------------------------------------------------
// The exit codes: 2 is THIS PROGRAM'S OWN MISUSE, and nothing was measured
// ---------------------------------------------------------------------------------------

test("S5/S7: a malformed invocation is misuse (2) and prints no block at all", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root);
  const cases = [
    { argv: [], env: {}, pattern: /--certificate <path> is required/ },
    { argv: ["--certificate"], env: {}, pattern: /'--certificate' needs a value/ },
    { argv: ["--certificate", pair.json, "--nonsense"], env: {}, pattern: /'--nonsense' is not an argument/ },
    { argv: [pair.json], env: {}, pattern: /unexpected argument/ },
    { argv: ["--certificate", pair.json, "--local-only=1"], env: {}, pattern: /takes no value/ },
    { argv: ["--certificate", pair.json, "--certificate", pair.json], env: {}, pattern: /given twice/ },
  ];
  for (const one of cases) {
    const result = citation(one.argv, { watch: pair.directory, env: one.env });
    assert.equal(result.code, 2, `'${one.argv.join(" ")}' must be misuse: ${result.out || result.err}`);
    assert.equal(result.out, "", "nothing was measured, so no PASS/REFUSED block was printed");
    assert.match(result.err, one.pattern);
  }
});

// ---------------------------------------------------------------------------------------
// S7/S8 — the surface: the CLI's flags, its required value, and one sentence of five verbs
// ---------------------------------------------------------------------------------------

test("S7: the CLI parses citation's flags into the environment the recipe reads, and requires --certificate", () => {
  const dispatch = parse(["citation", "--certificate", "/tmp/record.json", "--local-only"]);
  assert.equal(dispatch.kind, "dispatch");
  assert.equal(dispatch.command.name, "citation");
  assert.equal(dispatch.command.target, "citation");
  // NO misuse claim, for the reason `certify` states: GNU make reports every failed recipe as 2.
  assert.equal(dispatch.command.refusalIsMisuse, undefined);
  assert.equal(dispatch.env.CITATION_CERTIFICATE, "/tmp/record.json");
  assert.equal(dispatch.env.CITATION_LOCAL_ONLY, "1");
  assert.equal("CITATION_SHA256" in dispatch.env, false);

  assert.equal(parse(["citation", "--certificate=/tmp/record.json", "--sha256", "sha256:abc"]).env.CITATION_SHA256, "sha256:abc");
  assert.throws(() => parse(["citation"]), /needs --certificate <path>/);
  assert.throws(() => parse(["citation", "--certificate"]), /needs a value/);
  assert.throws(() => parse(["citation", "--certificate", "/x", "--local-only=1"]), /takes no value/);
  assert.throws(() => parse(["citation", "--certificate", "/x", "--working-tree"]), /does not take '--working-tree'/);
});

test("S7: through the CLI, a missing --certificate starts NOTHING, and a citation that REFUSED is exit 1", async () => {
  const calls = [];
  const out = [];
  const err = [];
  const misuse = await cliMain(["citation"], {
    out: { write: (chunk) => out.push(chunk) },
    err: { write: (chunk) => err.push(chunk) },
    env: {},
    run: (call) => {
      calls.push(call);
      return { status: 0 };
    },
  });
  assert.equal(misuse, 2, err.join(""));
  assert.equal(calls.length, 0, "a missing --certificate must not reach make, and must not reach citation either");
  assert.equal(out.join(""), "", "nothing was started, so nothing was printed");
  assert.match(err.join(""), /citation needs --certificate <path>/);
  assert.match(err.join(""), /nothing was started/);

  // The recipe reports any failed step as exit 2 (GNU make's habit). A citation that READ a record and
  // refused it is a verdict, so the CLI must report 1 and must not call it REFUSED-by-misuse.
  const callsAfter = [];
  const errAfter = [];
  const refused = await cliMain(["citation", "--certificate", "/tmp/record.json"], {
    out: { write: () => {} },
    err: { write: (chunk) => errAfter.push(chunk) },
    env: {},
    run: (call) => {
      callsAfter.push(call);
      return { status: 2 };
    },
  });
  assert.equal(refused, 1, errAfter.join(""));
  assert.equal(callsAfter.length, 1);
  assert.equal(callsAfter[0].args.join(" "), "--no-print-directory citation");
  assert.doesNotMatch(errAfter.join(""), /REFUSED/, "a verdict is not folded into a misuse refusal");
  assert.match(errAfter.join(""), /That is exit 1, not 2/);
});

test("S8: the index page lists six verbs in one sentence, and citation's page says what it guarantees and what it does not", () => {
  const index = helpText();
  assert.match(
    index,
    /^testenv — check whether the pair is apt, bring the stack up, run ONE multi-repository scenario, certify what it tested, cite the record, and take it down$/m,
    "the first line is ONE sentence naming all six verbs",
  );
  const listed = index.split("\n").filter((line) => /^ {4}\.\/bin\/testenv \w+/.test(line)).map((line) => line.trim().split(/\s+/)[1]);
  assert.deepEqual(listed, ["doctor", "up", "scenario", "certify", "citation", "down"], "six verbs, in the order they are used");

  const page = commandHelp(parse(["citation", "--help"]).command);
  assert.match(page, /make target: citation/);
  // The guarantees state the seven checks AND their order, the human's flag, and the publishable half.
  assert.match(page, /SEVEN CHECKS IN THIS ORDER/);
  for (const subject of ["schema", "sha256", "CERTIFIED", "EQUALS", "--local-only", "scripts/image-door.sh", "untrackedDigest", "headTreeHash", "pair"]) {
    assert.ok(page.includes(subject), `the page names ${subject} as one of the checks`);
  }
  assert.doesNotMatch(page, /\bancestor\b/, "the page never calls the rule an ancestry rule: the equality replaced it");
  assert.match(page, /identity changed/i, "and a record of an older schema is refused for a named reason");
  assert.match(page, /re-certify/i, "with its remedy, not just its diagnosis");
  assert.match(page, /survive its own publication/i, "the page states why the pair is compared by content");
  assert.match(page, /the claim is theirs/);
  assert.match(page, /publishable[\s\S]*compared in BOTH modes/);
  // And the doesNot half: three things it explicitly refuses to be. The half about images MOVED with the
  // check: the old sentence said it does not re-read the images at all, which this unit made false.
  assert.match(page, /does not re-run the scenario/);
  assert.match(page, /re-reads NEITHER the stamps NOR the bytes/);
  assert.match(page, /still on this host/);
  assert.match(page, /only whether this record may be cited TODAY/);
});

// ---------------------------------------------------------------------------------------
// PRESERVE — the verbs that existed before this one keep their own behaviour
// ---------------------------------------------------------------------------------------

test("PRESERVE: up, scenario, certify and down parse and dispatch exactly as they did", () => {
  assert.equal(parse(["up"]).command.target, "up");
  assert.equal(parse(["scenario", "--scenario", "the-one-case"]).env.SCENARIO, "the-one-case");
  const certify = parse(["certify", "--feature", "two-agents", "--working-tree"]);
  assert.equal(certify.env.CERTIFY_FEATURE, "two-agents");
  assert.equal(certify.env.CERTIFY_WORKING_TREE, "1");
  assert.equal(parse(["down"]).command.target, "down");
  // A flag exists once and is refused per command: `up` does not take citation's flags, and an
  // unknown flag is still answered with the flag list.
  assert.throws(() => parse(["up", "--certificate", "/x"]), /does not take '--certificate'/);
  assert.throws(() => parse(["up", "--nonsense"]), /is not a flag/);
  assert.throws(() => parse(["upx"]), /is not a command/);
});

// ---------------------------------------------------------------------------------------
// THE TWO DURABLE PROBES the independent re-verification handed back with COMMITTABLE
// ---------------------------------------------------------------------------------------

test("S5: the PAGE door — a .txt names a LOCAL-ONLY record, and the refusal still shows PASS 1..4 above REFUSED 5", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL() });
  // The human names the PAGE; the bytes hashed are the page's and the facts are its sibling's. A
  // refusal must keep the same shape through this door as through the JSON one — six lines, no more.
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.txt }, identities: LOCAL() });

  assert.equal(result.code, 1, result.out + result.err);
  assert.equal(result.err, "", "a verdict's block is ONE stream");
  assert.equal(result.lines.length, 6, `four PASS lines, the REFUSED line and the verdict: ${result.out}`);
  assert.deepEqual(
    result.lines.map((line) => line.match(/^(?:PASS|REFUSED) \d\./)?.[0] ?? "verdict"),
    ["PASS 1.", "PASS 2.", "PASS 3.", "PASS 4.", "REFUSED 5.", "verdict"],
  );
  assert.match(result.lines[0], /certificate\.json/, "PASS 1 names the sibling it took its facts from");
  assert.match(result.last, /^citation: REFUSED - /);
});

test("S6: the DISCLOSED LIMIT is true — the identity binds untracked CONTENT, and NOT a file's mode or timestamps", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "citation-limit-real-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "file.txt"), "committed bytes\n");
  git("add", "file.txt");
  git("commit", "-q", "-m", "the bytes");
  writeFileSync(path.join(directory, "untracked.txt"), "first bytes\n");

  const recorded = treeIdentity("backend", directory);
  assert.equal(recorded.untracked, 1);

  // EDIT the bytes of the file that is ALREADY untracked. The path is the same and the count is the
  // same, and `diffHash` does not move either — but the IDENTITY DOES, because `untrackedDigest` binds
  // the content. This is the hole that used to be disclosed here; it is closed, and the comparison
  // sees it, which is the half that matters.
  writeFileSync(path.join(directory, "untracked.txt"), "completely different bytes\n");
  const afterEdit = treeIdentity("backend", directory);

  assert.equal(afterEdit.head, recorded.head, "the tracked HEAD is the same");
  assert.equal(afterEdit.diffHash, recorded.diffHash, "no tracked diff moved");
  assert.equal(afterEdit.untracked, recorded.untracked, "the count is the same");
  assert.notEqual(afterEdit.untrackedDigest, recorded.untrackedDigest, "the digest DID move: the content is bound");
  const problems = compareIdentities([recorded], [afterEdit]);
  assert.equal(problems.length, 1, `exactly one difference, and it is the digest: ${problems.join("; ")}`);
  assert.match(problems[0], /^backend: untrackedDigest was sha256:[0-9a-f]{64} in the record and is now sha256:[0-9a-f]{64}$/);

  // WHAT IS STILL NOT BOUND, and is what the record now discloses under that id: a file's MODE and
  // timestamps. Git's blob hash is content, so a mode-only change to an untracked file moves nothing.
  const modeOnly = path.join(directory, "untracked.txt");
  execFileSync("chmod", ["600", modeOnly]);
  const afterMode = treeIdentity("backend", directory);
  assert.equal(afterMode.untrackedDigest, afterEdit.untrackedDigest, "a mode is not content");
  const entry = NOT_COVERED.find((item) => item.id === "untracked-contents");
  assert.ok(entry !== undefined, "the record still discloses what is not bound, under a stable id");
  assert.match(entry.text, /MODE/);
  assert.match(entry.text, /untrackedDigest/);
});

// ---------------------------------------------------------------------------------------
// S3/D6 — a LOCAL-ONLY record must still HAVE the bytes it names, and a publishable one
// never asks the daemon at all
// ---------------------------------------------------------------------------------------

/** A recorded id that is NOT on this host: the missing subject of every refusal below. */
const MISSING_IMAGE_ID = `sha256:${"b".repeat(64)}`;

/** A path as a regex, so a refusal's own sentence about a file can be asserted literally. */
const literal = (text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

test("S3/D6(a): a LOCAL-ONLY record whose recorded image is GONE is REFUSED at 6, naming the FULL missing id (1)", (t) => {
  const root = scratchRoot(t);
  const recorded = { ...RECORDED_IMAGE, id: MISSING_IMAGE_ID };
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL(), images: [recorded] });
  const result = citation(["--local-only"], {
    watch: pair.directory,
    env: { CITATION_CERTIFICATE: pair.json },
    identities: LOCAL(),
    imageOnHost: (id) =>
      id === MISSING_IMAGE_ID
        ? { present: false, heard: `'${id}' is not an image — no image, container, volume or network carries that name here, and this door acts on IMAGES only` }
        : { present: true, heard: id },
  });

  assertRefused(result, 6, [
    /LOCAL-ONLY/,
    literal(MISSING_IMAGE_ID),
    /cannot be rebuilt by anyone, ever/,
    /verifies nothing/,
  ]);
  // THE ID IN FULL — not a tag, not a prefix: a reader who has to find out which image is gone must be
  // able to paste what the refusal printed. The door's own sentence travels beside it, unre-worded.
  const line = result.lines.find((one) => one.startsWith("REFUSED 6."));
  assert.ok(line.includes(MISSING_IMAGE_ID), `the missing id is printed in full: ${line}`);
  assert.match(line, /is not an image/, "and the door's own sentence says why it is not here");
  // THE POSITION IS PART OF THE RULE: the checks before it ran, and the tree comparison never did.
  assert.deepEqual(
    result.lines.map((one) => one.match(/^(?:PASS|REFUSED) \d\./)?.[0] ?? "verdict"),
    ["PASS 1.", "PASS 2.", "PASS 3.", "PASS 4.", "PASS 5.", "REFUSED 6.", "verdict"],
  );
  // The daemon was asked about the recorded id and about nothing else.
  assert.deepEqual(result.imageCalls, [MISSING_IMAGE_ID]);
  assert.doesNotMatch(result.out, /^PASS 7\./m, "a record whose bytes are gone never reaches the tree check");
});

test("S3/D6(b): every image a LOCAL-ONLY record names is on this host — PASS 6, and the TREE comparison is check 7", (t) => {
  const root = scratchRoot(t);
  // ONE COMPONENT, TWO SERVICES, ONE IMAGE — recorded as two entries with one id, exactly as `certify`
  // writes it. The second image belongs to the other component.
  const second = { ...RECORDED_IMAGE, component: "frontend", image: "testenv/agentdoc-web:eb5a430c5dcd-e3b0c44298fc1c14", id: `sha256:${"c".repeat(64)}` };
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL(), images: [RECORDED_IMAGE, RECORDED_IMAGE, second] });

  const citable = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: LOCAL() });
  assert.equal(citable.code, 0, citable.out + citable.err);
  assert.equal(citable.last, CITABLE_LINE);
  assert.match(citable.out, /^PASS 6\..*still on this host/m, "the presence of the bytes is stated as its own PASS");
  assert.match(citable.out, /^PASS 7\./m, "the tree comparison is check 7 now, and it RAN");
  assert.deepEqual(citable.imageCalls, [RECORDED_IMAGE.id, second.id], "each NAMED id is asked about ONCE, and only those");

  // AND THE TREE CHECK KEEPS ITS OWN FINDING UNDER ITS NEW NUMBER: drift is REFUSED 7, never 6.
  const moved = LOCAL();
  moved[0] = { ...moved[0], diffHash: "sha256:9999999999999999" };
  const drifted = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: moved });
  assertRefused(drifted, 7, [/backend/, new RegExp(BACKEND_DIRTY), /sha256:9999999999999999/]);
  assert.match(drifted.out, /^PASS 6\./m, "the image check PASSED, so the refusal is the tree's — and it says 7");
});

test("S3/D6(c): a PUBLISHABLE record does not depend on the local daemon at all — PASS 6 says so and the reader is NEVER called", (t) => {
  const root = scratchRoot(t);
  // The record NAMES images and they are still not consulted: the claim of a publishable record is the
  // two commit SHAs, and a local image is not part of what it asserts.
  const pair = writePair(root, { images: [RECORDED_IMAGE] });
  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });
  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.last, CITABLE_LINE);
  assert.match(result.out, /^PASS 6\..*local daemon was NOT consulted/m);
  assert.deepEqual(result.imageCalls, [], "the count is 0: a publishable record asks the daemon NOTHING");
  assert.match(result.out, /^PASS 7\./m, "and the pair's tree comparison is check 7, which still runs");

  // THE SAME, ON A HOST WITH NO IMAGE AT ALL: the injected reader refuses everything, and it is never
  // reached — which is what "does not depend on the local daemon" means, measured instead of stated.
  const nothingHere = citation([], {
    watch: pair.directory,
    env: { CITATION_CERTIFICATE: pair.json },
    imageOnHost: () => ({ present: false, heard: "no image of any kind is here" }),
  });
  assert.equal(nothingHere.code, 0, `a publishable record must not consult the daemon: ${nothingHere.out}${nothingHere.err}`);
  assert.equal(nothingHere.last, CITABLE_LINE);
  assert.deepEqual(nothingHere.imageCalls, []);
});

test("S3/D6(d): a LOCAL-ONLY record that names NO image is REFUSED at 6 — 'nothing to check' is not a pass", (t) => {
  const root = scratchRoot(t);

  // (i) AN EMPTY images ARRAY.
  const empty = writePair(root, { feature: "no-images-empty", mode: MODE_WORKING_TREE, identities: LOCAL(), images: [] });
  const emptyResult = citation(["--local-only"], { watch: empty.directory, env: { CITATION_CERTIFICATE: empty.json }, identities: LOCAL() });
  assertRefused(emptyResult, 6, [/LOCAL-ONLY/, /names NO image/, /its images array is empty/, /verifies nothing/]);
  assert.match(emptyResult.lines.find((one) => one.startsWith("REFUSED 6.")), literal(empty.json), "the refusal names the record");
  assert.deepEqual(emptyResult.imageCalls, [], "a record that names nothing has nothing to ask about");

  // (ii) NO images ARRAY AT ALL — a different state, the same refusal, said in its own words.
  const absent = writePair(root, { feature: "no-images-absent", mode: MODE_WORKING_TREE, identities: LOCAL(), images: [] });
  const document = JSON.parse(readFileSync(absent.json, "utf8"));
  delete document.images;
  writeFileSync(absent.json, `${JSON.stringify(document, null, 2)}\n`);
  const absentResult = citation(["--local-only"], { watch: absent.directory, env: { CITATION_CERTIFICATE: absent.json }, identities: LOCAL() });
  assertRefused(absentResult, 6, [/names NO image/, /carries no images array at all/]);
  assert.deepEqual(absentResult.imageCalls, []);

  // (iii) ENTRIES THAT CARRY NO ID: an array is not a name either, so this cannot slip past as "there
  // was something to look at". A record edited to drop ids would otherwise buy itself a citation.
  const idless = writePair(root, { feature: "no-images-idless", mode: MODE_WORKING_TREE, identities: LOCAL(), images: [{ component: "backend", image: "testenv/llmwiki:local" }] });
  const idlessResult = citation(["--local-only"], { watch: idless.directory, env: { CITATION_CERTIFICATE: idless.json }, identities: LOCAL() });
  assertRefused(idlessResult, 6, [/names NO image/, /no entry of its images array carries an id/]);
  assert.deepEqual(idlessResult.imageCalls, []);
});

test("S3/D6(e): a PUBLISHABLE record with NO images array is NOT a refusal — its claim is the two SHAs", (t) => {
  const root = scratchRoot(t);
  const pair = writePair(root, { images: [] });
  const document = JSON.parse(readFileSync(pair.json, "utf8"));
  delete document.images;
  writeFileSync(pair.json, `${JSON.stringify(document, null, 2)}\n`);

  const result = citation([], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json } });
  assert.equal(result.code, 0, result.out + result.err);
  assert.equal(result.last, CITABLE_LINE);
  assert.match(result.out, /^PASS 6\..*names no image at all/m, "the PASS line says it, so a reader is not left guessing");
  assert.match(result.out, /not a refusal here/);
  assert.match(result.out, /^PASS 7\./m, "and check 7 still runs: the pair is compared in both modes");
  assert.deepEqual(result.imageCalls, []);
});

test("S3/D6(f): an id that cannot be handed to the door is REFUSED at 6, not thrown", (t) => {
  const root = scratchRoot(t);
  // A NUL byte inside an id is reachable only through a hand-edited or corrupted record, and it is the
  // one shape that made the door call itself throw: `spawnSync` refuses an argument carrying a null
  // byte, the exception escaped `main()`, and the reader got NO refusal and NO verdict. A value the
  // process cannot even hand to the door is a FINDING ABOUT THE RECORD, so it is refused at check 6.
  const malformed = `sha256:${"a".repeat(10)}\u0000${"b".repeat(10)}`;
  const pair = writePair(root, { mode: MODE_WORKING_TREE, identities: LOCAL(), images: [{ ...RECORDED_IMAGE, id: malformed }] });
  assert.equal(JSON.parse(readFileSync(pair.json, "utf8")).images[0].id, malformed, "the NUL byte survives into the record on disk");

  const result = citation(["--local-only"], { watch: pair.directory, env: { CITATION_CERTIFICATE: pair.json }, identities: LOCAL() });

  // THE DECISIVE ASSERTION: the program ANSWERS about the record instead of dying — exit 1, a REFUSED
  // line at check 6, and a verdict line a human can paste.
  assertRefused(result, 6, [/MALFORMED/, /NOT valid image ids/, /re-certified/]);
  const line = result.lines.find((one) => one.startsWith("REFUSED 6."));
  assert.ok(line.includes("\\u0000"), `the offending byte is printed ESCAPED, so the line is readable: ${line}`);
  assert.doesNotMatch(`${result.out}${result.err}`, /\u0000/, "no raw control byte reaches the terminal");
  assert.doesNotMatch(`${result.out}${result.err}`, /null bytes|TypeError/, "nothing crashed: no spawnSync error text anywhere");
  assert.deepEqual(result.imageCalls, [], "a value that cannot be an id is never handed to the door");
  // A MALFORMED id is NOT the same claim as an ABSENT image, and the refusal says which of the two it
  // is — an absence is bytes this host no longer holds, and this is a value that cannot be looked up.
  assert.match(result.out, /ABSENT image/);
  assert.doesNotMatch(result.out, /^PASS 7\./m, "the tree comparison never ran");
});
