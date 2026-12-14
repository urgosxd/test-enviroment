# odd/tasks/certify-working-tree.md — certify uncommitted bytes, and cite the record

Two agents each build a feature in their own component repo. Neither has committed. They want to
validate that the two working trees work TOGETHER before committing. So the certificate must be able
to describe uncommitted bytes — and must stop being citable the moment those bytes stop existing.

Branch: `feat/certify-working-tree`. Base: `initial` (110d110). Core has 23 tracked paths and stays legible:
this feature adds two verbs and what they need, and nothing else.

## Specs

S1. THE SUBJECT IS A TREE IDENTITY, NOT A COMMIT. For each component (backend, frontend) resolve and
record: `head` (SHA), `branch` (or `detached`), `dirty` (bool), `diffHash`, `untracked` (count).
`diffHash` is a stable 16-HEX PREFIX of the sha256 of the tracked diff against HEAD — the existing
`trackedDiffHash()` primitive of `scripts/repositories.mjs`, unchanged and reused, and `citation`
compares exactly that value. It is a prefix rather than 64 hex characters because the images are
already labelled with it at build time (`testenv.stamp.diff`), so the record and the stamp say the same
string; nobody should read the record expecting a full-length sha256.
Two components = two identities. A committed tree and an uncommitted one are then both describable,
and two DIFFERENT uncommitted states are distinguishable — which is exactly what the two-agent case
needs.

S2. THE IMAGE IS STAMPED WITH THAT IDENTITY. Every image the run builds carries the
`(head, diffHash)` it was built from. `certify` READS the stamp and REFUSES (exit 1, naming
component and both hashes) if a stamp does not match the identity it is about to certify — "cannot
prove this image came from these bytes". This is the anti-pattern the old repo paid for: a
certificate describing an image older than the commit it named.

S3. TWO MODES, AND THE RECORD SAYS WHICH IT IS.
  a. `certify --feature <name>` on CLEAN trees -> a record naming the two SHAs, `publishable: true`.
  b. `certify --feature <name> --working-tree` (and REQUIRED when either tree is dirty) -> a record
     naming the two tree identities, `publishable: false`, marked `LOCAL-ONLY`, with the reason stated in the
     record: "it describes bytes nobody else can reproduce, because they are not committed".
  c. Naming a dirty tree as if it were a commit is the failure mode this feature exists to prevent:
     refuse it rather than label it wrong. Exit 1 — a VERDICT, not misuse: the invocation was
     well-formed and the SUBJECT is what cannot be certified as committed, so nothing was mis-typed
     and "say it again differently" is the wrong answer. Misuse is a MALFORMED invocation (an
     unusable `--feature`, an unknown flag) and exits 2 with nothing started. The verdict names the
     component whose tree is dirty and the `--working-tree` flag that would describe it honestly.
  d. UNCOMMITTED IS `dirty` OR `untracked > 0`. A component with no tracked change and one or more
     untracked paths is uncommitted too: an untracked file is bytes the build reads that no commit
     carries, so mode (b) is required for it exactly as for a dirty tree, and the verdict names the
     untracked count beside the tracked one. S1's separate `untracked` field is what makes this
     legible instead of silent — it is the number the decision reads and the number the record shows.

S4. THE RECORD lives in the PAIR repository at `evidence/<feature>/certificate.json` and
`certificate.txt` — the pair owns its records. It carries: the two identities, the core's own
`tool.commit`, the scenario's result with its artifact path and the artifact's sha256, the verdict,
and a `notCovered` list. The pair directory is DERIVED (`resolvePairRoot()`), never spelled: a
second copy of a pair path in the core is a defect. `--feature` is validated as a name
(`[A-Za-z0-9][A-Za-z0-9._-]*`) so it cannot escape `evidence/`.

S5. `citation --certificate <path>` decides whether the record may be cited TODAY, and refuses,
naming the reason, when:
  a. the verdict is not CERTIFIED;
  b. the given `--sha256` does not match the file's bytes;
  c. the record's `tool.commit` is not an ancestor of the core's HEAD (machinery moved);
  d. for a `LOCAL-ONLY` record, the components' CURRENT tree identities no longer match the ones
     recorded (the bytes moved, so the record describes something that no longer exists).
A `LOCAL-ONLY` record is citable ONLY when the human passes `--local-only` in the same act; that
flag is theirs to give, never the tool's to add.

S6. `notCovered`, WRITTEN HONESTLY AND SHORT. This certificate proves that THESE bytes of two
components brought the stack up and passed the one scenario. It does NOT prove the components' own
suites, their contracts, a browser flow, or anything about a real vendor.

S7. SURFACE. `certify` and `citation` become two more verbs in `scripts/cli.mjs` (command list,
flags, help page) plus their scripts; the Makefile recipes they call; stamping in whatever builds the
images; and the pair's `evidence/` directory. Nothing else.

S8. HELP. `./bin/testenv --help` shows five verbs and reads like a sentence;
`./bin/testenv certify --help` and `citation --help` each say what they guarantee and what they do
NOT.

S9. CONSTRAINTS. `./bin/testenv` is the only entry point; never type `make`; never
`--no-verify`; no push (no remotes); do not install hooks; the product checkouts are READ-ONLY
except for the deliberate, reverted edits of proof (a) — never commit in them, never check anything
out, and leave both HEADs exactly as found (backend `d5173379` detached, frontend `eb5a430c`).
The pair repo gets its own commits for the record. `certify` runs against the local clones only:
no network.

S10. THE PAIR IS REACHED BY ITS SELECTOR, NOT BY A PATH. This branch's checkout lives in a linked
worktree under `.herdr/worktrees/`, which is not beside the pair, so the documented
`<root>/pairs/` and sibling `../pairs/` rules cannot answer here. The pair is selected with an
absolute `TESTENV_PACK=<absolute pair dir>`; `PAIR_ROOT` comes back repository-root-relative and every
consumer joins it onto the core root. This is an invocation detail, not a code change, and every verb
invocation in this feature's proofs carries it. Measured: with the selector, `pack-path --shell`,
`repositories.mjs --json`, `repositories.mjs provenance`, `lane check` and `run-profile --make` all exit 0
from this checkout.

S11. ONE OWNER OF "WHAT GIT SAYS". The identity of S1 is the primitive `scripts/repositories.mjs` already
computes (`git rev-parse`, `git status --porcelain`, `git diff HEAD --binary --no-color --no-ext-diff`,
sha256). `certify` reuses it; it does not re-implement it, and it does not route the mode decision of S3
through the manifest's `require_clean` refusal, because a dirty tree is exactly what mode (b) describes
instead of refusing.

S12. THE SURFACE SENTENCE MOVES WITH THE SURFACE. `AGENTS.md` and `scripts/cli.mjs`'s header both say three
verbs and no certificate. Once the fifth verb exists, those sentences are amended in the same work
unit that makes them false, so a reader cannot hold the doc and the program apart.

## Tasks

- [x] T1 — identity + `certify` verb: S1, S2, S3, S4, S7, S8, S11. Route: gentle-ai-worker.
  Files: `scripts/certify.mjs`, `scripts/repositories.mjs` (one exported identity primitive, reused),
  `scripts/certify.test.mjs`, `scripts/cli.mjs` (the `certify` command + its page), `Makefile`
  (the `certify` recipe). Commit: pending close-out.
- [x] T2 — `citation` verb: S5, S7, S8. Route: gentle-ai-worker.
  Files: `scripts/citation.mjs`, `scripts/citation.test.mjs`, `scripts/cli.mjs`, `Makefile`,
  `scripts/certify.test.mjs` (the stale flag-list pin only, a widening the Lead authorized because the
  surface grew). Commit: pending close-out.
- [x] T3 — the surface sentences: S8, S12. Route: gentle-ai-worker.
  Files: `AGENTS.md`, `README.md`, `scripts/cli.mjs` header, `Makefile` header. Commit: pending close-out.
- [x] T4 — THE LIVE PROOF (the gate), both modes, in the order of S13. Route: gentle-ai-worker (it must
  make and revert the deliberate product edits). No commit of its own: the evidence is the verdict and
  the head it verified, `3124a3751c8f7e9c8528bf3422315a4a8339fca0` (see L12).
  Commit: pending close-out.
- [ ] T5 — close-out: Commit cells, the verifier verdict, the final `## Log` entry.
  Route: gentle-ai-worker + ship. Commit: pending close-out.

