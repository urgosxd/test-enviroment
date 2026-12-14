#!/usr/bin/env node
/**
 * @file scripts/citation.mjs
 * @description MAY THIS RECORD BE CITED TODAY: six checks, in order, one line each, and one verdict.
 *
 * ## The question, and why it is not the same question `certify` answers
 *
 * `scripts/certify.mjs` WRITES a record: these bytes of these two components brought the stack up and
 * the one scenario exited with this code. That was true when it was measured. A record is evidence
 * only while what it names still exists, so the question a reader actually has — can I quote this
 * today, in a report, about this code? — is a SECOND question, and this file is its only owner.
 *
 * Six checks, IN THIS ORDER, each printing a PASS or a REFUSED line that names its own subject, so the
 * whole block is readable evidence and the last line is the verdict alone:
 *
 *   1. the file exists, is readable, and is a record THIS repository can read — a JSON document whose
 *      schema id is the one `certify` writes (imported, never re-spelled). A record whose schema is NOT
 *      that one is refused with ONE sentence naming the schema found, the schema written, and what
 *      changed (the subject's identity), so a reader knows the remedy is to re-certify — never a clause
 *      accumulated per old version, and never a silent comparison of two formats that mean different
 *      things by the same field. Naming a record's `certificate.txt` reads ITS bytes for the hash check
 *      but takes the FACTS from the `certificate.json` beside it, and refuses when there is no
 *      sibling: a record is a PAIR, and citing half of one is not citing a record.
 *   2. `--sha256`, when given, equals the sha256 of the bytes of the file the human NAMED. The
 *      `sha256:` prefix is OPTIONAL and is normalised before the comparison, so a bare 64-hex value
 *      is the same claim as the prefixed one; a real mismatch prints the two values so they cannot
 *      be read as the same string. When it is not given, the file's sha256 is printed as a PASS line,
 *      so the act is still reproducible by whoever reads the report.
 *   3. the verdict is `CERTIFIED`.
 *   4. the record's `tool.commit` EQUALS this core repository's HEAD. EQUALS, not "is an ancestor":
 *      under an ancestor rule a later commit that REWRITES what the machinery does leaves every
 *      earlier record citable, and a certificate would then outlive the code that produced it — the
 *      failure this repository was shut down once for. So the comparison is one equality and one
 *      refusal naming both shas.
 *   5. a record marked `LOCAL-ONLY` is citable ONLY when the human passed `--local-only` in this SAME
 *      act. The refusal names the record's own reason sentence and says whose flag this is: the CLAIM
 *      is the human's to make, this program never adds the flag, and the record that it was made is
 *      the tool's. That split is the whole point — a gate that adds the flag for you has agreed with
 *      you, and this one never agrees.
 *   6. the recorded identities must still be the identities here: the PAIR's identity is compared in
 *      BOTH modes, and both components' identities are compared as well when the record is
 *      LOCAL-ONLY, and any difference is a refusal naming the tree, the recorded value and the
 *      current value.
 *
 * ## Why check 6 compares the PAIR in both modes, and the components only for LOCAL-ONLY
 *
 * A component's commits are immutable and still exist wherever the working trees have gone since, so
 * a publishable record of two commit SHAs is not invalidated by where those trees are now. The PAIR is
 * different: it is where the ASSERTION lives — the case file the certificate is about — so a citation
 * has to know the case has not moved, in either mode. That asymmetry is the reason the pair is
 * compared twice where the components are compared once.
 *
 * ## Why the pair is compared by CONTENT and the components by their HEAD
 *
 * The two comparisons do not read the same fields, and the difference is one field: a component is
 * compared on `head`, the pair on `headTreeHash`. The reason is written where the constants live
 * (`scripts/certify.mjs`'s `COMPONENT_COMPARED_FIELDS` and `PAIR_COMPARED_FIELDS`) and stated again in
 * every refusal about the pair, because it is the whole point of this check: this toolbox writes its
 * record INTO the pair, so committing a record moves the pair's HEAD, and a pair identity built on that
 * head would make a record uncitable the moment it was committed. A record must survive its own
 * publication. `headTreeHash` is the CONTENT of the pair's HEAD, which does not move when the record is
 * committed and does move when a byte of the case file does — including a COMMITTED rewrite, which
 * leaves a clean tree, an empty tracked diff and an empty untracked set, and which nothing else here
 * could see.
 *
 * ## Why check 6 compares the UNTRACKED DIGEST, and not just `head` and `diffHash`
 *
 * This was the one field a reader would leave out, and leaving it out produces a false CITABLE. An
 * untracked file that the build reads moves NO tracked diff: `git diff HEAD` is byte-identical, so
 * `head` and `diffHash` both stay equal while the bytes under test have changed. A comparison of those
 * two fields alone would therefore declare "the bytes have not moved" about bytes that moved — the
 * exact false green this feature exists to prevent, sitting inside the check meant to prevent it. So
 * `untracked` (the count, for a reader) and `untrackedDigest` (the paths and their CONTENTS) are part
 * of the comparison, and a case where an already-untracked file is edited pins it.
 *
 * ## It never writes
 *
 * Not the record, not a log, not a marker: citing a record is a READ. Every case in
 * `scripts/citation.test.mjs` asserts the record's bytes AND the pair directory's file list are
 * unchanged afterwards, so this promise is measured rather than stated.
 *
 * ## Inputs
 *
 *   node scripts/citation.mjs --certificate PATH [--sha256 HASH] [--local-only]
 *
 * Directly, the inputs are flags. Through `./bin/testenv`, `scripts/cli.mjs` validates the same three
 * flags BEFORE a child process exists and puts them on the environment the recipe reads
 * (`CITATION_CERTIFICATE`, `CITATION_SHA256`, `CITATION_LOCAL_ONLY`), exactly as it does for
 * `certify`. Flags win over the environment; a flag never arrives with an empty value.
 *
 * ## Output, and which stream it goes on
 *
 * ONE block on stdout: a `PASS n.` line for every check that RAN, then — when one refuses — the
 * `REFUSED n.` line that stopped the sequence, then the verdict. The block IS the evidence a human
 * pastes into a report, so a refusal split across two streams would be a refusal a reader has to
 * reassemble. THE PASS LINES ABOVE A REFUSAL ARE THE POINT OF THE REFUSAL: `PASS 1..4` above a
 * `REFUSED 5.` says the record was readable, its hash matched, its verdict was green and its machinery
 * was here, and that it was the LOCAL-ONLY claim that stopped it — which is a different finding from a
 * record that could not be read at all (that block is the REFUSED line and the verdict, nothing above).
 * The exit code carries the decision for a machine. A MALFORMED invocation (a missing `--certificate`,
 * an unknown argument, `--local-only=1`) is the exception: it printed no block, measured nothing, and
 * goes to stderr as usage.
 *
 * ## Exit codes
 *
 *   0  CITABLE: every check passed, including check 6 for a LOCAL-ONLY record
 *   1  REFUSED: a MEASURED decision about the record — one of the six, named
 *   2  THIS PROGRAM'S OWN MISUSE, and nothing was measured: an unknown argument, a flag without its
 *      value, `--certificate` absent when invoked directly
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// THE SCHEMA ID IS ONE DEFINITION. `certify` writes it and this file reads it, so it is IMPORTED: a
// copy of the string here would be a second promise about one format, and the two would drift on the
// day the format moved. The reason a LOCAL-ONLY record exists is imported for the same reason — the
// refusal must name the record's OWN sentence, and this constant is where that sentence lives.
import { COMPONENT_COMPARED_FIELDS, LOCAL_ONLY_REASON, MODE_WORKING_TREE, PAIR_COMPARED_FIELDS, SCHEMA, pairIdentityNow } from "./certify.mjs";
import { withoutInheritedGitContext } from "./pack.mjs";
import { gitText, resolve, treeIdentity } from "./repositories.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The two file names of a record PAIR, as `scripts/certify.mjs`'s `writeEvidence` writes them.
 *
 * They are spelled here rather than imported because `certify` keeps no constant for them: inventing
 * one there and not using it would be a declaration nobody reads. The coupling is held by
 * `scripts/citation.test.mjs` instead, which builds every fixture with `certify`'s own
 * `composeRecord` and writes it through these same two names — a rename on either side goes red.
 */
