#!/usr/bin/env node
/**
 * @file scripts/certify.mjs
 * @description THE CERTIFICATE OF A TREE: what bytes went up, what the scenario said about them, and
 * whether anybody else can reproduce them.
 *
 * ## The question this answers
 *
 * Two agents each build a feature in their own component repository and NEITHER has committed. They
 * want to know whether the two working trees work together BEFORE they commit. A certificate that
 * can only name commits cannot answer that; a certificate that names a commit while the tree was
 * dirty is worse than useless, because it is a green that describes bytes nobody can reproduce.
 *
 * So the SUBJECT is a TREE IDENTITY, not a commit (`scripts/repositories.mjs`'s `treeIdentity`): the
 * head sha, the branch (or `detached`), whether the tree is dirty, a stable hash of the tracked diff
 * against HEAD, the untracked count and a DIGEST of those untracked paths' contents. A committed tree
 * and an uncommitted one are both describable, and two DIFFERENT uncommitted states are
 * distinguishable — which is exactly what the two-agent case needs.
 *
 * ## THREE trees, not two
 *
 * The subject is THREE trees: `backend`, `frontend` and the PAIR. The case file lives in the pair
 * and the case is what this certificate ASSERTS, so the pair is part of what is being certified, and
 * its identity is recorded exactly like a component's. Two consequences are stated where a reader
 * will meet them: the pair's own `evidence/` directory is EXCLUDED from the pair's identity (this
 * very program writes it, so counting those bytes would let record #2 invalidate record #1), and
 * `citation` compares the pair in BOTH modes while component drift stays LOCAL-ONLY-only.
 *
 * ## The pair is compared on its CONTENT, because a record must survive its own publication
 *
 * `certify` writes its record INTO the pair repository, so PUBLISHING a record moves the pair's HEAD —
 * which is the head a record naming the pair would be compared against. Comparing it there would make
 * every record uncitable the moment it was committed, and there is no fixpoint: re-certifying writes a
 * record naming the pre-commit head and committing that record moves it again. So the pair's identity
 * carries `headTreeHash` — the tree HEAD holds for the paths that are not excluded — and `citation`
 * compares that instead (`PAIR_COMPARED_FIELDS`). `pair.head` STAYS in the record because a human reads
 * it, annotated as INFORMATIONAL so no reader has to guess which of the two is compared. It could not
 * simply be dropped: a COMMITTED rewrite of the case file leaves the pair clean — empty tracked diff,
 * empty untracked set, the clean digest — so without a content digest nothing here would notice that
 * the assertion changed.
 *
 * ## Three phases, and NOTHING shared between them
 *
 *   node scripts/certify.mjs plan            resolve both identities, decide the mode, refuse early
 *   node scripts/certify.mjs stamps          resolve them again, read the built images' labels, compare
 *   node scripts/certify.mjs record --scenario-exit <n>
 *                                            resolve them again, re-verify the stamps, read the
 *                                            scenario's artifact, write the record
 *
 * There is no state file and no phase token: each phase RE-DERIVES the identity and RE-VERIFIES the
 * stamps, so a tree that moves between two phases is caught instead of measured once and trusted
 * forever. That is also why a phase can be run alone: `record` is not a continuation of `stamps`, it
 * is the same proof plus the artifact.
 *
 * ## Two modes, and the record says which one it is
 *
 *   committed      both trees clean at HEAD. `publishable: true`: two commit SHAs name these bytes.
 *   working-tree   `--working-tree`, and REQUIRED when either tree is dirty. `publishable: false`,
 *                  `LOCAL-ONLY`, with the reason stated verbatim: "it describes bytes nobody else
 *                  can reproduce, because they are not committed".
 *
 * Naming a dirty tree as if it were a commit is the failure this whole feature exists to prevent, so
 * `certify` refuses to make that claim — but the refusal is a VERDICT about the subject, NOT misuse:
 * the invocation was well formed and the SUBJECT is what cannot be certified as committed, so it exits
 * 1 (see the exit codes below) and names the dirty component, its head, its diff hash and the flag
 * that would describe those bytes honestly. Exit 2 is for a MALFORMED invocation only, because "say it
 * again differently" is the right answer there and the wrong answer here. `certify` never labels a
 * tree wrongly to get further; it stops.
 *
 * ## The image must PROVE it came from these bytes
 *
 * Every image this environment builds is labelled at build time with the identity of the tree it came
 * from (`scripts/image-freshness.mjs` + `scripts/stamps.sh` — this file ADDS no stamping, it READS
 * it). `stamps` and `record` compare those labels with the identity they resolved in the same phase
 * and REFUSE (exit 1) when a label does not match, is missing, or when one component's images carry
 * two distinct stamps: "cannot prove this image came from these bytes". The anti-pattern this stops
 * is a certificate describing an image older than the code it names.
 *
 * ## …and the CONTAINER that runs must be that image's
 *
 * A stamp is a fact about an IMAGE, and an image is not a process. So `stamps` and `record` also read
 * each build service's RUNNING container and compare its image id with the image this run stamped
 * (`proveRunningContainers`, through `scripts/recreate-stale.mjs`'s own readers and its `stale()`
 * decision — this file types no docker command and is not a second container reader). `stamps` runs
 * BEFORE the scenario, so it may recreate a stale container and RE-READ it; `record` runs AFTER the
 * scenario, so it NEVER recreates — it refuses, and writes no record. A service with NO container is
 * `absent` and is PRINTED, never refused: `migrate-llmwiki` is one-shot and exits after its work, so
 * refusing that would break every healthy run.
 *
 * ## RETENTION IS GOVERNED BY THE RECORDS, and it is the one destructive act here
 *
 * `record` PRUNES, before it writes its record, the images of THIS PAIR'S OWN BUILT REPOSITORIES that
 * no record under the pair's `evidence/` names. Four rules, and each is a refusal to guess:
 *
 *   1. WHICH IMAGES ARE THIS PAIR'S comes from the RENDERED COMPOSE MODEL — every service that
 *      declares a `build`, and the repository its `image:` renders. No repository name is spelled in
 *      this file, because the pair owns those names and the model is the one source. A pulled image
 *      (`pgvector/…`, `postgres:…`) declares no build, so it is never a candidate.
 *   2. WHICH IMAGES ARE NAMED is read from EVERY record under `evidence/` — every feature, never only
 *      this one. A record NAMES an image by its `images[].image`: the rendered `repository:tag`, which is
 *      a record's image requirement, because the TAG plus its STAMP is what makes an image the bytes a
 *      record asserts. The `images[].id` is INFORMATIONAL and is not a name: under the tag rule a
 *      rebuild of identical bytes gives them a NEW id, so protecting by id would delete the very image
 *      a live record cites. Only a record that carries NO ref at all is read by its id, and that
 *      fallback can PROTECT an image and never condemn one.
 *   3. THE PRUNE IS ALL-OR-NOTHING: if ANY record cannot be read (invalid JSON, `images` that is not an
 *      array) or the directory cannot be listed, it removes NOTHING — not even the images it could
 *      have proven safe — and prints ONE line naming the record. A record nobody can read might name
 *      any image, so a partial prune would be a guess about evidence.
 *   4. THE IMAGES THIS RUN JUST VERIFIED ARE EXEMPT. The record that will name them does not exist
 *      until this phase writes it, so a prune that read only the records would delete its own subject.
 *
 * Every removal is PRINTED with the image's `repository:tag` and its id, and a closing line states the
 * count — including the run that removed nothing because every image is spoken for. It NEVER removes a
 * volume, a container, a network, a record, an image a record names, or an image outside the pair's
 * built repositories; there is no general garbage collection here. And it never changes the verdict:
 * an unreadable record is a reason for this run to delete nothing, never a refusal to certify.
 *
 * Every image act goes through ONE door (`scripts/image-door.sh`, beside the compose door) — listed,
 * inspected and removed — so there is no second place in this repository that talks to Docker about
 * images, and that door refuses anything that is not an image.
 *
 * ## Where the record lives, and who owns it
 *
 * In the PAIR repository, at `evidence/<feature>/certificate.json` and `certificate.txt`: the pair
 * owns its records. The pair's directory is DERIVED (`scripts/pack.mjs`'s `resolvePairRoot`, joined
 * onto this repository's root) and never spelled here — a second copy of a pair path in the core is
 * the defect that feature exists to remove. `--feature` is validated as a NAME
 * (`[A-Za-z0-9][A-Za-z0-9._-]*`) so it cannot escape `evidence/`.
 *
 * An existing record is never displaced as a side effect: without `--replace` the refusal prints BOTH
 * sha256 values — the file's and the one this run would write — because a displaced record has to be
 * an act somebody can point at. A record whose bytes are exactly what this run would write is a no-op
 * and needs no flag.
 *
 * ## What this file deliberately is NOT
 *
 * Not a gate, not a ladder, and not a closing authority. It does not decide whether a change may
 * merge, it does not run the components' suites, and it does not talk to anything but the local
 * clones and the local Docker daemon. It measures ONE thing and writes it down: these bytes of these
 * THREE trees — backend, frontend and the pair — brought this stack up and the one scenario exited
 * with this code. Everything it does
 * not prove is listed in `notCovered`, with stable ids, so a green cannot be read as more than it is.
 *
 * ## Inputs
 *
 * The CLI arrives through the Makefile, so the inputs are the environment the CLI already sets:
 * `CERTIFY_FEATURE` (required), `CERTIFY_WORKING_TREE=1` (claim the working-tree mode), `CERTIFY_REPLACE=1`
 * (may displace an existing record), and `RUN_ID` as everywhere. `record` also takes
 * `--scenario-exit <n>`: the exit code the scenario's own runner returned, which the recipe captures
 * so that a red scenario still writes its record instead of stopping the run.
 *
 * ## Exit codes
 *
 *   0  green: the phase did what it says
 *   1  a VERDICT about the subject: the trees are uncommitted and `--working-tree` did not claim
 *      them, a stamp does not match, the artifact is missing, the record would be displaced, or the
 *      scenario's own exit code was not 0 (the record is still written — a red run's record is
 *      evidence)
 *   2  THIS PROGRAM'S OWN MISUSE, and NOTHING was started: an unknown subcommand, an unknown flag,
 *      or a feature name it cannot use when it is invoked directly
 *
 * THE LINE BETWEEN 1 AND 2 IS THE INVOCATION, NOT THE OUTCOME. A well-formed invocation whose SUBJECT
 * turns out not to be certifiable is a verdict (1): the human typed everything correctly and the
 * subject is what failed. `misuse` is reserved for a malformed invocation, because that is the only
 * case where the answer is "say it again differently" rather than "this is what I found". Through
 * `./bin/testenv` an unusable feature name never reaches this program at all — `scripts/cli.mjs`
 * refuses it before a child process exists — which is why that same bad name is exit 2 at the CLI.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { profile } from "./run-profile.mjs";
import { resolvePairRoot, withoutInheritedGitContext } from "./pack.mjs";
import { tagOf, tagOfImage } from "./image-tag.mjs";
import { CLEAN_UNTRACKED_DIGEST, gitText, resolve, treeIdentity } from "./repositories.mjs";
// THE CONTAINER READERS ARE THAT MODULE'S, and this file imports them instead of spelling a second
// way to ask Docker about a container: `scripts/recreate-stale.mjs` is the ONLY place in this
// repository that reads a container's image id, and `certify` proves the same fact by CALLING it.
import { ABSENT, CURRENT, containerOfService, recreateService, runningImageOf, stale } from "./recreate-stale.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** A feature name, and the ONLY rule about it: it names a directory under `evidence/` and cannot leave it. */
export const FEATURE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The reason a LOCAL-ONLY record exists, VERBATIM from the requirement: a paraphrase is a different claim. */
export const LOCAL_ONLY_REASON = "it describes bytes nobody else can reproduce, because they are not committed";

