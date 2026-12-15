/**
 * @file scripts/image-freshness.mjs
 * @description THE IMAGE STAMPS the compose render labels every image it builds with.
 *
 * ## What this file is
 *
 * Every image this environment builds is labelled at build time with five facts about the tree it
 * came from: the component name, that tree's `HEAD` sha, the stable tracked-diff hash
 * `scripts/repositories.mjs` computes, the mode (`working-tree` / `clone`) and the tree root as
 * built. This module computes those values for the CURRENT trees and prints them as
 * `export STAMP_*='…'` lines, which `scripts/stamps.sh` evals into the caller's shell and the pair's
 * compose includes interpolate with no fallback.
 *
 * ## The TAG, beside the labels, from the same stamp
 *
 * The same block also exports `STAMP_<COMPONENT>_TAG`: the tree's identity as a docker tag, which
 * the pair's `image:` lines spell. It is `scripts/image-tag.mjs`'s `tagOf` applied ONCE to the stamp
 * this file already computed for that component, so the image's own name and the labels on the image
 * cannot disagree about which bytes they describe — one computation, two renderings, which is what
 * `:local` (one tag for every build, so every build overwrote the last) was not.
 *
 * The tag is the WHOLE identity, including the CONTENT of the untracked paths: `<head12>-<diff16>-
 * <untracked12>`. The tracked diff alone could not see an untracked file at all, so two different
 * dirty states used to answer one tag and the second build replaced the first build's image (the
 * pair's two-agent record measured it: `untracked: 1` and `untracked: 0` under one tag).
 *
 * ## Why it is not a gate any more
 *
 * It used to compare those stamps with the images on the host and rebuild what was stale — a gate
 * `up` ran before starting anything. That gate is gone with the rest of the ladder: `up` passes
 * `--build` on every start, so Docker's own content-addressed cache decides what is rebuilt and a
 * tree that moved cannot start an old layer. The stamp survives as a LABEL, which is what makes the
 * running container's provenance readable; the comparison is not what keeps it honest.
 *
 * A component whose stamp cannot be computed is exported as `unknown`, deliberately: the render must
 * still work (so the model can be inspected and the stack can still start), and a label that says
 * `unknown` is honest about a tree nobody could identify.
 *
 * ## What it still reads
 *
 * The component table below is the manifest's own components (`scripts/pair.mjs`'s `pairView`) plus
 * the one image built from a SUBTREE of the pair (the provider stub). A window into `HEAD:<path>` is
 * never spelled at the call site: it is derived from the subtree and the repository that OWNS it, so
 * a subtree that moves keeps its stamp.
 *
 * ## CLI
 *
 *   node scripts/image-freshness.mjs --export     # `export STAMP_*='…'` lines, for the compose render
 *
 * Exit: 0 the stamps were derived, 1 they could not be derived, 2 usage.
 */

import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { serviceKeyOf, tagOf } from "./image-tag.mjs";
import { resolvePairPath, withoutInheritedGitContext } from "./pack.mjs";
import { pairView } from "./pair.mjs";
import { gitText, resolve, trackedDiffHash, treeIdentity, untrackedDigestUnder } from "./repositories.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The labels a stamp writes onto an image. Five facts, no more, no less. */
const LABEL = {
  component: "testenv.stamp.component",
  head: "testenv.stamp.head",
  diff: "testenv.stamp.diff",
  mode: "testenv.stamp.mode",
  root: "testenv.stamp.root",
};

/**
 * THE COMPONENT TABLE. Which services build which component, and which tree stamps it.
 *
 * `tree` is a function of the resolved repositories view, so `REPO_MODE` moves it with everything
 * else; `path` is for a component built from a subtree of THIS repository (the stub), whose stamp
 * is therefore the subtree's own sha inside HEAD — a commit elsewhere in this repository cannot
 * make the stub image look stale, and a change to the stub can never hide behind one.
 */
