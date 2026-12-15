/**
 * @file scripts/cli-surface-differential.test.mjs
 * @description S12 + S8: the surface the other five verbs must NEVER move, and the proof that misuse
 * starts nothing.
 *
 * ## What this file pins, and why it exists
 *
 * This feature changes ONE verb's exit code (`scenario`): a lane that RAN and failed answers 1 with
 * `lane: RED — the runner exited N`, where it used to answer 2 and say `misuse`. A change like that
 * has a second failure mode nobody notices: while fixing the one verb, another verb's exit code or
 * help bytes move. Nothing else in the repository is placed to notice, because every one of those
 * verbs is a thin dispatch to a make target and no unit test owns the surface as a WHOLE. So the
 * surface is what gets pinned here, for exactly the five verbs this feature must not touch:
 *
 *   `up`, `down`, `certify`, `citation`, `doctor`
 *
 *   - `--help` is exit 0, 0 bytes on stderr, and the verb's own page byte for byte;
 *   - an unknown flag is exit **2** with 0 bytes on stdout and the EXACT enumeration sentence;
 *   - a failed recipe is exit **1** with the EXACT sentence that names the verb and says the input
 *     was valid — the sentence that used to be typed over as `misuse` on `scenario`;
 *   - and every one of those cases proves NOTHING WAS STARTED: `io.run` is a spy, so "no child
 *     process was created" is an observation, not a claim (S3).
 *
 * ## The design constraint: a committed test may not read `initial` from git
 *
 * S12's words are «BYTE-IDENTICAL to `initial`», and the honest answer is that a COMMITTED test
 * cannot check that: this repository forbids history-dependent tests, so nothing here reads git, a
 * commit, or a captured fixture of a commit. What that leaves is the two halves that TOGETHER are
 * the invariant, and they are the two this file asserts:
 *
 *   1. the EXACT SENTENCES, the EXIT CODES and the byte counts of the misuse output — a surface that
 *      keeps its sentences and its codes has not moved, whatever else changed inside;
 *   2. the help path prints `commandHelp(BY_NAME.get(verb))` and nothing else, so a page can only
 *      move by moving the table that prints it.
 *
 * The STRICT BYTE-FOR-BYTE comparison against the pristine `initial` captures is the LIVE
 * differential — proof (g) of `odd/tasks/fix-red-is-not-misuse.md`, task T5, run against this worktree
 * and a copy of `initial` side by side. It is referenced HERE BY NAME and deliberately not imitated:
 * a hardcoded sha256 of a whole help page, or a 9 KB fixture of the `certify` page pasted into this
 * file, would be a second copy of the surface that goes stale on the next honest edit — and it would
 * report a red for a sentence nobody was asked to keep. The page BODIES are `initial`'s business in
 * T5; the SENTENCES and the CODES are this file's, forever.
 *
 * ## How to run it — this repository ships no runner
 *
 *   node --test scripts/cli-surface-differential.test.mjs
 *
 * ## Hermetic, and honest about what it does NOT cover
 *
 * Every case drives `main(argv, io)` from `./cli.mjs` with all four seams injected — `run` (a spy
 * that records each call and returns a status), `out` and `err` (buffers, never process stdio), and
 * `env` (an empty object, never the ambient environment). So: no docker, no `./bin/testenv`, no
 * `make`, no child process of any kind, no network, no git, no scratch directory, no `/tmp`, and no
 * write anywhere. The only files this file reads are the modules it imports.
 *
 * NOT COVERED HERE, said so nobody reads this file as more: the byte identity of the pages against a
 * copy of `initial` (T5's live differential), `scenario`'s own record-driven mapping (its subject is
 * `scripts/cli-exitcodes.test.mjs`), and whether a real recipe failure reaches these sentences (the
 * live proof set).
 *
 * Rule 11 shapes every case: each one asserts the output it REQUIRES **and** the byte it must not
 * carry — a help page with 0 bytes on stderr, a misuse sentence with 0 bytes on stdout and a call
 * count of 0. One half of an exclusion is a wish.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

// THE SURFACE ITSELF: the same command table this file's assertions are about, and the two printers
// `main()` answers with. Reading them keeps this file from being a second copy of the pages.
import { BY_NAME, commandHelp, helpText, main } from "./cli.mjs";

/** The five verbs this feature must never move. `scenario` is NOT here: it is the one that moves. */
const PROTECTED = ["up", "down", "certify", "citation", "doctor"];