/** The reason a committed record is publishable, in the same shape as the one above. */
export const PUBLISHABLE_REASON = "both component trees are clean at the recorded HEADs, so two commit SHAs name these exact bytes";

/**
 * The record format's id. A reader that does not know it is reading a format it was never promised.
 *
 * THE ID STAYS `v3` THROUGH THE CHANGE THAT MADE THE IMAGE ID INFORMATIONAL: no check depends on that
 * field any more, so a v3 record written before it was renamed still reads correctly — its `images[].id`
 * is simply never consulted.
 */
export const SCHEMA = "testenv/certificate/v3";

/**
 * WHICH FIELDS OF AN IDENTITY ARE COMPARED, and by whom — declared HERE, by the format's owner, because
 * the record itself states the rule it is read under.
 *
 * The two lists differ in exactly one field, and that one field is the whole reason this unit exists.
 *
 * A COMPONENT is compared on `head` (`scripts/repositories.mjs`'s `treeIdentity`), because a component
 * is a repository this environment only ever READS: its commits are immutable and still exist wherever
 * the working trees have gone, so the commit sha names those bytes forever.
 *
 * The PAIR is compared on `headTreeHash` and NOT on `head`, because this toolbox writes its own record
 * INTO the pair repository. Publishing a record moves the pair's HEAD, so comparing HEAD there would
 * make a record uncitable the moment it is committed — and there is no fixpoint, because re-certifying
 * writes a record naming the pre-commit head and committing that record moves it again. What pinning a
 * clean tree's CONTENT needs is the tree digest, which does not move when the record is committed and
 * does move when a byte of the case file does, including a committed rewrite that leaves the tree clean
 * and therefore invisible to `diffHash` and to the untracked pair.
 *
 * These are CONSTANTS and not a reader of the record's own claim: a record is a file this program did
 * not write in this process, so the rule that decides which fields are compared belongs to the reader.
 * The record carries the same lists as `comparedFields` and `headInformational` so that a human reading
 * it is told what the citation will do, not so that the citation can be told what to do.
 */
export const COMPONENT_COMPARED_FIELDS = Object.freeze(["head", "diffHash", "untracked", "untrackedDigest"]);

/** The pair's compared fields: its CONTENT, never the commit sha that publishing a record moves. */
export const PAIR_COMPARED_FIELDS = Object.freeze(["headTreeHash", "diffHash", "untracked", "untrackedDigest"]);

/**
 * WHAT `pair.head` IS, said in the record itself.
 *
 * It stays in the record because a human reads it — it says which commit the case bytes were laid on,
 * and somebody looking at the pair's log needs that — and it is stated as INFORMATIONAL because the
 * record also prints `headTreeHash`, and a reader must not have to guess which of the two a citation
 * reads. The invariant is the sentence: a record must survive its own publication.
 */
export const PAIR_HEAD_INFORMATIONAL =
  "INFORMATIONAL only: the pair's head is printed for a human and NEVER compared, because this tool publishes records INTO the pair — committing one moves that head — and a record must survive its own publication";

/**
 * THE PAIR IS THE THIRD TREE, and its name in a record.
 *
 * The case lives in the pair and the case is what this record ASSERTS, so the pair is part of the
 * subject. It is recorded exactly like a component — same fields, same resolver — because a reader
 * comparing three trees should not have to learn a second shape for the third one.
 */
export const PAIR_NAME = "pair";

/**
 * WHAT THE PAIR'S IDENTITY MUST IGNORE: this toolbox's own record output.
 *
 * `certify` writes `evidence/<feature>/` INTO the pair. If those bytes counted, writing record #2
 * would move the pair's identity and therefore invalidate record #1 — every feature would poison the
 * next one, and a feature could never be re-certified against an unchanged tree. So the directory is
 * excluded from the pair's untracked listing, from its tracked diff, from its changed paths AND from
 * its `headTreeHash`, and the exclusion is stated in the record's own prose because a reader will ask
 * why the identity ignores a directory they can see. The `headTreeHash` half is what makes the rule hold
 * through the ONE act that matters: committing the record, which puts those bytes into HEAD.
 */
export const PAIR_EXCLUDED_PATHS = Object.freeze(["evidence"]);

/** The two modes. There is no third, and "committed" is not a claim about the pair's own repository. */
export const MODE_COMMITTED = "committed";
export const MODE_WORKING_TREE = "working-tree";

/** The labels `scripts/image-freshness.mjs` writes and this file READS. Spelled once, here. */
export const STAMP_LABEL = Object.freeze({
  component: "testenv.stamp.component",
  head: "testenv.stamp.head",
  diff: "testenv.stamp.diff",
});

/**
 * WHAT THIS CERTIFICATE DOES NOT PROVE, with ids that never move.
 *
 * The ids are the contract: a reader (and `citation`, later) can name `component-suites` and mean the
 * same sentence forever, while the text may be reworded. Kept SHORT on purpose — a limits list nobody
 * reads is a limits list that does not limit anything.
 */
export const NOT_COVERED = Object.freeze([
  {
    id: "component-suites",
    text: "the components' own test suites — this certifies that THEIR bytes worked together, not that either suite is green",
  },
  {
    id: "contracts",
    text: "the components' contracts (the MCP tool set, the env contract, the Stack API) — nothing here compares a declaration with what is actually served",
  },
  {
    // A BROWSER CASE IS A CASE: the lane runs `node:test` files and Playwright is a Node library, so a
    // pair's case may launch Chromium itself — a static claim that "no browser ran" would be a false
    // statement inside a certificate. What the certificate CAN keep is the report as the authority.
    id: "case-report-is-the-authority",
    text: "which cases ran and their verdict — the attached report is the authority on both, and nothing in this certificate inspects which technology a case used",
  },
  {
    id: "real-vendor",
    text: "anything about a real vendor — the provider is the pair's own stub, so no real API, key, quota or model was exercised",
  },
  {
    // WHAT THE IDENTITY NOW BINDS, AND THE ONE THING IT STILL DOES NOT. `untrackedDigest` is a sha256
    // over the sorted (path, git blob sha) pairs, so editing a file that is already untracked MOVES
    // the identity and a record of those bytes stops being citable — the hole this id used to
    // disclose in the opposite direction. What is still NOT bound is a file's MODE and its
    // timestamps: git's blob hash is content only, so two trees differing only that way answer one
    // identity, and a reader is told so rather than left to assume otherwise.
    id: "untracked-contents",
    text: "the CONTENT of an untracked path is bound by `untrackedDigest` (a sha256 over the sorted path and git-blob-sha pairs), so editing a file that is already untracked moves the identity — what it does NOT bind is that SAME path's MODE and its timestamps, so two trees whose only difference is the mode or the mtime of an UNTRACKED file answer one identity (a COMMITTED path is a different matter: `headTreeHash` is git's own listing, which carries each entry's mode)",
  },
  {
    // THE CONSEQUENCE OF THE SUBJECT GAINING A THIRD TREE, stated plainly: three trees were measured,
    // and the products' own suites were not among them.
    id: "three-trees",
    text: "this certificate describes THREE trees — backend, frontend and pair — and says nothing about what the products' own suites would have said",
  },
  {
    // THE FIELD THAT IS RECORDED AND NEVER READ. A record's image requirement is the TAG plus its STAMP,
    // and Docker mints a new id whenever it rebuilds, so two images built from identical bytes under one
    // tag are ONE identity — which is why the id is recorded for a human debugging a run and compared by
    // nothing. What the record therefore cannot tell a reader is anything about the PHYSICAL image their
    // own daemon holds: this id names the bytes that were HERE, on the day this ran.
    id: "image-id",
    text: "the docker image id is INFORMATIONAL — nothing in this repository compares it: two images built from identical bytes under one tag are ONE identity, and a DIFFERENT id is expected whenever Docker rebuilds, so a record is satisfied by the TAG carrying the recorded STAMP and never by the id — what is NOT covered is anything about which physical image a reader's daemon holds",
  },
]);