const RECORD_JSON = "certificate.json";
const RECORD_TEXT = "certificate.txt";

/** The two verdicts this program prints, and the ONLY two. */
const CITABLE = "CITABLE";
const REFUSED = "REFUSED";

/** The verdict a record must carry for anything to be cited: `certify`'s own word, unchanged. */
const CERTIFIED = "CERTIFIED";

/**
 * A REFUSAL, carrying the check that raised it.
 *
 * `message` is the line the block prints (`REFUSED 3. …`) and `reason` is the verdict line's own
 * reason, so a human who pastes only `citation: REFUSED - …` still says what happened and why.
 */
class Refusal extends Error {
  constructor(check, reason, exitCode) {
    super(exitCode === 2 ? reason : `${REFUSED} ${check}. ${reason}`);
    this.name = "Refusal";
    this.check = check;
    this.reason = reason;
    this.exitCode = exitCode;
  }
}

/** Misuse: this program's own invocation was wrong, and NOTHING was measured. */
function misuse(reason) {
  return new Refusal(0, reason, 2);
}

/** A measured refusal about the record: exit 1, the check that raised it, and its own sentence. */
function refuse(check, reason) {
  return new Refusal(check, reason, 1);
}

function sha256(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

/**
 * A sha256 as a human may write it: `sha256:<hex>`, the BARE `<hex>`, and in EITHER case.
 *
 * The prefix is OPTIONAL and the hex is LOWERCASED before the comparison, because a sha256 is a hex
 * value and its case does not change it: refusing `1BC38700…` as a mismatch against the same value in
 * lowercase would be refusing a spelling, not a hash. Requiring the prefix once made the refusal
 * contradict itself — `--sha256 <hex> does not match the bytes of <file>, whose sha256 is
 * sha256:<hex>` printed one hash twice — so a value is read as one claim, normalised once, and only a
 * real difference refuses.
 *
 * @param {string} value the value the human gave
 * @returns {string} the same claim, written `sha256:<64 lowercase hex>`
 */
function normalizeSha256(value) {
  const text = String(value).trim();
  const hex = /^sha256:/i.test(text) ? text.slice("sha256:".length) : text;
  return `sha256:${hex.toLowerCase()}`;
}

function firstLine(error) {
  return String(error?.message ?? error).split("\n")[0];
}

// ---------------------------------------------------------------------------------------
// Check 4 — the machinery that produced the record must be the machinery here
// ---------------------------------------------------------------------------------------

/**
 * Does `commit` EQUAL this checkout's HEAD?
 *
 * ONE EQUALITY, and the reason is stated rather than assumed: under an ANCESTRY rule, a later commit
 * that rewrites what the machinery does leaves every earlier record citable, so a certificate can
 * outlive the code that produced it — which is the failure this repository was shut down once for.
 * The comparison is therefore `commit === HEAD` and nothing cleverer (no "these paths changed"
 * analysis, which would be an opinion about change instead of a fact about identity).
 *
 * A sha is required and a NON-sha is never passed to git: a record is a file this program did not
 * write in this process, so a value starting with `-` (`--output=/tmp/pwn`) must not become a git
 * option. The revision is validated BEFORE git is touched and refused as its own state, with nothing
 * spawned at all — which is why that answer reports its head as the literal `(not read)`: a value this
 * call never read must not travel through the block looking like one it did.
 *
 * @param {string} commit the record's `tool.commit`
 * @param {{dir?: string}} [options] injectable so the rule is proven on a scratch repo
 * @returns {{same: boolean, head: string, detail: string}} `detail` is a sentence fragment that says
 *   WHICH state it is in — not a sha, not this HEAD, or the same sha
 */
export function machineryOf(commit, { dir = ROOT } = {}) {
  // THE GUARD COMES FIRST, and the order is the whole guard: after `git rev-parse` this would refuse a
  // value git had already been handed, which is the injection this check exists to prevent.
  if (typeof commit !== "string" || !/^[0-9a-f]{7,40}$/i.test(commit)) {
    const shownCommit = typeof commit === "string" ? commit : String(commit ?? "");
    return {
      same: false,
      head: "(not read)",
      detail: `the record's tool.commit '${shownCommit}' is not a commit sha, so it cannot name the machinery that wrote it (git was not invoked: a value from a record never becomes a command-line argument)`,
    };
  }

  return withoutInheritedGitContext(() => {
    let headSha;
    try {
      headSha = gitText(dir, ["rev-parse", "HEAD"]);
    } catch (error) {
      return { same: false, head: "(unread)", detail: `this checkout's HEAD cannot be read (${firstLine(error)})` };
    }
    if (headSha.toLowerCase() === commit.toLowerCase()) {
      return { same: true, head: headSha, detail: `it IS this checkout's HEAD` };
    }
    return { same: false, head: headSha, detail: `it is not this checkout's HEAD` };
  });
}

// ---------------------------------------------------------------------------------------
// Check 6 — the recorded tree identities must still be the trees
// ---------------------------------------------------------------------------------------

/** A recorded value in a sentence: `undefined` is a state, not a blank a reader can mistake for zero. */
function shown(value) {
  if (value === undefined) return "(not recorded)";
  if (typeof value === "string") return value;
  return String(value);
}

/**
 * Compare the RECORDED component identities with the CURRENT ones, and say every difference.
 *
 * THE COMPARISON INCLUDES `untracked` AND `untrackedDigest`, AND THAT IS THE REASON THIS FUNCTION
 * EXISTS IN THIS SHAPE. Adding an untracked file that the build reads changes NO tracked diff: `git
 * diff HEAD` stays byte-identical, so `head` and `diffHash` are both unchanged and a comparison of
 * those two fields alone would answer "the bytes have not moved" about bytes that moved. `untracked`
 * is the count a human can check, and `untrackedDigest` is the paths and their CONTENTS — which is
 * what makes editing a file that is ALREADY untracked a difference this check can see.
 *
 * `head` and `diffHash` are compared too, of course: the first says which commit the bytes were laid
 * on, the second says what the uncommitted delta was. Together with the untracked pair they are the
 * whole of what a tree identity claims.
 *
 * WHICH OF THOSE FIELDS ARE READ IS THE CALLER'S, and it is not the same list for both subjects
 * (`scripts/certify.mjs` owns both lists). A COMPONENT is compared on `head`, because a component is a
 * repository this environment only ever reads. The PAIR is compared on `headTreeHash` instead, because
 * this toolbox writes its record INTO the pair: publishing one moves that head, so a comparison of it
 * would make a record uncitable the moment it was committed, and no fixpoint exists to repair it.
 *
 * Component SETS are compared as well, in both directions: a record naming a component this manifest
 * no longer declares, or a manifest declaring one the record does not name, is a record that cannot be
 * checked against today's trees at all.
 *
 * @param {object[]} recorded the `components` of the record (or a one-element array for the pair)
 * @param {object[]} current the identities resolved now
 * @param {readonly string[]} [fields] which identity fields to compare; the COMPONENT rule by default
 * @returns {string[]} one sentence per difference; empty means the trees are the ones recorded
 */
export function compareIdentities(recorded, current, fields = COMPONENT_COMPARED_FIELDS) {
  const problems = [];
  const before = Array.isArray(recorded) ? recorded : [];
  const after = Array.isArray(current) ? current : [];
  const names = [...new Set([...before.map((entry) => entry?.name), ...after.map((entry) => entry?.name)])];

  for (const name of names) {
    const was = before.find((entry) => entry?.name === name);
    const is = after.find((entry) => entry?.name === name);
    if (was === undefined) {
      problems.push(`${name}: this manifest declares a component the record does not name, so the record says nothing about its bytes`);
      continue;
    }
    if (is === undefined) {
      problems.push(`${name}: the record names a component this manifest no longer declares (recorded head ${shown(was.head)})`);
      continue;
    }
    for (const field of fields) {
      if (was[field] !== is[field]) {
        problems.push(`${name}: ${field} was ${shown(was[field])} in the record and is now ${shown(is[field])}`);
      }
    }
  }

  return problems;
}

// ---------------------------------------------------------------------------------------
// Inputs: the flags of a direct invocation, or the environment the CLI set
// ---------------------------------------------------------------------------------------

/**
 * Read this program's inputs, or refuse the invocation as MISUSE (exit 2).
 *
 * Flags win over the environment; through `./bin/testenv` there are no flags at all (the recipe runs
 * this file bare) and the CLI has already validated the same three values and put them on the
 * environment. Nothing here validates a PATH or a HASH VALUE: a path that cannot be read is check 1's
 * measured refusal, and a hash that is not the file's is check 2's — a verdict, not a typo to fix.
 *
 * @param {string[]} argv the arguments after the program name
 * @param {NodeJS.ProcessEnv} env
 * @returns {{certificate: string, sha256: string|undefined, localOnly: boolean}}
 */
export function inputsOf(argv, env = {}) {
  const parsed = { certificate: undefined, sha256: undefined, localOnly: false };
  const takes = "--certificate <path>, --sha256 <hash> and --local-only, and nothing else";

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith("--")) {
      throw misuse(`citation: unexpected argument '${argument}' — citation takes ${takes}`);
    }
    const equals = argument.indexOf("=");
    const name = argument.slice(2, equals === -1 ? undefined : equals);
    const inline = equals === -1 ? undefined : argument.slice(equals + 1);

    if (name === "certificate" || name === "sha256") {
      const value = inline ?? argv[(index += 1)];
      if (value === undefined || value === "") {
        throw misuse(`citation: '--${name}' needs a value: --${name} ${name === "certificate" ? "<path>" : "<hash>"}`);
      }
      if (parsed[name] !== undefined) throw misuse(`citation: '--${name}' was given twice; say it once`);
      parsed[name] = value;
      continue;
    }
    if (name === "local-only") {
      // A mode is claimed by the flag BEING THERE: a value would be a second spelling of one decision.
      if (inline !== undefined) {
        throw misuse("citation: '--local-only' takes no value — it claims a mode by being present, and a value would be a second way to spell the same decision");
      }
      if (parsed.localOnly) throw misuse("citation: '--local-only' was given twice; say it once");
      parsed.localOnly = true;
      continue;
    }
    throw misuse(`citation: '--${name}' is not an argument — citation takes ${takes}`);
  }

  const certificate = parsed.certificate ?? env.CITATION_CERTIFICATE;
  const fromEnv = typeof env.CITATION_SHA256 === "string" && env.CITATION_SHA256 !== "" ? env.CITATION_SHA256 : undefined;
  const localOnly = parsed.localOnly || env.CITATION_LOCAL_ONLY === "1";

  if (typeof certificate !== "string" || certificate.trim() === "") {
    throw misuse(
      "citation: --certificate <path> is required — a citation is about ONE record, and its path is how you name it (nothing was measured)",
    );
  }
  return { certificate: certificate.trim(), sha256: parsed.sha256 ?? fromEnv, localOnly };
}