/**
 * The CLI driven through `main()` with all four seams injected, and a spy where the child would be.
 *
 * `calls` is the whole point of the spy: an assertion that "misuse starts nothing" is only true if
 * the child was never invoked, and a test that reads the sentence alone cannot tell the difference
 * between "refused before a child existed" and "started it and then printed a refusal".
 */
function harness(status = 2) {
  const out = [];
  const err = [];
  const calls = [];
  return {
    calls,
    io: {
      out: { write: (chunk) => out.push(chunk) },
      err: { write: (chunk) => err.push(chunk) },
      // An EMPTY environment, never `process.env`: a case must not be able to answer differently on
      // the machine of whoever runs it.
      env: {},
      run: (call) => {
        calls.push(call);
        return { status };
      },
    },
    stdout: () => out.join(""),
    stderr: () => err.join(""),
  };
}

/** Bytes, because a sentence's LENGTH is part of what was measured — not its character count. */
const bytes = (text) => Buffer.byteLength(text, "utf8");

// ---------------------------------------------------------------------------------------
// The measured sentences. Each one was read out of `scripts/cli.mjs` and measured, and its byte
// count is asserted below, so a rewrite that "reads the same" is still red.
// ---------------------------------------------------------------------------------------

/** `main(['<verb>', '--bogus'])` — the enumeration is ONE table, so the sentence is ONE sentence. */
const NOT_A_FLAG_BOGUS =
  "testenv: 'bogus' is not a flag.\n  the flags are: --run-id, --scenario, --feature, --working-tree, --replace, --certificate, --sha256, --local-only, --json\n";

/** `main(['certify', '--nonsense'])` — the same sentence with the name the human typed. */
const NOT_A_FLAG_NONSENSE =
  "testenv: 'nonsense' is not a flag.\n  the flags are: --run-id, --scenario, --feature, --working-tree, --replace, --certificate, --sha256, --local-only, --json\n";

/** `main(['--bogus'])` — an unknown VERB, which names the surface instead of the flags. */
const NOT_A_COMMAND =
  "testenv: '--bogus' is not a command.\n  the verbs are: up, scenario, certify, citation, down, doctor — run 'testenv help'\n";

/**
 * The bare index's EXIT CODES block, as printed — the page's 4-space indent included. T3 froze this
 * page on purpose, so this is the pin that stops it thawing: a verb that grows a code of its own
 * states it on ITS OWN page (`commandHelp`'s `exitCodes`), never on the index everybody reads first.
 */
const BARE_EXIT_CODES = [
  "    0  the command's child exited 0",
  "    1  something it ran failed (the child's own exit code is printed on stderr first)",
  "    2  misuse: unknown command or flag, missing or invalid value — nothing is started",
];

/**
 * The sentence a verb that declares NO `refusalIsMisuse` prints when its recipe exited nonzero.
 *
 * This is the sentence `scenario` used to LOSE — make's 2 was read as a refusal and typed over as
 * `misuse` — and the five verbs here must keep it, byte for byte, because their input was valid and
 * their recipe really ran. Written per verb rather than composed from the table on purpose: a
 * sentence built from the table would move with the table and pin nothing.
 */