/** How deep the artifact search walks below the run's artifact directory (it is `<run>/<stamp>/`). */
const ARTIFACT_DEPTH = 3;

/**
 * A REFUSAL: a sentence naming its own subject, and the exit code the phase that raised it owns.
 *
 * Nothing else is thrown on purpose. A refusal is a DECISION and reaches the human as one line; an
 * unexpected failure is a crash and keeps its stack, because a bug is not a refusal.
 */
export class Refusal extends Error {
  constructor(message, exitCode) {
    super(message);
    this.name = "Refusal";
    this.exitCode = exitCode;
  }
}

const PHASES = Object.freeze(["plan", "stamps", "record"]);

function sha256(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

/** Repo-root-relative when the path is inside the tree, absolute when it is not (the product checkouts). */
function relativeTo(root, absolute) {
  const rel = path.relative(root, absolute);
  return rel === "" || rel.startsWith("..") ? absolute : rel;
}

function firstLine(error) {
  return String(error?.message ?? error).split("\n")[0];
}

/**
 * A reader whose answer is computed once and reused: two callers, one answer.
 *
 * Per INVOCATION and not per module, so nothing is cached across two runs of `main` in one process (a
 * case that runs the phases twice must see two renders), and a failure is NOT cached: a reader that
 * threw did not answer, so the next caller asks again.
 */
function once(compute) {
  let answered = false;
  let value;
  return () => {
    if (answered !== true) {
      value = compute();
      answered = true;
    }
    return value;
  };
}

// ---------------------------------------------------------------------------------------
// S4 — the feature name
// ---------------------------------------------------------------------------------------

/**
 * The feature, validated as a NAME before anything is read or written.
 *
 * The name is the directory `evidence/<feature>/` and a certificate's identity, so a name that could
 * carry `/` or `..` would let one certificate be written over another or outside the pair entirely.
 *
 * An unusable name is THIS PROGRAM'S OWN MISUSE (exit 2), not a verdict: the invocation is malformed,
 * so there is nothing to measure and nothing was started. Invoked through `./bin/testenv` it never
 * gets this far — `scripts/cli.mjs` validates the same name before a child process exists — so this
 * refusal is what a DIRECT invocation, `node scripts/certify.mjs plan`, answers with.
 *
 * @param {string|undefined} raw `CERTIFY_FEATURE`
 * @returns {string} the name, unchanged
 * @throws {Refusal} exit 2 when it is absent or unusable
 */
export function checkFeature(raw) {
  const value = String(raw ?? "").trim();
  if (value === "") {
    throw new Refusal(
      "certify: --feature is required — a certificate is identified by the feature it certifies, and evidence/<feature>/ is where the pair keeps it",
      2,
    );
  }
  if (!FEATURE_PATTERN.test(value)) {
    throw new Refusal(
      `certify: --feature '${value}' is not a usable feature name — a feature is letters, digits, '.', '-' and '_' starting with a letter or digit, so the name can never escape evidence/`,
      2,
    );
  }
  return value;
}

// ---------------------------------------------------------------------------------------
// S3 — the two modes, and the refusal that is the point of the feature
// ---------------------------------------------------------------------------------------

/**
 * Decide the mode from the identities, or REFUSE to label an uncommitted tree as a commit.
 *
 * A tree is "reproducible from its HEAD" only when nothing in it differs from HEAD: no tracked path
 * modified or deleted, and no untracked path either (an untracked file is bytes in the build that no
 * commit carries). Anything else is the subject of mode (b) — and mode (b) has to be CLAIMED with
 * `--working-tree`, because a flag is how a human says "I know these bytes are mine alone".
 *
 * @param {object[]} identities the resolved tree identities, in declaration order
 * @param {{workingTree?: boolean}} [options] `workingTree` is the human's CLAIM of the mode
 * @returns {{mode: string, localOnly: boolean, publishable: boolean}}
 * @throws {Refusal} exit 1 when a tree is uncommitted and `--working-tree` was not given: a
 *   well-formed invocation describing an uncertifiable subject is a VERDICT (1), never misuse (2)
 */
export function decideMode(identities, options = {}) {
  const workingTree = options.workingTree === true;
  // UNCOMMITTED IS `dirty`, OR ANY UNTRACKED BYTES. The decision reads the DIGEST, not only the
  // count: a count can stay at 1 forever while the file behind it is edited, and a decision that
  // read the count would let those new bytes be certified as committed. The count is still what the
  // sentence shows, because it is the number a human can check with `git status`.
  const uncommitted = identities.filter((identity) => identity.dirty === true || hasUntrackedBytes(identity));

  if (uncommitted.length > 0 && !workingTree) {
    const named = uncommitted
      .map(
        (identity) =>
          `${identity.name} (HEAD ${identity.head}, diffHash ${identity.diffHash}, ${identity.changed} tracked and ${identity.untracked} untracked path(s) differ from that HEAD)`,
      )
      .join("; ");
    throw new Refusal(
      `certify: refusing to name an uncommitted tree as if it were a commit — ${named}: pass --working-tree to describe those exact bytes honestly, marked LOCAL-ONLY and publishable: false`,
      1,
    );
  }

  // `--working-tree` CLAIMS the mode; a dirty tree REQUIRES it. Both land on the same record shape,
  // because what a reader needs to know is "these bytes are not a commit", not which path led here.
  const localOnly = workingTree || uncommitted.length > 0;
  return {
    mode: localOnly ? MODE_WORKING_TREE : MODE_COMMITTED,
    localOnly,
    publishable: !localOnly,
  };
}

/**
 * Are there untracked BYTES here? The digest answers, and the count is the fallback for a caller that
 * did not resolve one (a hand-built identity in a case, never a real tree).
 *
 * A digest that is present and is NOT the clean constant means the set is non-empty: that is what
 * makes this a question about which bytes rather than about how many paths.
 */
function hasUntrackedBytes(identity) {
  if (typeof identity?.untrackedDigest === "string" && identity.untrackedDigest !== "") {
    return identity.untrackedDigest !== CLEAN_UNTRACKED_DIGEST;
  }
  return Number(identity?.untracked ?? 0) > 0;
}

// ---------------------------------------------------------------------------------------
// S2 — the image stamp must match the identity resolved in the SAME phase
// ---------------------------------------------------------------------------------------

/**
 * Compare every DECLARED component's image stamps AND its NAME with the identity this phase resolved.
 *
 * Four ways to fail, and they are the same refusal because they are the same claim: an image whose
 * label does not match, an image with no label at all, two images of one component stamped
 * differently (nobody can say which one ran), and an image whose TAG is not the tag this identity
 * derives. Each sentence names the component and the values on BOTH sides — the ones the image
 * carries and the ones the tree answered — because "it does not match" without two values is an
 * assertion a reader cannot check.
 *
 * WHY THE TAG IS COMPARED AT ALL, and why it is the LAST finding. The record names an image by its
 * TAG, and the tag is the whole identity (`<head12>-<diff16>-<untracked12>`): an image whose labels
 * are ours but whose NAME is another tree's is one a citation would cite for bytes nobody built from
 * these, so the labels alone were half a proof. The order is deliberate and it is not cosmetic: the
 * label sentences are the MORE SPECIFIC ones (they say WHICH label disagrees), so a component whose
 * labels already mismatch stops there and keeps the sentence it always printed. Two findings for one
 * image would make the specific one compete with the general one for the reader's attention.
 *
 * A component the manifest does not declare is IGNORED, deliberately: the provider stub is the pair's
 * own code and not one of the two identities this record is about, so comparing it would be a refusal
 * about a subject that is not in the certificate.
 *
 * @param {object[]} identities the resolved identities (the declared components)
 * @param {{component: string, image?: string, idInformational?: string, head?: string, diff?: string}[]} entries
 *   the stamps the door's `list` answered; `idInformational` is recorded and compared by nothing
 * @returns {string[]} one refusal sentence per problem; empty means every image is proven
 */
export function compareStamps(identities, entries) {
  const problems = [];
  const list = Array.isArray(entries) ? entries : [];

  for (const identity of identities) {
    const expected = `head ${identity.head} diffHash ${identity.diffHash}`;
    const mine = list.filter((entry) => entry.component === identity.name);

    if (mine.length === 0) {
      problems.push(
        `certify: cannot prove this image came from these bytes — no image carries a ${STAMP_LABEL.component} label for ${identity.name}, and this phase resolved ${expected}`,
      );
      continue;
    }

    const distinct = [...new Set(mine.map((entry) => `${entry.head ?? "unknown"}\u0000${entry.diff ?? "unknown"}`))];
    if (distinct.length > 1) {
      const shown = distinct
        .map((key) => {
          const [head, diff] = key.split("\u0000");
          return `head ${head} diff ${diff}`;
        })
        .join(" and ");
      problems.push(
        `certify: cannot prove this image came from these bytes — ${identity.name}'s images carry ${distinct.length} distinct stamps (${shown}), and this phase resolved ${expected}`,
      );
      continue;
    }

    const [head, diff] = distinct[0].split("\u0000");
    if (head !== identity.head || diff !== identity.diffHash) {
      const images = mine.map((entry) => entry.image ?? "(unnamed image)").join(", ");
      problems.push(
        `certify: cannot prove this image came from these bytes — ${identity.name}'s image (${images}) is stamped head ${head} diff ${diff}, and this phase resolved ${expected}`,
      );
      continue;
    }

    // THE TAG (S1): the identity as a docker tag, derived by the ONE function, against the tag the
    // image's own reference carries. It is the value a record will cite, so it has to name these bytes.
    const identityTag = tagOf({ head: identity.head, diff: identity.diffHash, untracked: identity.untrackedDigest });
    const carried = [...new Set(mine.map((entry) => tagOfImage(entry.image)))];
    const carriedShown = carried.map((tag) => (tag === undefined ? "(no tag)" : `'${tag}'`)).join(" and ");
    if (carried.length !== 1 || carried[0] !== identityTag) {
      const images = mine.map((entry) => entry.image ?? "(unnamed image)").join(", ");
      problems.push(
        `certify: cannot prove this image came from these bytes — ${identity.name}'s image (${images}) carries the tag ${carriedShown} while this phase resolved head ${identity.head} diffHash ${identity.diffHash} untrackedDigest ${identity.untrackedDigest}, whose tag is '${identityTag}', so that image is not the bytes this phase resolved`,
      );
    }
  }

  return problems;
}

// ---------------------------------------------------------------------------------------
// S4 — the record: one composition, two renderings
// ---------------------------------------------------------------------------------------

/** The scenario block: the runner's own exit code, the artifact it wrote, and what that means. */
export function scenarioOf(exitCode, artifact) {
  return {
    exit: exitCode,
    artifact: artifact.path,
    artifactSha256: artifact.sha256,
    verdict: exitCode === 0 ? "the scenario's own runner exited 0" : `the scenario's own runner exited ${exitCode}`,
  };
}

/**
 * Compose the record: ONE object, rendered as the JSON a machine reads and the page a human reads.
 *
 * One composition and not two, because a page written beside a document can disagree with it — and
 * the disagreement would be about exactly the facts this certificate exists to state. Nothing
 * clock-dependent is written into either rendering beyond `generatedAt`, so the two cannot drift
 * apart by a second.
 *
 * `scenario: null` and `generatedAt: null` compose the record `plan` can already answer with: the
 * subject (feature, mode, identities, tool). That is what `plan` compares an existing record against,
 * which is why a displacement is refused BEFORE seventeen minutes of stack building rather than after.
 *
 * THE PAIR'S ANNOTATION IS COMPOSED HERE, ONCE: `headInformational` says what `pair.head` is (a fact for
 * a human, compared by nothing) and `comparedFields` says what the pair IS compared on. Both renderings
 * therefore carry the same rule, and a reader of the record is told what the citation will do.
 *
 * @param {{feature: string, decision: object, identities: object[], pair: object, tool: object,
 *          images: object[], scenario: object|null, generatedAt: string|null}} input
 * @returns {{record: object, json: string, text: string}}
 */
export function composeRecord({ feature, decision, identities, pair, tool, images, scenario, generatedAt }) {
  const localOnly = decision.mode === MODE_WORKING_TREE;
  const verdict = scenario !== null && scenario.exit === 0 ? "CERTIFIED" : "NOT CERTIFIED";
  const recordedPair = {
    ...pair,
    headInformational: PAIR_HEAD_INFORMATIONAL,
    comparedFields: [...PAIR_COMPARED_FIELDS],
  };

  const record = {
    schema: SCHEMA,
    feature,
    generatedAt,
    mode: decision.mode,
    publishable: {
      value: decision.publishable === true,
      reason: decision.publishable === true ? PUBLISHABLE_REASON : LOCAL_ONLY_REASON,
    },
    localOnly: {
      value: localOnly,
      reason: localOnly ? LOCAL_ONLY_REASON : PUBLISHABLE_REASON,
    },
    tool,
    components: identities,
    // THE THIRD TREE, in its own field rather than inside `components`: `components` is the pair of
    // trees whose drift check is LOCAL-ONLY-only, and the pair is compared in BOTH modes because it
    // is where the ASSERTION lives. One array holding both would make one rule impossible to state.
    pair: recordedPair,
    images,
    scenario,
    verdict,
    notCovered: NOT_COVERED.map((entry) => ({ id: entry.id, text: entry.text })),
  };

  return { record, json: `${JSON.stringify(record, null, 2)}\n`, text: recordText(record) };
}

/** The human page: the same facts as prose, ENDING with the one-line verdict. */
function recordText(record) {
  const lines = [];
  lines.push(`certificate — ${record.feature}`);
  lines.push(`schema: ${record.schema}`);
  lines.push(`generated: ${record.generatedAt ?? "(not written yet)"}`);
  lines.push(`mode: ${record.mode}${record.mode === MODE_WORKING_TREE ? " (LOCAL-ONLY)" : ""}`);
  lines.push(`publishable: ${record.publishable.value} — ${record.publishable.reason}`);
  lines.push(`tool: ${record.tool.commit} on ${record.tool.branch} — this core's own HEAD when the record was written`);
  lines.push("");
  lines.push(
    `subject: THREE trees — ${record.components.map((identity) => identity.name).join(", ")} and ${record.pair.name} — because the case lives in the pair and the case is what this record ASSERTS`,
  );
  lines.push("components (the subject of this certificate is a TREE, not a commit):");
  for (const identity of record.components) {
    lines.push(
      `  ${identity.name}  head=${identity.head}  branch=${identity.branch}  dirty=${identity.dirty ? "yes" : "no"}  ` +
        `changed=${identity.changed}  untracked=${identity.untracked}  diffHash=${identity.diffHash}`,
    );
    lines.push(`    path: ${identity.path}`);
    lines.push(`    untrackedDigest: ${identity.untrackedDigest} (the untracked paths and their CONTENTS, not only their count)`);
  }
  lines.push("");
  lines.push(
    `pair (the THIRD tree — recorded like a component, and compared by citation in BOTH modes, because the pair is where the ASSERTION lives):`,
  );
  lines.push(
    `  ${record.pair.name}  head=${record.pair.head}  branch=${record.pair.branch}  dirty=${record.pair.dirty ? "yes" : "no"}  ` +
      `changed=${record.pair.changed}  untracked=${record.pair.untracked}  diffHash=${record.pair.diffHash}`,
  );
  lines.push(`    path: ${record.pair.path}`);
  lines.push(`    untrackedDigest: ${record.pair.untrackedDigest}`);
  lines.push(`    headTreeHash: ${record.pair.headTreeHash} (the CONTENT of HEAD, and what this record is compared on)`);
  lines.push(
    `    head: ${record.pair.headInformational ?? PAIR_HEAD_INFORMATIONAL}`,
  );
  lines.push(`    compared fields: ${(record.pair.comparedFields ?? PAIR_COMPARED_FIELDS).join(", ")}`);
  lines.push(
    `    EXCLUDED from this identity: ${PAIR_EXCLUDED_PATHS.map((excluded) => `${excluded}/`).join(", ")} — this tool writes this very record there, so if those bytes counted, writing record #2 would invalidate record #1 and every feature would poison the next`,
  );
  lines.push("");
  lines.push("images (the label each built image carries, compared with that identity in the same phase):");
  if (record.images.length === 0) lines.push("  (none verified yet)");
  for (const image of record.images) {
    lines.push(
      `  ${image.component}  ${image.image ?? "(unnamed)"}  idInformational=${image.idInformational ?? "(unknown)"} (INFORMATIONAL: nothing compares it)  head=${image.head ?? "unknown"}  diff=${image.diff ?? "unknown"}`,
    );
  }
  lines.push("");
  if (record.scenario === null) {
    lines.push("scenario: (not measured yet)");
  } else {
    lines.push(`scenario: exit ${record.scenario.exit}, artifact ${record.scenario.artifact} (${record.scenario.artifactSha256})`);
    lines.push(`  ${record.scenario.verdict}`);
  }
  lines.push("");
  lines.push("not covered — what this certificate does NOT prove:");
  for (const entry of record.notCovered) lines.push(`  - ${entry.id}: ${entry.text}`);
  lines.push("");
  lines.push(`verdict: ${record.verdict}`);
  return lines.join("\n");
}

/**
 * The artifact finder: the scenario's OWN report, the most recent one under this run's directory.
 *
 * The runner writes `scenario-<label>-junit.xml` into the run's artifact directory
 * (`scenarios/lib/lane.mjs`), one `<stamp>/` subdirectory per invocation, so "the one this run
 * produced" is the newest candidate by mtime with the name by way of a tie-break. Nothing else in
 * that directory is a candidate — a `stack-id.txt` is not a report — and a run that produced none
 * answers `null`, which the caller turns into a refusal rather than into a record with no evidence.
 *
 * @param {{root?: string, artifactsPath?: string}} [options] `root` and the run's artifact directory,
 *   both injectable so the rule is provable without a run
 * @returns {{path: string, absolute: string, sha256: string}|null}
 */
export function findScenarioArtifact({ root = ROOT, artifactsPath = "artifacts" } = {}) {
  const base = path.join(root, artifactsPath);
  const found = [];

  const walk = (directory, depth) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (depth < ARTIFACT_DEPTH) walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !/^scenario-.*\.xml$/.test(entry.name)) continue;
      found.push({ absolute: full, mtimeMs: statSync(full).mtimeMs, sha256: sha256(readFileSync(full)) });
    }
  };
  walk(base, 0);
  if (found.length === 0) return null;

  found.sort((left, right) => right.mtimeMs - left.mtimeMs || left.absolute.localeCompare(right.absolute));
  const best = found[0];
  return { path: relativeTo(root, best.absolute), absolute: best.absolute, sha256: best.sha256 };
}

