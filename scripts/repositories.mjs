/**
 * @file scripts/repositories.mjs
 * @description WHAT this environment tests: the declared manifest, the recorded provenance, and
 * the two modes that turn the declaration into a build source.
 *
 * ## Why this file exists
 *
 * Today the environment builds from whatever is checked out in the sibling working trees, so two
 * runs at the same branch can have tested DIFFERENT code and one word — "green" — cannot tell
 * them apart. That is a false green of a second kind: it does not lie about the result, it lies
 * about the input. So the input is declared (`repositories/manifest.yaml`) and recorded (the
 * provenance block), and a disagreement between the two is a refusal, not a footnote.
 *
 * ## The two modes
 *
 *   working-tree (default, today's behaviour)
 *     The sibling checkout IS the build source. Nothing is copied, nothing is pinned: the block
 *     records branch, HEAD, HEAD subject, whether the tree is dirty, a stable hash of the tracked
 *     diff, the untracked count AND a digest of those untracked paths' contents, and the component
 *     REFUSES when its HEAD is not the manifest's declared `ref` or when `require_clean: true` meets
 *     a dirty tree.
 *
 *   clone (opt-in, REPO_MODE=clone)
 *     Each component is cloned from its local path into `runs/<run token>/repos/<name>` and
 *     checked out at the declared `ref`; `git clone` from disk only, never a network fetch and
 *     never `git worktree` (which would write into the upstream `.git/`). The compose build
 *     contexts and the upstream bind mounts move to the clone, so the images are built from the
 *     pinned code and the architectural bind mounts of the frontend come from the clone too.
 *
 * The mode is printed in the provenance block, because a reader must always know whether the
 * code under test came from a working tree (possibly dirty) or from a clone at a pinned ref.
 *
 * ## What this module is NOT
 *
 * Not a dependency graph and not a scenario taxonomy. It knows two things: which components exist
 * and what git says about them right now. An unknown key in the manifest is an ERROR by name, so
 * "a manifest, not a DSL" is mechanical rather than aspirational.
 *
 * ## CLI
 *
 *   node scripts/repositories.mjs --export        # `export K='V'` lines, for `eval`
 *   node scripts/repositories.mjs --make          # `K=V|K=V`, for `$(eval)` in the Makefile
 *   node scripts/repositories.mjs --json          # the resolved view, as JSON
 *   node scripts/repositories.mjs provenance      # the provenance block + PASS/FAIL verdicts
 *   node scripts/repositories.mjs provenance --json   # the same facts as structure
 *   node scripts/repositories.mjs clone           # materialize the clones (no-op in working-tree)
 *   node scripts/repositories.mjs verify < model.json   # build contexts ARE the resolved trees
 *
 * `provenance` and `verify` exit non-zero on a refusal; `clone` exits non-zero when a clone at
 * another ref already occupies the run's directory instead of silently reusing it.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RETIRED_TAGS, serviceKeyOf, tagOfImage } from "./image-tag.mjs";
import { loadManifest, pairView } from "./pair.mjs";
import { profile } from "./run-profile.mjs";

// The manifest READER moved to `scripts/pair.mjs` when the manifest gained the pair's vocabulary:
// one module owns the declaration. This one still re-exports the two names, and nothing in this
// repository reads them from here — every reader imports `scripts/pair.mjs` directly — so the
// re-export is a leftover shape, not a dependency.
export { loadManifest, parseManifest } from "./pair.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_CLONE_ROOT = path.join(ROOT, "runs");

/** The two modes. Anything else is refused by name rather than mapped onto a safe default. */
export const MODES = ["working-tree", "clone"];

// THE IMAGE TAG IS NOT COMPUTED HERE, deliberately. It is the tree's identity, derived from the stamp
// `scripts/image-freshness.mjs` computes, and `scripts/image-tag.mjs` owns its one grammar: this
// module in the other direction already imports from here, so anything else would be a cycle and —
// worse — a SECOND computation of one fact, which is the defect the tag removed. What this module
// does with a tag is READ it and REFUSE it: see {@link verifyModel}.

// ---------------------------------------------------------------------------------------
// Resolution: the mode, the run identity, and the directory each component builds from
// ---------------------------------------------------------------------------------------

function cloneRoot() {
  return path.resolve(process.env.REPO_CLONE_ROOT ?? DEFAULT_CLONE_ROOT);
}

/** Where a NON-default run records the mode `make up` materialized, next to its clones. */
function recordedModeFile(run) {
  return path.join(cloneRoot(), run.RUN_TOKEN, "repo-mode");
}

/**
 * `REPO_MODE`, or the mode the run itself recorded.
 *
 * The mode is an INPUT *and* a property of the run: `up` in clone mode records it beside the
 * clones, so a later reader of the same run sees the code the stack was built from instead of
 * silently falling back to the working tree. Three rules keep that honest:
 *
 *   * an explicit `REPO_MODE` always wins (it is how you change your mind);
 *   * the DEFAULT lane never reads a recorded mode, so nothing a clone-mode experiment did can
 *     change the documented single-run lane;
 *   * removing the run's clones (`runs/<token>`) removes the record with them, so a cleaned run
 *     forgets it.
 *
 * Unset with no record is `working-tree`. An unknown value is refused BY NAME — never mapped onto
 * a safe default.
 */
export function mode() {
  const raw = (process.env.REPO_MODE ?? "").trim();
  if (raw !== "") {
    if (!MODES.includes(raw)) {
      throw new Error(`REPO_MODE '${raw}' is not a mode this environment knows: use 'working-tree' (default, the sibling checkout as it is) or 'clone' (the declared ref, cloned under runs/).`);
    }
    return raw;
  }
  const run = profile(process.env.RUN_ID);
  if (run.RUN_ID === "default") return "working-tree";
  const marker = recordedModeFile(run);
  if (!existsSync(marker)) return "working-tree";
  const recorded = readFileSync(marker, "utf8").trim();
  if (!MODES.includes(recorded)) {
    throw new Error(`${marker} records mode '${recorded}', which is not a mode this environment knows: use 'working-tree' or 'clone' (or remove the file and pass REPO_MODE explicitly).`);
  }
  return recorded;
}

