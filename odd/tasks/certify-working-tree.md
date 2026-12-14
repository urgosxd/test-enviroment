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
- [ ] T2 — `citation` verb: S5, S7, S8. Route: gentle-ai-worker.
  Files: `scripts/citation.mjs`, `scripts/citation.test.mjs`, `scripts/cli.mjs`, `Makefile`.
  Commit: pending close-out.
- [ ] T3 — the surface sentences: S8, S12. Route: gentle-ai-worker.
  Files: `AGENTS.md`, `README.md`, `scripts/cli.mjs` header, `Makefile` header. Commit: pending close-out.
- [ ] T4 — THE LIVE PROOF (the gate), both modes, in the order of S13. Route: gentle-ai-worker (it must
  make and revert the deliberate product edits). No commit of its own: the evidence is the verdict and
  the head it verified. Commit: pending close-out.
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