// ---------------------------------------------------------------------------------------
// The displacement: a record is never overwritten as a side effect
// ---------------------------------------------------------------------------------------

/**
 * Would writing `next` DISPLACE the record already there?
 *
 * Byte-identical is a no-op and needs no flag: a reader rerunning the same act against the same bytes
 * is not displacing anything. Anything else is a different record, and displacing one prints BOTH
 * sha256 values, so the human sees what is being replaced and what replaces it. `--replace` is the
 * act that makes the displacement a record instead of a side effect.
 *
 * @param {string|undefined} existing the bytes on disk, or undefined when there are none
 * @param {string} next the bytes this phase would write
 * @param {{replace: boolean, located: string, exitCode: number}} options
 * @returns {Refusal|null}
 */
function displacementOf(existing, next, { replace, located, exitCode }) {
  if (existing === undefined) return null;
  const before = sha256(existing);
  const after = sha256(next);
  if (before === after) return null;
  if (replace) return null;
  // EACH VALUE IS WRITTEN ONCE. `sha256()` already answers a `sha256:<hex>` string, so spelling
  // "sha256 ${value}" printed the label twice — `already exists with sha256 sha256:c45fb7a8…` — in a
  // sentence whose whole job is to make two hashes distinguishable by eye.
  return new Refusal(
    `certify: ${located} already exists with ${before} and this run would write ${after} — pass --replace to displace it, because a displaced record must be an act and not a side effect`,
    exitCode,
  );
}