S13 (the proof order, verbatim from the assignment):
  a. DIRTY: make a harmless uncommitted edit in each component, run
     `certify --feature two-agents --working-tree`, show the two identities with `dirty: true` and
     non-empty `diffHash`, the images stamped with those diff hashes, the scenario green, and the
     record written `LOCAL-ONLY`.
  b. `citation` on that record: without `--local-only` it REFUSES naming local-only; with
     `--local-only` it is CITABLE; then change ONE byte in one component and show it REFUSES again
     because the identity drifted.
  c. REVERT the edits, commit nothing in the components, and confirm both trees are clean again
     (`git status --short` empty in both product checkouts, HEADs unchanged: backend `d5173379`
     detached, frontend `eb5a430c`).
  d. CLEAN: `certify --feature two-agents-clean` on the clean trees -> `publishable: true`; `citation` ->
     CITABLE without any extra flag; then move the core's HEAD and show `citation` REFUSES because
     machinery moved.
  e. `./bin/testenv --help` shows five verbs and reads like a sentence; `certify --help` and
     `citation --help` each say what they guarantee and what they do NOT.

S14. THE DISPLACEMENT IS AN ACT. A `certify` that would displace an existing
`evidence/<feature>/certificate.json` whose bytes differ from the ones it would write refuses unless
`--replace` is given, and the refusal prints BOTH sha256 values — the file's and the one this run would
write — so the displacement is a record instead of a side effect. A record whose bytes are exactly what
this run would write is a no-op and needs no flag; a same-subject re-run does need `--replace`, and
that is the intended cost of not losing a record silently.

## Log

L1 — the user's request, verbatim, as commissioned:

  "two agents each build a feature in their own component repo, neither has committed, and they want
  to validate that the two working trees work TOGETHER before committing. So the certificate must be
  able to describe uncommitted bytes."

  "1. THE SUBJECT IS A TREE IDENTITY, NOT A COMMIT. For each component (backend, frontend) resolve
  and record: `head` (SHA), `branch` (or detached), `dirty` (bool), `diffHash` (sha256 of the
  tracked diff against HEAD), `untracked` (count). Two components = two identities. A committed
  tree and an uncommitted one are then both describable, and two DIFFERENT uncommitted states are
  distinguishable — which is exactly what the two-agent case needs."

  "2. THE IMAGE IS STAMPED WITH THAT IDENTITY. Every image the run builds carries the
  `(head, diffHash)` it was built from. `certify` READS the stamp and REFUSES (exit 1, naming
  component and both hashes) if a stamp does not match the identity it is about to certify — "cannot
  prove this image came from these bytes". This is the anti-pattern the old repo paid for: a
  certificate describing an image older than the commit it named."

  "3. TWO MODES, and the record says which it is: `certify --feature <name>` on CLEAN trees -> a
  record naming the two SHAs, `publishable: true`. `certify --feature <name> --working-tree` (and
  REQUIRED when either tree is dirty) -> a record naming the two tree identities, `publishable: false`,
  marked `LOCAL-ONLY`, with the reason stated in the record: *it describes bytes nobody else can
  reproduce, because they are not committed*. Naming a dirty tree as if it were a commit is the
  failure mode this feature exists to prevent: refuse it rather than label it wrong."

  "4. THE RECORD lives in the PAIR repository at `evidence/<feature>/certificate.json` and
  `certificate.txt` — the pair owns its records (the human's decision). It carries: the two
  identities, the core's own `tool.commit`, the scenario's result with its artifact path and the
  artifact's sha256, the verdict, and a `notCovered` list."

  "5. `citation --certificate <path>` decides whether the record may be cited TODAY, and refuses,
  naming the reason, when: the verdict is not CERTIFIED; the given `--sha256` does not match the
  file's bytes; the record's `tool.commit` is not an ancestor of the core's HEAD (machinery moved);
  or — for a `LOCAL-ONLY` record — the components' CURRENT tree identities no longer match the ones
  recorded (the bytes moved, so the record describes something that no longer exists). A `LOCAL-ONLY`
  record is citable ONLY when the human passes `--local-only` in the same act; that flag is theirs to
  give, never yours to add."

  "6. `notCovered`, written honestly and short: this certificate proves that THESE bytes of two
  components brought the stack up and passed the one scenario. It does NOT prove the components' own
  suites, their contracts, a browser flow, or anything about a real vendor."

  "SURFACE: `certify` and `citation` become two more verbs in `scripts/cli.mjs` (command list,
  flags, help page) plus their scripts; the Makefile recipes they call; stamping in whatever builds the
  images; and the pair's `evidence/` directory. Nothing else. Keep the whole thing small — this repo
  is 23 tracked paths and must stay legible."

  "PROOF — the LIVE run is the gate, in BOTH modes, in this order..." (S13 above states it).
  "Paste every command with its exit code and decisive lines. Do not run `certify` against anything
  but the local clones; no network."

  "CONSTRAINTS: `./bin/testenv` is the only entry point; never type `make`; never `--no-verify`; no
  push (no remotes); do not install hooks; the product checkouts are READ-ONLY except for the
  deliberate, reverted edits of proof (a) — never commit in them, never check anything out, and leave
  both HEADs exactly as you found them. The pair repo gets its own commits for the record."

L2 — convention gate (Lead). The skill `testenv-multirepo` applies (core:/pair: paths, and it names
the `certify`/`citation` vocabulary this feature implements). Its `SKILL.md` is written for the
ARCHIVED ladder and names verbs that do not exist in this repository (`preflight`, `doctor`,
`promote`, `guard`, `contracts-update`, `verify`, `e2e`); its ladder is NOT restored here. What carries
over: identity is recorded and never inferred; a LOCAL-ONLY record is citable only on the human's
`--local-only`; the certificate is written by the tool and never copied by hand; `notCovered` carries
stable ids. `AGENTS.md` ("Three verbs, and only three") is the project convention S7 amends, and S12
amends it in code's own commit. No engineer consultation was needed: nothing here is a new
architectural layer, and the one convention that moves is named in S12.

L3 — the pair is reached by selector, not by path (measured, see S10). Every `./bin/testenv` invocation in
T4 carries `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc`. Without it, from this
checkout, `pack-path.mjs --shell` exits 2 and nothing can render.