/** Where the mode came from, for the provenance block: it must never be a mystery. */
export function modeSource() {
  const raw = (process.env.REPO_MODE ?? "").trim();
  if (raw !== "") return "REPO_MODE";
  if (mode() === "working-tree") return "default";
  return `recorded by this run's make up (${relative(recordedModeFile(profile(process.env.RUN_ID)))})`;
}

/**
 * The resolved view: mode, run identity, clone root, and one directory per component.
 *
 * `working-tree` resolves to the manifest's own path (so the default lane renders byte-identical
 * build contexts). `clone` resolves to `runs/<run token>/repos/<name>`, a run-scoped directory in
 * OUR tree: two clone runs at two refs never share a checkout, and no upstream `.git` is touched.
 */
export function resolve(manifest = loadManifest()) {
  const run = profile(process.env.RUN_ID, pairView(manifest));
  const repoMode = mode();
  const runRoot = path.join(cloneRoot(), run.RUN_TOKEN);
  const dirs = {};
  for (const name of Object.keys(manifest.components)) {
    dirs[name] = repoMode === "clone" ? path.join(runRoot, "repos", name) : manifest.components[name].path;
  }
  return {
    mode: repoMode,
    modeSource: modeSource(),
    runId: run.RUN_ID,
    token: run.RUN_TOKEN,
    cloneRoot: cloneRoot(),
    runRoot,
    dirs,
    manifest,
  };
}

/** Every value other scripts and the Makefile need, derived once. */
function exportsOf(resolved) {
  const values = {
    REPO_MODE: resolved.mode,
    REPO_MANIFEST: resolved.manifest.path,
    REPO_CLONE_ROOT: resolved.cloneRoot,
    REPO_RUN_ROOT: resolved.runRoot,
  };
  for (const [name, component] of Object.entries(resolved.manifest.components)) {
    const key = name.toUpperCase().replace(/-/g, "_");
    values[`REPO_${key}_PATH`] = component.path;
    values[`REPO_${key}_DIR`] = resolved.dirs[name];
    values[`REPO_${key}_REF`] = component.ref;
  }
  return values;
}

// ---------------------------------------------------------------------------------------
// git
// ---------------------------------------------------------------------------------------