/** The existing certificate's bytes, or undefined. One read, and it is the same door both phases use. */
function existingRecord(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/** Write the pair's evidence. The directory is created HERE and nowhere else, so a refusal leaves none. */
function writeEvidence(directory, json, text) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "certificate.json"), json);
  writeFileSync(path.join(directory, "certificate.txt"), text);
}

// ---------------------------------------------------------------------------------------
// The readers this process uses when it is NOT injected (git and docker, both local)
// ---------------------------------------------------------------------------------------

/** Both identities, from the resolved view every other script uses. Every git child asks a DIRECTORY. */
function identitiesNow() {
  return withoutInheritedGitContext(() => {
    const resolved = resolve();
    return Object.entries(resolved.manifest.components).map(([name]) => treeIdentity(name, resolved.dirs[name]));
  });
}

/** This core's own HEAD: the tooling revision the record is made with, and never the subject's. */
function toolNow() {
  return withoutInheritedGitContext(() => {
    const ref = gitText(ROOT, ["rev-parse", "--abbrev-ref", "HEAD"]);
    return { commit: gitText(ROOT, ["rev-parse", "HEAD"]), branch: ref === "HEAD" ? "detached" : ref };
  });
}

/** The pair's directory, derived by its own selector and joined onto this repository's root. */
function pairDirectoryNow() {
  return path.resolve(ROOT, resolvePairRoot());
}

/**
 * THE PAIR'S IDENTITY, resolved the way a component's is — through `treeIdentity`, one owner — with
 * one difference stated in {@link PAIR_EXCLUDED_PATHS}: this tool's own `evidence/` output is left
 * out, because counting it would make every record invalidate the previous one.
 *
 * Exported because `citation` must compare exactly this identity: a second resolver with a
 * different exclusion would be a second answer to "which pair bytes are the subject".
 */
export function pairIdentityNow() {
  return withoutInheritedGitContext(() => treeIdentity(PAIR_NAME, pairDirectoryNow(), { excludePaths: PAIR_EXCLUDED_PATHS }));
}