// ---------------------------------------------------------------------------------------
// The readers this process uses when it is NOT injected
// ---------------------------------------------------------------------------------------

/** Both components' identities NOW, through the resolved view every other script uses (S11). */
function identitiesNow() {
  return withoutInheritedGitContext(() => {
    const resolved = resolve();
    return Object.entries(resolved.manifest.components).map(([name]) => treeIdentity(name, resolved.dirs[name]));
  });
}
// ---------------------------------------------------------------------------------------
// Check 1 — the file, and the record it belongs to
// ---------------------------------------------------------------------------------------

/**
 * The bytes of a file the human named, or a refusal naming it. Existence and readability are the same
 * answer here: both mean "there is nothing to cite at this path".
 *
 * @param {string} file
 * @param {(file: string) => Buffer} readBytes
 * @returns {Buffer}
 */
function bytesOf(file, readBytes) {
  try {
    return readBytes(file);
  } catch (error) {
    throw refuse(1, `the certificate ${file} does not exist or cannot be read (${firstLine(error)}), so there is no record to cite`);
  }
}

/**
 * Check 1: the named file is readable, and it leads to a record this repository can read.
 *
 * Naming the PAGE of a record reads the page's bytes (that is what a hash of "the file the human
 * named" must be) and takes the FACTS from its sibling `certificate.json`. Half a record is refused
 * rather than half-cited: a page whose document is missing describes nothing a reader could check.
 *
 * @param {string} named
 * @param {(file: string) => Buffer} readBytes
 * @returns {{named: string, bytes: Buffer, factsFile: string, record: object, fromText: boolean}}
 */