const NOT_A_REPOSITORY = [
  {
    component: "provider-stub",
    services: ["provider-stub"],
    // THE STUB'S OWN TREE, AS THE DESCRIPTOR ANSWERS IT (T7): the `stubs-dir` role plus the
    // `provider` tail this table owns. A literal here would keep naming the pre-move directory, and
    // a missing tree is not a red — it is `undeterminable`, i.e. "I could not tell", which is exactly
    // what the freshness gate must never read as fresh.
    tree: () => {
      const stub = path.join(resolvePairPath("stubs-dir"), "provider");
      // `dir` is the ONLY fact the stamp needs: the repository that owns it and the pathspec INSIDE that
      // repository are both derived from it (`path.relative(owner, dir)`), so a declared subpath here would
      // be a second spelling of the same fact — and the one that could drift.
      return { dir: path.join(ROOT, stub), kind: "path" };
    },
    // The stub is this repository's OWN code and is NEVER cloned: `REPO_MODE` selects the
    // repositories UNDER TEST, and the stub is not one of them. So its mode is always
    // `working-tree`, even inside a clone run — otherwise switching between the default lane and
    // a clone run would flip this image's label while both were built from the same bytes
    // (measured: that is exactly what the first version did). Its TAG is not affected either way:
    // the mode is a LABEL, and the tag is the tree identity (`scripts/image-tag.mjs`).
    mode: "working-tree",
  },
];

/**
 * The component table: the manifest's components first (in the order the manifest declares them),
 * then the two images that are not repositories under test. One image per component, and the
 * services come from the declaration, so a swap renames a service in ONE file.
 *
 * EXPORTED because it is the TABLE every exported tag is a row of: a test asserts that each row —
 * the provider stub included, which is the row a swap could most easily drop — gets a
 * `STAMP_<COMPONENT>_TAG`. `tree()` is called by `stampOf` alone, so reading the table needs no
 * descriptor and no checkout.
 */
export function stampTable(resolved) {
  const view = pairView(resolved.manifest);
  const declared = view.components.map((component) => ({
    component: component.name,
    services: component.packages.length > 0 ? [...component.packages] : [...component.builds],
    tree: () => ({ dir: resolved.dirs[component.name], kind: "repo" }),
  }));
  return [...declared, ...NOT_A_REPOSITORY];
}

const prefixOf = (component) => component.toUpperCase().replace(/-/g, "_");

function relative(absolute) {
  const rel = path.relative(ROOT, absolute);
  return rel === "" || rel.startsWith("..") ? absolute : rel;
}

function firstLine(error) {
  return String(error?.message ?? error).split("\n")[0];
}

// ---------------------------------------------------------------------------------------
// The current stamp, computed from the trees the images are built from
// ---------------------------------------------------------------------------------------

/**
 * THE REPOSITORY THAT OWNS A SUBTREE: its git top level, or the exact command that could not answer.
 *
 * `spawnSync` never throws, so "this subtree belongs to no repository", "git is not installed" and "the
 * answer was empty" are three STATES this function reports, and the caller turns any of them into a
 * REFUSAL — never into a plausible hash. The four inherited git variables are masked by the caller for
 * the whole stamp, so the answer is a function of the directory and of nothing else.
 *
 * @param {string} directory the subtree, absolute
 * @returns {{topLevel: string}|{refusal: string}} the owner, or the failing command and why
 */