/** `docker compose config --format json` through the ONE compose door, or a refusal naming it. */
function composeModel() {
  const door = path.join(ROOT, "scripts", "compose.sh");
  const result = spawnSync(door, ["config", "--format", "json"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const because = " — the images this run built cannot be found without the rendered model";
  if (result.error !== undefined) throw new Refusal(`certify: the compose model could not be rendered (${result.error.message})${because}`, 1);
  if (result.status !== 0) {
    throw new Refusal(`certify: the compose model could not be rendered (scripts/compose.sh config --format json exited ${result.status}: ${(result.stderr ?? "").trim().split("\n").pop() || "no output"})${because}`, 1);
  }
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Refusal(`certify: the compose model is not JSON (${firstLine(error)})${because}`, 1);
  }
}

/**
 * The repository of an image reference: the ref without its tag, never a guess about a port.
 *
 * EXPORTED because it is the one derivation of "which repository a ref belongs to", and `citation`
 * needs the same answer to ask the image door about a record's repository: a second implementation
 * would be a second rule for one string.
 */
export function repositoryOfImage(image) {
  const text = String(image ?? "").trim();
  if (text === "") return "";
  const tag = tagOfImage(text);
  return tag === undefined ? text : text.slice(0, text.length - tag.length - 1);
}

/**
 * WHICH IMAGES ARE THIS PAIR'S, derived from the RENDERED COMPOSE MODEL and from nothing else.
 *
 * Every service that declares a `build` owns an image, and the image it renders names the repository
 * that image belongs to: `testenv/llmwiki:<tag>` is `testenv/llmwiki`. The answer is a SET, because two
 * services of one component build one repository under two names (`llmwiki` and `migrate-llmwiki`), and
 * it is SORTED, so a deletion list does not depend on the model's key order.
 *
 * Nothing here spells a repository: the pair owns those names (`compose/*.include.yml`), and a pair
 * that renames a service or an image moves one compose file and this reader follows. A PULLED image
 * declares no build (`db-llmwiki` renders `pgvector/pgvector:pg16` and builds nothing), so it is never
 * a candidate for removal — which is the whole reason this is derived rather than guessed.
 *
 * @param {object} model the rendered compose model (`docker compose config --format json`)
 * @returns {string[]} the repositories this pair builds, sorted
 */
export function builtRepositories(model) {
  const repositories = new Set();
  for (const service of Object.values(model?.services ?? {})) {
    if (service === null || typeof service !== "object" || service.build === undefined) continue;
    const image = typeof service.image === "string" ? service.image : "";
    if (image.trim() === "") continue;
    const repository = repositoryOfImage(image);
    if (repository !== "") repositories.add(repository);
  }
  return [...repositories].sort();
}

/**
 * ONE DOOR FOR IMAGE ACTS (`scripts/image-door.sh`): run one subcommand, or answer why it could not.
 *
 * The door's own sentence is passed through rather than re-worded, so a refusal a human reads is the
 * sentence the door wrote about the object it looked at, and this file keeps no second vocabulary for
 * images. Nothing throws here: a caller decides whether a failure is a refusal (`stamps`) or a reason
 * not to delete anything (`record`'s prune).
 */
function doorCommand(args) {
  const door = path.join(ROOT, "scripts", "image-door.sh");
  const result = spawnSync(door, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error !== undefined) return { ok: false, reason: `the image door could not be run (${result.error.message})` };
  if (result.status !== 0) {
    const sentence = String(result.stderr ?? "")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .pop();
    return { ok: false, reason: sentence === undefined ? `the image door exited ${result.status}` : sentence };
  }
  return { ok: true, stdout: String(result.stdout ?? "") };
}

/**
 * The door's `list`: the images of THESE repositories, each as `{repository, image, id, labels}`.
 *
 * One line per image is `<repository>:<tag>\t<id>\t<labels as JSON>` (the door's header states the
 * shape and why the labels belong to it). A line that does not split into those three fields, or whose
 * labels are not JSON, is DROPPED rather than guessed at — which is not a silent pass: the image then
 * carries no `testenv.stamp.component` label as far as `stamps` is concerned, and that is the "cannot
 * prove this image came from these bytes" refusal.
 */
function imagesOfRepositories(repositories) {
  if (repositories.length === 0) return { ok: true, images: [] };
  const listed = doorCommand(["list", ...repositories]);
  if (listed.ok !== true) return listed;

  const images = [];
  for (const line of listed.stdout.split("\n")) {
    if (line === "") continue;
    const fields = line.split("\t");
    if (fields.length !== 3) continue;
    const [image, id, labels] = fields;
    let parsed;
    try {
      parsed = JSON.parse(labels);
    } catch {
      continue;
    }
    images.push({ repository: repositoryOfImage(image), image, id, labels: parsed === null || typeof parsed !== "object" ? null : parsed });
  }
  return { ok: true, images };
}

/** The door's `remove`: ONE image, by id. The door refuses anything that is not an image. */
function removeOneImage(id) {
  const removed = doorCommand(["remove", id]);
  return removed.ok === true ? { ok: true } : removed;
}

/**
 * The stamps the images of this run carry, grouped by the component label.
 *
 * WHICH images are read comes from the compose model itself: every service that DECLARES a build, and
 * the image that service renders. No image name is spelled here, so a pair that renames a service or
 * an image moves one compose file and this reader follows.
 *
 * The labels and the ids come from the DOOR's `list`, filtered down to the refs the model declares: an
 * older tag of the same repository is a real image with a real stamp, and taking every image of the
 * repository would make two dirty states of one component look like "two distinct stamps" — the `local`
 * overwrite this feature removed, re-entering as a false refusal. A model-declared image the door does
 * not have contributes NO entry, which is not a silent pass: the component it belonged to then has no
 * stamp, and that is the "cannot prove" refusal.
 *
 * @param {object} model the rendered compose model
 * @param {(repositories: string[]) => ({ok: true, images: object[]}|{ok: false, reason: string})} listImages
 *   the door's `list`, injectable so the reader is provable without Docker
 * @returns {{component: string, image: string, idInformational: string, head: string, diff: string}[]}
 *   the id is recorded as `idInformational` and is compared by NOTHING: a record's image requirement is
 *   the TAG plus its STAMP, and a rebuild of identical bytes gives them a new id
 * @throws {Refusal} exit 1 when the door cannot list this pair's images: a door that did not answer is
 *   not a set of unlabelled images, and saying the latter would blame the images for a failure of the
 *   question
 */
export function stampsFromImages(model, listImages) {
  const listed = listImages(builtRepositories(model));
  if (listed.ok !== true) {
    throw new Refusal(`certify: cannot prove this image came from these bytes — ${listed.reason}`, 1);
  }
  const byRef = new Map(listed.images.map((one) => [one.image, one]));

  const entries = [];
  for (const service of Object.values(model?.services ?? {})) {
    if (service === null || typeof service !== "object" || service.build === undefined) continue;
    const image = typeof service.image === "string" ? service.image : "";
    if (image === "") continue;
    const found = byRef.get(image);
    if (found === undefined) continue;
    const component = found.labels?.[STAMP_LABEL.component];
    if (typeof component !== "string" || component === "") continue;
    entries.push({
      component,
      image,
      idInformational: found.id,
      head: found.labels[STAMP_LABEL.head] ?? "unknown",
      diff: found.labels[STAMP_LABEL.diff] ?? "unknown",
    });
  }
  return entries;
}

// ---------------------------------------------------------------------------------------
// S3 — the container that RUNS must be the container of the image this run stamped
// ---------------------------------------------------------------------------------------

/**
 * PROVE THAT WHAT RUNS IS THE IMAGE THIS RUN STAMPED, or refuse — the hole this phase exists to close.
 *
 * A stamp is read off an IMAGE, and an image is not a process. `up --build` rebuilds an image and then
 * does not necessarily replace a running container whose only difference is that image (D7 fixed `up`
 * by recreating the stale ones), so a certification could read FRESH labels off the new images while
 * the scenario ran against the OLD process and report CERTIFIED. This function is the second half of
 * that guard, INSIDE the certification: one line per build service, and a refusal instead of a green
 * when the container still runs other bytes.
 *
 * IT REUSES AND DOES NOT RE-IMPLEMENT. `scripts/recreate-stale.mjs` owns the decision ({@link stale}),
 * the container read, the running-image read and the recreation; this function injects them and
 * interprets the three answers it already defines: CURRENT, ABSENT and RECREATE. There is therefore
 * still exactly ONE `docker inspect` on a container in this repository, and `certify` types no docker
 * command of its own.
 *
 * WHAT IT COMPARES AGAINST IS THE IMAGE THIS RUN STAMPED, which is the entry `stampsFromImages`
 * resolved from the door's own `list` for this service's rendered ref: the labels that pass
 * `compareStamps` and the id a container must be running are then two facts about ONE image, read from
 * one place. A service whose image carries no stamp at all has nothing to compare here, and it is
 * printed as NOT MEASURED instead of being guessed at — `compareStamps` is what refuses that state for
 * a declared component, and this function must not become a second, differently worded refusal.
 *
 * A SERVICE WITH NO CONTAINER IS `absent`, AND THAT IS NOT A REFUSAL. `migrate-llmwiki` is a ONE-SHOT
 * service: it runs the migrations and EXITS, so `docker compose ps -q migrate-llmwiki` answers nothing
 * in a healthy lane. Refusing that would break every run for a state that is correct.
 *
 * TWO MODES, ONE FUNCTION. `recreate: true` is the `stamps` phase, which runs BEFORE the scenario, so a
 * stale container may be recreated through the guard and RE-READ: compose makes a NEW container, and
 * a service that comes back on the old image is a refusal naming the component, the container and the
 * stamped tag and id. `recreate: false` is the `record` phase, which runs AFTER the scenario: the
 * scenario already measured something, so recreating there would make the record describe a container
 * the scenario never touched — it refuses instead, and therefore writes no record.
 *
 * @param {object} input
 * @param {object} input.model the rendered compose model (`scripts/compose.sh config --format json`)
 * @param {object[]} input.entries the stamps this phase resolved (`stampsFromImages`), one per build
 *   service, each carrying the door's id (`idInformational`) and the ref it answered for
 * @param {{containerOf: Function, runningImage: Function, recreate: Function}} input.readers the
 *   module's readers, injected so no case needs a daemon
 * @param {boolean} [input.recreate] may this phase recreate a stale container? `stamps` yes, `record` no
 * @returns {{lines: string[], refusals: string[]}} the lines this phase prints, and the sentences that
 *   make it exit 1 — a refusal here always means NO record was written
 */
export function proveRunningContainers({ model, entries, readers, recreate = false }) {
  const lines = [];
  const refusals = [];
  const byRef = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (typeof entry?.image !== "string" || entry.image === "") continue;
    if (byRef.has(entry.image) !== true) byRef.set(entry.image, entry);
  }

  for (const [service, declared] of Object.entries(model?.services ?? {})) {
    // ONLY A SERVICE THAT DECLARES A BUILD OWNS AN IMAGE THIS RUN COULD HAVE STAMPED: a pulled image
    // (`pgvector/…`) never moves with the tree, so it is out of reach by construction, exactly as it
    // is for the guard `up` runs.
    if (declared === null || typeof declared !== "object" || declared.build === undefined) continue;
    const ref = typeof declared.image === "string" ? declared.image.trim() : "";
    const stamped = ref === "" ? undefined : byRef.get(ref);
    const stampedId = typeof stamped?.idInformational === "string" && stamped.idInformational !== "" ? stamped.idInformational : undefined;
    const component = typeof stamped?.component === "string" && stamped.component !== "" ? stamped.component : undefined;
    if (ref === "" || stampedId === undefined || component === undefined) {
      lines.push(
        `certify: not measured ${service} — no image this run stamped is named by '${ref === "" ? "(no image)" : ref}', so which bytes its container runs was not compared`,
      );
      continue;
    }

    const container = readers.containerOf(service);
    const hasContainer = container !== null && container !== undefined && container !== "";
    const running = hasContainer ? readers.runningImage(container) : null;
    const decision = stale({ running, resolved: stampedId, service });

    if (decision === CURRENT) {
      lines.push(`certify: current ${service} — its container ${container} runs ${running}, the image this run stamped (${ref})`);
      continue;
    }
    if (decision === ABSENT) {
      // THE ONE-SHOT CASE, printed and never refused: a service that exits after its work has no
      // container to compare, and that state is correct rather than a hole.
      lines.push(
        `certify: absent ${service} — no container runs for it, so there is nothing to compare (a one-shot service exits after its work)`,
      );
      continue;
    }

    // RECREATE: the container runs bytes that are not the image this run stamped. WHAT HAPPENS NEXT IS
    // THE PHASE'S DECISION, and the sentence names THE COMPONENT, THE CONTAINER and the STAMPED TAG AND
    // ID in both branches, because those three are what a human needs to act.
    const subject = `${component}'s service '${service}', container ${container} runs ${running}, while the image this run stamped is ${ref} id=${stampedId}`;
    if (recreate !== true) {
      refusals.push(
        `certify: refusing to certify a container that runs other bytes — ${subject}; this phase does NOT recreate, because the scenario has already run and a recreation now would make the record describe a container the scenario never touched, so NO record was written`,
      );
      continue;
    }

    readers.recreate(service);

    // THE RE-READ IS THE ASSERTION: a forced recreation makes a NEW container, so both answers are read
    // again — a service that comes back on the old image, or on no container at all, is a REFUSAL.
    const after = readers.containerOf(service);
    const afterHasContainer = after !== null && after !== undefined && after !== "";
    const afterId = afterHasContainer ? readers.runningImage(after) : null;
    if (afterId === null) {
      refusals.push(
        `certify: refusing to certify a container that runs other bytes — ${subject}, and it has NO container after it was recreated, so nothing proves which bytes run`,
      );
      continue;
    }
    if (afterId !== stampedId) {
      refusals.push(
        `certify: refusing to certify a container that runs other bytes — ${subject}, and it STILL runs ${afterId} (container ${after}) after a recreate, so the bytes the scenario would measure are not the bytes this run stamped`,
      );
      continue;
    }
    lines.push(`certify: recreated ${service} — container ${container} (${running}) was replaced by ${after} running ${afterId}, the image this run stamped for ${component}`);
  }

  return { lines, refusals };
}

// ---------------------------------------------------------------------------------------
// Retention: the records govern which images survive
// ---------------------------------------------------------------------------------------

/**
 * EVERY image the pair's records NAME, read from every record under `evidence/` — every feature.
 *
 * THE TAG IS THE NAMING AUTHORITY: a record names an image by `images[].image`, the rendered
 * `repository:tag`, because a record's image requirement IS the tag plus its stamp. The `images[].id` is
 * NOT a name — `certify` records it as `idInformational` — and under the tag rule a REBUILD of identical
 * bytes gives those bytes a NEW id, so a prune that protected by id would delete the very image a live
 * record cites the moment Docker rebuilt it: the decision undone by its own relaxation.
 *
 * AN OLDER RECORD THAT CARRIES ONLY AN ID is still read, as a FALLBACK THAT CAN ONLY PROTECT. When an
 * entry carries a ref, its id is not read at all; when it carries none, the id joins `protectedIds`, and
 * the prune consults that set to KEEP an image and never to choose one for removal. An id therefore
 * cannot condemn anything, and it cannot shadow a ref either.
 *
 * THREE STATES ARE `ok: false` AND THEY ARE ALL THE SAME ANSWER, because the caller may not prune:
 * the directory cannot be listed (including the case where it does not exist — a directory nobody could
 * look at is not an empty one), a `certificate.json` exists and cannot be parsed, or its `images` is not
 * an array. A directory holding no `certificate.json` is not a record and is skipped: the convention is
 * `evidence/<feature>/certificate.json`, and `evidence/README.md` is a file, not a record.
 *
 * Every image act needs a reader that REPORTS failure rather than answering an empty set, because the
 * empty set would mean "no record names anything" — the answer that deletes the most.
 *
 * @param {string} directory the pair's `evidence/` directory
 * @param {string} [label] how that directory is spelled in a sentence (`evidence`)
 * @returns {{ok: true, names: Set<string>, protectedIds: Set<string>, records: number}|{ok: false, reason: string}}
 *   `names` are the TAG refs (what may keep an image), `protectedIds` are ids read from a record that
 *   carries no ref (they can keep an image, never choose one)
 */