function loadRecord(named, readBytes) {
  const bytes = bytesOf(named, readBytes);
  const isPage = path.extname(named).toLowerCase() === ".txt";
  const factsFile = isPage ? path.join(path.dirname(named), RECORD_JSON) : named;
  let facts = bytes;

  if (isPage) {
    try {
      facts = readBytes(factsFile);
    } catch (error) {
      throw refuse(
        1,
        `${named} is the page of a record, but ${factsFile} does not exist beside it (${firstLine(error)}) — a record is a PAIR (${RECORD_JSON} + ${RECORD_TEXT}), and citing half of one is not citing a record`,
      );
    }
  }

  let record;
  try {
    record = JSON.parse(facts.toString("utf8"));
  } catch (error) {
    throw refuse(1, `${factsFile} is not a JSON document (${firstLine(error)}), so it is not a certificate record this repository can read`);
  }
  if (record === null || typeof record !== "object" || Array.isArray(record)) {
    throw refuse(1, `${factsFile} is JSON, but not a record object — a certificate record is one object this repository reads, and citing anything else would be citing a claim`);
  }
  if (record.schema !== SCHEMA) {
    // ONE GENERIC SENTENCE, and deliberately not one per old version: whatever the found id is, the
    // fact a reader needs is the same — this repository no longer writes that shape, the subject's
    // IDENTITY changed between the two, and the remedy is to re-certify. A sentence per version would
    // grow a paragraph that says the same thing, and the one thing it would eventually stop saying is
    // what an OLD record's fields mean now.
    throw refuse(
      1,
      `${factsFile} carries schema '${record.schema ?? "(none)"}', and this repository writes '${SCHEMA}' — the subject's IDENTITY changed between those formats, so a record of that shape cannot be compared with these bytes: re-certify the feature with this machinery to write a '${SCHEMA}' record`,
    );
  }

  return { named, bytes, factsFile, record, fromText: isPage };
}