export function gitText(dir, args) {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

/**
 * Porcelain status, WITHOUT trimming: the first column of the first line is meaningful (an
 * unstaged ` M path` starts with a space), so trimming the whole output shifts every path by one
 * character — measured, it reported `GENTS.md` for `AGENTS.md`.
 */
function gitStatus(dir) {
  const raw = execFileSync("git", ["-C", dir, "status", "--porcelain"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  return raw.split("\n").filter((line) => line !== "");
}

/**
 * The diff hash of a CLEAN tree: the sha256 of an EMPTY diff, truncated exactly the way
 * `trackedDiffHash` truncates. Every clean tree shares this value, which is the point — it is what
 * a caller compares against when "the tree is clean" has to be a fact rather than a claim.
 */
export const CLEAN_DIFF_HASH = `sha256:${createHash("sha256").update(Buffer.alloc(0)).digest("hex").slice(0, 16)}`;

/**
 * A STABLE hash of the tracked changes: `git diff HEAD` (staged and unstaged together) with
 * `--binary` so a binary edit cannot hash as nothing. A clean tree hashes the empty diff, which is
 * the one value every clean tree shares — that is the point (it changes only when the code does).
 *
 * `pathspec` narrows the hash to a subtree, which is what an image built from a SUBDIRECTORY of a
 * repository needs (`scripts/image-freshness.mjs`): an edit elsewhere in the same repository
 * cannot then make that image look stale. With no pathspec the whole-tree value is unchanged, so
 * the provenance block and the stamp can never disagree about the same tree.
 */
export function trackedDiffHash(dir, pathspec = []) {
  const filter = pathspec.length === 0 ? [] : ["--", ...pathspec];
  const buffer = execFileSync("git", ["-C", dir, "diff", "HEAD", "--binary", "--no-color", "--no-ext-diff", ...filter], {
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
  });
  return `sha256:${createHash("sha256").update(buffer).digest("hex").slice(0, 16)}`;
}

/**
 * THE CONTENT OF A TREE AT HEAD: `sha256:<64 hex>` over git's own listing of the entries HEAD carries.
 *
 * WHY THIS FIELD EXISTS AT ALL, AND WHY IT IS THE PAIR'S AND NOT A COMPONENT'S. For a COMPONENT,
 * `head` is a stable fact about a tree this environment never writes to: a commit sha names those bytes
 * and goes on naming them, so a record can be compared against it forever. For the PAIR it is not, and
 * the difference is this toolbox's own output: `certify` writes its record INTO the pair repository, so
 * PUBLISHING a record moves the very head the record would be compared against. There is no fixpoint —
 * re-certifying writes a record naming the PRE-commit head, and committing THAT record moves it again —
 * so a pair identity built on `head` makes a record uncitable the moment it is committed: a record that
 * cannot survive being written down. What the pair's identity needs is therefore its CONTENT: the tree
 * HEAD carries, for the paths that are not excluded. That value does not move when this tool publishes
 * a record, and it DOES move when a byte of the case file moves — INCLUDING a committed rewrite, which
 * leaves the pair clean (empty tracked diff, empty untracked set, the clean digest) and which nothing
 * else in this identity can see. That last sentence is why `head` could not simply be dropped.
 *
 * WHAT IS HASHED, and why the exclusion is applied here rather than as a pathspec: git's own `ls-tree`
 * listing gives one entry per path — mode, type, object sha and path, in git's own order — and the digest
 * is the sha256 of the KEPT entries JOINED BY A NUL BYTE (not by a newline: two joins are two different
 * digests, and only the NUL join is unambiguous for a path that contains a line break). `ls-tree` does NOT
 * support `:(exclude)` pathspec magic
 * (measured: `fatal: :(exclude)evidence: pathspec magic not supported by this command`), so the
 * exclusion is applied to the entries this module already asked git for: same entries, same order.
 *
 * A DIRECTORY THAT IS NOT A CHECKOUT, or whose HEAD cannot be read, is a REFUSAL naming the directory —
 * never a digest of nothing. A digest of nothing would compare EQUAL to another unreadable tree, and two
 * unknown trees would then identify each other.
 *
 * @param {string} dir the checkout to read HEAD's content from
 * @param {{excludePaths?: string[], name?: string}} [options] repository-relative directories to leave
 *   out, and the name to prefix a refusal with (the component's name, when one is available)
 * @returns {string} `sha256:<64 hex>`
 * @throws when the directory is absent, is not a git checkout, or cannot answer about HEAD; the message
 *   names the directory
 */
export function headTreeHash(dir, options = {}) {
  const excludePaths = Array.isArray(options?.excludePaths) ? options.excludePaths : [];
  const prefix = typeof options?.name === "string" && options.name !== "" ? `${options.name}: ` : "";
  const why = "so the content of its tree cannot be identified";

  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`${prefix}${dir} does not exist, ${why}`);
  if (!existsSync(path.join(dir, ".git"))) throw new Error(`${prefix}${dir} is not a git checkout, ${why}`);

  let listing;
  try {
    listing = execFileSync("git", ["-C", dir, "ls-tree", "-r", "--full-tree", "-z", "HEAD", "--", "."], {
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024,
    });
  } catch (error) {
    const because = String(error?.stderr ?? error?.message ?? error).toString().split("\n")[0];
    throw new Error(`${prefix}the HEAD of ${dir} cannot be read (${because}), ${why}`);
  }

  const entries = listing.toString("utf8").split("\u0000").filter((one) => one !== "");
  // An entry is `<mode> SP <type> SP <object> TAB <path>`; the path is NOT used for anything but the
  // exclusion test, and the entry itself is hashed exactly as git printed it.
  const kept = excludePaths.length === 0 ? entries : entries.filter((entry) => !isExcluded(entry.slice(entry.indexOf("\t") + 1), excludePaths));
  return `sha256:${createHash("sha256").update(kept.join("\u0000")).digest("hex")}`;
}

/**
 * The digest of a CLEAN untracked set: the sha256 of EMPTY bytes, in the same shape as
 * {@link CLEAN_DIFF_HASH}.
 *
 * A constant rather than "no value", so a clean tree's identity is STABLE and COMPARABLE: two clean
 * trees of the same component answer one string, and a caller can ask "is anything untracked here?"
 * by comparing against it instead of by branching on a missing field. It is the value the digest
 * itself produces for an empty list — the constant names it, it does not override it.
 */
export const CLEAN_UNTRACKED_DIGEST = `sha256:${createHash("sha256").update(Buffer.alloc(0)).digest("hex")}`;

/** Byte order, never the host locale: a digest that sorts differently on another machine is not stable. */
function byteOrder(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Is this repository-relative path inside one of the excluded directories? */
function isExcluded(pathname, excludePaths) {
  return excludePaths.some((excluded) => pathname === excluded || pathname.startsWith(`${excluded}/`));
}

/**
 * The UNTRACKED paths git lists, respecting `.gitignore` and excluding named directories.
 *
 * `-z` and not a newline-separated listing: a path may contain a newline, and splitting on `\n`
 * would then invent two paths out of one. The exclusion pathspecs are git's own `:(exclude)`
 * magic, so an ignored directory is never even listed — `artifacts/`, `node_modules/` and
 * `workdir/` cannot enter an identity, which is what makes the identity about the CODE.
 *
 * `subpath` narrows the listing to ONE repository-relative directory: it is the leading pathspec,
 * and the whole-tree spelling (`.` plus the exclusions) is what an empty `subpath` still asks for,
 * so the untracked set a component has always answered does not move by one byte.
 *
 * @param {string} dir the checkout
 * @param {string[]} excludePaths repository-relative directories to leave out
 * @param {string} [subpath] one repository-relative directory to keep, `""` for the whole tree
 * @returns {string[]} repository-relative paths, NUL-separated by git and never locale-sorted here
 */
function untrackedPaths(dir, excludePaths, subpath = "") {
  const args = ["-C", dir, "ls-files", "--others", "--exclude-standard", "-z"];
  if (subpath !== "" || excludePaths.length > 0) {
    args.push("--", subpath === "" ? "." : subpath, ...excludePaths.map((excluded) => `:(exclude)${excluded}`));
  }
  const raw = execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  return raw.split("\u0000").filter((one) => one !== "");
}

/**
 * A STABLE DIGEST of the untracked paths AND THEIR CONTENTS: `sha256:<64 hex>` over the sorted
 * (path, git blob sha) pairs.
 *
 * WHY THE CONTENT AND NOT ONLY THE COUNT. A count says "something untracked exists"; it says nothing
 * about WHICH bytes, so editing a file that is already untracked moves no field at all — and a
 * LOCAL-ONLY record of those bytes stays citable through the edit. That is the same lie the tree
 * identity exists to kill, one level down, and the two-agent case is where it bites: on the day two
 * agents are working, their work IS untracked. Content is hashed through git's own blob hashing
 * (`git hash-object`), so the value agrees with what git would store and needs no second
 * implementation of "what is a file's content".
 *
 * A PATH CONTAINING A LINE BREAK IS REFUSED BY NAME, and the reason is NOT that this listing cannot
 * carry it: `-z` is NUL-separated, so it can, and the COUNT is read from this very same listing
 * (`untrackedPaths(dir, excludePaths).length` in {@link treeIdentity}) — so the count and this digest
 * always describe ONE set. The refusal exists because the identity publishes more than those two
 * fields: `changedPaths` is read from `git status --porcelain`, which is newline-separated, and the
 * record's page prints paths as lines. A name with a line break would be ambiguous in THOSE fields
 * while being exact in these two, and an identity whose halves disagree about which files it is
 * talking about is the defect this module exists to remove. So it refuses the path by name — a
 * refusal a human can act on — instead of shipping a hash over a set the rest of the identity cannot
 * describe.
 *
 * @param {string} name the component, for the refusal's sentence
 * @param {string} dir the checkout
 * @param {string[]} excludePaths repository-relative directories to leave out of the identity
 * @param {string} [subpath] one repository-relative directory to keep, `""` for the whole tree
 * @returns {string} `sha256:<64 hex>`, or {@link CLEAN_UNTRACKED_DIGEST} for an empty set
 */
function untrackedDigestOf(name, dir, excludePaths, subpath = "") {
  const paths = untrackedPaths(dir, excludePaths, subpath).sort(byteOrder);
  if (paths.length === 0) return CLEAN_UNTRACKED_DIGEST;

  const unrepresentable = paths.find((one) => one.includes("\n") || one.includes("\r"));
  if (unrepresentable !== undefined) {
    throw new Error(
      `${name}: an untracked path in ${dir} contains a line break (${JSON.stringify(unrepresentable)}), and this identity refuses it rather than mis-hash it — the untracked count and this digest are read from two listings, and a name one of them cannot hand back would make them describe different sets`,
    );
  }

  let blobs;
  try {
    blobs = execFileSync("git", ["-C", dir, "hash-object", "--", ...paths], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024,
    })
      .split("\n")
      .filter((one) => one !== "");
  } catch (error) {
    throw new Error(`${name}: an untracked path in ${dir} could not be hashed (${String(error?.message ?? error).split("\n")[0]}), so these bytes cannot be identified`);
  }
  if (blobs.length !== paths.length) {
    throw new Error(`${name}: git hashed ${blobs.length} untracked path(s) but listed ${paths.length} in ${dir}, so these bytes cannot be identified`);
  }

  // An ORDERED SET of (path, blob sha) pairs, sorted by path, serialised unambiguously: JSON escapes
  // every separator, so two different sets can never serialise to the same bytes.
  const pairs = paths.map((pathname, index) => [pathname, blobs[index]]);
  return `sha256:${createHash("sha256").update(JSON.stringify(pairs)).digest("hex")}`;
}

/**
 * THE UNTRACKED DIGEST OF ONE SUBTREE of a checkout — the same primitive, narrowed by a pathspec.
 *
 * WHY A SUBTREE NEEDS IT, and why it is a separate export instead of an option on
 * {@link treeIdentity}. One image this environment builds is produced from a SUBDIRECTORY of this
 * repository (the pair's provider stub), so its stamp has to identify the stub's bytes and only
 * those: a whole-tree untracked digest would move when an unrelated file became untracked anywhere
 * in this repository, and the stub image would be re-tagged for code it does not contain — the same
 * false move the tracked-diff pathspec already removes. `treeIdentity`'s own contract is NOT widened
 * for it: that primitive answers about a repository, its returned fields are pinned by 48 cases, and
 * an option that changed them for one caller would make one name mean two things. So the narrow
 * question is asked under its own name, by the one implementation that already binds untracked
 * CONTENT (git's own blob hashing) rather than a second one.
 *
 * `subpath === ""` is EXACTLY the whole-tree digest {@link treeIdentity} answers: same listing, same
 * exclusions, same value for the same bytes. A non-empty `subpath` is a path relative to `dir`'s top
 * level — the caller derives it, because only the caller knows which subtree it built from.
 *
 * Everything that makes the whole-tree digest honest applies unchanged: NUL-separated listing,
 * `:(exclude)` magic, byte-order sort, the line-break refusal by name, `git hash-object` for the
 * content, and {@link CLEAN_UNTRACKED_DIGEST} for an empty set.
 *
 * @param {string} name the component (or the image) the refusal is about
 * @param {string} dir the checkout's top level — the repository that OWNS the subtree
 * @param {{subpath?: string, excludePaths?: string[]}} [options] the subtree to keep (repository-
 *   relative; `""` for the whole tree) and the directories to leave out
 * @returns {string} `sha256:<64 hex>`, or {@link CLEAN_UNTRACKED_DIGEST} when nothing under the
 *   subtree is untracked
 * @throws when an untracked path under the subtree contains a line break or cannot be hashed; the
 *   message names the component and the path
 */
export function untrackedDigestUnder(name, dir, { subpath = "", excludePaths = [] } = {}) {
  return untrackedDigestOf(name, dir, Array.isArray(excludePaths) ? excludePaths : [], subpath);
}

/** Does HEAD satisfy the declared ref? A sha is a prefix match; anything else is a branch name. */
function refMatches(declared, head, branch) {
  if (/^[0-9a-f]{7,40}$/i.test(declared)) return head.toLowerCase().startsWith(declared.toLowerCase());
  return branch === declared;
}

/**
 * WHY A TREE CANNOT BE IDENTIFIED AT ALL, or `null` when it can.
 *
 * The two states are told apart because they are two different repairs — create the checkout, or
 * point the manifest at one — and one reader adds a remedy of its own for the first. Nothing below
 * this line asks git anything: a directory git cannot answer about is not a git answer.
 *
 * @param {string} name the component, for the sentence
 * @param {string} dir the absolute directory to identify
 * @returns {{kind: "absent"|"not-a-checkout", message: string}|null}
 */
function unidentifiable(name, dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return { kind: "absent", message: `${name}: ${dir} does not exist` };
  if (!existsSync(path.join(dir, ".git"))) return { kind: "not-a-checkout", message: `${name}: ${dir} is not a git checkout` };
  return null;
}

/**
 * THE IDENTITY OF ONE TREE: what git says about a component RIGHT NOW — and nothing about what the
 * manifest requires of it.
 *
 * This is the ONE owner of "what git says" (S11). Every consumer that has to name the bytes under
 * test reads it here: the provenance block below, and `scripts/certify.mjs`, which records the same
 * facts in a certificate. A second implementation would be a second answer to one question, and the
 * two would drift exactly when it matters.
 *
 * It is deliberately NOT `inspect()`: `inspect()` judges a tree against the manifest (`ref`,
 * `require_clean`) and answers issues. A DIRTY tree is a state this primitive describes and never
 * refuses — an uncommitted tree is a legitimate subject for a certificate that says so out loud,
 * which is what `certify --working-tree` exists to write (S3b). So the manifest's `require_clean`
 * refusal never runs through here.
 *
 * `branch` is the NAME a record carries, and `detached` is a name rather than git's literal `HEAD`
 * answer: git prints the string `HEAD` for a detached checkout, and a reader of a certificate must
 * not have to know that to learn nobody is on a branch. `gitRef` keeps git's own answer, because the
 * provenance block has printed it since before this primitive existed and its output does not move.
 *
 * `untracked` is the COUNT, kept beside `untrackedDigest` for a human reader; the digest is what
 * binds WHICH untracked bytes are here (see {@link untrackedDigestOf}).
 *
 * `headTreeHash` is the CONTENT of HEAD ({@link headTreeHash}): the field a caller compares when a moved
 * COMMIT must not be mistaken for moved bytes. It is on every identity and it is compared for one of
 * them — see `scripts/certify.mjs`'s `COMPONENT_COMPARED_FIELDS` and `PAIR_COMPARED_FIELDS` — because
 * a component's head is stable while the pair's head moves whenever this tool publishes a record.
 *
 * `excludePaths` leaves named directories out of the identity — untracked listing, tracked diff and
 * the changed paths alike. It exists for one caller and one reason: the PAIR repository holds
 * `evidence/`, which THIS TOOLBOX writes into, so counting those bytes would let writing record #2
 * invalidate record #1. A component passes nothing and its identity is unchanged.
 *
 * @param {string} name the component's name, as the manifest declares it
 * @param {string} dir the directory to identify — a checkout this module must never write to
 * @param {{excludePaths?: string[]}} [options] repository-relative directories to leave out
 * @returns {{name: string, path: string, head: string, headTreeHash: string, branch: string, gitRef: string,
 *   dirty: boolean, changed: number, changedPaths: string[], diffHash: string, untracked: number,
 *   untrackedDigest: string}}
 * @throws when the tree cannot be identified at all, or when an untracked path cannot be represented;
 *   the message names the component and the path
 */
export function treeIdentity(name, dir, options = {}) {
  const blocked = unidentifiable(name, dir);
  if (blocked !== null) throw new Error(`${blocked.message}, so its bytes cannot be identified`);
  const excludePaths = Array.isArray(options.excludePaths) ? options.excludePaths : [];
  // The pathspec of the TRACKED diff: the whole tree, minus the excluded directories. With nothing
  // excluded the pathspec is empty, so the value is byte-identical to what it always was.
  const diffPathspec = excludePaths.length === 0 ? [] : [".", ...excludePaths.map((excluded) => `:(exclude)${excluded}`)];

  const gitRef = gitText(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const status = gitStatus(dir);
  // A porcelain line is `XY <path>`, so the path starts at the third character — and it is sliced
  // per line, never on the joined output, because the first column of the first line carries a
  // meaningful space (see {@link gitStatus}).
  const changedPaths = status
    .filter((line) => !line.startsWith("??"))
    .map((line) => line.slice(3))
    .filter((pathname) => !isExcluded(pathname, excludePaths));
  const untracked = untrackedPaths(dir, excludePaths).length;
  const untrackedDigest = untrackedDigestOf(name, dir, excludePaths);

  return {
    name,
    path: relative(dir),
    head: gitText(dir, ["rev-parse", "HEAD"]),
    headTreeHash: headTreeHash(dir, { excludePaths, name }),
    branch: gitRef === "HEAD" ? "detached" : gitRef,
    gitRef,
    dirty: changedPaths.length > 0,
    changed: changedPaths.length,
    changedPaths,
    diffHash: trackedDiffHash(dir, diffPathspec),
    untracked,
    untrackedDigest,
  };
}

/**
 * Read one component's git state and decide its verdict.
 *
 * Nothing here writes to the repository it reads: `git status`, `git diff`, `git rev-parse` and
 * `git log` are read-only, which is what lets this run against a checkout this environment must
 * never modify (S3).
 */
export function inspect(name, component, dir) {
  const issues = [];
  const base = {
    name,
    declaredRef: component.ref,
    requireClean: component.require_clean === true,
    dir,
    packages: Array.isArray(component.packages) ? component.packages : [],
    note: typeof component.note === "string" ? component.note : "",
  };

  const blocked = unidentifiable(name, dir);
  if (blocked !== null) {
    // A REMEDY HINT, so it names the ONE supported entry point (`./bin/testenv`, S4). There is no
    // `testenv` verb that clones on its own — `repos` is internal, a prerequisite of `up` and not a
    // workflow — so the honest remedy names the command whose clone step materializes the checkout
    // and says that no separate verb exists, rather than inventing one.
    const because =
      blocked.kind === "absent" && mode() === "clone"
        ? " — clone mode materializes it with `./bin/testenv up`, whose clone step makes the checkout (there is no separate clone command)"
        : "";
    return {
      ...base,
      missing: true,
      issues: [blocked.kind === "absent" ? `${blocked.message}${because}.` : `${blocked.message}, so its code cannot be identified.`],
    };
  }

  // THE GIT FACTS COME FROM THE ONE PRIMITIVE (S11). `gitRef` and not `branch` is what the block
  // prints: it printed git's own answer before this primitive existed, and that output does not move.
  const identity = treeIdentity(name, dir);
  const branch = identity.gitRef;
  const head = identity.head;
  const subject = gitText(dir, ["log", "-1", "--pretty=%s"]);
  const changed = identity.changedPaths;
  const untracked = identity.untracked;
  const untrackedDigest = identity.untrackedDigest;
  const dirty = identity.dirty;
  const diff = identity.diffHash;

  if (!refMatches(component.ref, head, branch)) {
    issues.push(
      `${name}: the manifest declares ref '${component.ref}' but HEAD is ${head} on branch '${branch}' — check out the declared ref, or update repositories/manifest.yaml, because a report must not claim code the environment did not build.`,
    );
  }
  if (component.require_clean === true && dirty) {
    const shown = changed.slice(0, 5).map((line) => line.slice(3)).join(", ");
    issues.push(
      `${name}: require_clean is true and ${changed.length} tracked path(s) are modified/deleted (${shown}${changed.length > 5 ? ", …" : ""}) — commit, stash or revert them, or declare require_clean: false.`,
    );
  }

  return { ...base, branch, head, subject, dirty, changed: changed.length, untracked, untrackedDigest, diff, issues };
}

/**
 * The provenance record: the block a human reads, AND the same facts as structure.
 *
 * One computation, two renderings. `provenance --json` must never be a second reading of the
 * trees: if it were, the block and the document could disagree about what was tested, which is
 * the defect this whole module exists to prevent (S25).
 */
export function provenanceReport(resolved) {
  const lines = [];
  lines.push("=== provenance: what code was tested ===");
  lines.push(
    `mode: ${resolved.mode}${resolved.mode === "clone" ? ` — clones of the declared refs under ${relative(resolved.runRoot)}` : " — the sibling checkout as it is, possibly dirty"} (from ${resolved.modeSource})`,
  );
  lines.push(`run: ${resolved.runId}`);
  lines.push(`manifest: ${relative(resolved.manifest.path)}`);
  lines.push("");

  const components = {};
  let failures = 0;
  for (const [name, component] of Object.entries(resolved.manifest.components)) {
    const state = inspect(name, component, resolved.dirs[name]);
    const where = relative(state.dir);
    if (state.missing === true) {
      lines.push(`${name}  ${where}`);
      lines.push(`  declared ref=${component.ref}`);
    } else {
      lines.push(
        `${name}  ref=${component.ref}  branch=${state.branch}  HEAD=${state.head}  dirty=${state.dirty ? "yes" : "no"}  changed=${state.changed}  untracked=${state.untracked}  diff=${state.diff}`,
      );
      lines.push(`  path=${where}  require_clean=${state.requireClean}  subject=${state.subject}`);
      if (state.packages.length > 0) lines.push(`  packages=${state.packages.join(",")}`);
      if (state.note !== "") lines.push(`  note=${state.note}`);
    }
    if (state.issues.length === 0) {
      lines.push(`  PASS ${name}: HEAD matches declared ref '${component.ref}'${state.dirty ? ` (dirty: ${state.changed} tracked path(s) recorded)` : " and the tree is clean"}`);
    } else {
      failures += state.issues.length;
      for (const issue of state.issues) lines.push(`  FAIL ${issue}`);
    }

    components[name] = {
      name,
      path: where,
      declaredRef: state.declaredRef,
      requireClean: state.requireClean,
      missing: state.missing === true,
      ...(state.missing === true
        ? {}
        : {
            branch: state.branch,
            head: state.head,
            subject: state.subject,
            dirty: state.dirty,
            changed: state.changed,
            untracked: state.untracked,
            // The digest is in the STRUCTURE only: the human line above keeps the shape it has always
            // had, and a 64-hex value on every line would push the facts that decide the verdict out
            // of view. The structured block is where a machine reads the new field.
            untrackedDigest: state.untrackedDigest,
            diff: state.diff,
          }),
      packages: state.packages,
      note: state.note,
      issues: state.issues,
      verdict: state.issues.length === 0 ? "PASS" : "FAIL",
    };
  }
  lines.push("");
  if (failures === 0) {
    lines.push(`provenance: OK — ${Object.keys(resolved.manifest.components).length} component(s) match the manifest in ${resolved.mode} mode`);
  } else {
    lines.push(`provenance: ${failures} problem(s) — this run may not proceed while the declaration and the trees disagree`);
  }

  return {
    mode: resolved.mode,
    modeSource: resolved.modeSource,
    runId: resolved.runId,
    manifest: relative(resolved.manifest.path),
    failures,
    components,
    text: lines.join("\n"),
  };
}

/** The block as text, which is what every report embeds. */
export function provenanceText(resolved) {
  const report = provenanceReport(resolved);
  return { text: report.text, failures: report.failures };
}

function relative(absolute) {
  const rel = path.relative(ROOT, absolute);
  return rel === "" || rel.startsWith("..") ? absolute : rel;
}

// ---------------------------------------------------------------------------------------
// Clone mode
// ---------------------------------------------------------------------------------------

function isGitCheckout(dir) {
  return existsSync(path.join(dir, ".git"));
}

/**
 * Materialize the clones of the declared refs under the run's own directory.
 *
 * `git clone --no-hardlinks --local <path> <dest>`: the source is the LOCAL path (no network
 * fetch), and `--no-hardlinks` copies the object store instead of linking it, so nothing in this
 * environment can ever write into an upstream `.git/`. `git worktree` is not used for exactly that
 * reason: it writes administrative files into the repository it borrows from.
 *
 * Idempotent for the same ref, LOUD for a different one: an existing clone at another ref is a
 * refusal naming the directory to remove, never a silent reuse of code the manifest did not ask for.
 */
export function materialize(resolved, log = (line) => console.log(line)) {
  if (resolved.mode !== "clone") return [];
  const made = [];
  // Recorded BESIDE the clones, so a later reader of this run sees the code the stack was built
  // from without re-typing `REPO_MODE=clone`; removing the run's clones removes it with them.
  mkdirSync(resolved.runRoot, { recursive: true });
  writeFileSync(path.join(resolved.runRoot, "repo-mode"), "clone\n");
  for (const [name, component] of Object.entries(resolved.manifest.components)) {
    const dest = resolved.dirs[name];
    const declared = component.ref;

    if (isGitCheckout(dest)) {
      const head = gitText(dest, ["rev-parse", "HEAD"]);
      const branch = gitText(dest, ["rev-parse", "--abbrev-ref", "HEAD"]);
      if (refMatches(declared, head, branch)) {
        log(`repos: ${name} already cloned at ${head.slice(0, 12)} (${relative(dest)})`);
        made.push({ name, dir: dest, head, reused: true });
        continue;
      }
      throw new Error(
        `repos: ${dest} exists and is at ${head.slice(0, 12)}, not the declared ref '${declared}'. Remove this run's clones first (RUN_ID=${resolved.runId} — the directory to delete is ${relative(resolved.runRoot)}), then clone again.`,
      );
    }
    if (existsSync(dest)) {
      throw new Error(`repos: ${dest} exists and is not a git checkout; remove ${relative(resolved.runRoot)} before cloning.`);
    }

    if (!existsSync(component.path)) {
      throw new Error(`repos: cannot clone ${name}: the manifest's path ${component.path} does not exist.`);
    }

    mkdirSync(path.dirname(dest), { recursive: true });
    execFileSync("git", ["clone", "--no-hardlinks", "--local", component.path, dest], {
      stdio: ["ignore", "inherit", "inherit"],
    });
    if (/^[0-9a-f]{7,40}$/i.test(declared)) {
      gitText(dest, ["checkout", "--detach", declared]);
    } else {
      gitText(dest, ["checkout", declared]);
    }

    const head = gitText(dest, ["rev-parse", "HEAD"]);
    const branch = gitText(dest, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (!refMatches(declared, head, branch)) {
      throw new Error(`repos: ${name} was cloned into ${dest} but HEAD is ${head}, not the declared ref '${declared}'.`);
    }
    log(`repos: ${name} cloned from ${component.path} at ${declared} -> ${relative(dest)} (HEAD ${head.slice(0, 12)})`);
    made.push({ name, dir: dest, head, reused: false });
  }
  return made;
}

// ---------------------------------------------------------------------------------------
// The rendered compose model must BUILD from those trees, and TAG what it built with them
// ---------------------------------------------------------------------------------------

function isInside(parent, child) {
  const relativePath = path.relative(path.resolve(parent), path.resolve(child));
  return relativePath !== "" && !relativePath.startsWith("..") && !path.isAbsolute(relativePath);
}

/**
 * The PER-SERVICE tags the RENDER EXPORTED, read from the environment `scripts/stamps.sh` already
 * evaluated: `STAMP_SERVICE_<SERVICE>_TAG`, keyed by `serviceKeyOf(service)`.
 *
 * WHY PER SERVICE, and why this is the whole rule. A flat set of exported tags accepts a SWAPPED
 * pair entry: put the backend's tag on the `web` image and the tag is still "one this render
 * exported". `certify` compares the images' LABELS, which a swapped interpolation does not touch, so
 * nothing downstream would notice that the frontend's bytes named the backend's identity. Binding
 * each service to its OWN tag is what makes that impossible: `web` must equal the tag the frontend's
 * build was given, not merely a tag somebody stamped.
 *
 * WHY THE DEFAULT READS THE ENVIRONMENT. This module has no shell and must not grow a second stamp
 * computation: `scripts/image-freshness.mjs` owns the stamp and its tags, and `scripts/compose.sh`
 * evals that file's exports before every render — so they are already in the environment this check
 * runs in, and they are the very strings the includes interpolated. Reading them is reading the
 * render's own answer; recomputing them here would be the second computation of one fact that this
 * whole change removes. A caller that holds the mapping can pass it instead ({@link verifyModel}'s
 * third argument), which is what makes the rule testable without a shell.
 *
 * An EMPTY map is not a pass: a check that accepts everything when it has nothing to compare against
 * is the silence this module exists to remove, so `verifyModel` refuses rather than waving through.
 *
 * @param {Record<string, string|undefined>} [environment] where to read them from (a probe's own map)
 * @returns {Map<string, string>} normalized service key -> the tag that service's build exported
 */
export function exportedServiceTags(environment = process.env) {
  const tags = new Map();
  for (const [key, value] of Object.entries(environment)) {
    const match = /^STAMP_SERVICE_([A-Z0-9_]+)_TAG$/.exec(key);
    if (match === null) continue;
    const tag = String(value ?? "").trim();
    if (tag !== "") tags.set(match[1], tag);
  }
  return tags;
}

/** Normalize an injected service→tag map (a `Map` or a plain object) to `Map<key, tag>`. */
function serviceTagMap(expected) {
  const entries = expected instanceof Map ? [...expected.entries()] : Object.entries(expected ?? {});
  return new Map(entries.map(([service, tag]) => [serviceKeyOf(service), String(tag ?? "").trim()]));
}

/**
 * Check that the RENDERED model builds from the resolved components, and that each build carries its
 * OWN tree identity as the image's tag.
 *
 * This is the mechanical half of "the report says what was tested": a build context that still
 * points at the upstream checkout while `REPO_MODE=clone` would produce a green whose images came
 * from other code — and an image whose tag is not THAT SERVICE's tree identity (`:local`, `:latest`,
 * a tag nothing exported, or ANOTHER component's tag) would let one build stand in for another. Both
 * are refusals that name the service.
 *
 * WHICH SERVICES CARRY A TAG is decided by the MODEL, not by a list: every service that DECLARES a
 * build must name an image whose tag EQUALS its own `STAMP_SERVICE_<SERVICE>_TAG` — including the
 * pair's provider stub, which is not a manifest component but IS an image this environment builds. A
 * service with no build is out of scope: its image comes from a registry.
 *
 * THE FLAT MEMBERSHIP RULE IS GONE, deliberately. "The tag is one this render exported" is weaker
 * than "the tag is THIS service's exported tag", and keeping the weaker one beside the stronger one
 * would only lengthen every refusal sentence to say the same thing twice; equality with the
 * service's own tag subsumes it.
 *
 * @param {object} model - `docker compose config --format json`.
 * @param {object} resolved - the view from `resolve()`.
 * @param {Map<string,string>|Record<string,string>} [expectedTags] - service -> the tag its build
 *   exported (default: the environment the render set)
 * @returns {string[]} one problem per mismatched service; empty means the model builds and tags the
 *   trees.
 */
export function verifyModel(model, resolved, expectedTags = exportedServiceTags()) {
  const problems = [];
  const view = pairView(resolved.manifest);
  // WHICH SERVICES THIS TREE BUILDS is declared, not typed here: a component with `packages` is a
  // monorepo that builds one image per package from `<tree>/<package>`, and any other component
  // builds its declared `builds` services from the tree root. The expected contexts are therefore
  // derived from the manifest, and a service pair the declaration does not name is not this
  // module's business to guess.
  const expected = {};
  for (const component of view.components) {
    const dir = resolved.dirs[component.name];
    if (dir === undefined) continue;
    if (component.packages.length > 0) {
      for (const pkg of component.packages) expected[pkg] = path.join(dir, pkg);
      continue;
    }
    for (const service of component.builds ?? []) expected[service] = dir;
  }
  // The suite image is PROFILE-GATED (`tiers`), so the lane render does not carry it. When the
  // model does carry it (a tier run), it must build the same tree as the backend image.
  if (model?.services?.["backend-suite"] !== undefined) expected["backend-suite"] = resolved.dirs.backend;

  for (const [service, want] of Object.entries(expected)) {
    if (want === undefined) continue;
    const actual = model?.services?.[service]?.build?.context;
    if (actual === undefined) {
      problems.push(`${service}: no build context in the rendered model (expected ${relative(want)} in ${resolved.mode} mode)`);
      continue;
    }
    if (path.resolve(String(actual)) !== path.resolve(want)) {
      problems.push(`${service}: build context is ${actual}, but ${resolved.mode} mode builds from ${relative(want)}`);
      continue;
    }
    if (resolved.mode === "clone" && !isInside(resolved.runRoot, actual)) {
      problems.push(`${service}: build context ${actual} is outside this run's clone directory ${relative(resolved.runRoot)}`);
    }
  }

  // THE TAG (S1): an image's tag is the tree identity of the bytes it was built from, and nothing
  // else — so it must EQUAL the tag the service's own build exported, and the two tags that stand for
  // "whatever was here before" are refused by name. The mode is a LABEL, not a tag: identical bytes
  // reuse one image whatever built them.
  const expectedTagsByService = serviceTagMap(expectedTags);
  if (expectedTagsByService.size === 0) {
    problems.push(
      "image tag: this command was given no exported service tag to compare against (STAMP_SERVICE_<SERVICE>_TAG), so no image's tag can be proved to name the bytes it was built from — run it through ./bin/testenv, which evaluates scripts/stamps.sh before composing",
    );
  }
  for (const [service, definition] of Object.entries(model?.services ?? {})) {
    if (definition === null || typeof definition !== "object" || Array.isArray(definition)) continue;
    if (definition.build === undefined) continue;
    const key = `STAMP_SERVICE_${serviceKeyOf(service)}_TAG`;
    if (!expectedTagsByService.has(serviceKeyOf(service))) {
      problems.push(
        `${service}: it declares a build and no ${key} was exported for it, so nothing says which bytes that image may name — run this through ./bin/testenv, which evaluates scripts/stamps.sh before composing`,
      );
      continue;
    }
    const image = definition.image;
    if (image === undefined) {
      problems.push(
        `${service}: it declares a build and names no image, so Compose renders ':latest' under a name nobody exported — spell this component's tag (${key})`,
      );
      continue;
    }
    const tag = tagOfImage(image);
    if (tag === undefined) {
      problems.push(`${service}: image is ${image}, whose reference carries no tag — Compose renders that as ':latest', and this service's own tag is ${key}`);
      continue;
    }
    if (RETIRED_TAGS.includes(tag)) {
      problems.push(
        `${service}: image is ${image}, whose tag '${tag}' is not a tree identity — this environment retired it, so an image may only carry the tag of the bytes it was built from (this service's own tag is ${key})`,
      );
      continue;
    }
    const want = expectedTagsByService.get(serviceKeyOf(service));
    if (tag !== want) {
      problems.push(
        `${service}: image is ${image}, whose tag '${tag}' is not this service's own tree identity '${want}' (${key}) — a swapped tag names one component's bytes with another component's identity`,
      );
    }
  }

  // The frontend's architectural bind mounts come from the same tree as its image.
  for (const target of ["/data/workspace/.pi/skills", "/home/node/.agents/agents"]) {
    const mount = (model?.services?.server?.volumes ?? []).find((volume) => volume.target === target);
    if (mount === undefined) {
      problems.push(`server: no ${target} mount in the rendered model`);
      continue;
    }
    if (resolved.dirs.frontend !== undefined && !isInside(resolved.dirs.frontend, mount.source)) {
      problems.push(`server: ${target} is mounted from ${mount.source}, outside the ${resolved.mode} frontend tree ${relative(resolved.dirs.frontend)}`);
    }
  }

  return problems;
}

// ---------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------

function asExport(values) {
  return Object.entries(values)
    .map(([key, value]) => `export ${key}='${String(value).replace(/'/g, `'\\''`)}'`)
    .join("\n");
}

function asMake(values) {
  return Object.entries(values).map(([key, value]) => `${key}=${String(value)}`).join("|");
}

function main(argv) {
  const [command = "--export", ...rest] = argv;
  const resolved = resolve();

  if (command === "--export" || command === "--make" || command === "--json") {
    const values = exportsOf(resolved);
    if (command === "--export") console.log(asExport(values));
    else if (command === "--make") console.log(asMake(values));
    else console.log(JSON.stringify(values, null, 2));
    return 0;
  }

  if (command === "provenance") {
    // `--json` is the SAME computation, rendered as structure: one owner, two shapes. A refusal
    // is a document too, so a parser never has to read prose to learn what happened.
    const { text, ...facts } = provenanceReport(resolved);
    const { failures } = facts;
    const unknown = rest.filter((argument) => argument !== "--json");
    if (unknown.length > 0) {
      console.error(`repositories: provenance does not take '${unknown[0]}' (only --json)`);
      return 2;
    }
    if (rest.includes("--json")) console.log(JSON.stringify(facts, null, 2));
    else console.log(text);
    return failures === 0 ? 0 : 1;
  }

  if (command === "clone") {
    materialize(resolved);
    return 0;
  }

  if (command === "verify") {
    let model;
    try {
      model = JSON.parse(readFileSync(0, "utf8"));
    } catch {
      console.error("repositories: FAIL — probe unreadable, the rendered compose model is not JSON");
      return 1;
    }
    const problems = verifyModel(model, resolved);
    for (const problem of problems) console.log(`FAIL: ${problem}`);
    if (problems.length > 0) {
      console.error(
        `repositories: ${problems.length} build source(s) do not match REPO_MODE=${resolved.mode}; nothing may be built from code the manifest does not declare.`,
      );
      return 1;
    }
    console.log(
      `repositories: OK — every image is built from the ${resolved.mode} tree (${Object.entries(resolved.dirs).map(([name, dir]) => `${name}=${relative(dir)}`).join(", ")})`,
    );
    return 0;
  }

  console.error(`usage: repositories.mjs [--export|--make|--json|provenance [--json]|clone|verify] (got '${command}')`);
  return 2;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`repositories: ${error.message}`);
    process.exitCode = 1;
  }
}