export function recordNamesUnder(directory, label = "evidence") {
  let listed;
  try {
    listed = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    return { ok: false, reason: `${label}/ cannot be listed (${firstLine(error)})` };
  }

  const names = new Set();
  const protectedIds = new Set();
  let records = 0;
  for (const entry of listed) {
    if (entry.isDirectory() !== true) continue;
    const file = path.join(directory, entry.name, "certificate.json");
    if (existsSync(file) !== true) continue;
    const located = `${label}/${entry.name}/certificate.json`;
    let record;
    try {
      record = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      return { ok: false, reason: `${located} cannot be read (${firstLine(error)})` };
    }
    if (!Array.isArray(record?.images)) return { ok: false, reason: `${located} carries no \`images\` array` };
    records += 1;
    for (const image of record.images) {
      if (image === null || typeof image !== "object") continue;
      // THE REF IS THE NAME, and `continue` is the rule: a record that carries a tag is read by its tag
      // and by nothing else, so a stale id beside it cannot protect bytes nobody's tag names.
      const ref = typeof image.image === "string" ? image.image.trim() : "";
      if (ref !== "") {
        names.add(ref);
        continue;
      }
      const id = typeof image.id === "string" ? image.id.trim() : "";
      if (id !== "") protectedIds.add(id);
    }
  }
  return { ok: true, names, protectedIds, records };
}

/**
 * THE PRUNE: remove the images of this pair's built repositories that no record names.
 *
 * It returns LINES instead of printing them, so the phase that decided to prune is the one place the
 * output is ordered — and it never throws, never changes a verdict and never removes anything it could
 * not first prove safe. Every reason not to prune is a line that names it:
 *
 *   * a record that cannot be read, or a directory that cannot be listed, stops the WHOLE prune;
 *   * an image a record names BY TAG is kept, whatever its id says — the tag is a record's image
 *     requirement, and a rebuild of identical bytes gives them a new id, so protecting by id would
 *     delete the image a live record cites;
 *   * an image OUTSIDE the pair's built repositories is never a candidate, so a database image and every
 *     other pulled image is out of reach by construction;
 *   * the images THIS run verified are exempt, because the record that names them is written after this
 *     call (`pruneBeforeRecord` order, stated in `recordPhase`).
 *
 * @param {{model: object, entries: object[], readers: {names: Function, list: Function, remove: Function}}} input
 * @returns {{lines: string[], removed: object[], candidates: object[]}}
 */
export function pruneUnnamedImages({ model, entries, readers }) {
  const lines = [];
  const nothing = (reason) => {
    lines.push(`certify: retained — NO image was pruned: ${reason}; an unreadable record might name any image, so a partial prune would be a guess`);
    return { lines, removed: [], candidates: [] };
  };

  const named = readers.names();
  if (named.ok !== true) return nothing(named.reason);
  // THE FALLBACK IS PROTECT-ONLY: an id read from a record that carries no ref can KEEP an image, and it
  // is never consulted to choose one — so no image becomes a candidate because of an id either.
  const protectedIds = named.protectedIds ?? new Set();

  const listed = readers.list(builtRepositories(model));
  if (listed.ok !== true) return nothing(listed.reason);

  // WHAT THIS RUN JUST VERIFIED, by id AND by ref: the record about to be written names the REFS, and the
  // ids are the same images' own names, so a door that answered a ref with another id (a rebuild between
  // two phases) still cannot delete the image the record is about to describe.
  const exempt = new Set();
  for (const entry of entries) {
    if (typeof entry.idInformational === "string" && entry.idInformational !== "") exempt.add(entry.idInformational);
    if (typeof entry.image === "string" && entry.image !== "") exempt.add(entry.image);
  }

  // A CANDIDATE MUST CARRY AN ID: the door's `list` always answers one, and an entry that lost it is not
  // something this program may hand to `remove` — the deletion is by id, and a missing id would be a
  // refusal from the door at best and a guess at worst. WHAT KEEPS AN IMAGE IS ITS REF, and only a record
  // that carries no ref at all can keep one by id.
  const candidates = listed.images.filter(
    (one) =>
      typeof one.id === "string" &&
      one.id !== "" &&
      named.names.has(one.image) !== true &&
      protectedIds.has(one.id) !== true &&
      exempt.has(one.id) !== true &&
      exempt.has(one.image) !== true,
  );

  const removed = [];
  for (const one of candidates) {
    const outcome = readers.remove(one.id);
    if (outcome.ok === true) {
      removed.push(one);
      lines.push(`certify: removed ${one.image} id=${one.id} — no record under the pair's evidence/ names it`);
      continue;
    }
    lines.push(`certify: NOT removed ${one.image} id=${one.id} — ${outcome.reason}`);
  }

  if (candidates.length === 0) {
    lines.push("certify: retained every image — nothing of this pair's naming is unnamed by a record, so nothing was removed");
  } else {
    lines.push(`certify: pruned ${removed.length} of ${candidates.length} image(s) that no record names`);
  }
  return { lines, removed, candidates };
}

// ---------------------------------------------------------------------------------------
// The three phases
// ---------------------------------------------------------------------------------------

/** The `--scenario-exit <n>` argument, and the only argument `record` takes. */
function scenarioExitOf(argv) {
  let value;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    let candidate;
    if (argument === "--scenario-exit") candidate = argv[(index += 1)];
    else if (argument.startsWith("--scenario-exit=")) candidate = argument.slice("--scenario-exit=".length);
    else throw new Refusal(`certify: record does not take '${argument}' (only --scenario-exit <n>, the scenario runner's own exit code)`, 2);
    if (value !== undefined) throw new Refusal("certify: --scenario-exit was given twice; say it once", 2);
    value = candidate;
  }
  if (value === undefined || !/^-?\d+$/.test(value)) {
    throw new Refusal(
      `certify: record needs --scenario-exit <n>, the exit code the scenario's own runner returned (got '${value ?? "(nothing)"}')`,
      2,
    );
  }
  return Number(value);
}

/** `plan`: resolve both identities, decide the mode, and refuse BEFORE anything is built. */
function planPhase({ argv, context, out }) {
  if (argv.length > 0) throw new Refusal(`certify: plan takes no argument (got '${argv[0]}')`, 2);
  const feature = checkFeature(context.env.CERTIFY_FEATURE);
  const identities = context.identities();
  const decision = decideMode(identities, { workingTree: context.workingTree });
  const pair = context.pairIdentity();
  const tool = context.tool();
  const candidate = composeRecord({ feature, decision, identities, pair, tool, images: [], scenario: null, generatedAt: null });

  const located = `evidence/${feature}/certificate.json`;
  const directory = path.join(context.pairDirectory(), "evidence", feature);
  const refusal = displacementOf(existingRecord(path.join(directory, "certificate.json")), candidate.json, {
    replace: context.replace,
    located,
    exitCode: 1,
  });
  if (refusal !== null) throw refusal;

  const lines = [];
  lines.push(`certify: plan — feature '${feature}', ${identities.length} declared component(s) resolved`);
  for (const identity of identities) {
    lines.push(
      `  ${identity.name}  path=${identity.path}  head=${identity.head}  branch=${identity.branch}  ` +
        `dirty=${identity.dirty ? "yes" : "no"}  changed=${identity.changed}  untracked=${identity.untracked}  diffHash=${identity.diffHash}`,
    );
  }
  lines.push(`  mode ${decision.mode}${decision.localOnly ? " (LOCAL-ONLY)" : ""}`);
  lines.push(`  publishable: ${decision.publishable} — ${decision.publishable ? PUBLISHABLE_REASON : LOCAL_ONLY_REASON}`);
  lines.push(
    `  ${pair.name}  path=${pair.path}  head=${pair.head}  branch=${pair.branch}  dirty=${pair.dirty ? "yes" : "no"}  ` +
      `changed=${pair.changed}  untracked=${pair.untracked}  diffHash=${pair.diffHash} (the THIRD tree; ${PAIR_EXCLUDED_PATHS.join(", ")}/ excluded because this tool writes it)`,
  );
  lines.push(`  evidence: ${located} (${existsSync(directory) ? "this feature already has a directory" : "nothing exists there yet"})`);
  lines.push("  next: up, then stamps, then the scenario, then record — each phase re-derives this identity");
  out.write(`${lines.join("\n")}\n`);
  return 0;
}