// ---------------------------------------------------------------------------------------
// The six checks, in order, each one line
// ---------------------------------------------------------------------------------------

/**
 * Run the six checks against one named record and return the block's lines and the verdict.
 *
 * The ORDER is the proof, so the checks are written one after the other, in order, and a refusal is
 * thrown AT its own check — which means the lines below it are never printed (they did not run). No
 * check is skipped on the way: a record of a red run is refused for being that, not for a hash.
 *
 * @param {{certificate: string, sha256?: string, localOnly: boolean}} input
 * @param {{readBytes: Function, identities: Function, pairIdentity: Function, machinery: Function}} io
 * @param {string[]} [lines] the block being accumulated, OWNED BY THE CALLER so a refusal keeps the
 *   PASS lines of the checks that already ran: a refusal is a finding about how far the proof got, and
 *   a block that began at `REFUSED 5.` would hide that checks 1-4 passed
 * @returns {{lines: string[], verdict: string}}
 */
export function cite(input, io, lines = []) {
  const pass = (check, text) => lines.push(`PASS ${check}. ${text}`);

  // 1 — the file and the record it belongs to
  const loaded = loadRecord(input.certificate, io.readBytes);
  const { record } = loaded;
  pass(
    1,
    loaded.fromText
      ? `the record is readable JSON carrying schema ${SCHEMA}, and its facts come from the certificate.json beside it — the bytes below are the certificate.txt you named`
      : `the record ${loaded.named} is readable JSON carrying schema ${SCHEMA}`,
  );

  // 2 — the hash of the bytes the human NAMED
  const actual = sha256(loaded.bytes);
  if (input.sha256 === undefined) {
    pass(2, `no --sha256 was given, and the bytes of ${loaded.named} hash to ${actual} — pass that value to make this act reproducible`);
  } else {
    const given = normalizeSha256(input.sha256);
    if (given !== actual) {
      throw refuse(
        2,
        `--sha256 '${input.sha256}' does not match the bytes of ${loaded.named}: the value you gave reads as ${given} (the \`sha256:\` prefix is optional and the hex case is ignored), and the file's own hash is ${actual} — two different values, so the record you hashed is not this record`,
      );
    }
    pass(
      2,
      `--sha256 '${input.sha256}' matches the bytes of ${loaded.named}${String(input.sha256) === actual ? "" : ` (read as ${given}: the \`sha256:\` prefix is optional and the hex case is ignored)`}, so this is the record you meant`,
    );
  }

  // 3 — the verdict
  if (record.verdict !== CERTIFIED) {
    throw refuse(
      3,
      `the record's verdict is '${shown(record.verdict)}', not ${CERTIFIED} — a record of a red run is the evidence of what it saw, never of a pair that worked`,
    );
  }
  pass(3, `the record's verdict is ${CERTIFIED}`);

  // 4 — the machinery that produced the record must BE the machinery here
  const commit = record.tool?.commit;
  const machinery = io.machinery(commit);
  if (machinery.same !== true) {
    throw refuse(
      4,
      `the record was written by THIS machinery at ${shown(commit)}, and the machinery here is now a DIFFERENT sha, ${shown(machinery.head)} (${machinery.detail}): a record cannot outlive the code that produced it, so this one may not be cited here`,
    );
  }
  pass(4, `the record's tool.commit ${commit} IS this HEAD, so the machinery that wrote it is the machinery here`);

  // 5 — a LOCAL-ONLY claim is the human's to make, in this same act
  const localOnly = record.localOnly?.value === true || record.mode === MODE_WORKING_TREE;
  const reason = typeof record.localOnly?.reason === "string" && record.localOnly.reason !== "" ? record.localOnly.reason : LOCAL_ONLY_REASON;
  if (localOnly && input.localOnly !== true) {
    throw refuse(
      5,
      `the record is marked LOCAL-ONLY — "${reason}" — and --local-only was not given in this same act: that flag is the human's to give and this program never adds it, because the claim behind it is theirs and the record that it was made is the tool's`,
    );
  }
  pass(
    5,
    localOnly
      ? "the record is marked LOCAL-ONLY, and --local-only was given in this same act, so the claim is recorded as the human's"
      : "the record is publishable, so no LOCAL-ONLY claim is needed or asked for",
  );

  // 6 — the trees must still be the trees: the PAIR in BOTH modes, the components only for LOCAL-ONLY
  let currentPair;
  try {
    currentPair = io.pairIdentity();
  } catch (error) {
    throw refuse(
      6,
      `the pair's current tree identity cannot be resolved (${firstLine(error)}), so the tree this record ASSERTS cannot be compared with the pair here`,
    );
  }
  if (record.pair === null || typeof record.pair !== "object" || Array.isArray(record.pair)) {
    throw refuse(
      6,
      `the record carries no pair identity, and the subject of this format is THREE trees — the pair is where the assertion lives, so a record without it cannot be cited against the pair here`,
    );
  }
  const pairProblems = compareIdentities([record.pair], [currentPair], PAIR_COMPARED_FIELDS);
  const pairSummary = `${currentPair.name} headTreeHash ${currentPair.headTreeHash} diffHash ${currentPair.diffHash} untracked ${currentPair.untracked} untrackedDigest ${currentPair.untrackedDigest}`;
  // WHY THE PAIR IS COMPARED BY CONTENT, said in every refusal that names it: a reader who sees a `head`
  // in the record and a refusal that never mentions it would otherwise have to guess which field moved.
  const pairRule =
    "the pair is compared by its CONTENT — headTreeHash, diffHash, the untracked count and untrackedDigest — and NOT by its head, because this tool publishes records INTO the pair: committing one moves that head, and a record must survive its own publication";

  if (!localOnly) {
    if (pairProblems.length > 0) {
      throw refuse(
        6,
        `${pairProblems.join("; ")} — ${pairRule}. The pair is also compared in BOTH modes: a component's commits still exist wherever the trees went, but the case the certificate is about must not have moved`,
      );
    }
    pass(
      6,
      `no component drift check applies: this record is publishable, so it names two commit SHAs whose bytes still exist wherever the working trees went — but the PAIR is compared in BOTH modes, because the pair is where the assertion lives, and it matches the record: ${pairSummary}. Its head is printed and NEVER compared (${pairRule})`,
    );
    return { lines, verdict: CITABLE };
  }

  let current;
  try {
    current = io.identities();
  } catch (error) {
    throw refuse(
      6,
      `the components' current tree identities cannot be resolved (${firstLine(error)}), so the uncommitted bytes this LOCAL-ONLY record describes cannot be compared with the trees it names`,
    );
  }
  // TWO SUBJECTS, TWO RULES, AND NEITHER BORROWS THE OTHER'S. A COMPONENT's drift is about the
  // component's OWN identity — the uncommitted bytes a LOCAL-ONLY record describes — and the PAIR's
  // drift is about the pair's CONTENT. One builder used to explain BOTH with the pair's sentence, so a
  // drifted backend was told that "the pair is compared by its CONTENT": a true sentence about a tree
  // that had not moved, printed where the reader needed the rule that had actually refused them.
  const componentProblems = compareIdentities(record.components, current);
  const componentRule =
    "a COMPONENT is compared on its OWN tree identity — `head`, the tracked diff (`diffHash`), the untracked set (`untracked`) and the untracked content (`untrackedDigest`) — because a LOCAL-ONLY record describes the uncommitted bytes in those working trees, so it stops being citable the moment THOSE bytes move";
  const reasons = [];
  if (componentProblems.length > 0) reasons.push(`${componentProblems.join("; ")} — ${componentRule}.`);
  if (pairProblems.length > 0) {
    reasons.push(
      `${pairProblems.join("; ")} — ${pairRule}. The pair is compared in BOTH modes: a component's commits still exist wherever the working trees went, but the case the certificate is about must not have moved.`,
    );
  }
  if (reasons.length > 0) {
    throw refuse(6, reasons.join(" "));
  }
  const summary = current.map((identity) => `${identity.name} head ${identity.head} diffHash ${identity.diffHash} untracked ${identity.untracked}`).join("; ");
  pass(6, `both components' current tree identities match the record, and so does the pair's — which is compared in BOTH modes: ${summary}; ${pairSummary}. The pair's head is printed and NEVER compared (${pairRule})`);

  return { lines, verdict: CITABLE };
}