const FAILED_RECIPE = {
  up: "\ntestenv: up failed — make up exited 2. That is exit 1, not 2: your input was valid and the recipe ran.\n",
  down: "\ntestenv: down failed — make down exited 2. That is exit 1, not 2: your input was valid and the recipe ran.\n",
  certify:
    "\ntestenv: certify failed — make certify exited 2. That is exit 1, not 2: your input was valid and the recipe ran.\n",
  citation:
    "\ntestenv: citation failed — make citation exited 2. That is exit 1, not 2: your input was valid and the recipe ran.\n",
  doctor:
    "\ntestenv: doctor failed — make doctor exited 2. That is exit 1, not 2: your input was valid and the recipe ran.\n",
};

/**
 * A WELL-FORMED invocation of each protected verb — the argv a human would type, never the bare verb
 * for the two verbs that declare a required flag.
 *
 * `certify` and `citation` refuse a bare invocation BEFORE a child process exists (`needs --feature`
 * / `needs --certificate`), which is misuse and not a failed recipe; the case after this one pins
 * that, so this table cannot be read as pretending a bare `certify` runs anything.
 */
const VALID_ARGV = {
  up: [],
  down: [],
  certify: ["--feature", "t4-surface-differential"],
  citation: ["--certificate", "artifacts/t4/certificate.json"],
  doctor: [],
};

// ---------------------------------------------------------------------------------------
// S12 — `--help` on the five protected verbs: exit 0, the verb's own page, 0 bytes on stderr
// ---------------------------------------------------------------------------------------

test("S12: every protected verb's --help is exit 0, its EXACT page on stdout, 0 bytes on stderr, and starts nothing", async () => {
  for (const verb of PROTECTED) {
    const h = harness();

    const code = await main([verb, "--help"], h.io);
    const page = commandHelp(BY_NAME.get(verb));

    assert.equal(code, 0, `\`${verb} --help\` is exit 0, not ${code}: ${h.stderr()}`);
    assert.equal(
      h.stdout(),
      page,
      `\`${verb} --help\` no longer prints the page the command table owns — the surface moved`,
    );
    // The page is compared to the table's own page above; this is what stops BOTH sides moving: a
    // help page is never empty, and a help request never explains itself on the error stream.
    assert.notEqual(bytes(page), 0, `\`${verb}\` has no help page at all — an empty page would satisfy an equality against an empty string`);
    assert.equal(bytes(h.stderr()), 0, `\`${verb} --help\` explains itself on stderr, where nothing was refused:\n${h.stderr()}`);
    assert.equal(h.calls.length, 0, `\`${verb} --help\` reached a child process — asking for help starts nothing`);
  }
});

test("S12: the bare index — no argument and '--help' — is exit 0, the WHOLE helpText(), 0 bytes on stderr, and starts nothing", async () => {
  for (const argv of [[], ["--help"]]) {
    const h = harness();

    const code = await main(argv, h.io);
    const page = helpText();

    assert.equal(code, 0, `\`testenv ${argv.join(" ")}\` is exit 0, not ${code}: ${h.stderr()}`);
    assert.equal(h.stdout(), page, `\`testenv ${argv.join(" ")}\` no longer prints helpText() byte for byte`);
    assert.notEqual(bytes(page), 0, "helpText() is empty — a page of nothing pins nothing");
    assert.equal(bytes(h.stderr()), 0, `\`testenv ${argv.join(" ")}\` wrote to stderr:\n${h.stderr()}`);
    assert.equal(h.calls.length, 0, `\`testenv ${argv.join(" ")}\` reached a child process — the index starts nothing`);
  }
});

// ---------------------------------------------------------------------------------------
// S12 — the bare index's EXIT CODES block, frozen (T3 froze the page; this is the pin)
// ---------------------------------------------------------------------------------------

test("S12: the bare index's EXIT CODES block still carries the three frozen lines, VERBATIM", () => {
  const lines = helpText().split("\n");
  const start = lines.indexOf("  EXIT CODES");
  assert.notEqual(
    start,
    -1,
    "the bare index no longer has an `  EXIT CODES` block — the contract every other page refers to is unreachable",
  );
  const block = lines.slice(start + 1).filter((line) => line !== "");

  assert.deepEqual(
    block,
    BARE_EXIT_CODES,
    "the bare index's EXIT CODES block moved. These three sentences are the contract a reader holds every verb to: 0 green, 1 something it ran failed, 2 misuse with NOTHING started. A verb with codes of its own states them on its own page, never here",
  );
});