L4 — authorization recorded: the assignment explicitly authorizes writes to the pair repository
(`evidence/` and the pair's own commits) and to the two product checkouts for the deliberate,
reverted proof edits of T4 — nothing else in them, and no commit, no checkout, no HEAD move.

L5 — T1 closed (identity + `certify` verb), one work unit, plus the slice boundary it draws.
Observed proof, in the order it was taken:
  * RED: `node --test scripts/certify.test.mjs` → `ERR_MODULE_NOT_FOUND: scripts/certify.mjs`
    (the cases were written before the module, and the failure is the module's absence).
  * GREEN: `node --test scripts/certify.test.mjs` → `# tests 22 / # pass 22 / # fail 0`, exit 0.
  * `./bin/testenv --help` exit 0 (one sentence, four verbs listed); `./bin/testenv certify --help`
    exit 0 (six guarantees, four "does NOT guarantee"); `./bin/testenv certify --feature bad/name`
    exit 2 with `--feature 'bad/name' is not a usable feature name` and NO `evidence/` created;
    `./bin/testenv up --run-id` exit 2 with the unchanged `'--run-id' needs a value`.
  * `scripts/repositories.mjs provenance` output and exit code are BYTE-IDENTICAL to the base
    (110d110) with the primitive reused through `inspect()`; measured by diffing both runs.
  * a differential check of the shared flag parser against a copy of 110d110 in a `mktemp -d`
    showed THREE parser-visible differences, every one of them the direct consequence of the surface
    growing and all three pinned in the suite: the typo refusal now NAMES `certify` in its verb list;
    `up --working-tree` now answers with the per-command sentence (`up` does not take it) instead of
    "not a flag"; and the flag list sentence grew from "the flags are: --run-id, --scenario" to also
    name `--feature`, `--working-tree` and `--replace`. Exit code and "nothing started" are unchanged
    in all three. (An earlier version of this entry said "two": the flag-list sentence was measured
    by the verifier and is the third — CORRECTED here rather than left as a nicer number.)
  * a read-only smoke of the real readers (`CERTIFY_FEATURE=smoke-plan node scripts/certify.mjs plan`)
    resolved both components from this worktree with the S10 selector, recorded the backend as
    `branch=detached` (git answers the literal `HEAD`), derived the pair directory as
    `evidence/<feature>/` and wrote nothing.
S11 is covered by deletion, not addition: `inspect()` now reads the one `treeIdentity()` primitive,
and the primitive applies NO `require_clean` refusal, because a dirty tree is what S3(b) describes.
NOT covered here, by design, and NOT claimed: the live stamp comparison against real images, the
scenario's artifact, and the record on disk (T4 — this unit may not run docker); `citation` (T2);
the surface sentences in `AGENTS.md`/`README.md`/the `Makefile` header (T3). T1's row is `[x]` from
the observed proof above; `Commit: pending close-out`, because this unit is not committed.

L6 — Lead decision (a correction of the Lead's own S3c), recorded verbatim in its reason: "misuse means
the invocation was wrong. A dirty tree with a well-formed invocation is NOT misuse — the human typed
everything correctly and the SUBJECT is what is not certifiable as committed. So a dirty tree without
--working-tree is a VERDICT about the subject (exit 1), and only a malformed invocation is exit 2
(nothing started)."
What moved, and why each piece moved with it:
  * S3c rewritten above: exit 1, with the reason stated. Every OTHER subject refusal follows it —
    the displacement of an existing certificate at `plan`, a stamp that cannot prove the image, a
    missing scenario artifact, NOT CERTIFIED — because they are the same kind of answer about the
    same kind of thing.
  * `scripts/cli.mjs` now validates `--feature` in `parse()`, beside `--run-id` and `--scenario` and
    in the same shape (one pattern, borrowed from `scripts/certify.mjs`, so there is still one
    definition), and puts it on the child's environment. A bad name is therefore exit 2 with NO
    child process, which is what "nothing was started" has to mean.
  * `refusalIsMisuse` is REMOVED from the `certify` command. GNU make reports every failed recipe as
    exit 2 and cannot tell a refusal from a failure, so the verb must not claim it can: a `certify`
    that ran and refused, or that ends NOT CERTIFIED, is reported by the CLI as exit 1 with the
    accurate sentence instead of being folded into "REFUSED — misuse". `scenario` keeps its own
    declaration, which is a different fact (its lane refuses an unknown case name before reading
    anything).
  * Proof: two cases were added for exactly the two halves — `--feature bad/name` through the CLI
    exits 2 with an injected `io.run` never called, and a `certify` whose recipe exits 2 is reported
    as 1 with a sentence that does not say REFUSED. Both were observed RED against the pre-change
    CLI (actual 0 where 2 was expected; actual 2 where 1 was expected) before the change, and the
    suite is 24/24 green after it.
REVIEW STATUS, stated so it is not mistaken for a pass: the review tool (`gentle_review`) is
UNAVAILABLE in this session through the only invocation path this Lead has, so the T1 work unit has
NOT been reviewed by it. That absence is not an approval and changes no verdict; it is recorded here
so a reader of this document cannot conclude the unit was reviewed.

L7 — the fix round that followed the FIRST independent verification (T1, same work unit, no commit).
What the verifier found first, in its own terms: a BLOCKER — `scripts/certify.mjs`'s two-modes docblock
still said the dirty-tree refusal was a "REFUSAL (exit 2, nothing started)" while the code, the
file's own exit-code table and the S3c that L6 corrected all say exit 1. A false sentence about the
exact rule this round had just fixed, in a file the round touched: the kind of disagreement a reader
cannot detect and therefore cannot correct. It was rewritten to say exit 1 AND why — the invocation was
well formed and the SUBJECT is uncertifiable, so "say it again differently" is the wrong answer — so
the paragraph cannot drift back to 2 without contradicting its own reason.
The three Spec amendments this round produced, all of them the Lead's declarations of behaviour that
was implemented and undeclared:
  * S1 — `diffHash` is a stable 16-HEX PREFIX of the sha256 of the tracked diff (the existing
    `trackedDiffHash()` primitive, which `citation` will compare), not a full-length sha256; the prefix
    is what the images already carry as `testenv.stamp.diff`, so the record and the stamp say one string.
  * S3 — row `d.`: UNCOMMITTED IS `dirty` OR `untracked > 0`. An untracked file is bytes the build
    reads that no commit carries, so mode (b) is required exactly as for a dirty tree, and S1's separate
    `untracked` field is what makes that legible instead of silent. Pinned by a case built on a real
    scratch repository whose ONLY difference from HEAD is one untracked path (observed RED without the
    clause: it certified as `committed`, exit 0).
  * S14 — the displacement is an ACT: different bytes + no `--replace` means a refusal (exit 1) that
    prints BOTH sha256 values, and identical bytes are a no-op.
SUITE COUNT: it is 25 now, not the 22 L5 recorded and not the 24 L6 recorded. Those numbers were true
when written and are stale; THIS entry supersedes them, and the count is deliberately not restated as a
target anywhere else — the suite is the record, and `node --test scripts/certify.test.mjs` prints it.
The S14 durable probe was extended (not duplicated) onto the existing displacement case: pre-written
different bytes, exit 1, the file's sha256 unchanged afterwards AND equal to the first hash the refusal
prints, and the evidence directory's file list unchanged. Each half was observed to bite by temporarily
weakening `planPhase` three ways — overwriting the bytes before the check (the case then failed on the
exit code), writing after the refusal and still throwing (failed on "the existing record is untouched"),
and adding only `certificate.txt` (failed on "the evidence directory's file list is unchanged") — with
the file restored byte-for-byte between each and the suite back at 25/25.
TWO ADVISORIES THE RE-VERIFICATION LEFT OPEN, recorded here so a later unit does not lose them:
  1. `./bin/testenv certify --help`'s first guarantee still says `diffHash` is "the tracked diff against
     HEAD" without saying it is a 16-hex prefix, so the page and S1 are not word-for-word the same fact.
     It is vague rather than false, and it is ONE line: T3's unit owns the surface sentences and should
     correct it there.
  2. S14's identical-record no-op branch is unit-tested but NOT exercised end to end, because `record`
     needs the docker image stamps to reach the displacement check. T4's live proof is the only place
     that can exercise it, and nothing in this unit claims it was.

L8 — T2 closed (`citation`), one work unit, NOT committed. Observed proof, in the order it was taken:
  * RED: `node --test scripts/citation.test.mjs` → `ERR_MODULE_NOT_FOUND: Cannot find module
    'scripts/citation.mjs' imported from 'scripts/citation.test.mjs'`, exit 1 (the cases were written
    before the module, and the failure is the module's absence).
  * GREEN: `node --test scripts/citation.test.mjs` → `# tests 22 / # pass 22 / # fail 0`, exit 0.
  * GREEN: `node --test scripts/certify.test.mjs` → `# tests 25 / # pass 25 / # fail 0`, exit 0.
  * `./bin/testenv --help` exit 0: ONE sentence naming five verbs — "testenv — bring the stack up, run ONE
    multi-repository scenario, certify what it tested, cite the record, and take it down" — and five
    `./bin/testenv <verb>` lines, in order: up, scenario, certify, citation, down.
  * `./bin/testenv citation --help` exit 0: seven guarantees (the six checks AND their order first) and
    four "does NOT guarantee" lines, with its own exit-code block (0 CITABLE / 1 REFUSED / 2 misuse)
    because "the recipe failed" would describe a verdict falsely.
  * `./bin/testenv citation` exit 2 — `testenv: citation needs --certificate <path> — a citation is about
    ONE record, and its path is how you name it` + `nothing was started`. Refused by `parse()` before a
    child process exists, exactly as `--feature` is; NOT declared `refusalIsMisuse`, because GNU make folds
    every failed recipe into 2 and the verb must not claim it can tell a refusal from a failure.
  * `./bin/testenv citation --certificate /tmp/does-not-exist.json` exit 1 — `REFUSED 1. the certificate
    /tmp/does-not-exist.json does not exist or cannot be read (ENOENT …), so there is no record to cite`,
    then `citation: REFUSED - …`. The verdict line repeats the reason, so a pasted verdict is readable
    alone.
  * Differential check against base 5a5de12 (a copy of the commit in `mktemp -d`, since removed): 13 CLI
    invocations, THREE parser-visible differences, every one the direct consequence of the surface
    growing — (1) the `--help` index (five verbs, the sentence, citation's usage line, the flag list);
    (2) `up --nonsense`'s flag list, which now names `--certificate`, `--sha256` and `--local-only`;
    (3) `upx`'s verb list, which now names `citation`. Exit code and "nothing started" are unchanged in
    all three, and the other ten invocations (the help pages of up/scenario/certify/down, `up extra`,
    `--run-id` given twice, `down --scenario x`, `certify --feature bad/name`,
    `scenario --scenario bad/name`) are byte-identical.
  * THE PIN MOVED BECAUSE THE SURFACE GREW, by the Lead's explicit widening of this unit's edit surface to
    `scripts/certify.test.mjs` for that one change. Before: `the flags are: --run-id, --scenario,
    --feature, --working-tree, --replace`. After: `…, --certificate, --sha256, --local-only`. Added
    beside it: a STRUCTURAL assertion that the sentence's enumeration equals `Object.keys(FLAGS)` in the
    table's own order (which is why `FLAGS` is now exported — the test reads the table instead of a
    second copy of it), so the sentence can never become an INCOMPLETE list without a red and it keeps
    holding for the next verb's flags. Proven to bite: the same extraction run against an incomplete list
    (seven names, `--local-only` missing) is rejected by that assertion. Nothing else in
    `certify.test.mjs` changed and its 25 cases stayed green.
  * The comparisons that carry this unit's risk (item 3: a weakened check silently turns a stale record
    into a citable one; item 6: a comparison that looks right and compares the wrong fields): every
    fixture is built with `certify`'s own `composeRecord` instead of a hand-spelled record, so the reader
    consumes EXACTLY what the writer writes and a renamed field goes red on either side; check 6 compares
    `head`, `diffHash` AND `untracked`, with the untracked-only case (identical `head` AND `diffHash`,
    `untracked` 0 → 1) pinned as the case a two-field comparison would call citable; and a publishable
    record is proven CITABLE while the current trees are dirty, which is the deliberate asymmetry between
    the modes. Every case asserts the record's bytes AND the pair directory's file list are unchanged
    afterwards — a citation never writes.
NOT covered here, by design, and NOT claimed: the live record and the images it names (T4 owns the run),
and the surface sentences in `AGENTS.md`, `README.md`, the `cli.mjs` header and the `Makefile` header
(T3). `scripts/certify.mjs` was READ and not modified: `SCHEMA`, `LOCAL_ONLY_REASON` and
`MODE_WORKING_TREE` were imported from it rather than re-spelled, and the two record FILE NAMES are
spelled once in `citation.mjs` because `certify` keeps no constant for them — the coupling is held by
the suite building its fixtures through `composeRecord`. T2's row is `[x]` from the proof above;
`Commit: pending close-out`, because this unit is not committed.

L9 — T2 round 2, after the independent read-only verification of L8. Same work unit, still
`Commit: pending close-out`, no commit. The verifier returned ONE blocker and ONE product gap; both are
closed here, and its two ready-to-commit regression tests are added.

THE BLOCKER WAS A FALSE CLAIM ABOUT THIS UNIT'S OWN OUTPUT, fixed by making the sentences true:
  * Measured (verifier and me): on EVERY refusal the number of PASS lines printed was ZERO, because
    `cite()` accumulated the block in a local array that the throw unwound. Three sentences claimed
    otherwise — `scripts/citation.mjs`'s header ("a PASS line for every check that RAN"), the comment in
    `main()` ("The PASS lines that DID run are kept above the refusal"), and `cli.mjs`'s first citation
    guarantee.
  * Fix: `cite(input, io, lines)` now pushes into a block OWNED BY `main()` and passes it down, so a
    refusal keeps the PASS lines of the checks that already ran. Verified through the real door on a real
    pair: `PASS 1. …readable JSON…`, `PASS 2. …hash to sha256:812941…`, `PASS 3. …verdict is
    CERTIFIED`, `PASS 4. …tool.commit 5a5de121… is an ancestor of this HEAD 5a5de121…`, then
    `REFUSED 5. …LOCAL-ONLY…`, then the verdict line. A record that cannot be read still prints NO PASS
    line, because none ran — that half is pinned too, so the rule cannot decay into "print a line for
    every check".
  * The three sentences now describe exactly that, and the guarantee also names the two shapes: `PASS 1..4`
    above `REFUSED 5.` versus a block that is only `REFUSED 1.` and the verdict.
  * The verifier's regression case is in the suite as "a refusal KEEPS a PASS line for every check that
    ran, above the REFUSED line" (asserts the shape `PASS 1., PASS 2., PASS 3., PASS 4., REFUSED 5.,
    verdict`, and `REFUSED 1., verdict` for an unreadable record).
  * Observed RED before the fix: the assertion failed with `- 'PASS 1.' … + actual ["REFUSED 5.", …]`.

THE PRODUCT GAP IS A LIMIT OF S1, NOT A BUG, SO THE RECORD WAS MADE HONEST AND THE SPECS WERE NOT
TOUCHED. New `notCovered` entry in `scripts/certify.mjs` (the only change to that file):
  id: "untracked-contents"
  text: "the CONTENTS of untracked paths — this identity binds their presence and their count, so editing
  a file that is already untracked moves neither the tracked diff nor the count, and a LOCAL-ONLY record
  of these bytes stays citable through it"
It is in every record and on every page (the writer's list is the one place, so `certify.test.mjs`'s
notCovered-id assertion follows it automatically and stayed green). Pinned by the case "the record states
the LIMIT of the identity — the presence and count of untracked paths, not their contents", which reads
the id from `NOT_COVERED`, asserts exactly one entry with it, asserts the prose names contents, presence,
count and the already-untracked case, and reads it back out of the JSON AND the page.

  FINDING FOR THE MANAGER (not actionable inside T2; proposed Spec change, phrased as a proposal):
  S1 records `untracked` as a COUNT, so a record cannot see the BYTES of an untracked path. Measured
  repro: a clean scratch repo at HEAD H; `git status` clean → record A with `head H`, `diffHash
  <empty-diff value>`, `untracked 0`; write ONE untracked file → `head H`, same `diffHash`,
  `untracked 1` → `citation` refuses (the count moved, and that case is pinned); now EDIT that same
  untracked file → `head H`, same `diffHash`, `untracked 1` → `citation` returns CITABLE although the
  bytes it describes changed. Proposed change: hash the untracked paths' CONTENT (path + bytes, sorted)
  into the identity — a sixth field or an extension of `diffHash` — so the identity binds what the build
  reads rather than how many things it reads. Until then the record states the limit under
  `untracked-contents`, so nobody can be misled by what it does not say.

THE OTHER TWO REGRESSION TESTS THE VERIFIER HANDED BACK, adapted to this suite's helpers:
  * "a tool.commit that is not a sha is refused BEFORE git is invoked at all" — `--output=/tmp/pwn`,
    `-x`, `HEAD; echo pwned`, `zzzzzzz`, `''`, `" HEAD"`, `../HEAD`. This ALSO caught a false sentence in
    `scripts/citation.mjs`: the docblock said "The revision is validated first and refused as its own
    state, with git never invoked", and the code ran `git rev-parse` BEFORE validating. The guard now
    runs first and reports its head as the literal `(not read)`; the proof is that the case points
    `dir` at a directory that DOES NOT EXIST, so any git call would throw instead of answering, and the
    end-to-end half runs with the REAL ancestry reader and no injection, asserting `/tmp/pwn` was never
    created. Observed RED before the fix: the detail did not say the sha guard had refused (it said the
    HEAD could not be read), and the `(not read)` head assertion failed.
  * "the untracked-only drift, end to end on a REAL repository" — a scratch repo, `treeIdentity` before
    and after ONE untracked file, asserting `head` and `diffHash` are UNCHANGED and `untracked` moved
    0 → 1, then `compareIdentities` returning exactly
    `backend: untracked was 0 in the record and is now 1`, then the whole record refused through the
    program's door with those real identities. It passed on first run, which is the point: it pins
    behaviour that was already correct, so a later refactor of `compareIdentities` cannot quietly drop
    the field.

SUITE COUNTS, observed: `node --test scripts/citation.test.mjs` → 26 tests, 26 pass, 0 fail, exit 0
(was 22; three behaviour cases added and one of them split into two shapes); `node --test
scripts/certify.test.mjs` → 25 tests, 25 pass, 0 fail, exit 0, unchanged by the new `notCovered` entry
because that suite reads the ids from the module instead of pinning a literal list.
`./bin/testenv citation --certificate /tmp/nope.json` exit 1 with `REFUSED 1. … does not exist or cannot
be read …` then `citation: REFUSED - …`; `./bin/testenv citation --help` exit 0.
The verifier's scratch directory `/tmp/t2verify.tECqwE` was removed.

L10 — T3 closed (`the surface sentences`), one work unit, NOT committed. S8 by amendment, S12 by
deletion: the sentences that said three verbs are gone rather than qualified.
WHAT THE STALE SENTENCES WERE, measured BEFORE the edit — `grep -rn 'three verbs\|Three verbs\|no
certificate' AGENTS.md README.md Makefile scripts/cli.mjs`, exit 0, five lines:
  AGENTS.md:5   "There is no certificate ladder, no gate and no feature validation here; the history"
  AGENTS.md:23  "- **Three verbs, and only three.** … holds `up`, `scenario` and …"
  README.md:17  "There is **no certificate ladder, no gate and no feature validation** here. …"
  Makefile:1    "# testenv — the recipes behind the three verbs."
  Makefile:8    "# and there is no `help` target: the three verbs ARE the surface, …"
The FIFTH place the assignment named was not in that grep and was still wrong: `scripts/cli.mjs`'s
docblock enumerated the command list as `up`, `scenario`, `certify`, `down` — FOUR names, with
`citation` missing — while its `COMMANDS` table held five, and its `@description` line said "…certify
what it tested, take it down", also without the citation. A reader checking the header against the
table found a header that had already drifted from the file it describes.
WHAT REPLACED THEM, in each file's own voice: AGENTS.md now says FIVE verbs and states why the number
is not free (a new verb is a decision about what this repository is, and each of the five answers a
question the other four cannot — the five clauses are written out); the "no certificate ladder" claim
became "no ladder and no feature validation, ONE record per feature binding two component tree
identities to one bring-up and one scenario, and a check deciding whether it may still be cited", with
the ladder named as archived; "Evidence of a run" keeps `artifacts/` as gitignored output and adds
that the RECORD lives in the PAIR under `evidence/<feature>/` as `certificate.json` (machine) plus
`certificate.txt` (human), WITH S6's limit quoted as the ceiling this document must not exceed (own
suites, contracts, a browser flow, a real vendor: none proven); the topology gained ONE sentence —
a checkout that does not sit beside the pair (a linked worktree) is named by `TESTENV_PACK` with an
absolute pair directory, because the `pairs/` and `../pairs/` rules can only answer for a layout that
has them. Makefile header: five verbs with the same list as the CLI index, and the sentence that
`certify` is the ONLY one of the five that orchestrates others (`plan`, `stamps`, `record`, plus `up`
and `scenario` through `$(MAKE)`) because a certification is a SEQUENCE, the other four being one step
each — NO recipe touched. README: the verb block and the "deliberately is NOT" paragraph corrected,
plus one sentence each for the record and the citation in a new `## The record` section.
THE ONE-LINE FIX L7 RECORDED AS OPEN is closed: `certify --help`'s first guarantee said `diffHash`
was "(the tracked diff against HEAD)" and now says it is a stable 16-hex prefix of the sha256 of the
tracked diff against HEAD, written `sha256:<16 hex>` — the same string the image carries as its
`testenv.stamp.diff` label. The form was READ OUT of the program, not assumed:
`scripts/repositories.mjs:210/228` build `sha256:${digest.slice(0,16)}`, and `scripts/certify.mjs:136`
names the label `testenv.stamp.diff`. S1 and the page now state one fact in one shape.
ONE SENTENCE THE ASSIGNMENT DID NOT NAME, corrected because it had just become false: AGENTS.md's
"Memory of why things are the way they are" said the `odd/` records and evidence certificates are
"in the archive, not here" — while this feature's record is `odd/tasks/certify-working-tree.md` HERE
and its certificates are the pair's `evidence/`. It now says the PREVIOUS history's records are in the
archive, that `odd/tasks/` is what this repository carries and the pair's `evidence/` is what a
certified feature leaves, and keeps the rule it existed for (do not re-import the machinery). Reading
it against the tree is how it was found; nothing else in the four files contradicted the program.
OBSERVED PROOF, in the order taken. `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc`
selects the pair from this worktree (S10).
  * `./bin/testenv --help` → exit 0, first line ONE sentence naming all five verbs, and five verb
    lines in order: up, scenario, certify, citation, down.
  * `./bin/testenv certify --help` → exit 0, first guarantee states the 16-hex prefix and the
    `testenv.stamp.diff` label, and every other guarantee and every `does NOT guarantee` line is
    unchanged from the pre-edit page (read before and after, byte by byte outside the one string).
  * `node --test scripts/certify.test.mjs` → 25 tests, 25 pass, 0 fail, exit 0; `node --test
    scripts/citation.test.mjs` → 28 tests, 28 pass, 0 fail, exit 0. Both were ALSO run before the
    edit at exactly those counts, so no pin moved: no test pinned any string this unit rewrote
    (`grep -rn 'tracked diff against HEAD'` matched only `scripts/cli.mjs:134` and this document).
  * `grep -rn 'three verbs\|Three verbs\|no certificate' AGENTS.md README.md Makefile scripts/cli.mjs`
    → exit 1 with NO output, after five matching lines and the CLI's four-name enumeration before.
  * `git status --short` shows exactly the five authorized paths and nothing else; no scratch path, no
    cache, no recipe, no `COMMANDS` entry, no `FLAGS` entry, no `parse()` line changed.
RISK, stated rather than mitigated: item 3 (these sentences are the contract a reader holds the
program to, and a stale one is how a fifth verb becomes invisible) and item 6 (prose has no test, so
the only defence is that every claim here was read off the program's own printed pages in this same
unit). Counterweights taken: the help pages were captured BEFORE the edit and diffed after; the two
suites that could pin cli.mjs's strings were run before and after at the same counts; and the
records' own limit (S6) was copied into AGENTS.md rather than paraphrased upward.

L11 — T3 round 2, after the independent verification returned ONE blocker and one durable test. Same
work unit, still NOT committed.
THE BLOCKER, stated as the verifier found it: `README.md`'s summary sentence stated the surface and
OMITTED the citation check, then said "That is the whole surface" — while the file's own verb block
two lines below lists `citation`. So the file contradicted itself, and the contradiction was
invisible to the round-1 report because a grep cannot see a sentence that is merely incomplete.
  BEFORE: "This repository is a **system-test environment**: it brings a two-repository stack up,
  runs **ONE** scenario that proves the two products agree, writes down what those two proved
  together, and takes the stack down. That is the whole surface."
  AFTER:  "…writes down what those two proved together, decides whether that record may still be
  cited, and takes the stack down — `up`, `scenario`, `certify`, `citation`, `down`. That is the
  whole surface."
Nothing else in the file moved.
THE TEST THAT TURNS THIS CLASS OF DEFECT INTO SOMETHING A RUNNER CATCHES is now tracked as
`scripts/surface-sentences.test.mjs`, copied VERBATIM from the verifier's handback (diffed against
their copy in `/tmp/t3verify.QaSbaP/ws/scripts/`, identical, no import path needed adapting): three
cases, read-only — (1) no tracked document says "three verbs"; (2) AGENTS.md's and README.md's
surface sentence names EVERY verb, taken from `COMMANDS` instead of a hand-written list; (3) the
Makefile header names the same verbs as the CLI table.
  * RED, observed BEFORE the README fix: `node --test scripts/surface-sentences.test.mjs` → exit 1,
    `# tests 3 / # pass 2 / # fail 1`, the failing case being "S8/S12: AGENTS.md and README.md name
    EVERY verb in the sentence that states the surface", error `README.md's surface sentence does not
    name 'certify'`. NOTE, because it corrects the expected line rather than repeating it: the
    sentence omitted TWO verbs, and the assertion reports the FIRST missing one in `COMMANDS` order,
    which is `certify`; `citation` is what it would have reported next. The defect the verifier named
    is real either way, and the one fix covers both.
  * GREEN, after it: exit 0, `# tests 3 / # pass 3 / # fail 0`, all three cases.
L10's "prose has no test, so the only defence is …" was TRUE when written and is now FALSE: this
class has a test, and the count of surfaces it pins is three, not one. That is why this entry exists
beside L10 rather than editing it.
What this unit did NOT do: no behaviour change, no `Makefile` recipe, no `COMMANDS`/`FLAGS`/`parse()`
line, no pair, no product checkout, no commit. `node --test scripts/certify.test.mjs` → 25/25 and
`node --test scripts/citation.test.mjs` → 28/28 unchanged; `./bin/testenv --help` exit 0 with the one
sentence and the five verbs.

L12 — THE PRE-REBASE SMOKE RUN (T4's live proof, both modes, in S13's order), taken at head
`3124a3751c8f7e9c8528bf3422315a4a8339fca0` (branch `feat/certify-working-tree`).
READ THIS ENTRY AS HISTORY, NOT AS CURRENT EVIDENCE. It was measured against a branch built on
`initial` at `110d110`, before `initial` moved to `9109ad3` (the case moved into the pair, the lane
handed to it through `TESTENV_LANE`, three exit-2 refusals, the run identity threaded through the
scenario verb). Everything below therefore describes a program that no longer exists on this branch:
the proof was re-taken AFTER the rebase and that run is L13, which SUPERSEDES this entry. The entry is
kept — not deleted — because it is honest evidence of what was measured then, and because the failures
it recorded are the reason the later run's schema and environment checks exist.
THE ONE FACT BELOW THAT IS NO LONGER TRUE: the empty probe commit `3124a37` named as "the branch head"
was dropped with `git reset --mixed 9100002` before the rebase, because the rule it measured (13a) is
being replaced. The measurement it produced, and the fact that it did NOT refuse, stand as recorded.
T4's row is `[x]` from the observed runs below and from nothing else; `Commit: pending close-out`.
WHAT THE LIVE MEASUREMENT ACTUALLY COVERS, so no reader has to infer it: S3(a/b/c) and S5(a/b/c/d) are
exercised end to end; S2 is exercised in its POSITIVE half (labels read and compared, record hash ==
label hash) and NOT in its refusal half; S4, S9, S10 are exercised throughout. NOT exercised live, each
with its reason stated rather than hidden: S2's "cannot prove this image came from these bytes" refusal
(structurally unreachable through `./bin/testenv`, since `up --build` re-stamps before `stamps` reads),
S3(d)'s untracked-only case, and S14's identical-record no-op. All three remain unit-tested only, and
this entry does not claim otherwise.
PRODUCTS, exactly as found, at the end: backend `d5173379e8be41eb2ea8055755f735b78e8e915b` detached and
CLEAN; frontend `eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5` on `main` and CLEAN. `git status --short` is
EMPTY in both. No commit, no branch operation and no HEAD move happened in either, and both deliberate
edits were reverted with exactly `git -C <component> checkout -- <one file>`.
THE PAIR was written ONLY under `evidence/`: `?? evidence/` is the whole of its `git status --short`,
nothing modified. Its HEAD moved twice during this session for reasons outside this feature
(`fd5c8bd` → `aca520b`) and T4 neither moved it nor committed in it.
EVERY `./bin/testenv` invocation carried `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc`
(L3), exported once per shell; without it nothing renders from this linked worktree (S10).
THE TWO DELIBERATE EDITS of proof (a) — one line each, inside each component's docker build context,
syntactically safe, reverted verbatim:
  * backend `packages/wiki/src/dimensions/index.ts` + `// testenv T4 working-tree proof: one harmless
    uncommitted line, reverted before the clean run.` — inside `COPY packages ./packages` and therefore
    inside the `tsup` bundle.
  * frontend `web/src/main.tsx` + the same line — inside the `web/` build context and its
    `COPY src ./src`. The `web/` context was chosen over `server/` for one measured reason: `server/`'s
    Dockerfile runs `RUN apk add --no-cache su-exec` AFTER `COPY scripts`, so any `server/` edit
    invalidates a layer that needs a package fetch, and this unit may not need the network. `web/`'s
    only post-COPY step is `npx tsc --noEmit && npx vite build`, which is local. Measured, not assumed:
    both certify runs below completed with no package download.
FAILED STEP, RECORDED AND NOT SMOOTHED. The FIRST `./bin/testenv certify --feature two-agents
--working-tree` exited 1 and never reached `stamps`: `make[1]: *** [Makefile:99: up] Error 1`,
`dependency failed to start: container testenv-server-1 is unhealthy`, and the container's own log said
`{"level":"error","message":"fatal","error":"database \"frontend_test\" does not exist"}`. Cause, and it
is ENVIRONMENT state rather than the feature or the edits: the persisted volume
`testenv_agentdoc-pgdata` was initialised 2026-12-12 with `POSTGRES_DB=harness_test`, postgres creates
`POSTGRES_DB` ONLY on first volume init, and `scripts/run-profile.mjs` derives
`RUN_FRONTEND_DB=frontend_test` today — so that volume can never satisfy the current derivation. No
pair compose file and no product file was edited to get past it (that was forbidden and was not done).
The repair was ONE statement against the stack's own scratch database:
`docker exec testenv-postgres-agentdoc-1 psql -U agentdocumentor -d postgres -c 'CREATE DATABASE
frontend_test OWNER agentdocumentor'` (exit 0; `harness_test` left untouched). The exact command was
then re-run and is the run reported below. Anything else single-failure-shaped is reported as such
instead of being worked around.
PROOF a — the dirty run. `./bin/testenv certify --feature two-agents --working-tree` → **exit 0**,
`certify: verdict CERTIFIED — mode working-tree (LOCAL-ONLY), publishable: false`. Two identities, both
`dirty: true`, `changed: 1`, `untracked: 0`: backend `diffHash sha256:3624519a527cb257`, frontend
`diffHash sha256:f5805caf63f1e1c3`. Both heads equal to the two product HEADs above, branches `detached`
and `main`. The stamps were read INDEPENDENTLY of the tool's prose, with
`docker image inspect --format '{{json .Config.Labels}}'`:
`testenv/llmwiki:local` → `testenv.stamp.diff=sha256:3624519a527cb257`, `testenv.stamp.head=d5173379…`;
`testenv/agentdoc-server:local` AND `testenv/agentdoc-web:local` → `testenv.stamp.diff=sha256:f5805caf63f1e1c3`,
`testenv.stamp.head=eb5a430c…`. Both EQUAL the record's `diffHash` for that component, so the record and
the images name one string. `testenv/provider-stub:local` also carries a stamp
(`sha256:e3b0c44298fc1c14`, the empty-diff hash of the pair's own stub subtree) and `stamps` reports it
as `ignored: provider-stub (not a component this manifest declares)`, which is S2's deliberate scoping.
`docker ps -a` showed the lane healthy: `llmwiki`, `db-llmwiki`, `provider-stub`, `postgres-agentdoc`,
`server`, `web` Up (healthy), `migrate-llmwiki` `Exited (0)`. Scenario: exit 0, artifact
`artifacts/20261214T195051Z/scenario-all-junit.xml`, `sha256:87e678011839d0e8695b936ef582b3e73abee5b8edc1281f2cb1e743185e7cd1`
(`sha256sum` of the file agrees), the runner's own `pass 3 / fail 0`. Record written at
`evidence/two-agents/certificate.json` (`sha256:1ebbf42544792041bc1430e642fb2f0f24d97be492607b9951a38bde547ba10c`)
plus `certificate.txt`. OBSERVED IMPERFECTION, not smoothed: `images[]` lists `testenv/llmwiki:local`
TWICE, because `llmwiki` and `migrate-llmwiki` are two services rendering one image; the record is
correct about the facts and redundant about the image.
PROOF b — citation decides TODAY. On that LOCAL-ONLY record:
`citation --certificate …/two-agents/certificate.json` → **exit 1**, `PASS 1..4` then `REFUSED 5.` naming
LOCAL-ONLY, quoting the record's own reason sentence, and saying whose flag it is. With the RIGHT
`--sha256 sha256:1ebbf425…` → **exit 1**, `PASS 1..5`-shape unchanged and still `REFUSED 5.`. With a
WRONG hash → **exit 1**, `REFUSED 2.` naming both values. With `--local-only` → **exit 0**,
`PASS 1..6`, `citation: CITABLE`. Then ONE byte changed in ONE component (frontend `web/src/main.tsx`,
`one harmless` → `One harmless`, 1 byte, the backend untouched) → **exit 1**, `REFUSED 6.`:
`frontend: diffHash was sha256:f5805caf63f1e1c3 in the record and is now sha256:db7ec109bcc4828d`, with
the backend's hash unchanged in the same output. The frontend's own `git status --short` still showed
only the same one modified path, which is the point: a ONE-BYTE move is enough.
PROOF c — revert, and the sentence that matters. Both edits reverted with `git checkout -- <file>`;
`git status --short` EMPTY in both; backend `d5173379e8be…` detached (branch output empty), frontend
`eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5` on `main`. THE LOCAL-ONLY RECORD IS NOW UNCITABLE EVEN WITH
THE FLAG: `citation --local-only` → **exit 1**, `PASS 1..5`, `REFUSED 6.` — `backend: diffHash was
sha256:3624519a527cb257 in the record and is now sha256:e3b0c44298fc1c14; frontend: diffHash was
sha256:f5805caf63f1e1c3 in the record and is now sha256:e3b0c44298fc1c14` — `a LOCAL-ONLY record
describes bytes nobody else can reproduce, so it stops being citable the moment those bytes move`.
PROOF d — the clean run and the machinery. `./bin/testenv certify --feature two-agents-clean` → **exit 0**,
`mode committed`, `publishable: true`, both `diffHash sha256:e3b0c44298fc1c14`, both `dirty: false`
naming the two commit SHAs, the four images stamped with the CLEAN identity, scenario exit 0 with
artifact `artifacts/20261214T195224Z/scenario-all-junit.xml`
(`sha256:b9ed77983dd25632ac2c7dd400239a9fe4522a20323b2ac54c37026f9c970f7c`), record
`sha256:571f66fedb676de3fe59e609d7f19ff7b15a991aba4d2c192e561dcf814de6fd`. `citation` on it → **exit 0**,
`PASS 1..6`, `citation: CITABLE`, no extra flag.
THE MACHINERY CHECK, BOTH HALVES, MEASURED RATHER THAN ASSUMED — and the two halves DISAGREE, which is
the honest finding:
  * 13a, a harmless DESCENDANT (empty) commit: `git commit --allow-empty -m "chore(odd): empty probe
    commit, no bytes changed — T4 machinery check 13a"` → HEAD `9100002` → `3124a37`, and `git show --stat`
    shows NO file. Re-running `citation` on the clean record → **exit 0, CITABLE**: `PASS 4. the record's
    tool.commit 9100002… is an ancestor of this HEAD 3124a37…`. It did NOT refuse, and that is correct
    under the ancestry rule S5(c) states. This commit is KEPT (it is the branch head) and not pushed;
    it is the only probe commit made.
  * 13b, HEAD moved OFF the machinery, ran in TWO parts because the first is not measurable as written.
    (i) EXACTLY as instructed, `git checkout --detach initial` → HEAD `9109ad3`, then
    `./bin/testenv citation --certificate …/two-agents-clean/certificate.json` → **exit 2**,
    `testenv: 'citation' is not a command. the three verbs are: up, scenario, down`. FAILED AS A
    MACHINERY PROBE, and the reason is structural: the base commit PREDATES the verb, so `citation.mjs`
    is not on disk there (`git cat-file -e initial:scripts/citation.mjs` → absent) and check 4 is never
    reached. This part therefore proves "the machinery is gone", NOT "check 4 refuses".
    (ii) So the rule itself was measured at a commit that CARRIES the verb and is not descended from the
    record's `tool.commit`: `git checkout --detach 9fde0b0` (the citation commit; `merge-base
    --is-ancestor 9100002 HEAD` → NO) → `./bin/testenv citation …` → **exit 1**, `PASS 1..3`, `REFUSED 4.
    the record's tool.commit 91000020754b… is not an ancestor of this HEAD 9fde0b0d61c0be…: the machinery
    that produced this record is not the machinery at HEAD, so machinery moved`. RESTORED with
    `git checkout feat/certify-working-tree`, HEAD back at `3124a3751c8f7e9c8528bf3422315a4a8339fca0`.
    Which half refused: 13b did (once measured at a commit that has the verb); 13a did not.
PROOF e — the help pages, all three **exit 0**: `./bin/testenv --help` opens with ONE sentence naming all
five verbs and lists `up, scenario, certify, citation, down`; `certify --help` states the identity fields
and the 16-hex `testenv.stamp.diff` string, the stamp refusal, the two modes and the displacement rule;
`citation --help` states the six checks and their order, the kept PASS lines, and its own 0/1/2 block.
`certify` promises a RECORD of what these bytes did together and explicitly does NOT prove the
components' suites, contracts, a browser flow or a real vendor, does not judge whether a change may
merge, never rebuilds or re-stamps an image, and never touches the network or a product checkout.
`citation` promises a TODAY verdict over six named checks and explicitly does NOT re-run the scenario,
does not re-read the images, does not judge the change, and does not compare a publishable record with
the trees. ONE IMPERFECTION OBSERVED AND NOT FIXED HERE (T4 may not edit scripts): `certify --help`'s
exit-code block still reads `1 the recipe failed (its own exit code is printed on stderr first)`, while
the observed behaviour of a verdict-shaped refusal is exit 1 with the sentence `That is exit 1, not 2:
your input was valid and the recipe ran.` — the page is vaguer than the program, and `citation --help`
already carries the accurate per-verb block.
EXTRA MEASUREMENT (E1), beyond S13's list, because S3(c) is a spec this unit was told to exercise live
and it is reachable for free through the only entry point: with the backend re-dirtied by the same one
line, `./bin/testenv certify --feature s3c-probe` (NO `--working-tree`) → **exit 1**,
`certify: refusing to name an uncommitted tree as if it were a commit — backend (HEAD d5173379…,
diffHash sha256:3624519a527cb257, 1 tracked and 0 untracked path(s)…)`, stopped at `plan` with NO build,
and `evidence/` still holds only the two features — so the refusal names the component and the flag and
creates nothing. Reverted with `git checkout -- packages/wiki/src/dimensions/index.ts`; both products
CLEAN again at the exact HEADs. While the products were dirty the PUBLISHABLE record stayed CITABLE
(`citation … two-agents-clean/certificate.json` → exit 0), which is S5's documented asymmetry measured
rather than asserted.
SIDE EFFECT TO REPORT, NOT MINE AND NOT FIXED: the branch `initial` MOVED during this session, from
`110d110` (the base S13 and the spec name) to `9109ad3` (`feat: discover the cases in the pair and hand
the lane to them`), committed in the shared main checkout by another session. It does not change this
feature's history (`git log --oneline 110d110..HEAD` and `initial..HEAD` both print the same four
commits: `5a5de12`, `9fde0b0`, `9100002`, `3124a37`), and 13b was still done as instructed. The pair's
HEAD moved the same way (`fd5c8bd` → `aca520b`).
COMMANDS AS RUN, with exit codes, in order (every `./bin/testenv` one with `TESTENV_PACK` exported):
`git status`/`rev-parse`/`branch` on the four repositories (0) · `node scripts/pack-path.mjs --shell` (0) ·
the two one-line appends (0) · `git status --short` + `git diff --stat` in both products (0) ·
`node scripts/repositories.mjs provenance` (1 — `FAIL frontend: require_clean is true`, see below) ·
`CERTIFY_FEATURE=two-agents CERTIFY_WORKING_TREE=1 node scripts/certify.mjs plan` (0) ·
`./bin/testenv certify --feature two-agents --working-tree` (1 — the FAILED step above) ·
`docker logs testenv-server-1` / `docker exec … psql -c '\l'` / `CREATE DATABASE frontend_test` (0) ·
`./bin/testenv certify --feature two-agents --working-tree` (0) · `docker image inspect --format
'{{json .Config.Labels}}'` ×4 (0) · `docker ps -a` (0) · `sha256sum` of the artifact (0) ·
`./bin/testenv citation --certificate …/two-agents/certificate.json` (1) · with `--sha256 <right>` (1) ·
with `--sha256 <wrong>` (1) · with `--local-only` (0) · one-byte `sed -i` on `web/src/main.tsx` (0) ·
`citation --local-only` (1) · `git checkout --` ×2 (0) · `citation --local-only` (1) ·
`./bin/testenv certify --feature two-agents-clean` (0) · `citation … two-agents-clean` (0) ·
`git commit --allow-empty` (0) · `citation … two-agents-clean` (0) · `git checkout --detach initial` (0) ·
`./bin/testenv citation …` (2) · `git checkout --detach 9fde0b0` (0) · `./bin/testenv citation …` (1) ·
`git checkout feat/certify-working-tree` (0) · `./bin/testenv --help` (0) · `certify --help` (0) ·
`citation --help` (0) · E1 re-dirty + `./bin/testenv certify --feature s3c-probe` (1) + revert (0) ·
final `git status`/`log` on the four repositories (0). Scratch logs live in `/tmp/t4-proof/` (outside
every repository); no scratch path is in any worktree.
ONE MORE OBSERVATION FOR THE MANAGER, unmet and unfixed here: `node scripts/repositories.mjs provenance`
exits 1 while the frontend is deliberately dirty, because the pair's manifest declares
`require_clean: true` for the frontend and `inspect()` still enforces it. `certify --working-tree` is the
verb built for exactly that state (S3b, S11) and is unaffected — it never routes through the refusal —
so the two answers disagree about design on purpose; a reader of `provenance` alone would think the
two-agent case is forbidden. Proposed, not done: say so in `provenance`'s own output, or have the
manifest declare `require_clean: false` for the frontend the way the backend already does.

L13 — THE REBASE ONTO THE MOVED `initial`, and the integration it forced. This is not a feature unit:
no Spec was added, no verb changed hands, and the two sides of the merge had to BOTH survive. Branch
head after the replay: `24dc490`, `git log --oneline initial..HEAD` printing exactly four commits
(`243e3bb`, `b5bc442`, `c2a96a6`, `24dc490`).
WHAT MOVED UNDER US: `initial` went `110d110` → `9109ad3` while this branch was being built. That
commit moved the case INTO the pair (the core's `scenarios/frontend-ingest-agrees-with-backend.test.mjs`
is DELETED there and lives in `/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc/scenarios/`), handed
the lane to a case through `TESTENV_LANE` (an absolute path, not a relative import), made an
UNLISTABLE, an ABSENT and an EMPTY-holding pair three DIFFERENT exit-2 refusals, and rewrote
`AGENTS.md`/`README.md`/`scenarios/README.md` around "the CORE is frozen for authoring".
THE PROBE COMMIT IS GONE: `3124a37` (the empty `--allow-empty` commit 13a measured) was dropped with
`git reset --mixed 9100002` and the doc-only change it left behind was committed as `docs(odd): record
the live proof run as the pre-rebase smoke` (the L12 rewrite above), so the replay started from a
clean tree. L12's body was NOT rewritten: it is honest evidence of what was measured then.
THE TWO CONFLICTS, and what the merged program says:
  * `scripts/cli.mjs`, in the replayed `certify` commit `5a5de12` → `243e3bb`. The conflict was the
    `FLAGS` table: this branch had added `kind` to every entry and four certify flags; `initial` had
    added `kind` too and rewrote the `scenario` summary to "every case the PAIR's `scenarios/` holds".
    Resolution: this branch's `kind`-annotated table and its four new entries, with `initial`'s
    `scenario` sentence kept VERBATIM. Nothing was dropped from either side, and the branch's
    `certify` page rode in unconflicted. Everything else in that commit auto-merged.
  * `AGENTS.md`, in the replayed surface commit `9100002` → `c2a96a6`. `initial` added a "Authoring
    happens in the PAIR, never here" hard rule; this branch rewrote the "Three verbs, and only three"
    rule as "Five verbs, and only five". The `initial` bullet is the one the doc now needs most,
    the branch's bullet is the one the program now needs, and they answer different questions, so
    BOTH were kept, in `initial`'s order. The five-verb bullet gained one clause — `scenario` is
    described as "do the two products agree on the one flow — the cases live in the PAIR and are
    discovered there" — because that is the fact the merged `scenario` recipe now states. The
    "Three verbs" sentence is gone, not qualified: one of the two versions had to win, and the
    program has five.
  * `Makefile` and `README.md` auto-merged with no conflict: each side had touched a different region,
    and both regions survive (`initial`'s pair-side scenario recipe and pair topology beside this
    branch's `certify` recipe, record section and five-verb sentences).
THE INTEGRATION, and one finding that corrects the assignment: `--run-id` is NOT mandatory on
`scenario` at `9109ad3`, and the scenario recipe there is still `@node scenarios/lib/lane.mjs run
$(SCENARIO)` — the run identity reaches the lane as the `RUN_ID` ENVIRONMENT variable, which is the
only input `scripts/run-profile.mjs` takes. Measured, not assumed: `git show initial:Makefile` and a
`grep -n 'mandator'` over `initial` both come back empty, and `scenarios/lib/lane.mjs run` REFUSES any
argument beyond one case name. So there is no flag to thread and none was invented: the `certify`
recipe now passes `RUN_ID='$(RUN_ID)'` to both of its `$(MAKE)` calls (`up` and `scenario`), which is
the SAME variable the recipes already derive and read, made explicit so a stripped environment cannot
send the scenario to the single-run lane while `plan`/`record` name an isolated one. The recipe carries
the paragraph that says why the id is THREADED rather than assumed: `plan` and `record` derive the
artifact directory from `RUN_ID`, the scenario writes its report into that same directory, and a
certificate that names another lane's evidence is the same defect this feature exists to prevent,
one layer down. Proven the two derivations agree for the same id, through the two modules themselves
(no `make` was typed, per S9): `RUN_ID` unset → `record=artifacts` and the lane's `artifacts`
resolving to the same absolute directory; `RUN_ID=r9` → both `artifacts/testenv-r9-42`.
THE ARTIFACT FINDER NEEDED NO CHANGE, and that was CONFIRMED rather than assumed. `initial` writes the
report to `artifacts/<run>/<UTC stamp>/scenario-<label>-junit.xml` — a stamp subdirectory and the
`all` label — and `scripts/certify.mjs`'s `findScenarioArtifact()` already walks `<run>/` three levels
deep for `^scenario-.*\.xml$`, so it is blind to both the subdirectory and the label by construction.
Read back through the real module against the report this unit's own scenario run produced:
`{"path":"artifacts/20261214T200226Z/scenario-all-junit.xml","sha256":"sha256:ecfa814981ee…"}`. The
case being discovered in the PAIR changes WHERE the case is read from, not where the RUNNER writes.
ONE FALSE SENTENCE THE MERGE MADE VISIBLE, FIXED IN THE UNIT THAT OWNS THE TABLE: `./bin/testenv
certify` with no `--feature` measured **exit 1** and printed "your input was valid and the recipe ran"
— while `scripts/certify.mjs`'s own `checkFeature()` refuses that same invocation as MISUSE (exit 2)
and NOTHING had run. The CLI and the phase it calls disagreed about whether anything was started, and
the human-facing sentence was the false one. `COMMANDS`' `certify` entry now declares
`required: ["feature"]` (the shape `citation` already uses for `--certificate`), the per-flag reason
lives in ONE table inside `parse()`, and `certify` gained its own `exitCodes` block, because "the
recipe failed" describes a verdict-shaped refusal falsely — the same argument that gave `citation` its
block. Test-first: the new case "via the CLI, certify WITHOUT --feature is misuse (2) and NO child
process is started" was run against the PREVIOUS `scripts/cli.mjs` first and failed (`# tests 26 / # pass
25 / # fail 1`), then passed after the change (`26 / 26`). Nothing else in `parse()` moved, and the
`f (--feature)` / `--working-tree` / `--replace` behaviour is unchanged.
VERIFIED HERE, with exit codes (every `./bin/testenv` invocation carrying
`TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc`, per S10):
  * `node --test scripts/certify.test.mjs` → 26 tests, 26 pass, 0 fail, exit 0.
  * `node --test scripts/citation.test.mjs` → 28 tests, 28 pass, 0 fail, exit 0.
  * `node --test scripts/surface-sentences.test.mjs` → 3 tests, 3 pass, 0 fail, exit 0 (so the merged
    `AGENTS.md`, `README.md` and `Makefile` header name all five verbs, from `COMMANDS` itself).
  * `node --test scenarios/lib/lane.population.test.mjs` (this repository's own suite, inherited from
    `initial`) → 6 tests, 6 pass, 0 fail, exit 0 WITH the selector; without it, case 6 is SKIPPED with
    its own reason (a linked worktree has no sibling `pairs/`), which is the skip and not a pass.
  * `./bin/testenv --help` → exit 0, ONE sentence naming all five verbs, five verb lines in order.
  * `./bin/testenv scenario --help` → exit 0, and it states the three exit-2 case-directory refusals
    (absent, empty, unreadable) as a "does NOT guarantee" line, plus `TESTENV_LANE` and the discovery.
  * `./bin/testenv certify --help` → exit 0, six guarantees and four "does NOT guarantee" lines, and
    now its OWN exit-code block (0 CERTIFIED / 1 NOT CERTIFIED or a refusal about the SUBJECT /
    2 misuse) plus the bare `--feature <name>` in its usage line.
  * `./bin/testenv scenario` → **exit 0**, GREEN: the lane resolved the PAIR's case directory
    (`…/pairs/llmwiki-agentdoc/scenarios`, "exists and holds 1 case file(s)"), the runner passed 3 of
    3, and the report landed at `artifacts/20261214T200226Z/scenario-all-junit.xml`. No refusal, so
    none of the three exit-2 states was triggered. The lane was already up and healthy
    (`llmwiki`, `db-llmwiki`, `provider-stub`, `postgres-agentdoc`, `server`, `web`).
WHAT THIS ENTRY DOES NOT CLAIM: the full proof set of S13 (a–e) was NOT re-run — the assignment puts
it in the Lead's next step — so nothing here re-measures the stamps, the two modes, the records on
disk, or the citation verdicts against the post-rebase program. L12 stays the pre-rebase smoke run and
its evidence is superseded, but its replacement is the Lead's run, not this entry. `Risk:` for this
unit: item 3 (the `certify` exit-2 boundary for a missing `--feature` is a CLI contract others may
already script against, and the merged `scenario` surface is the case-discovery contract the pair
consumes) and item 6 (the merge's resolutions are prose in two files and a table, so the counterweight
is the four suites plus the three pages captured above).