function owningRepository(directory) {
  const command = `git -C ${directory} rev-parse --show-toplevel`;
  const result = spawnSync("git", ["-C", directory, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (result.error) return { refusal: `${command} could not be run (${result.error.message})` };
  if (result.status !== 0) return { refusal: `${command} exited ${result.status} (${(result.stderr ?? "").trim() || "no output"})` };
  const answered = result.stdout.trim();
  if (answered === "") return { refusal: `${command} printed no directory` };
  return { topLevel: answered };
}

/**
 * The stamp of one component RIGHT NOW: what a build from the current tree would record.
 *
 * ONE COMPUTATION OF "WHAT GIT SAYS", never a second one. `kind: "repo"` DELEGATES to
 * `scripts/repositories.mjs`'s `treeIdentity` and maps its fields, because that primitive is the one
 * owner of the tree identity (`S11`) and the provenance block, the certificate and this stamp must
 * describe the same tree the same way: a stamp that re-implemented "head + tracked diff" here would
 * be a second answer to one question, and the tag and the record could then disagree about which
 * bytes the image holds — the very defect the tag was introduced to remove. `kind: "path"` asks the
 * same repository two NARROW questions instead, because the image is built from a SUBTREE: the
 * subtree's object id inside `HEAD` (falling back to the owner's `HEAD` when the subtree is not
 * committed yet) and the tracked diff and untracked digest limited to that subtree, all with the
 * pathspec relative to the OWNER's top level.
 *
 * A tree whose stamp cannot be computed is `undeterminable`, with the git error's own first line
 * as the reason. A subtree whose OWNING REPOSITORY cannot be read is `refused`, with the subtree and
 * the failing command named: the two are different repairs and neither is ever `fresh`.
 */
export function stampOf(definition, resolved) {
  const target = definition.tree(resolved);
  const component = definition.component;
  const base = { component, mode: definition.mode ?? resolved.mode, root: relative(target.dir) };

  if (!existsSync(target.dir)) {
    return {
      ...base,
      status: "undeterminable",
      reason: `${base.root} does not exist`,
      head: "unknown",
      diff: "unknown",
      untrackedDigest: "unknown",
    };
  }
  try {
    // THE WHOLE STAMP IS ONE SANITISED READ: every git child below asks about a DIRECTORY, so none of them
    // may inherit a `GIT_DIR` from a hook and answer about another repository.
    return withoutInheritedGitContext(() => {
      if (target.kind === "path") {
        const owner = owningRepository(target.dir);
        if (owner.refusal !== undefined) {
          return {
            ...base,
            status: "refused",
            reason: `${base.root}: the repository that OWNS this subtree cannot be read — ${owner.refusal}`,
            head: "unknown",
            diff: "unknown",
            untrackedDigest: "unknown",
          };
        }
        // THE SUBTREE SPELLED IN ITS OWNER'S FRAME. `""` means the subtree IS that repository's root, where
        // `HEAD:<path>` would be a malformed rev and the pathspec would be redundant.
        const subpath = path.relative(owner.topLevel, target.dir).split(path.sep).join("/");
        let head;
        if (subpath === "") {
          head = gitText(owner.topLevel, ["rev-parse", "HEAD"]);
        } else {
          try {
            head = gitText(owner.topLevel, ["rev-parse", `HEAD:${subpath}`]);
          } catch {
            // The subtree exists on disk and is not in `HEAD` yet (an untracked directory): the owner's HEAD
            // is the only honest answer, and the diff hash below still limits itself to the subtree.
            head = gitText(owner.topLevel, ["rev-parse", "HEAD"]);
          }
        }
        const diff = subpath === "" ? trackedDiffHash(owner.topLevel) : trackedDiffHash(owner.topLevel, [subpath]);
        // THE UNTRACKED PART OF THE SAME SUBTREE, from the one primitive that binds its CONTENT. The COUNT
        // is deliberately NOT in this stamp: it would cost a second listing of the same subtree, and no
        // export reads it — the digest is the identity, and the tag keeps its first 12 hex characters.
        const untrackedDigest = untrackedDigestUnder(component, owner.topLevel, { subpath });
        return { ...base, status: "ok", head, diff, untrackedDigest };
      }
      if (!existsSync(path.join(target.dir, ".git"))) {
        return {
          ...base,
          status: "undeterminable",
          reason: `${base.root} is not a git checkout, so its code cannot be identified`,
          head: "unknown",
          diff: "unknown",
          untrackedDigest: "unknown",
        };
      }
      const identity = treeIdentity(component, target.dir);
      return {
        ...base,
        status: "ok",
        head: identity.head,
        diff: identity.diffHash,
        untracked: identity.untracked,
        untrackedDigest: identity.untrackedDigest,
      };
    });
  } catch (error) {
    return { ...base, status: "undeterminable", reason: firstLine(error), head: "unknown", diff: "unknown", untrackedDigest: "unknown" };
  }
}

/** Every current stamp, by component name. */
export function stampsOf(resolved) {
  const stamps = {};
  for (const definition of stampTable(resolved)) stamps[definition.component] = stampOf(definition, resolved);
  return stamps;
}

/**
 * The `export K='V'` lines `scripts/stamps.sh` evals, so the compose render can tag AND label images.
 *
 * TWO KINDS OF TAG VARIABLE, ONE COMPUTATION. `STAMP_<COMPONENT>_TAG` is the component's tree
 * identity, and the pair's `image:` lines spell it; `STAMP_SERVICE_<SERVICE>_TAG` is the SAME value
 * under the name of each service that row builds, and it is what `verifyModel` compares a rendered
 * image's tag against. Both come from the ONE `tagOf(stamp)` result computed here, so no second
 * derivation exists: a swap of two components' tags in a compose file is then VISIBLE, because the
 * image would carry one service's variable value under another service's name.
 *
 * NOTHING IS EMITTED FOR THE UNTRACKED PART of the identity: it lives in the tag, and an image label
 * for it would mean the pair's compose includes — which declare the labels — were in a change about
 * the tag's grammar.
 *
 * `table` is the stamp table (`stampTable`), which is the ONE place that maps a component to its
 * services; without it only the component keys are emitted, and a caller that wants the per-service
 * keys must say which services each component builds rather than have them guessed here.
 */
export function asExport(stamps, table = []) {
  const servicesOf = new Map(table.map((definition) => [definition.component, definition.services ?? []]));
  const values = {};
  for (const [component, stamp] of Object.entries(stamps)) {
    const prefix = `STAMP_${prefixOf(component)}`;
    const tag = tagOf(stamp);
    values[`${prefix}_COMPONENT`] = component;
    values[`${prefix}_TAG`] = tag;
    values[`${prefix}_HEAD`] = stamp.head;
    values[`${prefix}_DIFF`] = stamp.diff;
    values[`${prefix}_MODE`] = stamp.mode;
    values[`${prefix}_ROOT`] = stamp.root;
    for (const service of servicesOf.get(component) ?? []) values[`STAMP_SERVICE_${serviceKeyOf(service)}_TAG`] = tag;
  }
  return Object.entries(values)
    .map(([key, value]) => `export ${key}='${String(value).replace(/'/g, `'\\''`)}'`)
    .join("\n");
}

function main(argv) {
  const [command = "--export", ...rest] = argv;
  if (rest.length > 0) {
    console.error(`image-freshness: '${command}' takes no argument (got '${rest[0]}')`);
    return 2;
  }
  if (command !== "--export") {
    console.error(`image-freshness: '${command}' is not an argument this command takes — it derives the stamps the compose render labels its images with, and that is all it does (got '${command}')`);
    return 2;
  }
  // ONE `resolve()`, and the table read from it: the stamps and the component→service mapping must
  // describe the same view, so they are derived from the same call.
  const resolved = resolve();
  console.log(asExport(stampsOf(resolved), stampTable(resolved)));
  return 0;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  // ONLY `--export`, and it NEVER touches stdin: `scripts/compose.sh` calls this on the path of every
  // piped compose invocation, and attaching a stdin listener here would DRAIN the caller's pipe, so
  // `compose exec -T … < file` would receive an immediately-closed stdin and silently do nothing.
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`image-freshness: ${error.message}`);
    process.exitCode = 1;
  }
}