// ---------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------

/**
 * The entry point. A verdict is a block on stdout and exit 1; misuse is a sentence on stderr, exit 2.
 *
 * @param {string[]} argv `[--certificate <path>] [--sha256 <hash>] [--local-only]`
 * @param {{out?: object, err?: object, env?: object, readBytes?: Function, identities?: Function,
 *          pairIdentity?: Function, machinery?: Function}} [io] every reader is injectable, which is
 *   what lets the unit cases prove the six checks without the pair's product checkouts, a real
 *   history or a permission bit
 * @returns {number} 0 CITABLE, 1 REFUSED, 2 misuse with nothing measured
 */
export function main(argv, io = {}) {
  const out = io.out ?? process.stdout;
  const err = io.err ?? process.stderr;
  const context = {
    readBytes: io.readBytes ?? ((file) => readFileSync(file)),
    identities: io.identities ?? identitiesNow,
    pairIdentity: io.pairIdentity ?? pairIdentityNow,
    machinery: io.machinery ?? ((commit) => machineryOf(commit, { dir: ROOT })),
  };

  // THE BLOCK IS OWNED HERE and passed into `cite()`, not collected inside it: a refusal must keep the
  // PASS lines of the checks that already ran, so they cannot live in a scope the throw unwinds.
  const lines = [];
  try {
    const input = inputsOf(argv, io.env ?? process.env);
    const cited = cite(input, context, lines);
    out.write(`${[...lines, `citation: ${cited.verdict}`].join("\n")}\n`);
    return 0;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    if (error.exitCode === 2) {
      // NOTHING was measured: no block, no PASS line, no verdict. A half block would read as a
      // citation that was attempted, and this is an invocation that never became one.
      err.write(`${error.reason}\n`);
      return 2;
    }
    // The PASS lines that DID run are kept above the refusal: the block says how far the checks got.
    out.write(`${[...lines, error.message, `citation: ${REFUSED} - ${error.reason}`].join("\n")}\n`);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`citation: ${firstLine(error)}\n`);
    process.exitCode = 1;
  }
}
