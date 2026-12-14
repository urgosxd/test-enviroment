#!/usr/bin/env node
/**
 * @file scripts/pack.mjs
 * @description THE PAIR DESCRIPTOR, MEASURED: is every class a swap must re-author DECLARED?
 *
 * ## The rule in one sentence
 *
 * The three class ids are CORE vocabulary declared HERE; `pack.yaml` (the pair's own file) supplies,
 * per class, one `shape` sentence and at least one `path`; this loader resolves every declared path
 * against the INDEX (`git ls-files -z`) and names exactly what is missing.
 *
 * ## Why the vocabulary lives in this file and not in the descriptor
 *
 * A pair declares what its stack is made of, and
 * that the pack "is a concept, not an artifact: there is no `pack.yaml` and no loader". A descriptor
 * a pair may rewrite wholesale can DROP a class it does not like, and the drop would be invisible:
 * the file would parse, every path it still names would resolve, and the pair would look declared
 * while one requirement had quietly vanished. So {@link CLASSES} is machinery: a descriptor supplies
 * paths and a shape per class, and a class id the machinery does not require is a PROBLEM naming the
 * unknown id — a swap can neither invent a class nor forget one.
 *
 * ## What a class measure is, and what it is NOT
 *
 * A class is DECLARED when the descriptor carries it with a non-empty `shape` and at least one
 * `- path:` value, and every one of those values reaches a tracked path. That is the whole claim.
 *
 * WHAT IT DOES NOT CLAIM, said here so a green is never read as more: this measures DECLARATION, not
 * BEHAVIOUR. A pair with all three classes declared and every path tracked can still fail to boot, and
 * `./bin/testenv up` is what proves it does or does not.
 *
 * ## The measured `yaml-lite` traps (S13), each with its own refusal
 *
 * The reader is `scripts/yaml-lite.mjs` and it is the ONLY reader here (a second one would be a
 * second answer to "what does this file say"). Its grammar was measured, and four shapes are refused
 * rather than guessed at:
 *
 *   * `parseYamlLite` THROWS `<source>:<line>: …` — forwarded verbatim, and the refusal says nothing
 *     below it is a measurement;
 *   * `version: 2` (or a missing `version:`) is refused NAMING the value found: this loader reads
 *     version 1, and a version it does not know is never a guess;
 *   * a bare `classes:` parses as the STRING `""` — never `[]` — so "not a list" and "no list at all"
 *     are ONE answer here, and the refusal says so in those terms;
 *   * a flow sequence (`classes: [a, b]`) parses SILENTLY as ONE string, which is why every value is
 *     type-checked before it is used instead of being trusted because it parsed.
 *
 * ## What resolves, and what an untracked file is
 *
 * An exact tracked path resolves to itself; a directory value (`compose/`, `stubs/`) resolves to
 * every tracked path beneath it; a value with a `*` resolves through the house matcher
 * (the `globToRegExp` below) — one matcher, one answer. A tracked-path read is `git ls-files -z` and
 * never a filesystem walk: this repository is the set of files it SHIPS, and an untracked file is not
 * part of the pair.
 *
 * ## The RESOLUTION SURFACE: a role, not a path
 *
 * A declared path is a VALUE a pair moves; a role is the NAME the machinery asks for it by. So every
 * `- path:` item carries its own `role:` — one key deeper than the dash, which is the shape
 * `scripts/yaml-lite.mjs` was measured to read as more keys of the SAME item — and the seven role
 * ids are {@link ROLES}: CORE vocabulary, frozen beside {@link CLASSES} and for exactly the same
 * reason. A descriptor supplies a role for its path; it cannot invent one, cannot give two paths the
 * same role, and cannot leave one of the machinery's roles unclaimed. Every one of those three is a
 * problem, plus the entry that carries no role at all, so `load()` reports the problems and
 * nothing is silently accepted.
 *
 * Two DOORS read that surface, and neither keeps a copy of the descriptor:
 *
 *   * {@link resolvePath} — a role in, the DECLARED string out (`compose/` keeps its trailing slash:
 *     it is the declaration, not one of the resolved `files[]` entries), or a thrown Error naming the
 *     role, the class that declares it and the declaration;
 *   * {@link resolvePairPath} — a role in, the ANCHORED repository-root-relative path out: the
 *     declaration resolved against the anchor its own `base:` names (see below). It is a SEPARATE door and not a change
 *     to {@link resolvePath}, because four call sites (`scripts/pair.mjs`,
 *     `scripts/expected-failures.mjs`, `scripts/env-provenance.mjs`, `scripts/vendors.mjs`) already
 *     do `path.resolve(root, resolvePath(...))` against their OWN root, and handing them a joined
 *     value would move every one of those paths twice;
 *   * {@link resolveClass} — a class id in, `{id, declared, roles, joined}` out: the declarations AND
 *     the joined paths they answer, or a thrown Error naming the class the descriptor does not
 *     declare;
 *   * {@link resolvePairRoot} — no role in, the repository-root-relative DIRECTORY the selector chose
 *     for this run.
 *
 * All of them take the same `{root, paths, pair, env}` options `load()` takes, and all of them call
 * `load()` on EVERY call. There is no second table and no module-level memo: a cached descriptor
 * would answer a moved pair with the path it used to have, which is the exact silent break this
 * surface exists to prevent. `scripts/pack-path.mjs` is the shell door over {@link resolvePairPath}
 * and {@link resolvePairRoot}.
 *
 * ## The PAIR ROOT: selected, never assumed, and `root:` must agree with it
 *
 * The descriptor is read WHERE THE PAIR IS: `<pairRoot>/pack.yaml`, never the repository root — the
 * SELECTOR below runs first and its answer is the directory `pack.yaml` is looked for in. With no
 * `pairs/` directory the pair root IS the repository root, so the location is the one it always was
 * and this is a behavioural no-op; the day a pair moves into `pairs/<name>/`, its descriptor moves
 * with it and no reader has to learn a second path. A descriptor absent from the SELECTED directory
 * is a refusal naming the path it looked for, because a loader that fell back to the repository root
 * would measure a descriptor nobody selected.
 *
 * A descriptor may live INSIDE a pair directory, so `pack.yaml` declares where its paths START with
 * an optional top-level `root:` key (a repository-root-relative directory, defaulting to `.`), and a
 * SELECTOR decides which directory this run is about, in this order:
 *
 *   1. `TESTENV_PACK`, when set and non-empty, resolved against the repository root (an absolute
 *      value is taken as it stands) — the caller says which pair, and a value that is NOT a directory
 *      is refused, naming the value and the path it resolved to. A selector that is echoed and never
 *      applied reports a measurement of a tree nobody asked for, and nothing about that answer would
 *      look wrong, so it is validated where it is read;
 *   2. else, when `pairs/` exists at the repository root, the SINGLE immediate subdirectory whose name
 *      is not `_template` — the skeleton is never a pair. UNCHANGED, so an in-repo pair and the current
 *      tree keep resolving exactly as they did;
 *   3. else the SIBLING `pairs/` directory BESIDE the repository root (`<root>/../pairs`), when that
 *      holds exactly ONE such candidate — the human's own topology, where the pair is a repository of
 *      its own cloned BESIDE the core:
 *
 *        /home/<user>/ofk/
 *        ├── test-wiki-agent/            the CORE (this repository)
 *        └── pairs/<name>/               the PAIR, its own git repository
 *
 *      It answers the selection spelled relative to the CORE root, `../pairs/<name>` — the spelling
 *      D1 keeps, so every `path.resolve(root, …)` consumer and every `${ROOT}/${PAIR_PATH_*}` shell
 *      consumer keeps working — and the sentence the report prints says the selection came from the
 *      sibling `pairs/` BESIDE the repository and NOT from the repository's own;
 *   4. else the repository root itself, which is a pair declared at the top of the tree.
 *
 * THE ORDER IS A DECLARED PRECEDENCE, NOT A CONVENIENCE, and picking it silently is the thing this page
 * forbids: rule 2 is a declaration that travels INSIDE the repository under review while rule 3 is an
 * AMBIENT directory beside it, and an in-repo declaration beats an ambient one. So the core's own
 * `pairs/` holding ONE candidate answers FIRST even when a sibling beside it also holds one, and the
 * current tree keeps its answer byte for byte. Refusing there instead would break every in-repo pair on
 * the day a sibling appeared beside it; letting the sibling win would move `doctor-pack` off the pair
 * the repository itself declares. Both locations are NAMED in the refusal whenever nothing can be
 * chosen, so the precedence is read in the output instead of inferred.
 *
 * THE TWO `pairs/` LOCATIONS ARE EXPORTED ONCE, and the selector reads them THROUGH that export:
 * {@link pairsLocations} answers the directories rules 2 and 3 read, in that order, each with the
 * candidates it holds and whether it exists at all. It exists because a SECOND reader needed the same
 * knowledge and had grown a third copy of it: the evidence register's filename probe (`descriptorsIn`
 * in `scripts/certify.mjs`) decides which of its three branches applies by asking which descriptors a
 * tree CARRIES, and it knew only the IN-REPO locations — so on the tree the flip produces (the core
 * with `pairs/_template` alone, beside a sibling pair) a descriptor that existed and could not be read
 * was invisible to it, the register answered the DECLARED DEFAULT, and the guard counted ZERO
 * certificates over a record that sat beside it. A layout spelled in two places is a layout that
 * disagrees with itself: there is ONE definition, and the selection below is a reading of it.
 *
 * EVERY one of those answers can FAIL, and each failure is a refusal (a thrown Error, exit 2 at a
 * door) that names what it read and the `TESTENV_PACK` remedy: an explicit selector that names no
 * directory measures nothing. A refusal names EVERY candidate it found in BOTH locations — the
 * repository's own `pairs/` and the sibling `pairs/` — says which location held which, gives the
 * `TESTENV_PACK` remedy, and says NOTHING was measured; `_template` is excluded in BOTH. A directory
 * that exists and holds NO candidate, or TWO OR MORE, is never itself a fallback answer and never a
 * source of a guess: it answers nothing, the selector moves to the NEXT rule, and if no rule answers
 * while some `pairs/` exists, the loader REFUSES instead of falling through to the repository root. A
 * DECLARED `root:` that does not resolve to the SAME directory the selector chose is refused the same
 * way, naming both paths: that is what makes a renamed pair directory — with the descriptor left behind
 * — visible instead of silently resolving somewhere nobody chose.
 *
 * ## A WORKTREE HAS NO SIBLING `pairs/`, AND THAT IS A FACT ABOUT WORKTREES, NOT A DEFECT
 *
 * A linked worktree's root is the WORKTREE directory and not the primary checkout, so the directory
 * beside it is the worktree FAMILY directory (`worktrees/<repo>/`) and never the core's own parent. In
 * this deployment a worktree therefore has no sibling `pairs/` to read, the sibling rule is unreachable
 * from it, and a gate run inside a worktree STATES its pair with `TESTENV_PACK` (an absolute path is
 * taken as it stands) — which is exactly why every gate run in a worktree names its pair. That is
 * declared here rather than discovered later, and it is not a reason to soften the rule: the sibling is
 * read from the TREE'S OWN root, because that is the only answer a tree can give about itself.
 *
 * ## TWO ANCHORS, DECLARED PER PATH: `base: pair` (the default) and `base: repository`
 *
 * `root:` is ONE base, and one base is not enough the day a pair moves under `pairs/<name>/`: the
 * classes still declare paths that are CORE and DO NOT travel with the pair — `config/agnosticism.yaml`,
 * `config/single-writer.yaml`, `scripts/contracts.mjs` — and joining those onto the pair root would
 * look for them INSIDE the pair, where they are not, so `doctor-pack` would answer INCONSISTENT about
 * a tree that is correct. So a `- path:` item may carry an optional `base:`:
 *
 *   * `pair` (the DEFAULT) — the declaration is joined onto `root:`, which is what every declared
 *     path did before this key existed, so an unchanged descriptor resolves exactly what it did;
 *   * `repository` — the declaration is taken AS WRITTEN, so a core file that stays at the top of the
 *     tree keeps one spelling in `pack.yaml` and one answer at the door.
 *
 * The anchor is a CLOSED vocabulary beside the class ids and the roles: a `base:` this loader does not
 * read is a problem naming the value, the path and the class, never a guess. It decides ONE thing —
 * what {@link resolvePairPath} answers — and {@link resolvePath} keeps returning the declaration in
 * both cases, so its byte-equality pins and its four `path.resolve(root, …)` consumers are untouched.
 * A leading slash is NOT the mechanism and is not accepted: it would alter the declared string and
 * leak into those consumers as a second convention.
 *
 * `load()`'s tracked verification checks a declaration at the path its own anchor corrects it to, and
 * a problem quotes THAT path — `config/agnosticism.yaml` for a repository-anchored declaration,
 * `pairs/<name>/suites/expected-failures.yaml` for a pair-anchored one — because the path a reader has
 * to go and look at is the anchored one, never the raw declaration.
 *
 * ## THE PAIR MAY BE ITS OWN REPOSITORY: two universes, read by ONE `load()`
 *
 * The pair's bytes can live in a repository of its own, cloned beside this one, and then ONE index is
 * not enough: verifying a `base: pair` declaration against THIS repository's index resolves all of them
 * to nothing the moment their bytes leave, and `doctor-pack` answers INCONSISTENT about a pair that is
 * correct. So `load()` reads TWO universes and verifies each declaration against the one its own anchor
 * names:
 *
 *   * the CORE universe is `git ls-files -z` of this repository, exactly as before;
 *   * the PAIR universe is the PAIR repository's OWN index: `git -C <selected pair root> rev-parse
 *     --show-toplevel`, then the SAME tracked reader `scripts/agnosticism.mjs` exports
 *     (`readTrackedPaths`), with every entry made relative to the selected pair directory — for an
 *     in-repo pair the top level is this repository and the `pairs/<name>/` prefix is stripped, for a
 *     pair that is its own repository nothing is stripped.
 *
 * A pair root with no readable git index is a REFUSAL naming the absolute path and the git command that
 * failed, and it says NOTHING was measured — never a silently empty universe, which would report every
 * pair-anchored declaration as unresolved about a tree nobody could read. It fires only when at least
 * one declaration is pair-anchored: a descriptor that anchors everything at the repository never asks
 * the pair for an index.
 *
 * THE PAIR ROOT CONTAINS, AND TWO INDEPENDENT GUARDS SAY SO. Guard 1 is the UNIVERSE: an index entry whose
 * translation leaves the selected pair root is not part of the pair, so it is dropped from the pair's
 * universe — the count the report prints says how many of the index's entries belong to the pair. Guard 2
 * is the DECLARATION: a `base: pair` value whose ANCHORED path is outside the selected pair root is a
 * PROBLEM naming the declaration, the anchored path and the pair root, decided for the DECLARATION ITSELF
 * before its own resolution. It does NOT come before the pair's index read, and must not be described as
 * if it did: that read happens ONCE, before any declaration is looked at, so a pair root with no readable
 * index is refused there FIRST and the guard-2 problem is never printed — which is the correct answer,
 * because a pair root whose index cannot be read measures nothing at all.
 * Both are needed because they answer different questions — what the pair SHIPS versus what a
 * declaration may NAME — and a descriptor can reach outside the pair even when the pair's own index is
 * clean. Neither is optional: without guard 1 the CORE's files sit in the pair's universe, and a glob does
 * not get collapsed by a join, so `- path: "**"` compiles to `.*` and a pair-anchored declaration is
 * answered by core bytes (a false PASS measured at 236 tracked files where the pair ships 99); without
 * guard 2 an escaped `../..` declaration is resolved silently by whatever entry happens to match. Guard 1
 * is a NO-OP for a pair that is its own repository root — nothing escapes a repository from its own root.
 *
 * `root:` IS ACCEPTED UNDER TWO READINGS (D3a), compared as RESOLVED ABSOLUTE DIRECTORIES and never as
 * strings: (A) resolved against the CORE root — `root: pairs/<name>`, the meaning this loader always
 * had, which keeps every in-repo pair and the skeleton green; (B) resolved against the PAIR root —
 * `root: .`, the meaning of a pair that IS its own repository root. A value that names the selection
 * under NEITHER reading is refused, naming both readings, the selection and the remedy, because after
 * the move the two spellings name one directory and a string comparison can never say so.
 *
 * And `base: pair` is anchored on the pair root the SELECTOR chose, NOT on the declared `root:`: the two
 * are different strings naming one directory once the pair moves, and the selection is the one that says
 * where the bytes are. The joined answer therefore stays REPOSITORY-RELATIVE with the `..` segments
 * `path.relative` emits for a pair outside the tree — `../../../Desktop/ofk/pairs/<name>/compose/` — and
 * is never absolute, because twenty `.mjs` consumers prepend their own root and a dozen shell consumers
 * write `${ROOT}/${PAIR_PATH_X}`.
 *
 * ## THE INHERITED GIT CONTEXT NEVER ANSWERS FOR A DIRECTORY
 *
 * Every git child this module spawns asks about a DIRECTORY ON DISK — THE CORE's OWN index, the pair
 * root's git top level, and then that top level's index — and an inherited `GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE`/`GIT_COMMON_DIR`
 * answers a DIFFERENT question, about a repository nobody asked about. That is not hypothetical: it cost a
 * certificate. Inside a linked worktree a pre-commit hook exports `GIT_DIR` (absolute) and leaves
 * `GIT_WORK_TREE` unset, and git then takes the CWD as the work-tree top — so `git -C <pair root>
 * rev-parse --show-toplevel` answered the PAIR DIRECTORY ITSELF. The frame root became `""`, guard 1 below
 * stripped nothing, the pair's universe became the CORE's whole index spelled as if it were the pair's,
 * all fifteen pair-anchored declarations went unresolved, `answerRole` threw, and the reader that asks this
 * module for the evidence register fell back to a DEFAULT and counted zero certificates — while the manual
 * invocation, with no `GIT_DIR` in its environment, answered one and REFUSED. Two answers to one question,
 * decided by an environment variable the question never mentioned.
 *
 * So {@link withoutInheritedGitContext} runs ALL THREE of those reads with the four names removed, and the
 * answer becomes a function of the DIRECTORY alone. THE FORWARD-LOOKING REASON IS THE DECISIVE ONE: after
 * this phase the pair is its own repository, and a stale inherited `GIT_DIR` reads the WRONG REPOSITORY in
 * BOTH directions. `git -C <pair root> ls-files` would answer the CORE's index instead of the pair's, so
 * every pair-anchored declaration would be measured against bytes the pair does not ship. And
 * `git -C <core> ls-files` would answer the PAIR's index — so the CORE's own universe would be the pair's
 * files, with a count that reads as a measurement of the core. THE SECOND DIRECTION IS THE DANGEROUS ONE,
 * because it is a mis-measurement and not a refusal: the pair's reads have a `rev-parse` in front of them
 * that can fail loudly, and the core's index read has nothing to catch it. MEASURED: with
 * `GIT_DIR=<pair>/.git`, `git -C <core> ls-files` answers the pair's paths, exit 0, no complaint.
 *
 * The GUARD's own staged-surface read (`git diff --cached`, in `scripts/doctor.mjs`) is NOT sanitised and
 * must never be: it legitimately asks about the index of the commit being made, which IS the inherited
 * context. The distinction is the question, not the program: a read that names a directory is sanitised, a
 * read that names the current act is not.
 *
 * TWO INJECTIONS keep that testable, and the whole existing case set green: `paths` injects the CORE's
 * list (unchanged meaning), and the NEW `pairPaths` injects the PAIR's. When `paths` is injected and
 * `pairPaths` is NOT, the pair universe is `paths` PROJECTED onto the selection — a leading
 * `<selection>/` stripped where present — which is exactly what the two real indexes produce for an
 * in-repo pair. THE PROJECTION IS A TEST AFFORDANCE and never a production reading; production reads the
 * pair's own index.
 *
 * ## THE TWO REPOSITORIES, NAMED — and never inferred from a spelling
 *
 * The report says WHERE the descriptor was read and WHICH directory the SELECTOR chose, and neither of
 * those NAMES the repositories a reader is holding the declaration to. This phase changes the topology:
 * while the pair sits inside the core there is ONE git top level, one HEAD and one worktree, and once it
 * is a repository of its own there are TWO. A reader must never have to infer which case they are looking
 * at from a `..` in a spelling, so {@link report} carries a block that answers four questions IN WORDS:
 *
 *   * WHICH CORE — the absolute directory this command runs in, its HEAD, and whether its worktree is
 *     clean (or `dirty`, naming how many paths and which);
 *   * WHICH PAIR — the absolute directory the selector chose, its HEAD, and its worktree state;
 *   * ONE REPOSITORY OR TWO — said plainly, with the two git TOP LEVELS when there are two, and with the
 *     sentence that the pair's state IS the core's when there is one;
 *   * HOW THE PAIR WAS CHOSEN — the selector's own sentence, quoted and never paraphrased.
 *
 * EVERY one of those reads asks the DIRECTORY (`git -C <pair directory>`), so every one of them runs under
 * {@link withoutInheritedGitContext}, for the reason the section above measures: a stale inherited
 * `GIT_DIR` answers a question about ANOTHER repository, so after the flip `git -C <pair> rev-parse HEAD`
 * under it would report the core's HEAD — and the core's would report the pair's. Both directions are
 * mis-measurements that look exactly like measurements.
 *
 * AND A STATE IT DID NOT READ IS NEVER A HASH: a HEAD or a worktree state git could not answer prints
 * `not read` with the exact command that failed, and the topology prints `NOT STATED`. A plausible sha
 * nobody read is worse than an honest blank, because a reader cannot tell the two apart.
 *
 * ## CLI
 *
 *   node scripts/pack.mjs            the report: the pair root it MEASURED and where that selection
 *                                    came from, one line per class, the human checklist, every
 *                                    problem by number when there is one, and the verdict
 *   node scripts/pack.mjs --help     this page
 *
 * The RESOLUTION SURFACE other scripts call is EXPORTED from this module — `ROLES`, `resolvePath`,
 * `resolvePairPath`, `resolveClass` and `resolvePairRoot` — and is not a flag of this command: this
 * page's contract is that the report takes NO input. A shell script asks for the declarations through
 * `scripts/pack-path.mjs --shell`.
 *
 * Exit: 0 every class declared and every path resolved; 1 the descriptor parsed and it does not
 * declare the pair (each problem names its own subject); 2 misuse, or a descriptor this loader
 * cannot use — and NOTHING was measured, because a loader that measured nothing prints what a
 * loader that found nothing prints.
 *
 * ## The verdict counts problems, so the report NAMES them
 *
 * A problem `load()` measured but the report never printed would be a count with no subject: the
 * verdict could say "2 problem(s)" and a reader could see neither one. Two of them cannot appear in
 * a class row at all (a class declared TWICE belongs to no single row, and an entry under
 * `classes:` that names no `class:` id has no row to belong to), so {@link report} carries a
 * numbered PROBLEMS section whenever `pack.problems` is non-empty — every entry verbatim, in the
 * order `load()` measured it, under the count it is the provenance of. The number of numbered lines
 * EQUALS `pack.problems.length`, and a CONSISTENT descriptor prints no such section at all.
 */