// ---------------------------------------------------------------------------------------
// S8 — misuse is exit 2, 0 bytes on stdout, the EXACT sentence, and NOTHING is started
// ---------------------------------------------------------------------------------------

test("S8: an unknown flag on each protected verb is misuse — exit 2, 0 bytes on stdout, the exact 155-byte sentence, no child", async () => {
  for (const verb of PROTECTED) {
    const h = harness();

    const code = await main([verb, "--bogus"], h.io);

    assert.equal(code, 2, `\`${verb} --bogus\` is misuse and must be exit 2, not ${code}: ${h.stderr()}`);
    assert.equal(
      h.stderr(),
      NOT_A_FLAG_BOGUS,
      `\`${verb} --bogus\` no longer prints the measured unknown-flag sentence — the enumeration and the flag table are one fact`,
    );
    assert.equal(bytes(h.stderr()), 155, `\`${verb} --bogus\`'s refusal sentence is no longer the measured 155 bytes`);
    assert.equal(bytes(h.stdout()), 0, `\`${verb} --bogus\` wrote to stdout — misuse measures nothing, so it prints nothing there`);
    assert.equal(h.calls.length, 0, `\`${verb} --bogus\` reached a child process — misuse starts nothing (S3)`);
  }
});

test("S8: `scenario --bogus` is the SAME misuse — exit 2, 0 bytes on stdout, the exact 155-byte sentence, no child", async () => {
  // S8's own words: «`./bin/testenv scenario --bogus` → exit 2, 0 bytes stdout». THIS half of the
  // verb's surface does not move in this feature: only the RUN-and-failed path does, which is why
  // `scenario` appears here and in the unknown-flag case only.
  const h = harness();

  const code = await main(["scenario", "--bogus"], h.io);

  assert.equal(code, 2, `\`scenario --bogus\` is misuse and must be exit 2, not ${code}: ${h.stderr()}`);
  assert.equal(h.stderr(), NOT_A_FLAG_BOGUS, "`scenario --bogus` no longer prints the measured unknown-flag sentence");
  assert.equal(bytes(h.stderr()), 155, "`scenario --bogus`'s refusal sentence is no longer the measured 155 bytes");
  assert.equal(bytes(h.stdout()), 0, "`scenario --bogus` wrote to stdout — misuse prints nothing there");
  assert.equal(h.calls.length, 0, "`scenario --bogus` reached a child process — misuse starts nothing, and this verb's fix must not have started one");
});

test("S8: `certify --nonsense` is exit 2, 0 bytes on stdout, the exact 158-byte sentence, no child", async () => {
  const h = harness();

  const code = await main(["certify", "--nonsense"], h.io);

  assert.equal(code, 2, `\`certify --nonsense\` is misuse and must be exit 2, not ${code}: ${h.stderr()}`);
  assert.equal(h.stderr(), NOT_A_FLAG_NONSENSE, "`certify --nonsense` no longer prints the measured unknown-flag sentence");
  assert.equal(bytes(h.stderr()), 158, "`certify --nonsense`'s refusal sentence is no longer the measured 158 bytes");
  assert.equal(bytes(h.stdout()), 0, "`certify --nonsense` wrote to stdout — misuse prints nothing there");
  // 158, not 155: the sentence is the same SHAPE and one character longer because the name typed is.
  // Asserting the difference keeps a case from passing on the wrong sentence by coincidence.
  assert.equal(
    bytes(NOT_A_FLAG_NONSENSE) - bytes(NOT_A_FLAG_BOGUS),
    3,
    "`nonsense` is three bytes longer than `bogus`; if that stops being true the two measurements above were taken from different sentences",
  );
  assert.equal(h.calls.length, 0, "`certify --nonsense` reached a child process — misuse starts nothing (S3)");
});

