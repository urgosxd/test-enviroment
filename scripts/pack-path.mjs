#!/usr/bin/env node
/**
 * @file scripts/pack-path.mjs
 * @description THE SHELL DOOR to the descriptor: `eval` this instead of spelling a pair path.
 *
 * ## Why a separate script, and not a flag on `scripts/pack.mjs`
 *
 * `scripts/pack.mjs` is the REPORT, and its printed contract says in two places that it takes NO
 * input: its own usage page, and its page in `scripts/cli.mjs` (`flags: []`). A `--shell` flag there
 * would make a page in a file this phase may not touch false, and a false page is the defect this
 * repository treats as worse than a red gate. So the shell door is its OWN script with its OWN
 * contract, exactly as the F1 precedent (`scripts/seed-stack.mjs`, `scripts/vendors.mjs`) does it.
 *
 * ## What it prints
 *
 * One assignment per role, for EVERY one of the eighteen, preceded by the pair root the run selected:
 *
 *   PAIR_ROOT='.'
 *   PAIR_PATH_COMPOSE_DIR='compose/'
 *
 * `PAIR_PATH_<ROLE>` is the JOINED repository-root-relative path — the descriptor's `root:` joined with
 * the declaration — because a client prepends its OWN repository root to it (`${ROOT}/${PAIR_PATH_ENV_FRONTEND}`,
 * `${COMPOSE_ROOT}/${PAIR_PATH_COMPOSE_FILE}`) and an absolute value would break every one of those
 * concatenations. The declaration's SHAPE survives the join: a directory keeps its trailing slash,
 * because a consumer joins a suffix onto it and a resolved `files[]` entry would silently change what
 * it means. With `root: .` — a pair declared at the repository root — the value is byte-identical to
 * the declaration, which is the property that makes the pair root a no-op there.
 *
 * `PAIR_ROOT` is the directory the pair SELECTOR chose for this run, repository-root-relative, so a
 * consumer that has to name the pair itself reads it instead of spelling a directory: `.` for a pair
 * declared at the top of the tree, `pairs/<name>` for one inside `pairs/`.
 *
 * The single-quote escaping is `scripts/pair.mjs`'s (`'` becomes `'\''`), so the block is `eval`-able
 * and nothing in a value can end the quoting early.
 *
 *   eval "$(node scripts/pack-path.mjs --shell)"
 *   node scripts/some-consumer.mjs "${PAIR_ROOT}/${PAIR_PATH_EXPECTED_FAILURES}"
 *
 * It deliberately does not `export`: these are values a script uses to NAME something it reads, not
 * variables handed to a container, so they are not part of any command's environment contract
 * (`config/env-allowlist.yaml`).
 *
 * ## Exit codes, and why a refusal is 2 here
 *
 *   0   every role resolved; the assignments are on stdout
 *   2   MISUSE, an undecidable pair selection, or a descriptor this door CANNOT USE — nothing was
 *       resolved and stdout is EMPTY
 *
 * 2 for the refusal is the F1 precedent (`scripts/seed-stack.mjs` and `scripts/vendors.mjs`): an
 * unusable declaration is exit 2 with nothing started, stated here in the file that takes it. The
 * reason it matters is the stream: a HALF-resolved block is worse than no block, because the shell
 * would `eval` seventeen assignments and leave the eighteenth for a consumer to spell by hand — which is
 * precisely the literal this door exists to remove. So the block is built in memory and printed only
 * when all eighteen answered.
 *
 * ## Which tree it measures
 *
 * `PACK_ROOT`, when set, and this repository otherwise — the same injection `scripts/pair.mjs` gives
 * through `REPO_MANIFEST`, and for the same two reasons (tests, unusual layouts). The descriptor and
 * the index are read from that tree, through `scripts/pack.mjs`'s own resolver: this file holds no
 * table of paths and no copy of the descriptor.
 *
 * `PACK_ROOT` is therefore the TREE, and a pair declared at that tree's root is its own pair root —
 * the one-pair layout, unchanged from before this door knew about pairs. Which pair INSIDE the tree
 * the run is about is `TESTENV_PACK`'s decision, and it WINS when both are set: `PACK_ROOT` says
 * where to look, `TESTENV_PACK` says which pair, and a selector that was overridden silently would be
 * a resolved path nobody chose.
 *
 * ## CLI
 *
 *   node scripts/pack-path.mjs --shell    the assignments
 *   node scripts/pack-path.mjs --help     this page
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { DESCRIPTOR_RELATIVE, PAIR_ENV, ROLES, resolvePairPath, resolvePairRoot } from "./pack.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The tree a caller may measure instead of this repository (`REPO_MANIFEST`'s precedent). */
const ROOT_FROM_ENV = "PACK_ROOT";

/** The assignment naming the SELECTED pair directory, printed before the roles it scopes. */
const ROOT_VARIABLE = "PAIR_ROOT";

/** `env-allowlist` → `PAIR_PATH_ENV_ALLOWLIST`: one shape, so a consumer can spell the variable. */
function variableName(role) {
  return `PAIR_PATH_${role.replace(/-/g, "_").toUpperCase()}`;
}