/** `stamps`: resolve the identities AGAIN and prove the images came from those bytes. */
function stampsPhase({ argv, context, out, err }) {
  if (argv.length > 0) throw new Refusal(`certify: stamps takes no argument (got '${argv[0]}')`, 2);
  checkFeature(context.env.CERTIFY_FEATURE);
  const identities = context.identities();
  decideMode(identities, { workingTree: context.workingTree });

  const entries = context.stamps();
  const problems = compareStamps(identities, entries);
  if (problems.length > 0) {
    for (const problem of problems) err.write(`${problem}\n`);
    return 1;
  }

  const declared = new Set(identities.map((identity) => identity.name));
  const ignored = [...new Set(entries.map((entry) => entry.component))].filter((name) => !declared.has(name));
  const lines = [];
  lines.push(`certify: stamps — ${entries.length} labelled image(s) and ${identities.length} declared component(s)`);
  for (const identity of identities) {
    const image = entries.find((entry) => entry.component === identity.name);
    lines.push(`  ${identity.name}  ${image.image}  idInformational=${image.idInformational ?? "(unknown)"}  head=${image.head}  diff=${image.diff}`);
  }
  for (const name of ignored) lines.push(`  ignored: ${name} (not a component this manifest declares)`);

  // THE CONTAINER GUARD, AFTER the stamps and BEFORE the scenario runs (S3/S7e): a stamp read off a
  // fresh image proves nothing about a container still running the old bytes, and THIS is the only
  // position before the scenario. A recreation is allowed here because nothing has been measured yet.
  const containers = proveRunningContainers({ model: context.model(), entries, readers: context.containers, recreate: true });
  lines.push(...containers.lines);
  if (containers.refusals.length > 0) {
    out.write(`${lines.join("\n")}\n`);
    for (const refusal of containers.refusals) err.write(`${refusal}\n`);
    return 1;
  }

  lines.push("certify: every declared component's image carries the stamp of the bytes this phase resolved");
  out.write(`${lines.join("\n")}\n`);
  return 0;
}

/** `record`: everything the two phases above prove, plus the scenario's own artifact — and writes it. */
function recordPhase({ argv, context, out, err }) {
  const exitCode = scenarioExitOf(argv);
  const feature = checkFeature(context.env.CERTIFY_FEATURE);
  const identities = context.identities();
  // Each phase re-derives and re-verifies: a tree or an image that moved between two phases is caught
  // HERE, instead of being measured once and trusted for the rest of the run.
  const decision = decideMode(identities, { workingTree: context.workingTree });
  const pair = context.pairIdentity();

  const entries = context.stamps();
  const problems = compareStamps(identities, entries);
  if (problems.length > 0) {
    for (const problem of problems) err.write(`${problem}\n`);
    return 1;
  }

  // THE CONTAINER GUARD, RE-CHECKED AND WITH `recreate: false` (S3/S7e). This phase runs AFTER the
  // scenario, so a recreation here would swap the container the scenario measured for one it never
  // touched, and the record would describe bytes nobody ran. It REFUSES instead, which is why a stale
  // container at this point writes NO record.
  const containers = proveRunningContainers({ model: context.model(), entries, readers: context.containers, recreate: false });
  if (containers.refusals.length > 0) {
    for (const line of containers.lines) out.write(`${line}\n`);
    for (const refusal of containers.refusals) err.write(`${refusal}\n`);
    return 1;
  }

  const artifact = context.artifact();
  if (artifact === null) {
    err.write(
      "certify: no scenario report was produced this run — there is no scenario-*.xml in the run's artifact directory, so nothing describes what was run and NO record was written\n",
    );
    return 1;
  }

  const composed = composeRecord({
    feature,
    decision,
    identities,
    pair,
    tool: context.tool(),
    images: entries.filter((entry) => identities.some((identity) => identity.name === entry.component)),
    scenario: scenarioOf(exitCode, artifact),
    generatedAt: context.now(),
  });

  const located = `evidence/${feature}/certificate.json`;
  const directory = path.join(context.pairDirectory(), "evidence", feature);
  const refusal = displacementOf(existingRecord(path.join(directory, "certificate.json")), composed.json, {
    replace: context.replace,
    located,
    exitCode: 1,
  });
  if (refusal !== null) throw refusal;

  // THE ONE DESTRUCTIVE ACT OF THIS PROGRAM, and its position is part of the proof.
  //
  // AFTER the stamp comparison (above): a run whose images cannot be proven to be these bytes never
  // reaches this line, so nothing is deleted on behalf of a record that will not be written. AFTER the
  // artifact and displacement checks (above): a run that writes no record deletes nothing either. BEFORE
  // `writeEvidence` (below): the record of THIS run NAMES its own images only once it exists, which is
  // why the prune exempts the images this run just verified (`entries`) — they are inside the pair's own
  // repositories and no record names them yet.
  const retained = pruneUnnamedImages({
    model: context.model(),
    entries,
    readers: { names: context.recordNames, list: context.listImages, remove: context.removeImage },
  });

  writeEvidence(directory, composed.json, composed.text);
  const lines = [];
  lines.push(`certify: recorded ${located} (sha256 ${sha256(composed.json)}) and evidence/${feature}/certificate.txt`);
  lines.push(
    `certify: verdict ${composed.record.verdict} — mode ${decision.mode}${decision.localOnly ? " (LOCAL-ONLY)" : ""}, publishable: ${decision.publishable}`,
  );
  // THE CONTAINERS THIS RECORD DESCRIBES, printed with it: the check ran above, before the artifact and
  // before the prune, so these lines are the ones that make the record honest about WHAT RAN.
  lines.push(...containers.lines);
  // THE REMOVALS ARE PRINTED AFTER THE RECORD LINE, and they are printed as they happened: the record
  // line is the phase's own outcome, and a deletion nobody can see is a deletion nobody can audit.
  lines.push(...retained.lines);
  out.write(`${lines.join("\n")}\n`);
  return composed.record.verdict === "CERTIFIED" ? 0 : 1;
}

// ---------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------

/**
 * The entry point. A refusal is a line on stderr and its own exit code; a crash is a crash.
 *
 * @param {string[]} argv `plan` | `stamps` | `record --scenario-exit <n>`
 * @param {{out?: object, err?: object, env?: object, identities?: Function, pairIdentity?: Function,
 *          stamps?: Function, tool?: Function, artifact?: Function, pairRoot?: Function,
 *          model?: Function, listImages?: Function, removeImage?: Function, recordNames?: Function,
 *          containerOf?: Function, runningImage?: Function, recreateContainer?: Function,
 *          now?: Function}} [io] every
 *   reader is injectable, which is what lets the unit cases prove the refusals without Docker, the
 *   network or a writable product checkout — `containerOf`, `runningImage` and `recreateContainer` are
 *   `scripts/recreate-stale.mjs`'s own readers, so the container guard is provable the same way
 * @returns {number} 0 green, 1 measured and refused, 2 misuse with nothing started
 */
export function main(argv, io = {}) {
  const out = io.out ?? process.stdout;
  const err = io.err ?? process.stderr;
  const env = io.env ?? process.env;

  // THE MODEL IS RENDERED AT MOST ONCE PER PROCESS. Two readers ask for it — the stamp reader (which
  // service carries which image) and the retention reader (which repositories this pair owns) — and
  // they must be answering about ONE render, because a model that moved between the two questions
  // would let the prune delete a repository the stamp reader was still proving.
  const model = io.model ?? once(composeModel);

  const context = {
    env,
    workingTree: env.CERTIFY_WORKING_TREE === "1",
    replace: env.CERTIFY_REPLACE === "1",
    now: io.now ?? (() => new Date().toISOString()),
    identities: io.identities ?? identitiesNow,
    pairIdentity: io.pairIdentity ?? pairIdentityNow,
    model,
    stamps: io.stamps ?? (() => stampsFromImages(model(), context.listImages)),
    listImages: io.listImages ?? imagesOfRepositories,
    removeImage: io.removeImage ?? removeOneImage,
    // THE CONTAINER GUARD'S EFFECTS, imported from `scripts/recreate-stale.mjs` and never re-spelled:
    // the container read, the running-image read and the recreation all belong to that module, so this
    // file cannot become a second place that inspects a container.
    containers: {
      containerOf: io.containerOf ?? containerOfService,
      runningImage: io.runningImage ?? runningImageOf,
      recreate: io.recreateContainer ?? recreateService,
    },
    tool: io.tool ?? toolNow,
    pairDirectory: io.pairRoot ?? pairDirectoryNow,
    artifact:
      io.artifact ??
      (() => {
        const run = profile(env.RUN_ID);
        return findScenarioArtifact({ root: ROOT, artifactsPath: run.RUN_ARTIFACTS_PATH });
      }),
  };
  // The records live where this program WRITES them: the pair's `evidence/`, derived through the pair
  // selector and never spelled. Read through the same directory the record is written into, so a
  // reader cannot bless an image on the strength of a record from another pair.
  context.recordNames = io.recordNames ?? (() => recordNamesUnder(path.join(context.pairDirectory(), "evidence")));

  const [phase = "", ...rest] = argv;
  try {
    if (!PHASES.includes(phase)) {
      throw new Refusal(
        `certify: '${phase === "" ? "(nothing)" : phase}' is not a phase — certify has three, and they run in this order: ${PHASES.join(", ")}`,
        2,
      );
    }
    if (phase === "plan") return planPhase({ argv: rest, context, out });
    if (phase === "stamps") return stampsPhase({ argv: rest, context, out, err });
    return recordPhase({ argv: rest, context, out, err });
  } catch (error) {
    if (error instanceof Refusal) {
      // One line, naming its own subject: a refusal a reader has to parse is a refusal that reads
      // like a crash.
      err.write(`${error.message}\n`);
      return error.exitCode;
    }
    throw error;
  }
}

if (process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`certify: ${firstLine(error)}\n`);
    process.exitCode = 1;
  }
}