test("S8: an unknown VERB is exit 2, 0 bytes on stdout, the exact 123-byte sentence, no child", async () => {
  const h = harness();

  const code = await main(["--bogus"], h.io);

  assert.equal(code, 2, `\`testenv --bogus\` is misuse and must be exit 2, not ${code}: ${h.stderr()}`);
  assert.equal(h.stderr(), NOT_A_COMMAND, "the unknown-command sentence moved — it names the verbs, so it is the one place the whole surface is listed");
  assert.equal(bytes(h.stderr()), 123, "the unknown-command sentence is no longer the measured 123 bytes");
  assert.equal(bytes(h.stdout()), 0, "`testenv --bogus` wrote to stdout — misuse prints nothing there");
  assert.equal(h.calls.length, 0, "`testenv --bogus` reached a child process — an unknown verb starts nothing (S3)");
});

// ---------------------------------------------------------------------------------------
// S8 — a FAILED RECIPE on the five protected verbs: exit 1, the honest sentence, never "misuse"
// ---------------------------------------------------------------------------------------

test("S8: a failed recipe on each protected verb is exit 1 with ITS OWN sentence, and never says 'misuse'", async () => {
  // T3 rewrote the branch that answers a nonzero make status for `scenario` ONLY. Every other verb
  // reports make's 2 as what it is — a recipe that ran and failed — and this is the pin that the new
  // branch did not spread: «That is exit 1, not 2: your input was valid and the recipe ran.»
  for (const verb of PROTECTED) {
    const h = harness(2);

    const code = await main([verb, ...VALID_ARGV[verb]], h.io);

    assert.equal(code, 1, `a failed \`${verb}\` recipe is exit 1, not ${code}: ${h.stderr()}`);
    assert.equal(
      h.stderr(),
      FAILED_RECIPE[verb],
      `\`${verb}\`'s post-run sentence moved — a recipe that ran and failed is a RESULT, and this verb must never describe it as a mistyped invocation`,
    );
    assert.doesNotMatch(h.stderr(), /misuse/, `\`${verb}\` blamed the invocation for a recipe that ran:\n${h.stderr()}`);
    assert.equal(bytes(h.stdout()), 0, `\`${verb}\` wrote to stdout — the CLI answers on stderr here and starts one child`);
    assert.equal(h.calls.length, 1, `\`${verb}\` started ${h.calls.length} children; a verb dispatches exactly one recipe`);
    assert.ok(
      h.calls[0].args.includes(verb),
      `\`${verb}\` dispatched to something other than its own make target: ${JSON.stringify(h.calls[0].args)}`,
    );
  }
});

test("S8: `certify` and `citation` refuse a BARE invocation before a child exists — which is why the case above passes their required flag", async () => {
  // The case it must exclude AND the case it must not (Rule 11): a bare `certify` is not a failed
  // recipe, it is misuse refused before anything starts — and that refusal is part of the surface
  // this feature leaves alone, so it is pinned rather than assumed.
  const cases = {
    certify:
      "testenv: certify needs --feature <name> — a certificate is identified by the feature it certifies, and evidence/<feature>/ is where the pair keeps it\n  nothing was started\n",
    citation:
      "testenv: citation needs --certificate <path> — a citation is about ONE record, and its path is how you name it\n  nothing was started\n",
  };

  for (const [verb, sentence] of Object.entries(cases)) {
    const h = harness(2);

    const code = await main([verb], h.io);

    assert.equal(code, 2, `a bare \`${verb}\` is misuse and must be exit 2, not ${code}: ${h.stderr()}`);
    assert.equal(h.stderr(), sentence, `the "needs its subject" refusal of \`${verb}\` moved`);
    assert.equal(bytes(h.stdout()), 0, `a bare \`${verb}\` wrote to stdout — nothing was measured`);
    assert.equal(h.calls.length, 0, `a bare \`${verb}\` reached a child process — a missing required flag starts nothing`);
  }
});