import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The house path matcher, anchored at both ends: `*` is one segment, `**` is any run, `?` is one character. */
function globToRegExp(glob) {
  let source = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === "*") {
      if (glob[index + 1] === "*") {
        source += ".*";
        index += 1;
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

/** The tracked surface of one tree: `git ls-files`, sorted. Untracked paths are not what the pair ships. */
function readTrackedPaths(root) {
  const result = spawnSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8" });
  if (result.error) throw new Error(`${root}: git could not be run (${result.error.message})`);
  if (result.status !== 0) {
    throw new Error(`${root}: git ls-files exited ${result.status} (${(result.stderr ?? "").trim() || "no output"}): the tracked surface cannot be read`);
  }
  return result.stdout.split("\u0000").filter((entry) => entry !== "").sort();
}
import { parseYamlLite } from "./yaml-lite.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The descriptor of record, and the one version this loader reads. */
export const DESCRIPTOR_RELATIVE = "pack.yaml";
export const VERSION = 1;

/**
 * THE PAIR SELECTOR, and the layout it reads — CORE vocabulary, frozen beside the class ids.
 *
 * `TESTENV_PACK` names the pair this run is about. `PAIRS_DIRECTORY` is where a repository keeps
 * them and `TEMPLATE_DIRECTORY` is the skeleton that is never one: those two names are the whole of
 * the auto-detection rule, declared here so the refusal sentence and the rule cannot drift apart.
 */
export const PAIR_ENV = "TESTENV_PACK";
export const PAIRS_DIRECTORY = "pairs";
export const TEMPLATE_DIRECTORY = "_template";

/** The optional descriptor key that rebases every declared path, and its default (the root itself). */
export const ROOT_KEY = "root";
export const DEFAULT_ROOT = ".";

/**
 * THE OPTIONAL PER-PATH ANCHOR, and the two values it may carry — CORE vocabulary, frozen.
 *
 * `pair` is the DEFAULT, so a descriptor that says nothing about the anchor keeps joining `root:`.
 * `repository` is for a path that is CORE and stays at the top of the tree while the pair's own bytes
 * live under `pairs/<name>/`. The array is what makes the vocabulary closed: an anchor written here
 * and read by nothing is a silent mis-resolution, so an unknown value is a PROBLEM.
 */
export const BASE_KEY = "base";
export const BASE_PAIR = "pair";
export const BASE_REPOSITORY = "repository";
export const BASES = Object.freeze([BASE_PAIR, BASE_REPOSITORY]);
export const DEFAULT_BASE = BASE_PAIR;

/**
 * THE THREE CLASSES a pair may declare — CORE vocabulary, frozen.
 *
 * This array is what makes a descriptor unable to invent a class. It is data, so a change to the
 * requirement is a diff somebody reviews and not a reading of a glob.
 */
export const CLASSES = Object.freeze(["stack", "boundary", "closing"]);

/**
 * THE SEVEN PATH ROLES, in the class order above — CORE vocabulary, frozen, for the same reason
 * {@link CLASSES} is.
 *
 * A role is how the machinery NAMES a pair path it must read (`stack-api` is the Stack API document,
 * whatever the pair calls it). Without them every consumer spells `contracts/stack-api.json`
 * as a literal, and a pair that moves the file breaks silently — the defect this surface exists to
 * fix. With them a descriptor supplies the path and the machinery never learns the name.
 *
 * Roles are GLOBALLY unique, so the lookup key is the role ALONE: a role carries its class with it,
 * and a refusal names the class that declared it. This array is data, so extending the requirement
 * is a diff somebody reviews rather than a reading of a glob.
 */
export const ROLES = Object.freeze([
  "compose-file",
  "compose-dir",
  "env-backend",
  "env-frontend",
  "stubs-dir",
  "stack-api",
  "manifest",
]);

/** How a value is described in a refusal: the type matters as much as the bytes (S13). */
function describeValue(value) {
  if (value === undefined) return "no value at all (the key is absent)";
  if (value === "") return 'the string ""';
  if (typeof value === "string") return `the string ${JSON.stringify(value)}`;
  if (typeof value === "number") return `the literal number ${value}`;
  if (typeof value === "boolean") return `the literal ${value}`;
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  return "an object that is not a value this loader reads";
}

/** The tracked paths one declared value reaches: an exact entry, a directory prefix, or a glob. */
function resolvesTo(value, tracked) {
  if (value.includes("*") || value.includes("?")) {
    const pattern = globToRegExp(value);
    return tracked.filter((file) => pattern.test(file));
  }
  const prefix = value.replace(/\/+$/, "");
  return tracked.filter((file) => file === prefix || file.startsWith(`${prefix}/`));
}

/** The lines a document occupies: a trailing newline is not a line, and the count is a measurement. */
function lineCount(text) {
  const lines = text.split("\n");
  return text.endsWith("\n") ? lines.length - 1 : lines.length;
}

// ---------------------------------------------------------------------------------------
// The PAIR ROOT: the spelling of a directory, and the selection that chooses one
// ---------------------------------------------------------------------------------------

/** POSIX path segments, with `.` and empty segments dropped: `a//./b/` is `["a", "b"]`. */
function segmentsOf(value) {
  return String(value)
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment !== "" && segment !== ".");
}

/** Collapse `..` over a list of segments, so a joined value has ONE spelling. */
function collapseSegments(segments) {
  const out = [];
  for (const segment of segments) {
    if (segment !== "..") {
      out.push(segment);
      continue;
    }
    if (out.length > 0 && out[out.length - 1] !== "..") out.pop();
    else out.push("..");
  }
  return out;
}

/**
 * A directory as ONE spelling: repository-root-relative, POSIX, `DEFAULT_ROOT` for the root itself.
 *
 * This is the SPELLING form — what a selection and a `root:` are PRINTED as. It is not the comparison
 * form: a declared `root:` is accepted when it names the selection under one of two READINGS, and those
 * are compared as RESOLVED ABSOLUTE DIRECTORIES (`load()`), never as normalised strings, because
 * `pairs/x` and `.` can name one directory once the pair has its own repository root.
 */
function normaliseDirectory(value) {
  const segments = collapseSegments(segmentsOf(value));
  return segments.length === 0 ? DEFAULT_ROOT : segments.join("/");
}

/**
 * `root:` (or its default) joined with ONE declared value: the repository-root-relative answer.
 *
 * The declaration's SHAPE survives — a value written with a trailing slash keeps it, because a
 * consumer joins a suffix onto a directory — while the separators are normalised: no `./` prefix, no
 * doubled separator, POSIX form. With `root: .` the join is the IDENTITY, byte for byte, on every
 * value a pair declares; that property is what makes the pair door a no-op for a pair declared at the
 * repository root, and it is pinned by its own case in `scripts/pack.test.mjs`.
 */
function joinUnder(base, value) {
  const trailing = /\/$/.test(String(value).replace(/\\/g, "/"));
  const joined = collapseSegments([...segmentsOf(base), ...segmentsOf(value)]).join("/");
  if (joined === "") return DEFAULT_ROOT;
  return trailing ? `${joined}/` : joined;
}

/**
 * ONE declaration, corrected by the anchor it declares: joined onto the pair root the SELECTOR chose,
 * or — for a `base: repository` path — the declaration AS WRITTEN.
 *
 * This is the ONLY place the two anchors differ. `resolvePath` never calls it (the declared string is
 * its answer), `load()` verifies at its result, and {@link resolvePairPath} answers it, which is what
 * keeps a leading-slash convention out of the descriptor: an anchored path is never rewritten.
 *
 * @param {string} base `pair` or `repository`, already validated against {@link BASES}
 * @param {string} pairRoot the SELECTED pair root, this-repository-relative — never the declared `root:`,
 *   which only proves the two name one directory (D2)
 * @param {string} value the declared path, byte for byte
 * @returns {string} the repository-root-relative path to verify and to answer
 */
function anchoredPath(base, pairRoot, value) {
  return base === BASE_REPOSITORY ? value : joinUnder(pairRoot, value);
}

/**
 * THE PAIR'S OWN FRAME: an anchored path as the pair's index would spell it, or `null` for a value that
 * LEAVES the selected pair root.
 *
 * The pair universe is relative to the selected pair directory and an anchored path is relative to this
 * repository, so the same file has two spellings and the loader must translate between them. A
 * translation that ESCAPES — a `../…` remainder, or an absolute value — is not a path the pair owns, so
 * it answers `null` and the caller decides what that means.
 *
 * WHY THE DROP IS THE RULE AND NOT A TIDY-UP: the CORE's index contains the pair's own files prefixed
 * (`pairs/<name>/compose/x.yml`) and every other file this repository ships. Made relative to the pair
 * directory, those "every other" entries used to survive as `../<file>` and stay IN the pair's universe —
 * and a `base: pair` GLOB does not get collapsed by a join, so `- path: "**"` compiled to `.*`, matched
 * them, and a pair-anchored declaration was answered by CORE bytes. A pair universe that carried entries
 * the pair does not ship could turn that false PASS green forever, so the universe holds only what the
 * pair root CONTAINS.
 *
 * It is a NO-OP for a pair that is its own repository root: there the git top level IS the pair directory,
 * nothing escapes, and every entry survives.
 *
 * @param {string} pairRoot the frame's root, spelled in the same frame as `value`
 * @param {string} value the path to translate
 * @returns {string|null} the path inside the pair root, or `null` when the translation leaves it
 */
function pairRelative(pairRoot, value) {
  const normalized = String(value).replace(/\\/g, "/");
  if (normalized.startsWith("/")) return null;
  const rootSegments = segmentsOf(pairRoot);
  const segments = segmentsOf(normalized);
  if (!rootSegments.every((segment, index) => segments[index] === segment)) return null;
  const remainder = segments.slice(rootSegments.length);
  if (remainder.length === 0) return DEFAULT_ROOT;
  if (remainder[0] === "..") return null;
  return remainder.join("/");
}

/**
 * A CORE list PROJECTED onto the selection: the pair universe a test injects with `paths` alone.
 *
 * THIS IS A TEST AFFORDANCE, never a production reading: it exists so the cases that inject one tracked
 * list keep meaning "the CORE's list". The projection takes the entries the SELECTION CONTAINS and strips
 * the `pairs/<name>/` prefix — which is exactly what the two real indexes produce for an in-repo pair, and
 * therefore exactly what the pair's own universe holds: the same files, once with the prefix and once
 * without. An entry outside the selection is a CORE file and is NOT part of the pair, so it is dropped
 * here for the same reason {@link pairRelative} drops it from the index — a universe that carried it
 * would let a glob answer a pair declaration with core bytes.
 *
 * @param {string} pairRoot the selected pair root, this-repository-relative
 * @param {string[]} list the injected CORE list
 * @returns {string[]} the entries the selection contains, relative to it
 */
function projectOntoPairRoot(pairRoot, list) {
  const prefix = pairRoot === DEFAULT_ROOT ? "" : `${pairRoot.replace(/\\/g, "/")}/`;
  const projected = [];
  for (const file of list) {
    if (prefix !== "" && !file.startsWith(prefix)) continue;
    const value = prefix === "" ? file : file.slice(prefix.length);
    if (path.isAbsolute(value) || value.startsWith("../")) continue;
    projected.push(value);
  }
  return projected.sort();
}

/**
 * The four names an inherited git context travels in, and the reason each one is a LIE here.
 *
 * `GIT_DIR` and `GIT_COMMON_DIR` name a repository; `GIT_WORK_TREE` names a work tree; `GIT_INDEX_FILE`
 * names an index. This module's git children ask about a DIRECTORY (`git -C <dir>`), so any of the four
 * overrides that directory's own answer — and a hook exports the first of them on every commit.
 */
const INHERITED_GIT_CONTEXT = Object.freeze(["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]);

/**
 * RUN `read` WITH THE INHERITED GIT CONTEXT REMOVED, and put the environment back afterwards.
 *
 * THE QUESTION DECIDES THE SANITISATION, and it is stated once here so no call site has to re-derive it:
 * a git child that asks about a DIRECTORY ON DISK must answer from that directory alone, never from a
 * repository an environment variable points at (see this file's page for the measured certificate that
 * cost). A read that asks about the CURRENT ACT — the guard's `git diff --cached` — must keep the
 * inherited context, and is deliberately not routed through here.
 *
 * IT IS EXPORTED, and the second caller is the reason: `scripts/image-freshness.mjs` asks a SUBTREE's own
 * repository for its top level, HEAD and diff hash, so it faces the SAME inherited context and must not
 * grow a fourth private copy of this mask (`scripts/agnosticism.mjs` and `scripts/doctor.mjs` already carry
 * one each). A caller imports the rule, never re-types the four variable names.
 *
 * WHY THE PROCESS ENVIRONMENT AND NOT A CHILD `env:`: the index read is the HOUSE reader,
 * `readTrackedPaths` from `scripts/agnosticism.mjs`, and it builds its own `spawnSync` — handing it a
 * different environment would mean a second reader inside this file, which is exactly the duplication that
 * file's header forbids ("one matcher, one answer, borrowed and never copied"). So the four names are
 * masked for the duration of the reads and restored in a `finally`, which is the same child
 * environment a caller would have built by hand.
 *
 * @template T
 * @param {() => T} read the reads to run under the sanitised environment
 * @returns {T} whatever `read` answered
 */
export function withoutInheritedGitContext(read) {
  const saved = new Map();
  for (const name of INHERITED_GIT_CONTEXT) {
    if (process.env[name] === undefined) continue;
    saved.set(name, process.env[name]);
    delete process.env[name];
  }
  try {
    return read();
  } finally {
    for (const [name, value] of saved) process.env[name] = value;
  }
}

/**
 * THE PAIR'S OWN INDEX, and its refusal: git finds the top level, the house reader reads it.
 *
 * Two commands, both named in the refusal because a refusal a reader cannot rerun is an assertion: the
 * top level comes from `git -C <selected pair root> rev-parse --show-toplevel` and the index from the
 * SAME reader `scripts/agnosticism.mjs` exports (`readTrackedPaths`) — this file does not grow a second
 * one. Every entry is then made relative to the selected pair directory, which is the frame the
 * anchored paths are compared in.
 *
 * BOTH reads run through {@link withoutInheritedGitContext}: each one asks about a DIRECTORY, so the answer
 * must be a function of that directory and of nothing the invoking process inherited.
 *
 * @param {string} selectionAbsolute the selected pair directory, absolute
 * @param {string} located the descriptor's location, for the sentence
 * @returns {{paths: string[], source: string}}
 */
function readPairIndex(selectionAbsolute, located) {
  const command = `git -C ${selectionAbsolute} rev-parse --show-toplevel`;
  const refusal = (detail) =>
    new Error(
      `${located}: the PAIR root ${selectionAbsolute} has no readable git index — ${detail}. A \`${BASE_PAIR}\` declaration is verified against the PAIR repository's own index, ` +
        `and a pair repository whose index cannot be read is NOT an empty universe: NOTHING was measured, so no declaration was resolved and none was refused`,
    );
  const { topLevel, tracked } = withoutInheritedGitContext(() => {
    const top = spawnSync("git", ["-C", selectionAbsolute, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
    if (top.error) throw refusal(`${command} could not be run (${top.error.message})`);
    if (top.status !== 0) throw refusal(`${command} exited ${top.status} (${(top.stderr ?? "").trim() || "no output"})`);
    const answered = top.stdout.trim();
    if (answered === "") throw refusal(`${command} printed no directory`);
    let indexed;
    try {
      indexed = readTrackedPaths(answered);
    } catch (error) {
      throw refusal(`git -C ${answered} ls-files -z could not read the index (${error.message})`);
    }
    return { topLevel: answered, tracked: indexed };
  });
  // THE PAIR ROOT SPELLED IN THE INDEX'S OWN FRAME (the git top level), so the translation below compares
  // like with like. When the pair IS its own repository root the two are one directory and nothing escapes.
  const frameRoot = path.relative(topLevel, selectionAbsolute).replace(/\\/g, "/");
  const frame = frameRoot === "" ? DEFAULT_ROOT : frameRoot;
  const relative = [];
  for (const file of tracked) {
    // GUARD 1: an entry that escapes the selected pair root is not part of the pair, so it is not in the
    // pair's universe — and the drop is DECLARED in the sentence the report prints, never silent.
    const translated = pairRelative(frame, file);
    if (translated === null) continue;
    relative.push(translated);
  }
  return {
    paths: relative.sort(),
    source: `git -C ${topLevel} ls-files -z, made relative to ${selectionAbsolute} and KEPT INSIDE it — ${relative.length} of ${tracked.length} entries belong to the pair`,
  };
}

/**
 * WHICH list the pair's declarations are verified against, and where it came from.
 *
 * The two injections come first and the git read last, in that order, because each one is a caller
 * saying "measure this instead" and a caller's list must never be silently replaced by the machine's.
 * `pairPaths` wins over the PROJECTION of `paths`, which wins over the index.
 *
 * @param {{selection: {value: string}, selectionAbsolute: string, located: string, paths?: string[], pairPaths?: string[]}} input
 * @returns {{paths: string[], source: string}}
 */
function resolvePairUniverse({ selection, selectionAbsolute, located, paths, pairPaths }) {
  if (pairPaths !== undefined) return { paths: [...pairPaths].sort(), source: "the pair paths the caller supplied" };
  if (paths !== undefined) {
    return {
      paths: projectOntoPairRoot(selection.value, paths),
      source: `the CORE list the caller supplied, PROJECTED onto "${selection.value}" — a test affordance, never a production reading`,
    };
  }
  return readPairIndex(selectionAbsolute, located);
}

/** The repository-root-relative spelling of a selector: an absolute value inside the tree included. */
function relativeSelection(root, value) {
  return normaliseDirectory(path.isAbsolute(value) ? path.relative(root, value) : value);
}

/** Is this path a directory? A selector that names a file, or nothing, is the same refusal. */
function isDirectory(target) {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/**
 * ONE of the two locations the selector reads, read once: what it is, what it holds, and whether it can
 * be read at all.
 *
 * The two locations are the repository's OWN `pairs/` (rule 2) and the SIBLING `pairs/` BESIDE its root
 * (rule 3). They are the same question asked of two directories, so they are answered by the same
 * function — a second rule with its own directory reader is how a selector grows two definitions of
 * "candidate". `spelling` is the location in the CORE's own frame (`pairs`, `../pairs`), because that
 * is the frame a reader acts in and the frame every candidate is named in.
 *
 * `unreadable` is a THIRD state on purpose, and it is told apart from an EMPTY location: a
 * directory this loader cannot list is not an empty one, and answering it as empty would make an
 * unmeasured location look like a broken layout.
 *
 * @param {string} root the repository root, absolute
 * @param {string} directory the `pairs/` directory to read, absolute
 * @returns {{directory: string, spelling: string, exists: boolean, candidates: string[], unreadable: string|null}}
 */
function readPairsLocation(root, directory) {
  const spelling = normaliseDirectory(path.relative(root, directory));
  if (!existsSync(directory)) return { directory, spelling, exists: false, candidates: [], unreadableCandidates: [], unreadable: null };
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    return { directory, spelling, exists: true, candidates: [], unreadableCandidates: [], unreadable: error.message };
  }
  // `_template` is excluded in BOTH locations by this ONE filter: the skeleton is never a pair, and a
  // rule that had to remember that twice would eventually remember it once.
  const candidates = entries
    .filter((entry) => entry.isDirectory() && entry.name !== TEMPLATE_DIRECTORY)
    .map((entry) => entry.name)
    .sort();
  // A CANDIDATE THAT CANNOT BE READ IS THE SAME UNANSWERABLE QUESTION ONE LEVEL DOWN, and it is invisible to
  // `existsSync`: behind a mode-000 candidate directory every path "does not exist", so a reader that asked
  // only "is there a `pack.yaml` there?" would answer "no descriptor" about a pair whose descriptor nobody
  // could look for. So the candidate's own readability is REPORTED here — one accessibility probe per
  // candidate, `R_OK | X_OK` because a directory needs both to be searched — and the reader that decides what
  // an unanswerable question MEANS is the one that refuses. The SELECTION is unchanged: it still answers with
  // the candidate's NAME, and `load()` refuses on the descriptor it cannot read.
  const unreadableCandidates = [];
  for (const name of candidates) {
    const candidateDirectory = path.join(directory, name);
    try {
      accessSync(candidateDirectory, constants.R_OK | constants.X_OK);
    } catch (error) {
      unreadableCandidates.push({ name, directory: candidateDirectory, reason: error.message });
    }
  }
  return { directory, spelling, exists: true, candidates, unreadableCandidates, unreadable: null };
}

/**
 * THE `pairs/` DIRECTORIES THE SELECTOR READS, in the order it reads them, with each one's candidates.
 *
 * ONE definition of where a pair may live, EXPORTED because a second reader needs it: the evidence
 * register's filename probe (`descriptorsIn` in `scripts/certify.mjs`) has to see a descriptor the
 * SIBLING pair carries, and a copy of this layout inside that probe is how the two came to disagree —
 * the register answered the DECLARED DEFAULT about a tree whose pair descriptor was right there beside
 * it, and the guard permitted a machinery commit over a record it could not find. {@link selectPairRoot}
 * reads THIS call, so the selection and the probe cannot describe different layouts.
 *
 * The order is the selector's precedence — this repository's OWN `pairs/` first, the SIBLING `pairs/`
 * BESIDE it second — and the candidates carry the ONE `_template` exclusion {@link readPairsLocation}
 * applies. `unreadable` is the third state on purpose: a location nobody could LIST is neither absent
 * nor empty, and a reader that read it as empty would be describing a directory it never saw.
 * `unreadableCandidates` is the SAME fact one level down — the candidate directories present in the listing
 * that this process cannot search — because behind a mode-000 candidate every path silently "does not
 * exist", and a reader asking only whether a `pack.yaml` is there would answer "no descriptor" about a pair
 * it never got to look for.
 *
 * @param {string} root the repository root: absolute, or relative to the process's own cwd
 * @returns {{directory: string, spelling: string, exists: boolean, candidates: string[], unreadableCandidates: {name: string, directory: string, reason: string}[], unreadable: string|null}[]}
 *   two locations, in the selector's own order
 */
export function pairsLocations(root) {
  const absoluteRoot = path.resolve(root);
  return [
    readPairsLocation(absoluteRoot, path.join(absoluteRoot, PAIRS_DIRECTORY)),
    readPairsLocation(absoluteRoot, path.join(absoluteRoot, "..", PAIRS_DIRECTORY)),
  ];
}

/** A `pairs/` directory that could not be LISTED: a refusal naming it, never an empty universe. */
function unreadableLocationRefusal(location) {
  return new Error(
    `${DESCRIPTOR_RELATIVE}: "${location.spelling}/" cannot be read (${location.unreadable}) — the pair root is a SELECTION and this loader could not run it on that directory, ` +
      `so NOTHING was measured and no layout was guessed at. It is NOT an empty ${PAIRS_DIRECTORY}/: a directory nobody could list declares nothing about what it holds`,
  );
}

/**
 * One location as a clause of the refusal: WHAT it is, and every candidate it held — or the fact that it
 * held none, or does not exist.
 *
 * The clause is where the disclosure happens: a candidate is named with the location that held it
 * (`../pairs/beta`), so two candidates of one name in two locations cannot be read as one.
 */
function describeLocation(location) {
  const where = `"${location.spelling}/" ${location.spelling === PAIRS_DIRECTORY ? "at the repository root" : `BESIDE this repository (${location.directory})`}`;
  if (!location.exists) return `${where} does not exist`;
  if (location.candidates.length === 0) {
    return `${where} holds NO candidate pair directory (it exists; "${TEMPLATE_DIRECTORY}" is excluded by name)`;
  }
  const named = location.candidates.map((name) => `"${location.spelling}/${name}"`).join(", ");
  return `${where} holds ${location.candidates.length} candidate pair directories: ${named}`;
}

/**
 * The refusal for the two `pairs/` directories the loader may not decide between, naming every
 * candidate in BOTH and the remedy.
 *
 * ONE line, because a refusal is a sentence a caller reads on stderr: the two locations are clauses of
 * that sentence, numbered, so "which location held which" survives even when both are named `alpha`.
 */
function selectionRefusal(own, sibling) {
  const remedy = `${PAIR_ENV}=${PAIRS_DIRECTORY}/<name>`;
  const rule = `a pair root is the SINGLE immediate subdirectory of ONE ${PAIRS_DIRECTORY}/ directory, named other than "${TEMPLATE_DIRECTORY}"`;
  return (
    `${DESCRIPTOR_RELATIVE}: no pair root can be chosen — ${rule}, and neither of the two locations this selector reads gave exactly one candidate: ` +
    `(1) ${describeLocation(own)}; (2) ${describeLocation(sibling)}. ` +
    `Set ${PAIR_ENV} to the pair directory you mean (${remedy}, or the absolute path to it), and NOTHING was measured: ` +
    `a ${PAIRS_DIRECTORY}/ directory that exists and holds no candidate, or two or more, is never a fallback and never a guess`
  );
}

/**
 * WHICH pair directory this run is about — the selector, and its refusal.
 *
 * The order is the one the descriptor's own page states, and each branch is a different question:
 * `TESTENV_PACK` (or the `pair` option a caller passes instead of an environment) is the caller's
 * decision; the repository's OWN `pairs/` with ONE candidate is a repository that declares its pair by
 * layout INSIDE itself; the SIBLING `pairs/` beside it with ONE candidate is the human's topology, where
 * the pair is its own repository cloned beside the core; the repository root is a pair declared at the
 * top of the tree.
 *
 * THE ORDER IS THE PRECEDENCE, and it is declared in this file's page: the own `pairs/` answers before
 * the sibling one, because an in-repo declaration beats an ambient directory. A location that answers
 * with anything but exactly one candidate is never selected and never guessed between — the selector
 * moves to the NEXT rule and, if no rule answers while some `pairs/` exists, it REFUSES naming both.
 * That is why a `pairs/` holding only `_template` does not fall back to the repository root: it falls
 * to the sibling, and only a tree with no `pairs/` at all can be a pair declared at its top.
 *
 * @param {string} root the repository root
 * @param {{pair?: string, env?: Record<string, string|undefined>}} [options]
 * @returns {{value: string, source: string}} the selected directory, repository-root-relative, and
 *   the sentence naming where the selection came from (a path with no provenance is a claim).
 */
function selectPairRoot(root, { pair, env = process.env } = {}) {
  const fromOption = String(pair ?? "").trim();
  const chosen = fromOption !== "" ? fromOption : String(env?.[PAIR_ENV] ?? "").trim();
  if (chosen !== "") {
    const source = fromOption !== "" ? "the caller's pair selector" : `$${PAIR_ENV}`;
    const value = relativeSelection(root, chosen);
    // A SELECTOR THAT IS ECHOED AND NEVER APPLIED IS A FALSE CLAIM OF MEASUREMENT. Until this check
    // existed, `TESTENV_PACK=pairs/ghost` answered `{value: "pairs/ghost"}` for a directory that does
    // not exist, the join then used the descriptor's own `root:` (`.`), and `doctor-pack` printed
    // `VERDICT: CONSISTENT` about the repository root with an EMPTY stderr — an exit 0 that measured a
    // tree the caller never asked for, where nothing about the answer looked wrong. So an explicit
    // selection is VALIDATED where it is read, and a value that names no directory is refused, naming
    // the value, the path it resolved to, and the remedy.
    const directory = path.join(root, value);
    if (!isDirectory(directory)) {
      // THE CANDIDATES THE TREE DOES OFFER, named beside the value that named nothing: a selector the
      // caller mistyped is repaired fastest by showing what this tree actually holds, in both locations,
      // rather than by repeating the remedy alone.
      const [own, sibling] = pairsLocations(root);
      throw new Error(
        `${DESCRIPTOR_RELATIVE}: ${source} names "${chosen}" and ${directory} is not a directory — the pair root is a SELECTION and this one names nothing, ` +
          `so NOTHING was measured and no layout was guessed at. The candidates this tree offers beside that value: (1) ${describeLocation(own)}; (2) ${describeLocation(sibling)}. ` +
          `Point ${PAIR_ENV} at a pair directory that exists (for example ${PAIRS_DIRECTORY}/<name>, or the absolute path to it), ` +
          `or leave it unset and let the two ${PAIRS_DIRECTORY}/ directories answer`,
      );
    }
    return { value, source };
  }

  // BOTH locations, read once each, through the ONE export that DEFINES them (`pairsLocations`), before
  // any rule answers: the refusal has to be able to name what every rule found, a location read twice
  // could answer two different things inside one decision, and a second copy of this layout inside a
  // reader that needed the same knowledge is exactly how the selector and the register came to disagree.
  const absoluteRoot = path.resolve(root);
  const [own, sibling] = pairsLocations(absoluteRoot);

  // A DIRECTORY NOBODY COULD LIST is refused before either rule speaks: "unreadable" is not "empty",
  // and a location that cannot be read measures nothing about the candidates it may hold.
  if (own.unreadable !== null) throw unreadableLocationRefusal(own);

  // RULE 2, UNCHANGED: the repository's OWN `pairs/` with exactly ONE candidate. This answers before the
  // sibling below it even when the sibling holds one too — the declared precedence, and the reason the
  // current tree keeps its answer byte for byte.
  if (own.exists && own.candidates.length === 1) {
    return { value: `${PAIRS_DIRECTORY}/${own.candidates[0]}`, source: `the single candidate under ${PAIRS_DIRECTORY}/` };
  }

  if (sibling.unreadable !== null) throw unreadableLocationRefusal(sibling);

  // RULE 3: the SIBLING `pairs/` beside the repository root, with exactly ONE candidate — the human's
  // topology. The source sentence says WHICH of the two locations answered, because a selection with no
  // provenance is a claim: this one came from the sibling, and it says so in as many words.
  if (sibling.exists && sibling.candidates.length === 1) {
    const name = sibling.candidates[0];
    const ownAccount = !own.exists
      ? `does not exist`
      : own.candidates.length === 0
        ? `holds no candidate pair directory ("${TEMPLATE_DIRECTORY}" is excluded by name)`
        : `holds ${own.candidates.length} candidate pair directories and could not decide`;
    return {
      value: relativeSelection(absoluteRoot, path.join(sibling.directory, name)),
      source:
        `the single candidate under the SIBLING ${PAIRS_DIRECTORY}/ directory BESIDE this repository (${sibling.spelling}/${name}) — ` +
        `not this repository's own ${PAIRS_DIRECTORY}/, which ${ownAccount}`,
    };
  }

  // RULE 4, UNCHANGED in what it answers: the repository root itself, and ONLY for a tree that carries
  // no `pairs/` directory in either location. A `pairs/` that exists and holds nothing selectable is a
  // broken layout, never a fallback to this answer.
  if (!own.exists && !sibling.exists) {
    return {
      value: DEFAULT_ROOT,
      source: `the repository root, which holds no ${PAIRS_DIRECTORY}/ directory — neither its own nor a sibling one beside it`,
    };
  }

  throw new Error(selectionRefusal(own, sibling));
}

/**
 * Read and measure ONE descriptor.
 *
 * REFUSES (throws, and the message names the subject) a descriptor it cannot use: absent,
 * unparseable, a `version` it does not read, or a `classes:` that is not a list. A refusal is not a
 * red — the loader never ran, so nothing below it is a measurement.
 *
 * @param {string} [root] the tree to measure: production always measures the repository this file
 *   lives in, and a test passes the scratch tree it built itself.
 * @param {{paths?: string[], pairPaths?: string[], pair?: string, env?: Record<string, string|undefined>}} [options] `paths`
 *   is the CORE's tracked list to resolve against, which exists for the same reason
 *   `scan({paths})` does in `scripts/agnosticism.mjs`: a test measures a descriptor against a list it
 *   already has, and production reads the index. `pairPaths` is the PAIR's own list, and it OVERRIDES
 *   the projection of `paths` onto the selection — the projection being a test affordance, never a
 *   production reading. `pair` is the caller's pair selector, the same decision `TESTENV_PACK` makes,
 *   and `env` is the environment that decision is read from.
 * @returns {{
 *   descriptor: {version: number, source: string, located: string, lines: number, classCount: number, tracked: number, trackedSource: string, root: string, rootDeclared: boolean, pairRoot: string, pairSource: string, pairRootAbsolute: string, pairTracked: number, pairTrackedSource: string},
 *   classes: {id: string, doctrine: string, shape: string, declared: string[], entries: {role: string, path: string, base: string, joined: string}[], files: string[], unresolved: string[], problems: string[], required: boolean}[],
 *   problems: string[]
 * }} `entries` is each declared value WITH the role that addresses it and the JOINED path it
 *   answers, in declaration order; `declared` is the same values alone, which is what the printed
 *   report projects; `files` and `unresolved` are anchored paths, because a declaration was verified at
 *   the anchored location and that is the location a reader has to go and look at.
 */
export function load(root = ROOT, { paths, pairPaths, pair, env } = {}) {
  // WHICH PAIR FIRST, and only then the descriptor. The directory the selector chose is where the
  // pair's `pack.yaml` LIVES, so reading the descriptor before the selection is exactly how the
  // loader used to answer about a pair root it had not chosen yet.
  const selection = selectPairRoot(root, { pair, env });
  const selectionAbsolute = path.resolve(root, selection.value);
  const file = path.join(root, selection.value, DESCRIPTOR_RELATIVE);
  const located = selection.value === DEFAULT_ROOT ? DESCRIPTOR_RELATIVE : `${selection.value}/${DESCRIPTOR_RELATIVE}`;
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    throw new Error(
      `${located}: the descriptor cannot be read (${error.message}) — a pair with no descriptor declares nothing, and NOTHING was measured: a loader over an absent file would print the same silence as a pair that is fully declared. ` +
        `The directory it was looked for in was CHOSEN by ${selection.source}`,
    );
  }

  let document;
  try {
    document = parseYamlLite(text, DESCRIPTOR_RELATIVE);
  } catch (error) {
    // The reader's own refusal already carries `<source>:<line>:`, and forwarding it verbatim is the
    // only honest thing to do with a line number: a re-worded one sends the reader to the wrong line.
    throw new Error(`${error.message} — and NOTHING below is a measurement: a descriptor that will not parse was never read`);
  }

  if (document.version !== VERSION) {
    const found = document.version === undefined ? "no version (the key is absent)" : describeValue(document.version);
    throw new Error(
      `${DESCRIPTOR_RELATIVE}: declares ${found}, and this loader reads version ${VERSION} — a version it does not know is a refusal, never a guess, and NOTHING was measured`,
    );
  }

  const raw = document.classes;
  if (raw === "") {
    throw new Error(
      `${DESCRIPTOR_RELATIVE}: "classes:" parsed as the STRING "" — a bare "classes:" line parses as "" and NEVER [], so this is "no list at all" and not "an empty list", and NOTHING was measured`,
    );
  }
  if (!Array.isArray(raw)) {
    throw new Error(
      `${DESCRIPTOR_RELATIVE}: "classes:" parsed as ${describeValue(raw)} and a list of "- class: <id>" items is required — a flow sequence parses as ONE string, so the type is checked before anything is used, and NOTHING was measured`,
    );
  }

  const tracked = paths === undefined ? withoutInheritedGitContext(() => indexOf(root)) : [...paths].sort();
  const trackedSource = paths === undefined ? "`git ls-files -z`" : "the tracked paths the caller supplied";

  // `root:` — the declaration — and the pair root this run SELECTED. Two facts, and neither is an
  // inference from the other: the declaration must NAME the selected directory, the selection says which
  // pair the run is about, and what every `base: pair` declaration is ANCHORED on is the SELECTION (D2) —
  // the declared `root:` stops deciding where a path is anchored the moment the two spellings name one
  // directory from different roots. A descriptor that declares no `root:` keeps the historical default
  // (`.`) and is rooted on the selection like any other.
  let declaredRoot = DEFAULT_ROOT;
  let rootDeclared = false;
  const declaredRootValue = document.root;
  if (declaredRootValue !== undefined) {
    if (typeof declaredRootValue !== "string") {
      throw new Error(
        `${DESCRIPTOR_RELATIVE}: "${ROOT_KEY}:" parsed as ${describeValue(declaredRootValue)} and a repository-root-relative directory is required — a value this loader cannot read as a path is a refusal, never a guess, and NOTHING was measured`,
      );
    }
    const declared = declaredRootValue.trim();
    if (declared === "") {
      throw new Error(
        `${DESCRIPTOR_RELATIVE}: "${ROOT_KEY}:" parsed as the STRING "" — a bare "${ROOT_KEY}:" line declares no directory, and this loader never guesses one, so NOTHING was measured`,
      );
    }
    rootDeclared = true;
    declaredRoot = relativeSelection(root, declared);
    // TWO READINGS, compared as RESOLVED ABSOLUTE DIRECTORIES and never as normalised strings (D3a).
    // (A) is today's meaning — the declaration is relative to the CORE root, `pairs/<name>` — and it
    // is what keeps every in-repo pair and the skeleton green. (B) is the meaning after the move — the
    // declaration is relative to the PAIR root, `root: .`, where the two are different STRINGS naming
    // ONE directory. A string comparison could never satisfy (B), and that is exactly the refusal this
    // half removes.
    const readingA = path.resolve(root, declared);
    const readingB = path.resolve(selectionAbsolute, declared);
    if (readingA !== selectionAbsolute && readingB !== selectionAbsolute) {
      throw new Error(
        `${DESCRIPTOR_RELATIVE}: "${ROOT_KEY}:" declares "${declaredRoot}", and the pair root this run SELECTED is "${selection.value}" (${selection.source}). ` +
          `It is accepted only when it names the selected directory under ONE of two READINGS, compared as resolved absolute directories: ` +
          `reading A, resolved against the core root, is ${readingA}; reading B, resolved against the pair root, is ${readingB}; and the selection is ${selectionAbsolute}. ` +
          `Neither reading names it, and the two must be the SAME directory, or a renamed pair directory would resolve the pair's paths somewhere nobody chose. ` +
          `NOTHING was measured: set "${ROOT_KEY}:" to "${selection.value}" (reading A) or to "${DEFAULT_ROOT}" (reading B, for a pair that is its own repository root), ` +
          `or select the pair "${declaredRoot}" names with ${PAIR_ENV}=${declaredRoot}`,
      );
    }
  }

  const classes = [];
  const fileProblems = [];
  const byId = new Map();
  const seen = new Map();
  const seenRoles = new Map();
  const missing = [];
  for (const id of CLASSES) missing.push(id);

  for (const entry of raw) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      fileProblems.push(`an entry under "classes:" is ${describeValue(entry)} and not a "- class: <id>" map, so no class can be read from it`);
      continue;
    }
    const id = String(entry.class ?? "").trim();
    if (id === "") {
      fileProblems.push(`an entry under "classes:" declares no "class:" id (${JSON.stringify(entry)}), and a class nobody can name can be checked by nobody`);
      continue;
    }
    const problems = [];
    const required = CLASSES.includes(id);
    if (!required) {
      problems.push(
        `the class id "${id}" is not one the machinery requires — the three ids are CORE vocabulary declared in scripts/pack.mjs, so a descriptor supplies a shape and paths per class and cannot invent one`,
      );
    }
    if (byId.has(id)) {
      problems.push(`the class "${id}" is declared TWICE, and one class has one declaration or a reader cannot say which one measured it`);
    }
    if (CLASSES.includes(id)) {
      const at = missing.indexOf(id);
      if (at !== -1) missing.splice(at, 1);
    }

    const shape = String(entry.shape ?? "").trim();
    if (shape === "") {
      problems.push(`declares no "shape:", and the shape a new pair must PRODUCE is the whole reason this class is declared at all`);
    }

    const doctrine = String(entry.doctrine ?? "").trim();
    const declared = [];
    const entries = [];
    if (entry.paths === "") {
      problems.push(`declares no "paths:" list — a class with no path resolves to the empty set and would print PASS about nothing`);
    } else if (!Array.isArray(entry.paths)) {
      problems.push(`"paths:" parsed as ${describeValue(entry.paths)} and a list of "- path: <value>" items is required`);
    } else {
      for (const item of entry.paths) {
        if (item === null || typeof item !== "object" || Array.isArray(item)) {
          problems.push(`an entry under "paths:" is ${describeValue(item)} and not a "- path: <value>" item, so it names no path`);
          continue;
        }
        const value = String(item.path ?? "").trim();
        if (value === "") {
          problems.push(`an entry under "paths:" declares no usable "path:" (${JSON.stringify(item)}), and an empty value names nothing`);
          continue;
        }
        if (seen.has(value)) {
          const first = seen.get(value);
          problems.push(
            `the path value "${value}" is declared more than once (${first} and ${id}) — one path, one declaration, or a reader cannot say which class owns it`,
          );
        } else {
          seen.set(value, id);
        }
        // THE ANCHOR: where this declaration's bytes are. `pair` joins the pair root the SELECTOR chose,
        // `repository` takes the declaration as written. It is a CLOSED vocabulary for the same reason
        // the roles are, and the value is validated BEFORE it decides a path, because an anchor nobody
        // reads is a mis-resolution that looks like a measurement.
        let base = DEFAULT_BASE;
        if (item.base !== undefined) {
          const declaredBase = String(item.base).trim();
          if (BASES.includes(declaredBase)) {
            base = declaredBase;
          } else {
            problems.push(
              `the declared path "${value}" declares ${describeValue(item.base)} for its "${BASE_KEY}:", and the only anchors are ${BASES.map((entry) => `"${entry}"`).join(" and ")} — ` +
                `"${BASE_PAIR}" joins the declaration onto "${ROOT_KEY}:" and "${BASE_REPOSITORY}" takes it as written, so an anchor this loader does not know is a refusal, never a guess`,
            );
          }
        }
        // THE ROLE: the key a consumer asks for this path by. Every entry carries one, it must be one
        // the machinery declares, and only one entry may carry it — three separate sentences, plus the
        // entry that carries none, so a break source is always named and never inferred.
        const role = String(item.role ?? "").trim();
        if (role === "") {
          problems.push(`the declared path "${value}" carries no "role:" — every declared path is ADDRESSED by a role, and a path the machinery cannot ask for is a path no consumer can resolve`);
        } else if (!ROLES.includes(role)) {
          problems.push(
            `the declared path "${value}" carries the role "${role}", and that is not one of the ${ROLES.length} roles the machinery declares — the role vocabulary is CORE, beside the class ids in scripts/pack.mjs, so a descriptor supplies a role and cannot invent one`,
          );
        } else if (seenRoles.has(role)) {
          const first = seenRoles.get(role);
          problems.push(`the role "${role}" is declared more than once (${first} and ${id}) — one role, one path, or a resolver cannot say which declaration it answered`);
        } else {
          seenRoles.set(role, id);
        }
        declared.push(value);
        // D2: the anchor is the pair root the SELECTOR chose, never the declared `root:`. When one is
        // declared the check above proves the two name one directory, and only the selection says where
        // the bytes ARE — so a declaration is joined onto the selection and the declaration stops
        // deciding it.
        entries.push({ role, path: value, base, joined: anchoredPath(base, selection.value, value) });
      }
    }

    const measured = { id, doctrine, shape, declared, entries, files: [], unresolved: [], problems, required };
    classes.push(measured);
    if (!byId.has(id)) byId.set(id, measured);
  }

  // THE TWO UNIVERSES, read ONCE and only when a declaration needs the pair's (D3b): a `base: pair`
  // declaration is verified against the PAIR repository's own index and a `base: repository` one against
  // the CORE's. A descriptor that anchors nothing at the pair never asks the pair for an index, which is
  // the half that keeps a pair-less layout — and a pair directory that is not a git repository — a
  // non-event.
  const pairNeeded = classes.some((entry) => entry.entries.some((declaration) => declaration.base !== BASE_REPOSITORY));
  const pairUniverse = pairNeeded ? resolvePairUniverse({ selection, selectionAbsolute, located, paths, pairPaths }) : null;

  for (const measured of classes) {
    for (const declaration of measured.entries) {
      const atPair = declaration.base !== BASE_REPOSITORY;
      // GUARD 2, INDEPENDENT OF GUARD 1: a pair-anchored declaration may only name bytes the pair root
      // CONTAINS. That is a question about the DECLARATION, not about the universe, so it is answered for
      // the declaration ITSELF, before its own resolution — a descriptor can reach outside the pair even
      // when the pair's own index is clean, and a `..`-escape, a directory value and a glob are all the
      // same defect here. THE PRECEDENCE IS THE OTHER WAY ROUND for the pair's index: it is read ONCE,
      // above, for the whole descriptor, so a pair root with no readable index has already refused the
      // load and this problem is never printed. That precedence is correct — nothing can be measured
      // there — and the sentence below says so instead of claiming a precedence the code does not have.
      const target = atPair ? pairRelative(selection.value, declaration.joined) : declaration.joined;
      if (atPair && target === null) {
        measured.unresolved.push(declaration.joined);
        measured.problems.push(
          `the declared path "${declaration.path}" (${BASE_KEY}: ${BASE_PAIR}) is anchored at "${declaration.joined}", which is OUTSIDE the selected pair root "${selection.value}" — ` +
            `a \`${BASE_PAIR}\` declaration may only name bytes the pair root CONTAINS, so it is REFUSED BY NAME and nothing resolves for it. The decision is made for the DECLARATION ITSELF, before its own resolution — it does not pre-empt the pair's index read, which happens once and first, and a pair root whose index cannot be read is refused there instead`,
        );
        continue;
      }
      const universe = atPair ? pairUniverse : { paths: tracked, source: trackedSource };
      const reached = resolvesTo(target, universe.paths);
      if (reached.length === 0) {
        measured.unresolved.push(declaration.joined);
        // THE ANCHOR IS NAMED beside the path, because "where did you look" is the first question a
        // reader has when a declaration resolves to nothing: a `base: repository` path looked at the
        // CORE root and a `base: pair` one looked inside the PAIR, and the two are different repairs.
        // The problem quotes the BASE-CORRECTED path — the one a reader has to go and look at — and it
        // names the UNIVERSE that measured it, because a defect with no universe cannot be located.
        measured.problems.push(
          `the declared path "${declaration.path}" (${BASE_KEY}: ${declaration.base}) resolves to no tracked path at "${declaration.joined}" — ` +
            `a \`${BASE_PAIR}\` declaration is verified against the PAIR repository's own index and a \`${BASE_REPOSITORY}\` one against the CORE's, and this one was measured by ${universe.source}`,
        );
        continue;
      }
      // The measured files the class reports are THIS-repository-relative, whatever universe answered
      // them: a consumer and a problem must agree about where the bytes are.
      for (const reachedPath of reached) {
        const anchored = atPair && selection.value !== DEFAULT_ROOT ? `${selection.value}/${reachedPath}` : reachedPath;
        if (!measured.files.includes(anchored)) measured.files.push(anchored);
      }
    }
    measured.files.sort();
  }

  const problems = [...fileProblems.flatMap((detail) => [`${DESCRIPTOR_RELATIVE}: ${detail}`])];
  for (const entry of classes) {
    for (const detail of entry.problems) problems.push(`${DESCRIPTOR_RELATIVE}: class "${entry.id}": ${detail}`);
  }
  for (const id of missing) {
    problems.push(
      `${DESCRIPTOR_RELATIVE}: does not declare the required class "${id}" — the three classes are CORE vocabulary, and a descriptor that drops one declares a pair that is missing an asset`,
    );
  }
  // A role the machinery declares and the descriptor omits FAILS CLOSED here rather than at the
  // consumer: a resolver that is only asked for this role on a Tuesday would be a runtime surprise,
  // and the descriptor's job is to say what the pair is before anything reads it.
  for (const role of ROLES) {
    if (seenRoles.has(role)) continue;
    problems.push(
      `${DESCRIPTOR_RELATIVE}: the role "${role}" is declared by NO class of the descriptor — the machinery resolves all ${ROLES.length} roles, so a role it knows and the descriptor omits is a path the pair cannot answer, and it fails CLOSED`,
    );
  }

  return {
    descriptor: {
      version: document.version,
      source: DESCRIPTOR_RELATIVE,
      located,
      lines: lineCount(text),
      classCount: classes.length,
      tracked: tracked.length,
      trackedSource,
      root: declaredRoot,
      rootDeclared,
      rootAbsolute: path.resolve(root),
      pairRoot: selection.value,
      pairSource: selection.source,
      pairRootAbsolute: selectionAbsolute,
      pairTracked: pairUniverse === null ? 0 : pairUniverse.paths.length,
      pairTrackedSource: pairUniverse === null ? `NOT read: no declaration is pair-anchored, so no pair index was asked for` : pairUniverse.source,
    },
    classes,
    problems,
  };
}

/** The index of one tree, refused with the file named when git cannot answer. */
function indexOf(root) {
  try {
    return readTrackedPaths(root);
  } catch (error) {
    throw new Error(`${DESCRIPTOR_RELATIVE}: the index under ${root} cannot be read (${error.message}) — the descriptor was read and its paths were NOT, so NOTHING was measured`);
  }
}

// ---------------------------------------------------------------------------------------
// The RESOLUTION SURFACE: a role in, the DECLARED string out — read through load(), never a copy
// ---------------------------------------------------------------------------------------
//
// Both doors below call `load()` on EVERY call and keep no state between them. That is the rule, not
// an implementation detail: a memoised descriptor answers a relocated pair with the path it used to
// have, and nothing about the answer would look wrong. The options are `load()`'s own (`{root,
// paths}`), so a test measures a scratch tree and never has to become a git repository.

/**
 * THE ONE LOOKUP every role door shares: a role in, the declaration that answers it out.
 *
 * It is private on purpose. `resolvePath` answers the DECLARED string and `resolvePairPath` answers
 * the JOINED one, and the only thing that may differ between them is that projection — a second
 * lookup would be a second answer to "which declaration is this role", which is the defect the
 * single `load()` exists to prevent.
 *
 * REFUSES (throws, naming its subject) a role the vocabulary does not contain, a role the descriptor
 * declares nowhere, a role declared more than once, and a role whose declared path is tracked NOWHERE
 * at the location it resolves to — the fail-closed case, which never hands back a path that is not
 * there.
 *
 * @param {string} role one of {@link ROLES}
 * @param {{root?: string, paths?: string[], pairPaths?: string[], pair?: string, env?: Record<string, string|undefined>}} [options]
 * @returns {{role: string, path: string, joined: string}} the declaration, and its joined path
 */
function answerRole(role, { root = ROOT, paths, pairPaths, pair, env } = {}) {
  const id = String(role ?? "").trim();
  const where = paths === undefined ? ` under ${root}` : "";
  if (id === "") {
    throw new Error(`${DESCRIPTOR_RELATIVE}: a path role is required and the caller asked for "" — the roles a consumer may ask for are declared in scripts/pack.mjs: ${ROLES.join(", ")}`);
  }
  if (!ROLES.includes(id)) {
    throw new Error(
      `${DESCRIPTOR_RELATIVE}: "${id}" is not a path role — the ${ROLES.length} roles are CORE vocabulary declared in scripts/pack.mjs, so a consumer asks for a role it read from there and cannot invent one: ${ROLES.join(", ")}`,
    );
  }

  const pack = load(root, { paths, pairPaths, pair, env });
  const matches = [];
  for (const entry of pack.classes) {
    for (const declaration of entry.entries) if (declaration.role === id) matches.push({ owner: entry, declaration });
  }
  if (matches.length === 0) {
    throw new Error(
      `${DESCRIPTOR_RELATIVE}: the role "${id}" is declared by NO class of the descriptor${where} — a role the machinery knows and the descriptor omits has no path to answer with, so this fails CLOSED`,
    );
  }
  if (matches.length > 1) {
    const owners = matches.map((match) => `"${match.owner.id}" (${match.declaration.path})`).join(", ");
    throw new Error(`${DESCRIPTOR_RELATIVE}: the role "${id}" is declared ${matches.length} times${where} — ${owners} — and one role names one declaration, or a resolver cannot say which path it answered`);
  }

  const [{ owner, declaration }] = matches;
  if (owner.unresolved.includes(declaration.joined)) {
    const located = declaration.joined === declaration.path ? "" : ` at "${declaration.joined}"`;
    throw new Error(
      `${DESCRIPTOR_RELATIVE}: the class "${owner.id}" declares "${declaration.path}" for the role "${id}", and that declaration resolves to NO tracked path${located}${where} — a resolution that cannot find its path fails CLOSED, never hands back a path that is not there`,
    );
  }
  return declaration;
}

/**
 * Resolve ONE role to the DECLARED string `pack.yaml` wrote for it.
 *
 * The answer is the declaration, byte for byte: `compose/` keeps its trailing slash, because a
 * consumer that joins a suffix onto it must not be handed a resolved `files[]` entry instead. This
 * door is UNCHANGED by the pair root: four call sites `path.resolve(root, resolvePath(...))` against
 * their own root, and a joined answer here would move every one of those paths twice. The joined
 * answer is {@link resolvePairPath}, a separate door.
 *
 * @param {string} role one of {@link ROLES}
 * @param {{root?: string, paths?: string[], pairPaths?: string[], pair?: string, env?: Record<string, string|undefined>}} [options] `load()`'s own options
 * @returns {string} the declared value, exactly as the descriptor wrote it
 */
export function resolvePath(role, options = {}) {
  return answerRole(role, options).path;
}

/**
 * Resolve ONE role to the ANCHORED repository-root-relative path: the declaration under the anchor its
 * own `base:` names.
 *
 * `base: pair` (the default) joins the pair root the SELECTOR chose with the declaration; `base:
 * repository` answers the declaration AS WRITTEN. This is the answer a consumer that reaches a path from
 * the repository root wants — `scripts/pack-path.mjs` prints it, and a shell client prepends its own
 * repository root to it. The answer is therefore REPOSITORY-RELATIVE and NEVER absolute: for a pair that
 * lives outside this repository it carries the `..` segments `path.relative` emits
 * (`../../../Desktop/ofk/pairs/<name>/compose/`), because the twenty `.mjs` consumers that
 * `path.resolve(root, …)` it and the dozen shell consumers that write `${ROOT}/${PAIR_PATH_X}` both need a
 * value their own root is prepended to. The declaration's shape survives the join (`compose/` stays a
 * directory spelling) and the separators are normalised, so with `root: .` AND the default anchor the
 * answer is BYTE-IDENTICAL to {@link resolvePath}'s: that identity is what makes the pair descriptor's
 * arrival a no-op for a pair declared at the repository root.
 *
 * @param {string} role one of {@link ROLES}
 * @param {{root?: string, paths?: string[], pairPaths?: string[], pair?: string, env?: Record<string, string|undefined>}} [options] `load()`'s own options
 * @returns {string} the repository-root-relative path the role answers
 */
export function resolvePairPath(role, options = {}) {
  return answerRole(role, options).joined;
}

/**
 * THE PAIR ROOT of this run: the repository-root-relative directory the SELECTOR chose.
 *
 * It is a door and not a constant because the answer depends on the invocation (`TESTENV_PACK`, the
 * `pairs/` layout, or the repository root), and it is read through `load()` so it can never disagree
 * with the resolution that followed it. A layout the selector cannot decide is refused HERE, naming
 * every candidate and the `TESTENV_PACK` remedy.
 *
 * @param {{root?: string, paths?: string[], pairPaths?: string[], pair?: string, env?: Record<string, string|undefined>}} [options] `load()`'s own options
 * @returns {string} the selected directory, repository-root-relative (`.` for the repository root)
 */
export function resolvePairRoot({ root = ROOT, paths, pairPaths, pair, env } = {}) {
  return load(root, { paths, pairPaths, pair, env }).descriptor.pairRoot;
}

/**
 * Resolve ONE class: its declared paths, the roles that address them, and their JOINED paths.
 *
 * REFUSES (throws, naming the class) a class the descriptor does not declare, and refuses a class
 * whose declared path is tracked nowhere — same fail-closed rule as {@link resolvePath}, because a
 * class whose declaration is incomplete is not a class a consumer may act on.
 *
 * `declared` is what the descriptor wrote and `joined` is where each of those paths resolves to, so
 * a consumer that needs the pair's actual locations reads the second and a reader comparing
 * descriptors reads the first.
 *
 * @param {string} classId one of {@link CLASSES}
 * @param {{root?: string, paths?: string[], pairPaths?: string[], pair?: string, env?: Record<string, string|undefined>}} [options] `load()`'s own options
 * @returns {{id: string, declared: string[], roles: string[], joined: string[]}}
 */
export function resolveClass(classId, { root = ROOT, paths, pairPaths, pair, env } = {}) {
  const id = String(classId ?? "").trim();
  const where = paths === undefined ? ` under ${root}` : "";
  const pack = load(root, { paths, pairPaths, pair, env });
  const owner = pack.classes.find((entry) => entry.id === id);
  if (owner === undefined) {
    const declaredClasses = pack.classes.map((entry) => `"${entry.id}"`).join(", ") || "(none)";
    throw new Error(`${DESCRIPTOR_RELATIVE}: the class "${id}" is declared by NO entry of the descriptor${where} — it declares ${declaredClasses}, and a class nobody declares has no paths to answer with`);
  }
  if (owner.unresolved.length > 0) {
    throw new Error(
      `${DESCRIPTOR_RELATIVE}: the class "${id}" declares ${owner.unresolved.length} path(s) that resolve to NO tracked path${where} (${owner.unresolved.join(", ")}) — a class whose declaration is incomplete fails CLOSED`,
    );
  }
  return { id: owner.id, declared: [...owner.declared], roles: owner.entries.map((declaration) => declaration.role), joined: owner.entries.map((declaration) => declaration.joined) };
}