/**
 * One shell-safe assignment. The escaping is `scripts/pair.mjs`'s, byte for byte: a single quote
 * inside a value becomes `'\''`, which closes the quote, emits an escaped one and reopens it.
 */
function assignment(name, value) {
  return `${name}='${value.replace(/'/g, `'\\''`)}'`;
}

/** The page: what this command takes, what it prints, and what its exit codes mean. */
function usage(stream) {
  stream.write(
    [
      "usage: node scripts/pack-path.mjs --shell",
      "",
      "  --shell   print PAIR_ROOT='<selected pair directory>' and",
      "            PAIR_PATH_<UPPER_SNAKE_ROLE>='<joined repository-root-relative path>' for every one",
      `            of the ${ROLES.length} roles of ${DESCRIPTOR_RELATIVE}, one per line, in the vocabulary's own order.`,
      "            Each PAIR_PATH_ value is the descriptor's `root:` JOINED with the declaration (a",
      "            directory keeps its trailing slash), single-quote escaped so the block is `eval`-able,",
      "            and relative to the repository root — so a client prepends its own root to it:",
      "",
      "              eval \"$(node scripts/pack-path.mjs --shell)\"",
      "              cat \"${ROOT}/${PAIR_PATH_ENV_FRONTEND}\"",
      "",
      "  --help    this page",
      "",
      `  WHICH PAIR: $${PAIR_ENV} selects the pair directory (repository-root-relative, or absolute) and`,
      `  is REFUSED when ${DESCRIPTOR_RELATIVE} declares a \`root:\` that is not that same directory, naming both.`,
      "  With it unset, the pair root is the FIRST of these FOUR answers, in this order:",
      "",
      "    1. this repository's OWN pairs/, holding exactly ONE candidate other than `_template`;",
      "    2. else the SIBLING pairs/ directory BESIDE this repository (`<root>/../pairs`), holding exactly",
      "       ONE candidate — the topology where the pair is a git repository of its own, cloned beside the",
      "       core, and the selection it answers is spelled `../pairs/<name>`, relative to the core root;",
      "    3. else the repository root itself — a pair declared at the top of the tree.",
      "",
      "  THE ORDER IS THE PRECEDENCE, not a convenience: this repository's OWN pairs/ answers before the",
      "  sibling beside it, because an in-repo declaration beats an ambient directory. A pairs/ that cannot",
      "  decide — NO candidate, or MORE THAN ONE — is never a fallback and never a guess: the NEXT rule is",
      "  tried, and when no rule answers while some pairs/ exists this door REFUSES, naming every candidate",
      "  it found in BOTH locations, which location held which, and the TESTENV_PACK remedy.",
      "",
      "  A WORKTREE HAS NO SIBLING pairs/: its root is the WORKTREE directory, so the directory beside it is",
      "  the worktree FAMILY directory and never the core's own parent. Answer 2 is therefore unreachable from",
      "  a worktree, and a gate run there STATES its pair with TESTENV_PACK — which is why every such run",
      "  names it. That is a fact about worktrees, not a defect.",
      "",
      `  ${ROOT_FROM_ENV}, when set, is the TREE measured instead of this repository; a pair declared at that`,
      `  tree's root is its own pair root, and $${PAIR_ENV} WINS when both are set because it names the pair`,
      "  inside that tree.",
      "",
      "  exit 0  every role resolved and the assignments are on stdout",
      "  exit 2  misuse (no flag, or one this door does not take), an undecidable pair selection, or a",
      "          descriptor this door cannot use: an unreadable descriptor, or a role that resolves to no",
      `          declaration. NOTHING was resolved, so STDOUT IS EMPTY — a half-resolved block would leave a`,
      "          consumer spelling the missing path by hand.",
      "",
    ].join("\n"),
  );
}

/**
 * The CLI: one flag, one block of assignments, and an exit code that keeps a refusal out of the shell.
 *
 * @param {string[]} argv the full `process.argv`, as every other module in `scripts/` reads it
 * @returns {number} the exit code
 */
function main(argv) {
  const args = argv.slice(2);
  const root = process.env[ROOT_FROM_ENV] ? path.resolve(process.env[ROOT_FROM_ENV]) : ROOT;

  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    usage(process.stdout);
    return 0;
  }
  if (args.length !== 1 || args[0] !== "--shell") {
    const offered = args.length === 0 ? "no argument" : `'${args[0]}'`;
    process.stderr.write(`pack-path: ${offered} is not an argument this command takes: it measures every role of ${DESCRIPTOR_RELATIVE} and takes exactly one flag\n`);
    usage(process.stderr);
    return 2;
  }

  const lines = [];
  try {
    for (const role of ROLES) lines.push(assignment(variableName(role), resolvePairPath(role, { root })));
    // The pair root goes FIRST: it is the frame every line below it is relative to.
    lines.unshift(assignment(ROOT_VARIABLE, resolvePairRoot({ root })));
  } catch (error) {
    // Nothing is printed: `stdout` is written only once every role answered, below.
    process.stderr.write(`pack-path: ${error.message}\n`);
    return 2;
  }
  process.stdout.write(`${lines.join("\n")}\n`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit(main(process.argv));
}
