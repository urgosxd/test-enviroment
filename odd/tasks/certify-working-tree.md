# odd/tasks/certify-working-tree.md — certify uncommitted bytes, and cite the record

Two agents each build a feature in their own component repo. Neither has committed. They want to
validate that the two working trees work TOGETHER before committing. So the certificate must be able
to describe uncommitted bytes — and must stop being citable the moment those bytes stop existing.

Branch: `feat/certify-working-tree`. Base: `initial` (9109ad3). Core has 23 tracked paths and stays legible:
this feature adds two verbs and what they need, and nothing else.

## Specs

S1. THE SUBJECT IS A TREE IDENTITY, NOT A COMMIT. For each component (backend, frontend) resolve and
record: `head` (SHA), `branch` (or `detached`), `dirty` (bool), `diffHash`, `untracked` (count) and
`untrackedDigest`.
`diffHash` is a stable 16-HEX PREFIX of the sha256 of the tracked diff against HEAD — the existing
`trackedDiffHash()` primitive of `scripts/repositories.mjs`, unchanged and reused, and `citation`
compares exactly that value. It is a prefix rather than 64 hex characters because the images are
already labelled with it at build time (`testenv.stamp.diff`), so the record and the stamp say the same
string; nobody should read the record expecting a full-length sha256.
`untrackedDigest` binds the CONTENT of the untracked paths, not only their number: a sha256 over the
SORTED (path, git blob sha) pairs of what `git ls-files --others --exclude-standard -z` lists, each
file hashed through git's own `git hash-object`, written `sha256:<64 hex>`. Full length and not a
16-hex prefix, because no image label carries this value — the truncation above exists so the record
and the stamp say one string, and that reason does not apply here. `untracked` stays beside it as the
COUNT, for a human reader. An EMPTY untracked set has a DEFINED constant digest
(`CLEAN_UNTRACKED_DIGEST`, the sha256 of empty bytes), so a clean tree's identity is stable and
comparable. Because the listing is git's own, `.gitignore`d paths — `artifacts/`, `node_modules/`,
`workdir/` — can never enter the identity; and a path git cannot hand back as a path (a filename with
a line break) is REFUSED BY NAME rather than mis-hashed, because the count and the digest are read
from two listings and a name one of them mangles would make them describe different sets.
Two components = two identities. A committed tree and an uncommitted one are then both describable,
and two DIFFERENT uncommitted states are distinguishable — including an edit to a file that is
already untracked, which is exactly the state the two-agent case is in.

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
  d. UNCOMMITTED IS `dirty` OR ANY UNTRACKED BYTES. A component with no tracked change and one or more
     untracked paths is uncommitted too: an untracked file is bytes the build reads that no commit
     carries, so mode (b) is required for it exactly as for a dirty tree, and the verdict names the
     untracked count beside the tracked one. The decision reads `untrackedDigest` and not the count,
     because a count can sit at 1 forever while the file behind it is edited and those new bytes
     would then be certified as committed; the count stays in the sentence because it is the number a
     human can check with `git status`.

S4. THE RECORD lives in the PAIR repository at `evidence/<feature>/certificate.json` and
`certificate.txt` — the pair owns its records. It carries: the two identities, the core's own
`tool.commit`, the scenario's result with its artifact path and the artifact's sha256, the verdict,
and a `notCovered` list. The pair directory is DERIVED (`resolvePairRoot()`), never spelled: a
second copy of a pair path in the core is a defect. `--feature` is validated as a name
(`[A-Za-z0-9][A-Za-z0-9._-]*`) so it cannot escape `evidence/`.

S5. `citation --certificate <path>` decides whether the record may be cited TODAY, and refuses,
naming the reason, when:
  a. the verdict is not CERTIFIED;
  b. the given `--sha256` does not match the file's bytes. The `sha256:` prefix is OPTIONAL and is
     normalised before the comparison, so a bare 64-hex value is the same claim as the prefixed one;
     a real mismatch prints the value given and the file's own hash, in a shape that cannot be read as
     one string printed twice;
  c. the record's `tool.commit` is not EQUAL to the core's HEAD (machinery moved). EQUALITY, and not
     ancestry: under an ancestry rule a later commit that REWRITES what the machinery does leaves
     every earlier record citable, and this repository was shut down once for a certificate outliving
     the machinery that produced it. The check is one equality and one refusal naming both shas — the
     record was written by THIS machinery at that sha, the machinery here is now a DIFFERENT sha, and
     a record cannot outlive the code that produced it. No "these paths changed" analysis: that would
     be an opinion about change instead of a fact about identity;
  d. for a `LOCAL-ONLY` record, the components' CURRENT tree identities no longer match the ones
     recorded (the bytes moved, so the record describes something that no longer exists).
A `LOCAL-ONLY` record is citable ONLY when the human passes `--local-only` in the same act; that
flag is theirs to give, never the tool's to add. S15 adds the pair to what is compared, and states
which of the two modes compares what.

S6. `notCovered`, WRITTEN HONESTLY AND SHORT. This certificate proves that THESE bytes of THREE trees
— backend, frontend and pair — brought the stack up and passed the one scenario. It does NOT prove
the components' own suites, their contracts, a browser flow, or anything about a real vendor. The
consequence of the third tree is stated as its own entry (`three-trees`), because a reader who counts
two trees will read the record as narrower than it is: it describes THREE, and says nothing about what
the products' own suites would have said.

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
  (the `certify` recipe). Commit: 243e3bbe6e766e915ecb9bf9b0fa4dd2ecfc5f58.
- [x] T2 — `citation` verb: S5, S7, S8. Route: gentle-ai-worker.
  Files: `scripts/citation.mjs`, `scripts/citation.test.mjs`, `scripts/cli.mjs`, `Makefile`,
  `scripts/certify.test.mjs` (the stale flag-list pin only, a widening the Lead authorized because the
  surface grew). Commit: b5bc4424852c8caec3f4ea8616478d2b9247cd47.
- [x] T3 — the surface sentences: S8, S12. Route: gentle-ai-worker.
  Files: `AGENTS.md`, `README.md`, `scripts/cli.mjs` header, `Makefile` header.
  Commit: c2a96a6397ead69fbb181849fd021029333c2205.
- [x] T4 — THE LIVE PROOF (the gate), both modes, in the order of S13. Route: gentle-ai-worker (it must
  make and revert the deliberate product edits). No commit of its own: the evidence is the verdict and
  the head it verified, `5fc3075e52798d8f0e6d92e6b73934b354cec459` — the FINAL live proof over v2, and the
  refusals it measured there (see L16; L12 is the superseded pre-rebase smoke run and L14 the v1 run,
  whose records both units' `--replace` displaced).
  Commit: none, because a verification writes no bytes — the cell carries the verdict and the verified
  head instead: PASS at `5fc3075e52798d8f0e6d92e6b73934b354cec459`, two CERTIFIED runs and two refusals
  measured, the third (machinery moved) pending the close-out commit itself (L17).
- [x] T5 — close-out: Commit cells, the verifier verdict, the final `## Log` entry.
  Route: gentle-ai-worker + ship. Commit: this commit.
  T5's own work is this docs-only edit and its entry is L17; the D unit recorded in L15 (D1
  `untrackedDigest`, D2 equality, D3 the pair as a third identity, the schema bump to v2, the `--sha256`
  prefix fix and the three-trees prose) is the HEAD this close-out records, not T5's own work.
  That unit's evidence:
  `node --test scripts/certify.test.mjs scripts/citation.test.mjs scripts/surface-sentences.test.mjs`
  → 65 tests, 65 pass, 0 fail, exit 0; `node --test scenarios/lib/lane.population.test.mjs` with
  `TESTENV_PACK` → 6/6, exit 0; the RED probe against base `f7ee772` → 7 tests, 0 pass, 7 fail and
  the same probe against this tree → 7/7, exit 0.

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

S15. THE PAIR IS A THIRD IDENTITY, AND THE RECORD SAYS SO.
  a. The case file lives in the pair now and the case is what the certificate ASSERTS, so the pair is
     part of the subject: `certify` records a THIRD identity named `pair`, resolved through
     `scripts/pack.mjs`'s `resolvePairRoot()` joined onto this repository's root, in the shape a
     component is recorded in — `head`, `headTreeHash`, `branch` (or `detached`), `dirty`, `changed`,
     `diffHash`, `untracked`, `untrackedDigest`. It is a top-level `pair` field and not a third element
     of `components`, because `components` is the two trees whose drift check is LOCAL-ONLY-only and the
     pair is compared in both modes: one array could not state either rule.
  b. THE PAIR'S OWN RECORD OUTPUT IS EXCLUDED FROM ITS IDENTITY. The tool writes
     `evidence/<feature>/` INTO the pair, so if those bytes counted, writing record #2 would
     invalidate record #1 and every feature would poison the next one. `evidence/` is therefore left
     out of the pair's untracked listing, its tracked diff, its changed paths AND its `headTreeHash`,
     and the exclusion is stated in the record's own prose under the pair's line, because a reader will
     ask why the identity ignores a directory they can see.
  c. `citation` compares the pair's identity in BOTH modes, not only for a LOCAL-ONLY record: a
     component's commits are immutable and still exist wherever the working trees went, but the pair
     is where the ASSERTION lives, so a citation has to know the case has not moved. Component drift
     stays LOCAL-ONLY-only, exactly as it was. That asymmetry has one reason: components are commits,
     the pair is the assertion — and it is why the pair is compared on the FIELDS of g. and the
     components on `head`.
  d. THE SCHEMA ID IS `testenv/certificate/v3`, because the pair's identity changed MEANING — from the
     commit the record was published at to the CONTENT of that commit. A record whose schema is NOT the
     one this repository writes is REFUSED by `citation` with ONE GENERIC sentence naming the schema
     found, the schema written and the fact that the subject's identity changed, so the remedy is to
     re-certify: one sentence for every older version, never a clause accumulated per version, and never
     a silent comparison of two formats that mean different things by the same field. The pair's two v2
     records from the previous run are left where they are: they are now refused, and the live proofs
     displace them with `--replace`.
  e. `notCovered` gains a SIXTH entry, `three-trees`, and keeps the five ids before it: "this
     certificate describes THREE trees — backend, frontend and pair — and says nothing about what the
     products' own suites would have said".
  f. THE COST IS STATED RATHER THAN HIDDEN: a PUBLISHABLE record stops being citable when the pair's
     CONTENT moves, so it must be re-certified. That is what binding the assertion costs, and an
     unbound assertion was the alternative. Publishing the record is NOT such a move, which is the point
     of g.
  g. THE PAIR IS COMPARED BY ITS CONTENT, AND THE INVARIANT IS ONE SENTENCE: A RECORD MUST SURVIVE ITS
     OWN PUBLICATION. This tool writes the record INTO the pair, so committing it moves the pair's HEAD,
     and there is no fixpoint — re-certifying would write a record naming the pre-commit head, and
     committing that record would move it again. So the pair's identity gains `headTreeHash`: the sha256,
     written `sha256:<hex>`, of the bytes of git's own `ls-tree -r --full-tree HEAD` listing for the paths
     that are not excluded — each entry carrying mode, type, object sha and path, in git's own order, with
     the kept entries joined by a NUL byte (a NEWLINE join answers a DIFFERENT hash, so this separator is
     part of the fact and not a formatting detail). The exclusion is applied to that listing and NOT as a
     pathspec, because `ls-tree` refuses the pathspec magic: `fatal: :(exclude)evidence: pathspec magic not
     supported by this command: 'exclude' (mnemonic: '!')`. `pair.head` STAYS in the
     record as INFORMATIONAL, because a human reads it and nothing compares it; the pair's COMPARED
     fields are `headTreeHash`, `diffHash`, `untracked` and `untrackedDigest`; and every `citation`
     refusal about the pair names the field that moved and says why the pair is compared by content.
     `head` could not simply be dropped: a COMMITTED rewrite of the case file leaves the pair clean —
     empty tracked diff, empty untracked set, the clean digest — so without a content digest nothing here
     would notice that the assertion changed. A directory that is not a checkout, or whose HEAD cannot be
     read, is a REFUSAL naming the directory and never a hash of nothing. Components keep comparing
     `head`, because nothing in this environment writes to them.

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

L14 — T4 RE-RUN, ON THE POST-REBASE BRANCH, AS THE DELIVERABLE. Every measurement in this entry was
taken fresh at head `f7ee77232bf3e7cef5c7724223d643d8ea276f61` (`initial` = `9109ad3`); NOTHING from L12
was reused, and L12's two records were DISPLACED by this run's records, so L12's evidence is history
rather than a citation. Every `./bin/testenv` invocation carried
`TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` (S10).
PRODUCTS at the end, exactly as found: backend `d5173379e8be41eb2ea8055755f735b78e8e915b` detached and
CLEAN, frontend `eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5` on `main` and CLEAN; `git status --short`
EMPTY in both; reflogs unchanged (`… moving from main to d5173379…` 2026-12-12 and
`… moving from d5173379… to main` 2026-12-12), so no branch moved. No commit, no `git add`, no `git
stash` was run anywhere in this unit.
THE TWO EDITS (proof a), one line each, inside each build context, reverted verbatim:
`packages/wiki/src/dimensions/index.ts` (backend; inside `COPY packages ./packages`, bundled by `tsup`)
and `web/src/main.tsx` (frontend; the `web/` context and its `COPY src ./src`) each received
`// testenv T4 working-tree proof: one harmless uncommitted line, reverted before the clean run.`
NO ENVIRONMENT REPAIR WAS NEEDED THIS TIME, and that is measured rather than assumed: `frontend_test`
was already present in the persisted `testenv_agentdoc-pgdata` volume
(`psql -tAc "select datname from pg_database"` → `frontend_test`, `harness_test`, `postgres`,
`template0`, `template1`), the lane was already up and healthy, and no step failed for a missing
container or database. L12's one-line `CREATE DATABASE` is what put it there; nothing was created now.
PROOF a — the dirty run, and the DISPLACEMENT measured live for the first time.
  * `./bin/testenv certify --feature two-agents --working-tree` (NO `--replace`, while the pair still
    held the superseded record) → **exit 1**, and it stopped at `plan` before building anything:
    `certify: evidence/two-agents/certificate.json already exists with sha256
    sha256:1ebbf42544792041bc1430e642fb2f0f24d97be492607b9951a38bde547ba10c and this run would write
    sha256 sha256:c3b88f4fb4786eca4bc5659b0aa0936302ad83e5e45054001577b9739cc33982 — pass --replace to
    displace it, because a displaced record must be an act and not a side effect`. S14 is therefore
    MEASURED end to end through the only entry point, and the first sha256 it prints is the one
    `sha256sum` gives for the file on disk. The CLI's closing sentence is honest about the code:
    `That is exit 1, not 2: your input was valid and the recipe ran.`
  * `./bin/testenv certify --feature two-agents --working-tree --replace` → **exit 0**:
    `certify: verdict CERTIFIED — mode working-tree (LOCAL-ONLY), publishable: false`, record
    `sha256:9523a77bde523325e16bfc777f20ee0323670f5c037f4cf70daf7b63839af4e7`, both identities
    `dirty: true changed: 1 untracked: 0`, backend `diffHash sha256:3624519a527cb257`, frontend
    `diffHash sha256:f5805caf63f1e1c3`. It BUILT, STARTED, health-checked, ran the PAIR's case and
    recorded: the lane printed `cases=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc/scenarios (the
    PAIR's scenarios/ — exists and holds 1 case file(s))` and the runner passed 3/3, with the report at
    the CORE's `artifacts/20261214T200737Z/scenario-all-junit.xml` — the case is discovered in the pair
    and the evidence still lands in this run's artifact directory, which is what L13 predicted.
  * Independent of the tool's prose: `docker image inspect --format '{{index .Config.Labels …}}'` gives
    `testenv/llmwiki:local → backend head=d5173379… diff=sha256:3624519a527cb257`,
    `testenv/agentdoc-server:local` AND `testenv/agentdoc-web:local → frontend head=eb5a430c…
    diff=sha256:f5805caf63f1e1c3`; both EQUAL the record's `diffHash` for that component.
    `testenv/provider-stub:local` carries `diff=sha256:e3b0c44298fc1c14` and `stamps` reports
    `ignored: provider-stub (not a component this manifest declares)`. `docker ps -a`: the six lane
    containers Up (healthy) and `migrate-llmwiki Exited (0)`. `sha256sum` of the artifact =
    `07491d45e007e9b2c8258ef8fc73fc805f2bbcec9b14b52fb0ab9c4daa0eccbb`, equal to the record's
    `artifactSha256`.
  * IMPERFECTION, STATED PLAINLY: BOTH records' `images[]` list `testenv/llmwiki:local` TWICE, because
    `llmwiki` and `migrate-llmwiki` are two services rendering one image tag. The facts are right and the
    array is redundant; `certificate.txt` prints the same line twice for the same reason.
PROOF b — citation decides TODAY (record `9523a77b…`): no flag → **exit 1** `PASS 1..4` then `REFUSED 5.`
quoting the record's own reason and stating whose flag it is; RIGHT `--sha256 sha256:9523a77b…` →
**exit 1**, `PASS 2` now a match, same `REFUSED 5.`; WRONG `--sha256 sha256:deadbeef…` → **exit 1**,
`REFUSED 2.` naming both values; `--local-only` → **exit 0**, `PASS 1..6`, `citation: CITABLE`. Then ONE
byte in ONE component (`sed` on frontend `web/src/main.tsx`: `one harmless` → `One harmless`) →
`--local-only` → **exit 1**, `REFUSED 6. frontend: diffHash was sha256:f5805caf63f1e1c3 in the record
and is now sha256:db7ec109bcc4828d`, and the refusal names NO OTHER COMPONENT — a read-only
`node scripts/repositories.mjs provenance` in the same state shows `backend … diff=sha256:3624519a527cb257`
(the recorded value, unmoved) against `frontend … diff=sha256:db7ec109bcc4828d`, so the one-byte drift is
attributed to exactly the component that moved.
PROOF c — revert and the subject is gone. Both reverted with exactly
`git -C <component> checkout -- <one file>` (exit 0 each); both `git status --short` EMPTY; backend
`d5173379…` detached, frontend `eb5a430c…` on `main`; no branch moved. `citation --local-only` on the
LOCAL-ONLY record → **exit 1**, `PASS 1..5` then `REFUSED 6. backend: diffHash was sha256:3624519a527cb257
in the record and is now sha256:e3b0c44298fc1c14; frontend: diffHash was sha256:f5805caf63f1e1c3 in the
record and is now sha256:e3b0c44298fc1c14 — a LOCAL-ONLY record describes bytes nobody else can
reproduce, so it stops being citable the moment those bytes move`. THE HUMAN'S OWN FLAG CANNOT MAKE IT
CITABLE ONCE THE BYTES ARE GONE, which is the whole feature.
PROOF d — the clean run and the machinery rule in both halves.
  * `./bin/testenv certify --feature two-agents-clean --replace` → **exit 0**, `mode committed`,
    `publishable: true`, both `diffHash sha256:e3b0c44298fc1c14`, both `dirty: false`, record
    `sha256:e0b00e9c22ad4726b58a135d3d0295756d23c4f1e8a53e0b1b27bc83127b24d1`, scenario exit 0 with
    artifact `artifacts/20261214T200914Z/scenario-all-junit.xml`
    (`sha256:39ec5da6492e8bfd62e3403708e89525d1b0933af788bca5bfd578d54d9f3738`, equal to the record's).
    Re-read labels AFTER that run: all three component images now carry
    `diff=sha256:e3b0c44298fc1c14` with the two component HEADs — the stamps match the CLEAN identity,
    and the identical `diffHash` for two clean trees is the empty-diff hash, not a shared identity.
  * `citation` on the clean record → **exit 0**, `PASS 1..6`, `citation: CITABLE`, no extra flag.
  * 13a: **no descendant of the record's `tool.commit` exists** (`f7ee772` is the branch tip) and this
    unit may not create one, so HEAD was detached AT the record's own `tool.commit`
    (`git checkout --detach f7ee772…`, exit 0) — `git merge-base --is-ancestor f7ee772 HEAD` → YES by
    construction. `citation … two-agents-clean` → **exit 0, CITABLE, IT DID NOT REFUSE**, which is the
    honest answer under an ancestry rule.
  * 13b: verified BEFORE relying on it — `git cat-file -e b5bc442:scripts/citation.mjs` → present, and
    `git merge-base --is-ancestor f7ee772… b5bc442` → **NO**. Detached at `b5bc442`, then `citation` →
    **exit 1**, `PASS 1..3` then `REFUSED 4. the record's tool.commit f7ee77232bf3e7cef5c7724223d643d8e
    a276f61 is not an ancestor of this HEAD b5bc4424852c8caec3f4ea8616478d2b9247cd47 …: the machinery
    that produced this record is not the machinery at HEAD, so machinery moved and what it measured
    cannot be re-derived here`. IT REFUSED.
  * 13c restore: `git checkout feat/certify-working-tree` → **exit 0**, HEAD back at
    `f7ee77232bf3e7cef5c7724223d643d8ea276f61`, `git status --short` EMPTY. 13d: NO commit was made —
    `git log --oneline -3` still starts at `f7ee772`, and this unit never ran `git commit` here.
  WHICH HALF REFUSED, stated so the record cannot claim a check it does not perform: **13b refused;
  13a did not.**
PROOF e — four pages, each **exit 0**: `./bin/testenv --help` (ONE sentence naming five verbs, five verb
lines in order, and `certify … --feature <name>` shown as BARE in its usage line because it is required);
`./bin/testenv scenario --help` (the pair discovery, `TESTENV_LANE` handed absolutely, the three exit-2
refusals for a pair with no/empty/unreadable `scenarios/`, and "it does not start the stack");
`certify --help` and `citation --help` (below). `certify` guarantees a RECORD of these two tree identities
plus the image stamps and the scenario's artifact, and explicitly does NOT prove the components' suites,
their contracts, a browser flow or a real vendor, does not judge whether a change may merge, never
rebuilds or re-stamps an image, and never touches the network or a product checkout. `citation` guarantees
a TODAY verdict from six named ordered checks with the PASS lines kept above a refusal, and explicitly
does NOT re-run the scenario, does not re-read the images, does not judge the change, and does not compare
a publishable record with today's trees.
  THE IMPERFECTION L12 RECORDED IS FIXED HERE, and it is worth saying because a stale note would hide it:
  `certify --help`'s exit-code block used to read `1 the recipe failed …` and now states its own block —
  `0 CERTIFIED …`, `1 NOT CERTIFIED, or a REFUSAL about the SUBJECT: a dirty tree without --working-tree,
  an image that cannot prove it came from these bytes, no scenario report this run, an existing record
  without --replace — the sentence names which, and the record is still written for a red scenario`,
  `2 misuse: --feature absent or unusable …`. It now matches the sentences the verb actually prints.
NOT EXERCISED IN THIS RUN, named so nothing here is read as more than it is: S2's stamp-MISMATCH refusal
and its two-distinct-stamps variant (structurally unreachable through `./bin/testenv`, because `up
--build` re-stamps before `stamps` reads, and S9 forbids driving the phase directly); S3(d)'s
untracked-only case (it needs an untracked file and a deletion to clean up, and this unit may run no
deletion); the `certify` without `--feature` exit-2 path and the `RUN_ID`-threaded artifact agreement
(both measured in L13 against this same head, and neither's code moved since); `S14`'s byte-identical
no-op branch (the displacement refusal was measured; the no-op half needs a second identical run, which
would need another `--replace`-free invocation against an unchanged tree and was not asked for).
NO STEP FAILED for environment reasons, no container or database was missing, and nothing was repaired.
COMMANDS AS RUN, with exit codes, in order (every `./bin/testenv` one with `TESTENV_PACK` exported):
`git status/rev-parse/branch` on the four repositories (0) · `docker ps -a` and
`psql -tAc "select datname …"` (0) · the two one-line appends (0) · `git status --short` +
`git diff --stat` in both products (0) · `sha256sum` of the superseded record (0) ·
`./bin/testenv certify --feature two-agents --working-tree` (**1**, the displacement refusal) ·
`./bin/testenv certify --feature two-agents --working-tree --replace` (0) ·
`docker image inspect` ×4 (0) · `docker ps -a` (0) · `sha256sum` of the artifact (0) ·
`./bin/testenv citation` no flag (1) · right `--sha256` (1) · wrong `--sha256` (1) · `--local-only` (0) ·
one-byte `sed -i` (0) · `citation --local-only` (1) · `node scripts/repositories.mjs provenance` (1 —
`FAIL frontend: require_clean is true`, read-only, see below) · `git checkout --` ×2 (0) ·
`citation --local-only` (1) · `./bin/testenv certify --feature two-agents-clean --replace` (0) ·
`docker image inspect` ×3 (0) · `sha256sum` of the artifact (0) · `docker ps` (0) ·
`citation` on the clean record (0) · `git rev-list`/`cat-file`/`merge-base --is-ancestor` probes (0/1 as
expected) · `git checkout --detach f7ee772…` (0) · `citation` (0) · `git checkout --detach b5bc442` (0) ·
`citation` (1) · `git checkout feat/certify-working-tree` (0) · `--help`, `scenario --help`,
`certify --help`, `citation --help` (0,0,0,0) · final state reads on the four repositories (0).
Scratch logs live in `/tmp/t4-proof2/` (outside every repository); no scratch path is in any worktree.
FINAL STATE: core `f7ee772` on `feat/certify-working-tree` with ONLY this document modified, and
`git log --oneline initial..HEAD` printing exactly `f7ee772`, `24dc490`, `c2a96a6`, `b5bc442`, `243e3bb`;
pair HEAD `aca520b6c33c8ec6d7f307b19105dbeaaea3b03e` with `?? evidence/` as the whole of its status and
exactly two feature directories, each holding a `certificate.json` + `certificate.txt` pair
(`two-agents` → `9523a77b…`, `two-agents-clean` → `e0b00e9c…`, both unchanged after every citation read,
which is the "it writes nothing" promise measured again).
ONE FINDING THAT SURVIVES THIS RUN, unmet and outside T4's edit surface: `node scripts/repositories.mjs
provenance` exits **1** while the frontend is deliberately dirty, because the pair's manifest declares
`require_clean: true` for it. `certify --working-tree` — the verb built for exactly that state (S3b, S11)
— is unaffected, so `provenance` says "this run may not proceed" about the very subject `certify` exists
to certify. Proposed, not done: say so in `provenance`'s own output, or declare `require_clean: false`
for the frontend as the backend already does.

L15 — T5 CLOSED: THE THREE HOLES, AND WHAT CLOSING THEM COST. One work unit, NOT committed; every number
below was observed in this session at head `f7ee77232bf3e7cef5c7724223d643d8ea276f61` (`initial` =
`9109ad3`), and every `./bin/testenv` invocation carried
`TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` (S10).
STEP 0, FIRST, BECAUSE THE BRANCH WAS DETACHED. An earlier verification had copied this worktree as a
"sandbox"; a worktree's `.git` is a FILE pointing at the live gitdir, so its git commands moved THIS
worktree's HEAD, and a `reset --mixed` re-pointed HEAD and the index while leaving HEAD DETACHED at
`f7ee772`. Measured BEFORE the repair: `git rev-parse HEAD` → `f7ee772…f61`, `git branch --show-current`
→ EMPTY, `git status --short` → exactly ` M odd/tasks/certify-working-tree.md`. Those three held, so the
authorized `git checkout feat/certify-working-tree` ran (exit 0); afterwards the same three read
`f7ee772…f61`, `feat/certify-working-tree`, ` M odd/tasks/certify-working-tree.md`. Nothing else was
repaired, and no second repair was attempted.
D1 — THE IDENTITY BINDS THE CONTENT OF UNTRACKED PATHS. `scripts/repositories.mjs`'s `treeIdentity()`
returns `untrackedDigest`: `sha256:<64 hex>` over the SORTED (path, git blob sha) pairs of
`git ls-files --others --exclude-standard -z`, each file hashed through git's own `git hash-object`. The
count stays beside it for a human reader; `dirty`, `changed`, `changedPaths`, `diffHash` and `untracked`
keep their semantics. An empty set answers the new `CLEAN_UNTRACKED_DIGEST` (the sha256 of empty bytes,
`sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`), which is why a clean tree's
identity is stable and comparable. `.gitignore`d paths never enter it, so `artifacts/`, `node_modules/`
and `workdir/` cannot; and a path with a line break is REFUSED BY NAME rather than mis-hashed, because
the count and the digest are read from two listings and a name one of them mangles would make the two
halves describe different sets. It is FULL 64 hex and not a 16-hex prefix: the prefix exists so the
record and the `testenv.stamp.diff` label say one string, and nothing labels an image with this value —
the reason is written where the choice is. `decideMode()` now reads the DIGEST and not only the count (a
count can sit at 1 while the file behind it is edited, and those new bytes would otherwise be certified
as committed); the count stays in the verb's sentence. THREE REAL VALUES, taken this session: clean
`sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`; one untracked `notes.txt` =
`first bytes\n` → `sha256:13854a0219e44017695afbbcdb2770f29d999b398dfb1e87094a0396f5ec1ae0`; the SAME path
rewritten to `completely different bytes\n` → `sha256:5174fa2b52efd91d543a4ef67293aa352ca3ce1581a9dde4a676120c82dfed08`,
with `untracked` 1 → 1 and `diffHash` `sha256:e3b0c44298fc1c14` → unchanged. That third pair is the case a
count cannot see, and it is now a committed test on a scratch repository.
D2 — THE MACHINERY RULE IS EQUALITY. `scripts/citation.mjs`'s check 4 refuses unless `record.tool.commit`
EQUALS this core's HEAD. `ancestryOf()` became `machineryOf()`: no `merge-base`, and no page or code line
calls the rule an ancestry rule. The word SURVIVES only where it names the rule that was REPLACED — this
entry's own reason sentence, `citation.mjs`'s docblock, the citation page's "an ancestry rule would let a
later commit …", and the scratch-repository case whose POINT is that contrast (the corrected wording is in
the Round-2 addendum at the end of this entry). The refusal, verbatim: "the record was written by THIS machinery at <sha>,
and the machinery here is now a DIFFERENT sha, <head> (<detail>): a record cannot outlive the code that
produced it, so this one may not be cited here". The sha guard still runs BEFORE git, still reports
`(not read)` for a value it never read, and the injection case still proves it. The reason is in the code
and on the page: under an ancestry rule a later commit that rewrites what the machinery does leaves every
earlier record citable, and this repository was shut down once for a certificate outliving the machinery
that produced it. One equality, one refusal naming both shas — no "these paths changed" analysis, which
would be an opinion about change instead of a fact about identity.
D3 — THE PAIR IS THE THIRD TREE. `certify` records `pair` as a TOP-LEVEL field and not a third element of
`components`, because `components` is the two trees whose drift check is LOCAL-ONLY-only while the pair is
compared in BOTH modes: one array could not state either rule. It is resolved by `resolvePairRoot()`
joined onto this root and recorded in a component's shape. `PAIR_EXCLUDED_PATHS = ["evidence"]` leaves the
tool's own output out of the pair's untracked listing, tracked diff and changed paths — asserted in code,
on the certify page, and in the record's own prose: "EXCLUDED from this identity: evidence/ — this tool
writes this very record there, so if those bytes counted, writing record #2 would invalidate record #1 and
every feature would poison the next". MEASURED ON THE LIVE PAIR: with the exclusion `head
aca520b6c33c8ec6d7f307b19105dbeaaea3b03e`, branch `initial`, `dirty: false`, `changed: 0`, `untracked:
0`, digest `sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`; WITHOUT it the same
tree reports `untracked: 4` and `sha256:f31d758c3b133bea6571bfbbf28c3281894b7814d7aab56a8c5590c925d63c6d`
(the two records and their two pages). Schema bumped to `testenv/certificate/v2`, because the subject
gained a third tree; a v1 record is refused by ONE sentence that says what changed and what to do.
`notCovered` gained `three-trees` as a SIXTH entry.
THE PAIR'S TWO v1 RECORDS ARE STILL THERE, untouched — `evidence/two-agents/certificate.json` and
`evidence/two-agents-clean/certificate.json` from L14 — and are now REFUSED rather than compared. Through
the only entry point: `./bin/testenv citation --certificate …/evidence/two-agents/certificate.json` →
**exit 1**, `REFUSED 1. … carries schema 'testenv/certificate/v1', and a testenv/certificate/v1 record
describes TWO trees: this format's subject gained a THIRD tree (the pair, where the case and therefore the
assertion live), so that record cannot be compared with three — re-certify the feature with this machinery
to write a 'testenv/certificate/v2' record`, then `citation: REFUSED - …` and the CLI's `That is exit 1,
not 2: your input was valid and the recipe ran.` Nothing was deleted and nothing hand-edited: the live
proof run displaces them with `--replace`.
THE TWO SMALLER FIXES. (1) `--sha256` accepts the BARE 64-hex value AND the `sha256:`-prefixed one: the
prefix is normalised before the comparison, and a real mismatch prints the value given, the value it reads
as, and the file's own hash. The old refusal printed ONE hash twice (`--sha256 <hex> does not match … whose
sha256 is sha256:<hex>`) and the base probe reproduced that sentence verbatim. (2) `certify --help` and the
record's prose both say the subject is THREE trees.
RED, OBSERVED, BECAUSE THE BEHAVIOUR CHANGED. ONE probe file (`/tmp/odd-red/probe.test.mjs`, outside every
repository, removed after the run) imports nothing the base does not export — the renamed rule is reached
through a fallback — so a failure is a BEHAVIOUR failure and never a missing import. The same file ran in
two copies of `scripts/`: `git archive f7ee772 scripts` → **7 tests, 0 pass, 7 fail, exit 1**; this working
tree → **7 tests, 7 pass, 0 fail, exit 0**. The decisive base failures, quoted: P1 "the identity carries an
untracked digest at all" (`'undefined' !== 'string'`); P2 a clean tree has no DEFINED digest to compare;
P3 the pair's `untracked` 0 → 1 and its digest moving under the tool's own output; P4 "the format id moved
with the subject" (the base `SCHEMA` was v1, so its own records were the current shape); P5 "the rule must
be an EQUALITY, so this answer must be NO" on a HEAD one commit PAST the record's — with
`merge-base --is-ancestor` asserted to SUCCEED first, so the fixture proves the old rule permitted it; P6 a
publishable record whose pair moved answered `PASS 1..` and `CITATION`; P7 the self-contradictory check-2
sentence above. GREEN, after: the same probe 7/7 and the suites —
`node --test scripts/certify.test.mjs scripts/citation.test.mjs scripts/surface-sentences.test.mjs` →
**65 tests, 65 pass, 0 fail, exit 0** (certify 31, citation 31, surface-sentences 3);
`TESTENV_PACK=… node --test scenarios/lib/lane.population.test.mjs` → **6 tests, 6 pass, 0 fail, exit 0**.
PRESERVE: the cases the change touched but was not asked to change still pass (the flag-table pin, the
CLI's 1-vs-2 line, the displacement pair and its untouched bytes, the artifact finder, `up`/`scenario`/
`down` parsing), and the differential probe above is the same check for the shared helpers: it compares
the identity and the citation helpers on BOTH trees, field by field, instead of trusting one run.
ONE ENVIRONMENTAL FACT, REPORTED AS FOUND RATHER THAN AS EXPECTED: `node scripts/repositories.mjs
provenance` (with `TESTENV_PACK`) exited **0** this time, `provenance: OK — 2 component(s) match the
manifest in working-tree mode`, because the frontend is CLEAN right now (both products at
`d5173379…` detached and `eb5a430c…` on `main`, `dirty=no changed=0 untracked=0`). The standing finding
L14 recorded — it exits 1 while the frontend is deliberately dirty by manifest — is a fact about that
dirty state and not about this change; the block's TEXT is byte-identical to before, and the new
`untrackedDigest` appears in the STRUCTURED view only (`provenance --json`), so a reader of the human
block sees the same seven facts per component plus nothing.
TWO INSTRUCTIONS COLLIDED WITH THE REQUIREMENTS, AND THE REQUIREMENTS WON — recorded because a reader of
this feature's own limits list would otherwise find a lie inside it. (i) The assignment said to keep the
five `notCovered` ids AND texts; D1 makes the fifth FALSE word for word (it said the identity binds only
the presence and count of untracked paths, and that a record "stays citable" through an edit to an
already-untracked file). The ID is kept — it is the stable contract — and the TEXT now states what IS
bound (`untrackedDigest`: content, sorted path and blob-sha pairs) and what is still not (a file's MODE
and timestamps). A limits list that states a closed hole is worse than no limits list at all. (ii) S3(d)
said "the number the decision reads" was the count; D1's own sentence says the decision reads the digest,
so that clause was amended rather than left contradicting the mode decision it describes. Nothing else
outside S1/S5c/S15/S6 was rewritten, and no other `S#` changed meaning.
RISK, stated rather than mitigated: item 3 (the record format is a contract others consume — v2 now, and
"machinery moved" became stricter, so records that were citable yesterday are not today: the pair's own
two records are the first casualties) and item 6 (a comparison that looks right and compares the wrong
field is exactly the defect D1 and D3 remove). THE COST IS NAMED, NOT HIDDEN: a PUBLISHABLE record now
stops being citable when the PAIR moves, so it must be re-certified — that is what binding the assertion
costs, and an unbound assertion was the alternative. Counterweights taken: the base probe IS the green
probe, one file, two trees; the `--sha256` sentence was read out of the base run instead of described;
the pair's exclusion was measured on the LIVE pair (4 → 0) and not only on a fixture; and the record's
prose was read from a written `certificate.txt`, not from the composer.

ROUND 2, AFTER THE INDEPENDENT VERIFICATION (same work unit, still NOT committed). The verifier returned
every D1/D2/D3 requirement met, nothing bypassable and no false sentence on the two verb pages, plus three
advisories; two of them were sentences that were not true of the code, so they were FIXED rather than noted.
  * THE AUDIT L15 ITSELF FAILED. Three comments in `scripts/citation.test.mjs` still called the equality
    check "the ancestry check" (the docblock's injected-reader paragraph and the scratch-repository section
    header). They now say what the code does — "the machinery check — an EQUALITY between the record's
    `tool.commit` and this HEAD" — and the section header reads "the real machinery check (an EQUALITY with
    this HEAD)", while the CASE keeps its contrast by name: "one commit later (an ancestry rule would have
    permitted it)". `grep -rn 'ancestry\|ancestor' scripts/` now returns TEN hits, and every one is
    legitimate: `citation.mjs:29-30` (the reason the equality replaced it), `cli.mjs:197` (the same reason on
    the page), `citation.test.mjs:31/622/648` (the contrast the case exists to prove), `citation.test.mjs:639`
    and `:647` (the literal git command `merge-base --is-ancestor` that the case RUNS to prove the old rule
    would have said YES), `citation.test.mjs:652` ("though it is an ancestor of it" — a fact about the
    fixture's history), and `citation.test.mjs:768` (an assertion that the PAGE never calls the rule
    ancestry). No stale name is left, and the claim in D2 above is corrected here rather than left standing.
  * A FALSE JUSTIFICATION, CORRECTED IN `scripts/repositories.mjs`. `untrackedDigestOf`'s docblock said the
    COUNT "is read from the newline-separated listing" while the code reads the SAME `-z` listing for both
    (`untrackedPaths(dir, excludePaths).length`). The docblock now says exactly that — one listing, one set
    — and states why the refuse-by-name rule SURVIVES anyway: the identity also publishes `changedPaths`
    from newline-separated `git status --porcelain` and prints paths as lines in the record's page, so a name
    with a line break would be ambiguous THERE while exact in these two fields. The refusal is about the
    identity's other outputs, not about git's ability to carry the path, and the comment now says so.
  * UPPERCASE HEX. `normalizeSha256` lowercases the hex as well as accepting the optional prefix, because a
    sha256 is a hex value and its case does not change it: `--sha256 1BC38700…` was refused as a mismatch
    against the same value in lowercase. The refusal sentence now says "(the `sha256:` prefix is optional
    and the hex case is ignored)", and the PASS line repeats it whenever the value had to be normalised. The
    citation PAGE was deliberately left byte-identical (its own line, "with the `sha256:` prefix optional
    and normalised first", is still true and `scripts/cli.mjs` has the same diffstat as round 1), because
    round 2's job on the page was to confirm it did not move.
  * THE TWO REGRESSION CASES THE VERIFIER HANDED BACK are committed tests now, in exactly the assertions it
    measured: the line-break path is refused BY NAME (the sentence starts with the component and carries the
    JSON-quoted `"bad\\nname.txt"`, the same tree identifies once the path is removed, and the case asserts
    FIRST that git's `-z` listing DOES carry it — so the refusal is the identity's); and the COUNT and the
    DIGEST describe ONE set — the case reads git's own `-z` listing minus `excludePaths` independently,
    asserts the count is that listing's length, RECOMPUTES the digest from the same (path, blob-sha) pairs,
    then shows a file inside the excluded directory moving neither field and a file outside it moving both.
    RED, observed on the base tree with the same probe (`git archive f7ee772 scripts`): **2 tests, 0 pass,
    2 fail, exit 1** — at base the line-break path is silently counted as two paths and no digest exists.
    GREEN on this tree: **2 of 2**, and the suites with the new cases:
    `node --test scripts/certify.test.mjs` → **33 tests, 33 pass, 0 fail, exit 0**;
    `node --test scripts/citation.test.mjs` → **31 tests, 31 pass, 0 fail, exit 0**;
    `node --test scripts/surface-sentences.test.mjs` → **3 tests, 3 pass, 0 fail, exit 0**;
    `TESTENV_PACK=… node --test scenarios/lib/lane.population.test.mjs` → **6 tests, 6 pass, 0 fail, exit 0**;
    `./bin/testenv citation --certificate …/evidence/two-agents/certificate.json` → **exit 1**, the same v1
    migration sentence; `./bin/testenv citation --help` → **exit 0**, 30 lines, EQUALS / BOTH modes / third
    tree sentences unchanged. The uppercase change adds no new case of its own: it is asserted inside the
    case that already owns the `--sha256` rule, four spellings (`<HEX>`, `SHA256:<HEX>`, `sha256:<HEX>`,
    `SHa256:<hex>`), each exit 0 and each PASS 2 naming the ignored case.

L16 — THE FINAL LIVE PROOF AT `5fc3075`, OVER v2, AND THE THREE REFUSALS MEASURED END TO END. Every
number in this entry was taken fresh at head `5fc3075e52798d8f0e6d92e6b73934b354cec459` (`initial` =
`9109ad3`), and nothing from L12 or L14 was reused: `--replace` displaced both of those runs' records, so
their evidence is history rather than a citation. Every `./bin/testenv` invocation carried
`TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` (S10).
THE UNCOMMITTED-WORK SHAPE WAS THE REAL ONE THIS TIME, not two tracked edits. Backend: ONE tracked edit,
`// testenv T4 working-tree proof: one harmless uncommitted line, reverted before the clean run.`
appended to `packages/wiki/src/dimensions/index.ts` — DIRTY-BY-TRACKED-EDIT (`M`, 1 insertion,
`dirty=yes changed=1 untracked=0`). Frontend: a NEW UNTRACKED FILE, `web/PROOF-UNTRACKED.md`, two lines —
UNCOMMITTED-BY-UNTRACKED-PATH, with `git diff --stat` EMPTY, so its identity is `dirty=no changed=0
untracked=1` and its tracked `diffHash` is the CLEAN constant. That asymmetry is the two-agent case in
one measurement: one agent changed a tracked file, the other added a file no commit carries, and v2
describes both without inventing a commit.
WORKING-TREE RUN: `./bin/testenv certify --feature two-agents --working-tree --replace` → **exit 0**,
`mode working-tree (LOCAL-ONLY)`, `publishable: false`, record
`sha256:ebf8a129670e862d15d763cb96cd65d333308b3880b4ac929ca245747885a321`. The plan printed the FRONTEND
as `dirty=no changed=0 untracked=1 diffHash=sha256:e3b0c44298fc1c14` and the PAIR as the third tree
`head=aca520b6c33c8ec6d7f307b19105dbeaaea3b03e branch=initial dirty=no changed=0 untracked=0
diffHash=sha256:e3b0c44298fc1c14 (the THIRD tree; evidence/ excluded because this tool writes it)`; the
stamps phase proved `testenv/llmwiki:local diff=sha256:3624519a527cb257` and
`testenv/agentdoc-server:local diff=sha256:e3b0c44298fc1c14`, each equal to the record's identity for that
component, and the lane ran the PAIR's case 3/3 with the report at the CORE's
`artifacts/20261214T204309Z/scenario-all-junit.xml`.
PROVED BY READING THE RECORD, not by trusting its prose: **three trees** (`components[backend,
frontend]` plus a top-level `pair` object); the pair's `untracked=0` with `untrackedDigest` = the CLEAN
constant `sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`, which is exactly
what "its own `evidence/` is EXCLUDED" buys — the tool writes these very files into that tree and they
still do not count; `untrackedDigest` present on **all three** identities; frontend
`untrackedDigest sha256:d0af89c3601486ef565b8cc5303a9b9a38e042c13a6f50c1fb8319174f70a327`, NOT the clean
constant, while its `diffHash` IS the clean constant — the content of an untracked path being the only
thing that carries those bytes; and the **sixth** `notCovered` id, `three-trees`, beside
`untracked-contents` whose text now states the LIMIT (mode and timestamps are still not bound).
CITATION on it, in order: no flag → **exit 1**, `PASS 1..4` then `REFUSED 5.` naming LOCAL-ONLY and
whose flag it is; `--local-only` → **exit 0**, `PASS 6. both components' current tree identities match
the record, and so does the pair's — which is compared in BOTH modes`, `citation: CITABLE`.
REFUSAL 1 — AN EDIT TO A FILE THAT IS ALREADY UNTRACKED (the hole D1 closed). `web/PROOF-UNTRACKED.md`
was REWRITTEN with different bytes at the SAME path, adding and removing nothing, so `head`,
`dirty=no`, `changed=0`, `untracked=1` and `diffHash` all stayed IDENTICAL. Measured with the module
itself (`treeIdentity`, read-only): before `untrackedDigest sha256:d0af89c3…70a327`, after
`sha256:81eb83749855e43a1f4aedd2def5ce0af2329ad1c1320be2841f9d686739760f` — the COUNT cannot see this and
the digest does. `citation --local-only` → **exit 1**, `REFUSED 6. frontend: untrackedDigest was
sha256:d0af89c3…70a327 in the record and is now sha256:81eb8374…39760f …`.
BEFORE D1 THIS ANSWER WOULD HAVE BEEN `citation: CITABLE` — head, diffHash and the untracked count were
all unchanged, so a v1 comparison would have passed and called bytes that had moved citable. That is the
lie this unit removed, stated as the one line it is.
REFUSAL 2 — ONE BYTE IN THE PAIR'S CASE FILE (the hole D3 closed), and it refuses in PUBLISHABLE mode
with NO flag. The case `scenarios/frontend-ingest-agrees-with-backend.test.mjs` had exactly one
character changed inside a comment (`THE ONE SCENARIO.` → `THE ONE SCENARIO!`), `git diff --stat` showing
`1 file changed, 1 insertion(+), 1 deletion(-)`. `citation` on the publishable record → **exit 1**,
`REFUSED 6. pair: diffHash was sha256:e3b0c44298fc1c14 in the record and is now sha256:f9204d74bf4946e9 —
the pair is where this record's ASSERTION lives, so it is compared in BOTH modes: a component's commits
still exist wherever the trees went, but the case the certificate is about must not have moved`. Restored
with `git checkout -- scenarios/frontend-ingest-agrees-with-backend.test.mjs`; the pair's status went
back to ONLY `?? evidence/` with HEAD still `aca520b6c33c8ec6d7f307b19105dbeaaea3b03e`, and the same
citation returned **exit 0, CITABLE** — so the refusal was that byte and nothing else.
REVERT, AND THE SUBJECT IS GONE (proof c of S13, v2): backend `git checkout --
packages/wiki/src/dimensions/index.ts` (exit 0) and the frontend's own proof file DELETED
(`rm web/PROOF-UNTRACKED.md`, exit 0 — authorized for this proof only, because the file is this proof's
own creation). Both `git status --short` EMPTY; backend `d5173379e8be41eb2ea8055755f735b78e8e915b`
detached, frontend `eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5` on `main`; reflogs untouched, so no branch
moved. `citation --local-only` on the working-tree record → **exit 1**, `REFUSED 6.` naming THREE
differences at once (`backend: diffHash was sha256:3624519a527cb257 … now sha256:e3b0c44298fc1c14;
frontend: untracked was 1 in the record and is now 0; frontend: untrackedDigest was sha256:d0af89c3…
now sha256:e3b0c44298fc1c14…`). EVEN THE HUMAN'S FLAG CANNOT MAKE IT CITABLE once the bytes it describes
are gone.
CLEAN RUN, v2: `./bin/testenv certify --feature two-agents-clean --replace` → **exit 0**, `mode
committed`, `publishable: true`, record
`sha256:bc8dde0c11422c8a1f4093580b036953a44b6a366f167220b2a7b4c090611431`, both components
`dirty=no changed=0 untracked=0 diffHash=sha256:e3b0c44298fc1c14` and the pair likewise; the stamps phase
proved `diff=sha256:e3b0c44298fc1c14` on both component images, and the lane ran the pair's case 3/3
(`artifacts/20261214T204443Z/scenario-all-junit.xml`). `citation` on it with NO flag → **exit 0**:
`PASS 6. no component drift check applies: this record is publishable … — but the PAIR is compared in
BOTH modes, because the pair is where the assertion lives, and it matches the record: pair head
aca520b… diffHash sha256:e3b0c44298fc1c14 untracked 0 untrackedDigest sha256:e3b0c442…b855`,
`citation: CITABLE`. The asymmetry the block states in words is the one measured in refusal 2.
THE THIRD REFUSAL IS THE LEAD'S TO DEMONSTRATE, AND THE FACT IS MEASURED HERE: both records carry
`tool.commit 5fc3075e52798d8f0e6d92e6b73934b354cec459`, `git rev-parse HEAD` is the same sha, and
`git merge-base --is-ancestor 5fc3075 HEAD` → **exit 0 (YES)**. So under the OLD ancestry rule this fact
ALONE would have kept both records citable; under the EQUALITY rule D2 introduced, any commit on this
branch — the Lead's close-out commit included — makes check 4 refuse, with a sentence saying which
commit is not this HEAD. NO commit was made by this unit: `git log --oneline -1` still prints
`5fc3075`, and `git commit`, `git add`, `git stash` and every branch operation were not run anywhere.
FINAL STATE: core `5fc3075` on `feat/certify-working-tree` with ONLY this document modified;
`git log --oneline initial..HEAD` prints `5fc3075`, `f7ee772`, `24dc490`, `c2a96a6`, `b5bc442`, `243e3bb`;
pair HEAD `aca520b6c33c8ec6d7f307b19105dbeaaea3b03e` with `?? evidence/` as the whole of its status;
backend `d5173379…` detached CLEAN; frontend `eb5a430c…` on `main` CLEAN; main checkout `9109ad3` on
`initial` CLEAN. `evidence/` holds exactly TWO feature directories, each a `certificate.json` +
`certificate.txt` pair, and both `.json` files carry `schema: testenv/certificate/v2`:
`two-agents` → `ebf8a129…a321`, `two-agents-clean` → `bc8dde0c…1431`.
WHAT WAS NOT EXERCISED HERE, named rather than implied: S2's stamp-MISMATCH refusal and its
two-distinct-stamps variant (still unreachable through `./bin/testenv`, because `up --build` re-stamps
before `stamps` reads); `S14`'s byte-identical no-op branch (the displacement it guards was measured in
L14, not re-run here); the v1→v2 MIGRATION refusal itself (the two v1 records were on disk when this
unit started, and they were displaced with `--replace` rather than cited-and-refused, so the migration
sentence was NOT driven in this run); and the machinery refusal of check 4 (left to the Lead, whose
close-out commit is the intended trigger, and the ancestry fact above is the input it needs).
ONE IMPERFECTION, UNCHANGED AND STATED: both v2 records' `images[]` still list `testenv/llmwiki:local`
twice, because `llmwiki` and `migrate-llmwiki` are two services rendering one tag; `certificate.txt`
prints the same line twice for the same reason. Also worth one line, because it is a real asymmetry a
reader will hit: `scripts/certify.mjs plan` prints `2 declared component(s) resolved` and then THREE
identity lines (the pair is the third tree), so the count sentence describes the manifest and not the
subject; it is prose, not a wrong fact, and it is recorded here rather than silently fixed outside T4's
surface.
EVERY COMMAND WITH ITS EXIT CODE, in order (all `./bin/testenv` calls with `TESTENV_PACK` exported):
`git status/rev-parse/branch/log` on the four repositories (0) · backend one-line append (0) ·
`git status --short` + `git diff --stat` (0) · frontend file creation (0) · `git status --short` +
`git diff --stat` (0) · `./bin/testenv certify --feature two-agents --working-tree --replace` (0) ·
`cat` of both record files (0) · `citation` no flag (**1**) · `citation --local-only` (**0**) ·
rewrite of the untracked file (0) · `git status --short` + `git diff --stat` (0) ·
`node scripts/repositories.mjs provenance` (0) · `node --input-type=module` module read of
`treeIdentity` (0) · `citation --local-only` (**1**, refusal 1) · `git checkout --` on the backend (0) ·
`rm web/PROOF-UNTRACKED.md` (0) · `git status --short` both + HEADs + reflogs (0) ·
`citation --local-only` (**1**) · `./bin/testenv certify --feature two-agents-clean --replace` (0) ·
`cat` of both record files (0) · `citation` no flag (**0**) · `ls scenarios/` + `sed -n` (0) ·
one-byte `sed -i` in the pair's case (0) · `git -C pair status --short` + `diff --stat` (0) ·
`citation` no flag (**1**, refusal 2) · `git -C pair checkout --` (0) · `git -C pair status --short` +
`rev-parse HEAD` (0) · `citation` no flag (**0**) · `git rev-parse HEAD` (0) ·
`git merge-base --is-ancestor 5fc3075 HEAD` (0) · record `tool.commit` comparison (0) · `ls -la` of
`evidence/` and both feature dirs (0) · `sha256sum` both records (0) · schema read (0) · final state
reads on the four repositories (0). Scratch logs live in `/tmp/t4-proof3/` (`wt.log`, `clean.log`),
outside every repository.
NO STEP FAILED for environment reasons: the lane was already up and healthy, `frontend_test` was still
present in the persisted volume, and no repair of any kind was needed or performed.

L17 — THE FEATURE IS CLOSED. The subject stopped moving at `5fc3075e52798d8f0e6d92e6b73934b354cec459` —
the D unit: three trees, `untrackedDigest`, the equality rule, the v2 schema — and the commit that carries this
entry follows it. SIX WORK UNITS, each mapped to the task it closed, the SHAs read out of
`git log --format='%H %s' initial..HEAD` in this session rather than typed from memory:
  * T1 → `243e3bbe6e766e915ecb9bf9b0fa4dd2ecfc5f58` `feat(certify): certify a tree identity and refuse an image
    that does not match it`
  * T2 → `b5bc4424852c8caec3f4ea8616478d2b9247cd47` `feat(citation): decide whether a record may be cited today,
    and refuse a stale one`
  * T3 → `c2a96a6397ead69fbb181849fd021029333c2205` `docs: the surface is five verbs, and the sentences that say
    so are now tested`
  * no task → `24dc490787ab0e651ae10cf7f44d707340ad6788` `docs(odd): record the live proof run as the
    pre-rebase smoke` (history: the L12 rewrite, committed so the replay started from a clean tree)
  * no task → `f7ee77232bf3e7cef5c7724223d643d8ea276f61` `chore: integrate the pair-discovered lane with certify
    and citation` (the rebase integration of L13)
  * no task → `5fc3075e52798d8f0e6d92e6b73934b354cec459` the D1/D2/D3 unit
T4 carries no sha by design — a verification writes no bytes — so its row states the verdict and the head it
verified (`PASS`, at `5fc3075`), and T5's row says `this commit`, because a document cannot name the commit that
contains it. Neither is an omission; both are the rule this document set for itself.

THE THREE REFUSALS, each with the command that produced it and its exit code. They are the feature's whole
point: the certificate stops being citable the moment the bytes it describes stop existing, and in each case
the tool noticed on its own, through the only entry point, with `TESTENV_PACK=<pair>` exported (S10).
  (a) AN EDIT TO AN ALREADY-UNTRACKED FILE → REFUSED. The frontend's proof path `web/PROOF-UNTRACKED.md` was
  rewritten at the same path, so `head`, `dirty=no`, `changed=0`, `untracked=1` and `diffHash` were ALL
  unchanged. `./bin/testenv citation --certificate <pair>/evidence/two-agents/certificate.json --local-only` →
  **exit 1**, `REFUSED 6. frontend: untrackedDigest was sha256:d0af89c3601486ef565b8cc5303a9b9a38e042c13a6f50c1fb8319174f70a327
  in the record and is now sha256:81eb83749855e43a1f4aedd2def5ce0af2329ad1c1320be2841f9d686739760f`. A COUNT-ONLY
  identity — the v1 shape — would have answered `citation: CITABLE` on this exact state, and making that answer
  unavailable is the one job this refusal has.
  (b) ONE BYTE IN THE PAIR'S CASE FILE → REFUSED, in PUBLISHABLE mode, with NO flag. `THE ONE SCENARIO.` became
  `THE ONE SCENARIO!` inside a comment (`git diff --stat`: `1 file changed, 1 insertion(+), 1 deletion(-)`), and
  `./bin/testenv citation --certificate <pair>/evidence/two-agents-clean/certificate.json` → **exit 1**,
  `REFUSED 6. pair: diffHash was sha256:e3b0c44298fc1c14 in the record and is now sha256:f9204d74bf4946e9 …`,
  naming the pair as where the ASSERTION lives. Restored with `git -C <pair> checkout -- <case>`; the same
  citation returned **exit 0, CITABLE**, so the refusal was that byte and nothing else.
  (c) MACHINERY MOVED → EXPECTED AND PENDING THE COMMIT THAT CARRIES THIS ENTRY; IT WAS NOT OBSERVED HERE, and is
  written as expected rather than as measured. Both v2 records carry `tool.commit 5fc3075…` and `git rev-parse
  HEAD` is `5fc3075…` too, so the equality rule has nothing to refuse while this document is uncommitted, and
  this unit may not commit to make it happen. The FACT the refusal will rest on IS measured, here and now:
  `git merge-base --is-ancestor 5fc3075e52798d8f0e6d92e6b73934b354cec459 HEAD` → **exit 0 (YES)**. That is
  exactly what the OLD ancestry rule would have accepted, which is why the first reader to run
  `./bin/testenv citation` on either record after the close-out commit will see check 4 refuse — `the record was
  written by THIS machinery at 5fc3075…, and the machinery here is now a DIFFERENT sha …` — while that ancestry
  probe still exits 0.

THE TWO v2 RECORDS AND THE MIGRATION. `evidence/two-agents/` =
`sha256:ebf8a129670e862d15d763cb96cd65d333308b3880b4ac929ca245747885a321`, mode `working-tree`, `LOCAL-ONLY`,
`publishable: false`, subject = backend dirty by one tracked edit, frontend uncommitted by one untracked path,
pair third; `evidence/two-agents-clean/` =
`sha256:bc8dde0c11422c8a1f4093580b036953a44b6a366f167220b2a7b4c090611431`, mode `committed`, `publishable: true`,
three clean identities. Both `.json` files carry `schema: "testenv/certificate/v2"`, and each directory holds the
`certificate.json` + `certificate.txt` pair. The pair's two v1 records from L14 — the two-tree shape — were
DISPLACED with `--replace`, which is the migration this feature actually got: a record citable yesterday is
refused-then-displaced today, and nothing was deleted and nothing hand-edited.

THE INDEPENDENT VERIFICATIONS, named, with the verdicts the Log records. Every one of them was an INTERNAL team
review by another agent in this team, read-only, and NOT one of them a manager approval, a Lead approval or a
user sign-off: no user has signed this feature off, and nothing in this document may be read as carrying that.
  * THE POST-REBASE PROOF (`f7ee772`, L14). The verification that ran against it is the one whose audit caused
  THE INCIDENT below, and NO verdict of it that would stand as a pass is recorded anywhere in this document: L13
  said in so many words that the full proof set was not re-run and that its replacement was the Lead's run, the
  v1 records were then displaced, and the proof was RE-TAKEN over v2 as L16 rather than inherited. The absence of
  a pass is the honest answer here, and it is not a refusal.
  * THE D UNIT (`5fc3075`, L15 round 2). Verdict, quoted: "every D1/D2/D3 requirement met, nothing bypassable and
  no false sentence on the two verb pages", plus three advisories. Two of the three were sentences that were not
  true of the code — three comments still calling the equality rule "the ancestry check", and
  `untrackedDigestOf`'s docblock naming a listing the code does not read — and both were FIXED in that round,
  with the verifier's two handed-back cases committed beside the code they pin.
  * THE RE-VERIFICATION whose verdict is recorded is T1's (L7): it left TWO ADVISORIES, one of them (the `--help`
  sentence omitting the 16-hex prefix) closed by T3, the other (S14's byte-identical no-op branch unit-tested but
  never driven end to end) still open because a close-out may not run the stack. T2's round (L9) and T3's (L11)
  each returned one blocker and handed back a durable case, and both are folded in above. NO re-verification of
  the D unit's round-2 fixes is recorded, so that round, and this close-out, rest on self-verification only.

THE INCIDENT, with its measurements, because the next reader will otherwise repeat it. A verification copied this
worktree as if it were a SANDBOX. A linked worktree's `.git` is a FILE pointing at the live gitdir, so the copy
was not a copy of the repository — it was another door into THIS one — and a `git checkout --detach` run inside
the "sandbox" moved THIS worktree's HEAD, leaving it detached at `f7ee772`. Bounded by measurement rather than by
reassurance: no file was rewritten or lost (the same single modified path, ` M
odd/tasks/certify-working-tree.md`, before and after, so the document's bytes are unchanged — no hash is claimed
here that was not re-taken), and the branch ref was intact at `f7ee772`. Repaired with `git reset --mixed` and
then the authorized `git checkout feat/certify-working-tree` (exit 0); nothing else was repaired and no second
repair was attempted. THE RULE FOR THE NEXT READER: to inspect this tree from outside, copy FILES into a
directory that has no `.git` — `git archive <sha> | tar -x -C "$(mktemp -d)"` copies a tree, while `cp -r` on a
worktree copies a door.

EVERY FAILED, SKIPPED AND NOT-EXERCISED CHECK, by name, so that nothing in this entry reads as more than it is.
  * FAILED, environment, repaired: the FIRST post-rebase `./bin/testenv certify --feature two-agents
    --working-tree` exited 1 before `stamps`, at `make[1]: *** [Makefile:99: up] Error 1` /
    `container testenv-server-1 is unhealthy`, the container's own log saying `database "frontend_test" does not
    exist`. The persisted volume `testenv_agentdoc-pgdata` had been initialised with `POSTGRES_DB=harness_test`,
    postgres creates `POSTGRES_DB` only on first volume init, and `scripts/run-profile.mjs` derives
    `frontend_test` today. Repaired with ONE statement against the stack's own scratch database,
    `CREATE DATABASE frontend_test OWNER agentdocumentor` (exit 0, `harness_test` untouched); no pair compose file
    and no product file was edited to get past it, and the later runs needed no repair at all.
  * NOT EXERCISED: S2's stamp-MISMATCH refusal, and its two-distinct-stamps variant. Structurally UNREACHABLE
    through the only entry point, because `up --build` re-stamps before `stamps` reads and S9 forbids driving the
    phase directly. Unit-tested only, in every run of this feature.
  * NOT EXERCISED, AND NOW COVERED ELSEWHERE: S3(d)'s untracked-only case as a standalone probe was never run on
    its own. The state itself is no longer a gap in the live evidence — L16's working-tree run put the FRONTEND in
    exactly it (`dirty=no changed=0 untracked=1 diffHash=sha256:e3b0c44298fc1c14`) and refused on it after the
    revert — but the isolated probe the plan asked for does not exist.
  * NOT EXERCISED: S14's byte-identical no-op branch. Unit-tested; never driven end to end, because reaching the
    displacement check needs the docker stamps and a second identical run against an unchanged tree.
  * NOT EXERCISED: the v1→v2 MIGRATION refusal itself. The two v1 records were on disk when the D unit started and
    the live proof DISPLACED them with `--replace` rather than citing and refusing them, so the migration sentence
    rests on L15's unit run (exit 1, the sentence quoted there) and on its test, not on the final run.
  * NOT EXERCISED HERE: refusal (c) above. Expected, with its premise measured.

THE OPEN FINDINGS A LATER UNIT MUST NOT LOSE, each in one sentence, none of them fixed by this unit.
  (i) The running `server`/`web` containers referenced EARLIER image ids than the clean record names, because
  compose reported them `Running` and did not recreate them — the frontend BYTES were identical, so no certificate
  is false, but `up --help`'s sentence that the process that starts is the code in the checkout is optimistic for
  a service compose declines to recreate, and `certify` compares image LABELS and never the running container's
  image id. (Reported to this close-out; it was not previously in this document.)
  (ii) `node scripts/repositories.mjs provenance` exits 1 while the frontend is deliberately dirty, because the
  pair's manifest declares `require_clean: true` for the frontend, while `certify --working-tree` — the verb built
  for exactly that state — is unaffected.
  (iii) Both v2 records' `images[]` list `testenv/llmwiki:local` twice, because `llmwiki` and `migrate-llmwiki` are
  two services rendering one tag; the facts are right and the array is redundant.
  (iv) "the pair's `evidence/`" is written `<pair>` in the earlier entries and the pair path is never spelled in
  code (S4 derives it, which is correct) — fine, but the pair MOVED TWICE during this work for reasons outside the
  feature (`fd5c8bd` → `aca520b`), so a reader resolving `<pair>` today must not assume it sits where the first run
  found it.

WHAT THIS ENTRY CORRECTS, WITHOUT EDITING HISTORY. The Log is append-only and auditable, so no earlier entry was
rewritten, and every count stated in one is HISTORICAL. THE CURRENT COUNTS, as last measured at `5fc3075` (L15
round 2), stated here ONCE: `node --test scripts/certify.test.mjs` → 33; `scripts/citation.test.mjs` → 31;
`scripts/surface-sentences.test.mjs` → 3 (67 in the one command); `TESTENV_PACK=… node --test
scenarios/lib/lane.population.test.mjs` → 6. Every other number in L5 (22, then 24, then 25), L9 (26 and 25), L10
(25 and 28), L13 (26, 28, 3, 6), L15 (65 = 31+31+3, before that unit's round 2 added its two cases) and in the T5
ROW above (65) was true when written and is not this tree's count now; the row is left as written and this
sentence is the current one.
TWO RULES ARE DESCRIBED SOMEWHERE IN THIS DOCUMENT AS CURRENT AND ARE NOT; both were superseded by amendment, and
the places that state them are named rather than edited. (1) S1's ORIGINAL identity was a COUNT of untracked
paths: L1 carries that wording verbatim, because L1 is the commission as it was given, and L9's "FINDING FOR THE
MANAGER" plus the `untracked-contents` text it produced describe the hole that count left open. S1 as amended
binds the CONTENT through `untrackedDigest`, D1 closed the hole, and the `notCovered` text now states what is
still unbound — a file's mode and its timestamps. (2) S5(c)'s ORIGINAL rule was ANCESTRY: L1 again verbatim, and
L12's 13a ("It did NOT refuse, and that is correct under the ancestry rule S5(c) states") and L14's 13a/13b
("the honest answer under an ancestry rule") state the old rule as the current one. S5(c) as amended is an
EQUALITY, D2 made it so, and refusals (a)/(b) above plus the pending (c) are what the equality buys: an empty
descendant commit — the exact case L12 and L14 measured as CITABLE — now refuses. The pair as a third identity
(S15, D3) likewise supersedes the "two components" of L1 and of S1's first sentence, which L1 still says because
it is the commission's own words.

FINAL STATE OF THE CLOSE-OUT: core `5fc3075` on `feat/certify-working-tree`, with ONLY this document modified
and `git log --format='%H %s' initial..HEAD` printing the six commits named at the top of this entry;
`git merge-base --is-ancestor 5fc3075e52798d8f0e6d92e6b73934b354cec459 HEAD` exit 0. No code, no test, no
`Makefile` recipe, no pair file and no product checkout was touched by this unit, and no commit was made by it:
the commit carrying this entry is the Lead's, and it is the one that makes refusal (c) observable.

L18 — D4, THE LAST CODE UNIT, AND THE DEFECT THAT MADE IT NECESSARY: A RECORD COULD NOT SURVIVE ITS OWN
PUBLICATION. One work unit, NOT committed; every number below was observed in this session at head
`1b793382c9a03c1069d0ce4989ff9ccfb7744af9` (`git rev-parse HEAD`), and every `./bin/testenv` invocation
carried `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` (S10). No row of `## Tasks` was
touched: there is no `T#` row for this unit and this entry is where it is recorded.
FIRST, BECAUSE L17 LEFT IT OPEN AND THIS ENTRY IS ITS OBSERVATION, NOT A REWRITE OF L17: L17 recorded refusal
(c) (machinery moved) as EXPECTED AND PENDING the close-out commit. It has now been OBSERVED. At core HEAD
`1b793382c9a03c1069d0ce4989ff9ccfb7744af9`, the machinery AS IT WAS at that commit (the v2 `citation.mjs`,
taken from `git archive 1b79338` into a scratch directory outside every repository) judging the pair's own
`evidence/two-agents/certificate.json` returns **exit 1** with
`REFUSED 4. the record was written by THIS machinery at 5fc3075e52798d8f0e6d92e6b73934b354cec459, and the
machinery here is now a DIFFERENT sha, 1b793382c9a03c1069d0ce4989ff9ccfb7744af9 (it is not this checkout's
HEAD): a record cannot outlive the code that produced it, so this one may not be cited here` — while
`git merge-base --is-ancestor 5fc3075e52798d8f0e6d92e6b73934b354cec459 HEAD` still exits **0 (YES)**. That
is exactly the pair of facts L17 predicted, measured rather than restated.
THE DEFECT A PRE-FLIGHT FOUND BEFORE ANY COMMIT, and it is fatal to the whole feature as D3 left it. Both
v2 records name `pair.head = aca520b6c33c8ec6d7f307b19105dbeaaea3b03e`, and `citation`'s check 6 compared the
pair on `head`, `diffHash`, `untracked` and `untrackedDigest` in BOTH modes. THE DIAGNOSIS IS ONE SENTENCE:
this tool writes its record INTO the pair repository, so COMMITTING the record moves the very head the record
is compared against — and THERE IS NO FIXPOINT, because re-certifying would write a record naming the
PRE-commit head and committing that record would move it again. A record that cannot survive being written
down is not a record. The `evidence/` exclusion had been applied to the pair's tracked diff, its untracked
listing and its changed paths for exactly this reason and was NOT applied to `head`, which is the field that
saw the commit.
DROPPING `head` WAS REJECTED, and the reason is the half a reader will want: a COMMITTED rewrite of the pair's
case file leaves the pair CLEAN — empty tracked diff, empty untracked set, the clean digest — so a comparison
of the other three fields would answer "the bytes have not moved" about an assertion that changed. `head`
matters because it is what pins a clean tree's CONTENT; the problem is not that it is the wrong fact, it is
that the COMMIT SHA is the wrong SPELLING of it for a repository this tool writes to.
THE FIX. (1) `scripts/repositories.mjs` exports `headTreeHash(dir, {excludePaths, name})`: the sha256, written
`sha256:<hex>`, of the bytes of git's own `ls-tree -r --full-tree HEAD -- .` listing for the paths that are not
excluded — each entry carrying mode, type, object sha and path, in git's own order, with the KEPT ENTRIES
JOINED BY A NUL BYTE — and `treeIdentity()` carries it
on every identity. The code states why the field exists rather than `head` (a component's head is a stable fact
about a tree this environment never writes to; the pair's is not, for the reason above). The assignment's
literal pathspec COULD NOT BE COMPOSED: `git ls-tree -r --full-tree HEAD -- . ':(exclude)evidence'` answers
`fatal: :(exclude)evidence: pathspec magic not supported by this command: 'exclude' (mnemonic: '!')` — measured
before anything was written — so the exclusion is applied to git's own `-z` listing instead: same entries, same
order, NUL-framed so a path containing a line break cannot make two different trees serialise alike. THE
SEPARATOR IS PART OF THE VALUE, which the independent verification measured: on the live pair the same 56
entries NUL-joined answer `sha256:204bd952bec18cf11b327c1a13e3fbe806f53baa427890a300f58fb5fa1a21d9`, and
NEWLINE-joined answer a different digest — so an earlier version of this entry and of S15g that said "one entry
per line" described a hash neither the record nor the code carries. Both sentences now say what the code does;
no code changed for it, because both sides of the comparison already call one function. A
directory that is not a checkout, whose HEAD cannot be read, or that does not exist is a REFUSAL naming the
directory, because a digest of nothing would compare EQUAL to another unreadable tree. (2) `scripts/certify.mjs`
moves `SCHEMA` to `testenv/certificate/v3` (the pair's identity changed MEANING, from the commit to its
content) and declares BOTH comparison rules where the format lives —
`COMPONENT_COMPARED_FIELDS = [head, diffHash, untracked, untrackedDigest]` and
`PAIR_COMPARED_FIELDS = [headTreeHash, diffHash, untracked, untrackedDigest]` — with `pair.head` KEPT and
annotated in the record as `headInformational` (the sentence: printed for a human and NEVER compared, because
this tool publishes records INTO the pair and a record must survive its own publication) plus
`comparedFields`. `SCHEMA_V1` is DELETED: a per-version sentence is exactly what d. now forbids.
(3) `scripts/citation.mjs` compares the pair on those four fields and never on `head`, `compareIdentities()`
takes the field list (defaulting to the component rule), every pair refusal carries the rule in words ("the
pair is compared by its CONTENT — headTreeHash, diffHash, the untracked count and untrackedDigest — and NOT by
its head, because this tool publishes records INTO the pair: committing one moves that head, and a record must
survive its own publication"), and the two schema branches became ONE GENERIC MIGRATION REFUSAL, observed live
below. The TWO LISTS ARE CONSTANTS rather than a reader of the record's own `comparedFields`, because a record
is a file this program did not write: the rule that decides which fields are compared belongs to the reader,
and the record carries the same lists so a human is told what the citation will do — not so the citation can be
told what to do.
RED, OBSERVED, PER CASE, BEFORE THE IMPLEMENTATION. Wave 1, the cases that reach the fix through existing
exports only: `node --test scripts/citation.test.mjs` → **35 tests, 29 pass, 6 fail, exit 1**, and every failure
is the defect or the sentence it lacked:
  * the INVARIANT, on a real pair repository — commit the record into the pair and cite it again — failed with
    `a record must survive its own publication: … REFUSED 6. pair: head was 69323dd8260932a44435f2d6f16105268f283d7d
    in the record and is now acdf99a3ace859bf41315ca149ae565eb37bd8e3 …`. One commit, and the record is dead:
    that measurement IS the pre-flight's diagnosis, driven through the program's door.
  * a COMMITTED byte in a tracked case path failed on `The input did not match the regular expression
    /headTreeHash/` — the old refusal named `head` instead (`pair: head was 9a7c1f2e… and is now 0000…`), which
    is the field that must not be compared.
  * the four-field case and the INFORMATIONAL annotation failed the same way (`record.pair.headInformational`
    was `''` and `comparedFields` did not exist).
  * a v2 record was ACCEPTED: `expected a verdict (1), got 0: PASS 1. … carrying schema testenv/certificate/v2`.
  * the citation PAGE failed its new pins (`headTreeHash`, `identity changed`, `survive its own publication`).
Wave 2, the two cases that call the new primitive: `node --test scripts/certify.test.mjs` →
`SyntaxError: The requested module './repositories.mjs' does not provide an export named 'headTreeHash'`,
exit 1 — the capability's absence, the same shape L5 and L8 recorded.
GREEN, AFTER: `node --test scripts/certify.test.mjs scripts/citation.test.mjs scripts/surface-sentences.test.mjs`
→ **73 tests, 73 pass, 0 fail, exit 0** (certify **35**, citation **35**, surface-sentences **3**);
`TESTENV_PACK=… node --test scenarios/lib/lane.population.test.mjs` → **6 tests, 6 pass, 0 fail, 0 skipped,
exit 0**. PRESERVE: the case that already owned refusal (b) — an UNCOMMITTED byte in the pair's case file,
refused through `diffHash` in both modes — still passes and now also asserts `pair: diffHash was`, so the content
rule is proven NOT to have weakened it; the existing pair drift case, the displacement pair, the flag-table pin,
the `--sha256` normalisation, the machinery equality and the untracked-digest cases all stayed green untouched.
THE NEW CASES, in the order they matter: the invariant above; a COMMITTED byte in a tracked case path refuses in
BOTH modes with no flag on the publishable record, and the sentence names `headTreeHash` and never `pair: head
was`; the pair's four compared fields each refuse when they alone move (`diffHash`, `untrackedDigest`,
`untracked`, `headTreeHash`); `pair.head` differing by ONE CHARACTER with `headTreeHash` matching is CITABLE,
which is the assertion that the comparison does not read the head; a v2 record is refused by ONE sentence; and
the primitive's own case: `headTreeHash` ignores a record COMMITTED under `evidence/` (while answering a
DIFFERENT digest for the same tree with the exclusion absent, so the fixture is real), moves for one committed
byte in the case file, moves for a NEW tracked file and for a DELETION, and is REFUSED by name for a directory
that is not a checkout, for a checkout with no commit, and for a path that does not exist.
THE GENERIC MIGRATION REFUSAL, VERBATIM, driven live against the pair's own record:
`REFUSED 1. /home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc/evidence/two-agents/certificate.json carries
schema 'testenv/certificate/v2', and this repository writes 'testenv/certificate/v3' — the subject's IDENTITY
changed between those formats, so a record of that shape cannot be compared with these bytes: re-certify the
feature with this machinery to write a 'testenv/certificate/v3' record`, then `citation: REFUSED - …` and the
CLI's `That is exit 1, not 2: your input was valid and the recipe ran.` — `./bin/testenv citation --certificate
…/evidence/two-agents/certificate.json` → **exit 1**. It names the schema found, the schema written, the change
and the remedy, in one sentence, for ANY older version.
THE FIELD LIST AND THE HEAD, in the one paragraph the assignment asked for: the pair is compared on
`headTreeHash`, `diffHash`, `untracked` and `untrackedDigest`; `pair.head` is in the record because a human
reads it — it says which commit the case bytes were laid on, and somebody looking at the pair's log needs that —
and it is not in the comparison because THIS TOOL WRITES THE RECORD INTO THE REPOSITORY WHOSE HEAD IT WOULD BE
COMPARING. Comparing it would make every record uncitable the moment it was committed, and re-certifying cannot
repair it, because a record naming the pre-commit head is moved by the very commit that publishes it. The
content digest is the same fact spelled so that publishing cannot change it, and it is not a weaker fact: a
committed rewrite of the case file leaves the pair clean and every other compared field identical, and
`headTreeHash` is the only field that sees it.
ONE SENTENCE THE ASSIGNMENT DID NOT NAME, TIGHTENED BECAUSE THE FIX MADE IT READ BROADER THAN IT IS: the
`untracked-contents` entry of `notCovered` said the identity does not bind "a file's MODE and its timestamps, so
two trees that differ only that way answer one identity". That is true of an UNTRACKED path and is now FALSE as
written for a TRACKED one, because `headTreeHash` is git's own `ls-tree` listing and therefore carries each
entry's mode. The text now scopes itself ("that SAME path's MODE … of an UNTRACKED file") and states the other
half ("a COMMITTED path is a different matter: `headTreeHash` is git's own listing, which carries each entry's
mode"). The id is unchanged — it is the stable contract — and the case that owns the limit (a `chmod` on an
untracked file moving neither digest) still passes, because untracked content is still hashed as a blob.
VERIFIED HERE, with exit codes. `./bin/testenv certify --help` → **exit 0**, and its second `pair` guarantee
now reads "the pair is recorded with `headTreeHash` — the CONTENT of its HEAD — beside the head a human reads,
because this verb publishes its record INTO the pair: committing one moves the pair's head, so the record is
compared on its content and `pair.head` is INFORMATIONAL, never compared — a record must survive its own
publication, and dropping the head instead would let a COMMITTED rewrite of the case file pass silently…"; its
record guarantee now says `testenv/certificate/v3`. `./bin/testenv citation --help` → **exit 0**, with
"the pair is compared by its CONTENT, not by its head: this tool publishes records INTO the pair, so committing
one moves that head, and a record must survive its own publication. `headTreeHash` is the content of the pair's
HEAD, so it ignores the record's own `evidence/` and still sees a COMMITTED rewrite of the case file — which
`diffHash` and the untracked pair cannot, because such a rewrite leaves the tree clean. `pair.head` is printed
for a human and never compared", its check-6 line naming `headTreeHash` and its schema line stating the ONE
generic sentence.
THE LIVE PAIR, READ-ONLY, AND THE HONEST SHAPE OF THIS MEASUREMENT: `headTreeHash` of
`/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` is
`sha256:204bd952bec18cf11b327c1a13e3fbe806f53baa427890a300f58fb5fa1a21d9`, and WITH THE EXCLUSION ABSENT it is
**the same value**. That is not the exclusion failing: HEAD there carries 56 entries and **none** of them is
under `evidence/` (`git status --short` is exactly `?? evidence/`, and `git ls-tree -r --full-tree HEAD` lists
nothing there), so the exclusion currently drops 0 of 56 and the two computations agree. The exclusion becomes
load-bearing at exactly the act that kills the v2 identity — committing `evidence/` — which is why it is
composed into this field rather than left to `diffHash` and the untracked pair: those two cannot see a commit.
The pair was NOT modified by this unit: no write, no commit, no `git add` in it.
DIFFERENTIAL CHECKS, because the diff changes shared code. `scripts/repositories.mjs`'s `treeIdentity()` is
shared with `provenance` (through `inspect()`), and it gained a field, so both were compared against a copy of
base `1b79338` (`git archive 1b79338 | tar -x -C $(mktemp -d)`, no `.git` copied, per L17's rule — with a
`git init`/`git add -A` in the SCRATCH only, because `pack.yaml` reads the tracked surface with
`git ls-files`):
  * `node scripts/repositories.mjs provenance` → base **exit 0** / new **exit 0**, stdout and stderr
    BYTE-IDENTICAL, and the same for `provenance --json`.
  * `treeIdentity` itself, both implementations on the REAL trees (backend `llm-wiki-compiler`, frontend
    `AgentDocumentor`, pair with `excludePaths: ["evidence"]`): **12 fields**, and **0 differing** once
    `headTreeHash` is set aside — so the new field is an addition and nothing was redefined under a name a
    reader already trusted.
  * `--json` and `--make` differ ONLY in `REPO_CLONE_ROOT`/`REPO_RUN_ROOT`, which are derived from the
    directory each copy lives in — an artefact of the scratch location, not a behaviour change.
WHAT THIS ENTRY DOES NOT CLAIM, named so nothing here reads as more than it is. NO live `certify` run: this
unit may not build, start the lane or write into the pair, so no v3 record exists yet and NO record on disk
has been re-certified — the pair's two v2 records are REFUSED today (measured above) and re-certifying them is
the next unit's job. The v3 record SHAPE is proven offline only (through `composeRecord` and the real
`treeIdentity`, including the `headInformational`/`comparedFields` annotation and the page). No review tool ran
and none is claimed. S15's row and every earlier Log entry were left as written: `SCHEMA_V1`, the "v2" schema
sentences in L15/L16/L17 and the "cost" paragraph of S15f are now HISTORY, corrected where a reader will look
(S15a–d, S15f–g, the two verb pages, the two module docblocks) and dated here rather than edited in place.
THE FILES THIS UNIT CHANGED, and nothing else: `scripts/repositories.mjs` (`headTreeHash` + the identity field),
`scripts/certify.mjs` (v3, the two field lists, the pair annotation, the page prose), `scripts/citation.mjs`
(the content comparison, the generic migration refusal, the rule in every pair sentence),
`scripts/cli.mjs` (the two pages), `scripts/certify.test.mjs`, `scripts/citation.test.mjs`, and this document.
No `Makefile`, no pair write, no product write, no docker, no commit. `git status --short` shows exactly those
seven paths and no scratch or cache artefact. Scratch directory created outside the worktree and NOT removed by
this unit: `/tmp/gpaIKDqd/tmp.gmAQHLb8uv` (the base-commit copy used for the differential), plus the two
`/tmp/d4-*-help.txt` captures.
RISK, stated rather than mitigated: item 3 (the record format moves to v3 and the pair's rule changes MEANING,
so every record that exists today — the pair's two — is refused: a contract others consume, and records that
were citable yesterday are not today) and item 6 (an identity that ignores the wrong thing is invisible without
a probe, which is exactly the defect this unit fixes: the previous rule looked right and compared a field the
tool itself moves). Counterweights taken: the invariant is a case on a REAL repository whose RED was the defect
itself; `head` was not deleted but demoted, and its demotion is pinned by a fixture whose head differs by one
character; the exclusion is proven to leave a COMMITTED record invisible while still seeing a new tracked file
and a deletion; and the two shared-code paths were diffed against the base rather than trusted.

ROUND 2, AFTER THE INDEPENDENT VERIFICATION (same work unit, still NOT committed). The verification returned
PASS with no blockers, and proved behaviourally the thing this round had only argued: a record cannot REDUCE
what is checked by editing its own `comparedFields`. It left two advisories, and this round closes both, adds
the two probes it handed back, and changes NO behaviour — every fix below is a sentence, a list, or a test.
ADVISORY A, CLOSED — A SENTENCE A READER COULD NOT REPRODUCE. S15g and this entry said the tree digest is over
entries "one entry per line", while the code NUL-frames them (`kept.join("\u0000")`, which is also why the
exclusion could not be a pathspec). The verification measured the difference: NUL-joined gives
`sha256:204bd952…` on the live pair and NEWLINE-joined gives another digest, so a reader following the Spec
would compute a hash the record does not carry. Both sentences now say what the code does — each entry carrying
mode, type, object sha and path, in git's own order, with the kept entries JOINED BY A NUL BYTE — state that the
separator is part of the value, and cite the git error that forced the exclusion out of the pathspec
(`fatal: :(exclude)evidence: pathspec magic not supported by this command: 'exclude' (mnemonic: '!')`). The code
is NOT changed for this: both sides of the comparison call one function, and the honest direction to repair a
difference between prose and a shared implementation is the prose. `scripts/repositories.mjs`'s docblock needed
the same one-line correction (it said "the digest is the sha256 of those entries" and then described the
framing two sentences later).
ADVISORY B, CLOSED — AN INCOMPLETE LIST ON A PAGE. `certify --help` enumerated the identity fields without
`headTreeHash`, which every identity carries and which the pair is compared on. The sentence is now complete and
still one sentence a reader can check against the record: "each recorded as `path`, `head`, `headTreeHash` (the
CONTENT of that HEAD), `branch` (or `detached`), `dirty`, `changed`, `diffHash`, `untracked` (the count) and
`untrackedDigest`". `untracked` became a backticked FIELD NAME rather than "the untracked count" for the same
reason. And the completeness is now MECHANICAL rather than reviewed by eye: the new case "S8: the certify page's
field list is COMPLETE" builds a record through `certify`'s own `record` phase, reads the field names out of the
pair block that `certificate.txt` PRINTS (`x=` on the summary line, `label:` on the lines below it), and asserts
that the page's sentence names every one of them. A field added to the record without a page line goes red. That
case found `untracked` on its first run, which is what made the second half of this fix.
THE TWO PROBES THE VERIFICATION HANDED BACK, committed with their assertions.
  * "the record cannot REDUCE what is compared — its own comparedFields is PRINTED and never OBEYED". A record is
    forged on disk with `pair.comparedFields = ["head"]`, and BOTH directions are asserted: a head that differs
    by ONE CHARACTER with every content field matching is still CITABLE (so the forged list cannot NARROW the
    check), and a moved `headTreeHash` still REFUSES naming it while the record does not list it at all (so the
    forged list cannot REMOVE a check) — plus an EMPTY list, which is not an exemption either. The record's own
    page line (`compared fields: headTreeHash, diffHash, untracked, untrackedDigest`) is asserted too, because the
    claim being pinned is "printed and never obeyed", not "absent".
    RED, OBSERVED, by weakening `cite()` to obey the record —
    `compareIdentities([record.pair], [currentPair], record.pair.comparedFields ?? PAIR_COMPARED_FIELDS)` — which
    is exactly the defect the probe exists for: `node --test scripts/citation.test.mjs` → 36 tests, 35 pass,
    **1 fail**, the case failing with `the record's own field list was obeyed: … PASS 5. …` (the forged `["head"]`
    refused the one-character-off head). Restored, `diff -q` against a pre-weakening copy: BYTE-IDENTICAL.
  * "headTreeHash carries each entry's MODE — a COMMITTED chmod moves it, an UNTRACKED one moves nothing". This is
    what makes the record's `untracked-contents` limit ("no MODE bound") TRUE of an untracked path and not a
    blanket claim: on a real repository with `core.fileMode` asserted `true`, a `chmod 755` of an UNTRACKED file
    moves neither `untrackedDigest` nor `headTreeHash`, while a COMMITTED `chmod` leaves the tree CLEAN
    (`diffHash` is the clean constant, `dirty: false`) and moves `headTreeHash` — the mode is in git's `ls-tree`
    line, so the content digest is the only field that can see it. The case also asserts the limit's own text
    names UNTRACKED, MODE and `headTreeHash`.
    RED, OBSERVED, by weakening `headTreeHash` to drop the mode from every hashed entry
    (`entry.slice(entry.indexOf(" ") + 1)`, leaving `<type> <sha>\t<path>`): `node --test
    scripts/certify.test.mjs` → 37 tests, 36 pass, **1 fail**, on `so the MODE has to be carried by HEAD's
    content, and it is`. Restored, `diff -q` against a pre-weakening copy: BYTE-IDENTICAL.
THE CURRENT COUNTS, observed after this round (they supersede the 35/35/3 and 73 stated earlier in this entry,
which were true when measured): `node --test scripts/certify.test.mjs` → **37 tests, 37 pass, 0 fail, exit 0**;
`node --test scripts/citation.test.mjs` → **36 tests, 36 pass, 0 fail, exit 0**;
`node --test scripts/surface-sentences.test.mjs` → **3 tests, 3 pass, 0 fail, exit 0** (76 in the one command);
`TESTENV_PACK=… node --test scenarios/lib/lane.population.test.mjs` → **6 tests, 6 pass, 0 fail, 0 skipped,
exit 0**. `./bin/testenv certify --help` → **exit 0** with the completed field list above;
`./bin/testenv citation --certificate <pair>/evidence/two-agents/certificate.json` → **exit 1** with the same
generic migration sentence (v2 found, v3 written, identity changed, re-certify). No code behaviour changed in this
round: `scripts/certify.mjs`'s only edit is `notCovered`'s `untracked-contents` TEXT (the advisory-B-era wording,
scoped to untracked paths) and `scripts/cli.mjs`'s only edit is the field-list sentence; `scripts/repositories.mjs`
changed in its docblock only; `scripts/citation.mjs` is byte-identical to the version the verification passed.
`git status --short` still shows exactly the seven authorized paths, and no commit was made.

L19 — RE-CERTIFIED AT THE FINAL HEAD OVER v3, AND EVERY REFUSAL RE-MEASURED UNDER THE NEW CONTENT RULE.
Taken fresh at `ce8eb7d2370a45f8c63eb50fc0e8974e81e37a72`; NOTHING is reused from L12, L14 or L16 — the two
v2 records that were on disk at the start were **refused by schema and displaced with `--replace`**, and
the pair's identity rule changed MEANING (`head` → `headTreeHash`), so no earlier verdict carries over.
The core HEAD did not move: no commit, no `git add`, no `stash`, no branch operation anywhere, and the
only write in this repository is this entry.
THE EQUALITY RULE MAKES THE HEAD PART OF WHAT A RECORD NAMES, SO THIS ENTRY CANNOT PIN ITS OWN RECORDS.
S5(c) compares a record's `tool.commit` with the core's HEAD by EQUALITY, so a record certified BEFORE the
commit that lands this very paragraph would be refused by the rule it implements — that commit moves HEAD
and retires both records on the spot. The delivered records are therefore RE-TAKEN with `--replace` at the
head that CARRIES this entry, and the two runs recorded below are the MEASUREMENT those re-taken records
reproduce, not the bytes of the delivered files. The delivered record hashes are reported in the delivery
report rather than pinned in a document that would change them: a hash written here would be the hash of a
record this file's own commit had already invalidated, and pinning it would make the document the one place
the defect stays hidden. THE ORDERING THIS FEATURE FORCES ON ANY FUTURE USER, stated once because it will
be met: certify AFTER the last commit, or the record is refused by the equality rule — that is the price of
D2 and it is deliberate.
EVERY `./bin/testenv` invocation carried `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc`.
PART A — THE WORKING-TREE (LOCAL-ONLY) RECORD IN THE REAL TWO-AGENT SHAPE. Backend: ONE tracked edit
(`// testenv T4 working-tree proof: one harmless uncommitted line, reverted before the clean run.`
appended to `packages/wiki/src/dimensions/index.ts`) — **dirty-by-tracked-edit**: `M`, 1 insertion,
`dirty=yes changed=1 untracked=0`. Frontend: a NEW UNTRACKED FILE `web/PROOF-UNTRACKED.md`, two lines, and
`git diff --stat` EMPTY — **uncommitted-by-untracked-path**: `dirty=no changed=0 untracked=1`, tracked
`diffHash` at the clean constant. `./bin/testenv certify --feature two-agents --working-tree --replace` →
**exit 0**, `mode working-tree (LOCAL-ONLY)`, `publishable: false`, schema **v3**, and a record whose sha256
is reported in the DELIVERY REPORT rather than pinned here: the delivered LOCAL-ONLY record is RE-TAKEN at
the head that carries this entry, so its bytes — and therefore its hash — differ from the ones measured here
by construction, `tool.commit` being part of what a record names. The plan printed the frontend
as `dirty=no changed=0 untracked=1 diffHash=sha256:e3b0c44298fc1c14` and the pair as the third tree
`head=aca520b6c33c8ec6d7f307b19105dbeaaea3b03e branch=initial dirty=no changed=0 untracked=0
diffHash=sha256:e3b0c44298fc1c14 (the THIRD tree; evidence/ excluded because this tool writes it)`; the
stamps phase proved `testenv/llmwiki:local diff=sha256:3624519a527cb257` and
`testenv/agentdoc-server:local diff=sha256:e3b0c44298fc1c14`, each equal to that component's recorded
identity; the lane discovered and ran the PAIR's case 3/3 with the report at the CORE's
`artifacts/20261214T213121Z/scenario-all-junit.xml` (`sha256:51174963855cee203bc8ddaa347be3ffcfd182f1cf385cde9cc0ce12b0a658f4`).
WHAT THE v3 RECORD ADDS, read out of its own bytes: THREE trees (`components[backend, frontend]` + a
top-level `pair`), `headTreeHash` on **all three** (backend `sha256:e616ba44…`, frontend `sha256:810089c8…`,
pair `sha256:204bd952…`), the frontend's `untrackedDigest sha256:4767bd90…` — NON-clean while its
`diffHash` IS the clean constant, which is the two-agent fact that a count could never show — and on the
pair `head` beside `headInformational` ("INFORMATIONAL only … NEVER compared, because this tool publishes
records INTO the pair — committing one moves that head — and a record must survive its own publication")
plus `comparedFields: ["headTreeHash","diffHash","untracked","untrackedDigest"]`. The prose page prints the
same two facts separately (`headTreeHash … what this record is compared on`, then `head: INFORMATIONAL
only`) so no reader has to guess which of the two a citation read. `notCovered` still carries six ids,
`three-trees` last, and `untracked-contents` now distinguishes the untracked case (mode/mtime unbound from
`untrackedDigest`) from the committed one (`headTreeHash` is git's own listing and carries the mode).
`citation --local-only` → **exit 0**, `citation: CITABLE`, and `PASS 6` prints both halves in one
sentence: the three identities match **and** "the pair is compared by its CONTENT — headTreeHash,
diffHash, the untracked count and untrackedDigest — and NOT by its head, because this tool publishes
records INTO the pair: committing one moves that head, and a record must survive its own publication".
PART B — THE BYTES GO AWAY AND THE RECORD STOPS BEING CITABLE. Backend `git checkout --
packages/wiki/src/dimensions/index.ts` (exit 0) and the frontend's own proof file DELETED
(`rm web/PROOF-UNTRACKED.md`, exit 0 — authorized for this proof only, because the file is this proof's
own creation); both `git status --short` EMPTY, backend `d5173379e8be41eb2ea8055755f735b78e8e915b` detached,
frontend `eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5` on `main`. `citation --local-only` → **exit 1**,
`REFUSED 6.` naming THREE moved fields at once (`backend: diffHash was sha256:3624519a527cb257 … now
sha256:e3b0c44298fc1c14; frontend: untracked was 1 … now 0; frontend: untrackedDigest was
sha256:4767bd90…6dff … now sha256:e3b0c442…b855`). EVEN THE HUMAN'S `--local-only` CANNOT MAKE IT CITABLE
once the bytes it describes are gone — the claim is theirs to make, but a claim about bytes that no
longer exist is simply false, and the tool says so.
PART C — THE CLEAN (PUBLISHABLE) RECORD AT v3. `./bin/testenv certify --feature two-agents-clean
--replace` → **exit 0**, `mode committed`, `publishable: true`, and a record whose sha256 is likewise
reported in the delivery report (RE-TAKEN at the head that carries this entry, for the same reason: its
`tool.commit` is part of its bytes); both components clean with
identical `headTreeHash`es to the LOCAL-ONLY record (same bytes, different mode), pair clean,
`headTreeHash sha256:204bd952…`, stamps phase proving `diff=sha256:e3b0c44298fc1c14` on both component
images, scenario 3/3 with artifact `artifacts/20261214T213223Z/scenario-all-junit.xml`
(`sha256:06e4d82c5fd56923309595d92ab4a0f1634d8a8c28e34c123a37c8ac46618389`). `citation` with NO flag →
**exit 0**, `citation: CITABLE`, `PASS 6` stating that no component drift check applies in this mode while
the PAIR is compared in both, and matching on `headTreeHash` + `diffHash` + `untracked` +
`untrackedDigest`, with the same "head is printed and NEVER compared" clause.
PART D — THE PAIR-AS-ASSERTION REFUSAL UNDER THE NEW CONTENT RULE. ONE byte changed inside a comment of
the pair's tracked case file (`scenarios/frontend-ingest-agrees-with-backend.test.mjs`, `THE ONE SCENARIO.`
→ `THE ONE SCENARIO!`), pair `git diff --stat` = `1 file changed, 1 insertion(+), 1 deletion(-)`,
`M scenarios/…` beside `?? evidence/`. `citation` on the **PUBLISHABLE** record with **NO flag** →
**exit 1**, and the field it names is
`REFUSED 6. pair: diffHash was sha256:e3b0c44298fc1c14 in the record and is now sha256:f9204d74bf4946e9 —
the pair is compared by its CONTENT … The pair is also compared in BOTH modes …`.
WHY `diffHash` IS THE CORRECT FIELD, and why the other one matters just as much: the byte was
**UNCOMMITTED**, so it lives in the pair's tracked DIFF and moves `diffHash` while `headTreeHash` — the
CONTENT of HEAD (`scripts/repositories.mjs`'s `headTreeHash`, git's own listing of the non-excluded
paths) — still matched, which is exactly why the refusal named one field and not the other. A
**COMMITTED** byte would move `headTreeHash` instead and would NOT appear in `diffHash` at all: same case
file, same assertion, two different facts, and the record binds both so that neither a commit nor an edit
can slide past. Restored with `git checkout -- scenarios/frontend-ingest-agrees-with-backend.test.mjs`
(exit 0); the pair's status went back to ONLY `?? evidence/`, HEAD still
`aca520b6c33c8ec6d7f307b19105dbeaaea3b03e`, and the same citation returned **exit 0, CITABLE** — so the
refusal was that byte and nothing else.
WHAT THIS RUN DID NOT EXERCISE, named rather than implied: (1) the v2→v3 refusal path itself — the two v2
records were on disk and were displaced with `--replace`, so the schema-mismatch sentence was not driven
(an earlier unit measured the same class of refusal against v3's predecessor); (2) the **committed-byte**
half of PART D — this unit may make no commit in the pair, so `headTreeHash` was shown to be unchanged by
an uncommitted byte and its derivation read out of the module, not moved by a commit; (3) S2's
stamp-MISMATCH refusal, still unreachable through `./bin/testenv` because `up --build` re-stamps before
`stamps` reads; (4) S14's byte-identical no-op branch; (5) the check-4 machinery refusal, which needs a
commit this unit may not make.
STATE AT MEASUREMENT, and what a reader should expect AFTER this entry lands. At measurement time the core
was `ce8eb7d2370a45f8c63eb50fc0e8974e81e37a72` on `feat/certify-working-tree` with this entry UNCOMMITTED,
`git log --oneline initial..HEAD` printed eight commits (`ce8eb7d`, `1b79338`, `5fc3075`, `f7ee772`,
`24dc490`, `c2a96a6`, `b5bc442`, `243e3bb`), and both records then carried `tool.commit ce8eb7d…` — that
head and only that head, by equality. Committing this entry makes it NINE commits and a clean tree, and it
retires both records on the spot, which is exactly why the delivered pair is re-taken at that newer head
and its hashes live in the delivery report instead of here. What does NOT move with that commit, and is
reported from this measurement: pair `aca520b6c33c8ec6d7f307b19105dbeaaea3b03e` with `?? evidence/` as the
whole of its status; backend `d5173379…` detached CLEAN; frontend `eb5a430c…` on `main` CLEAN; main
checkout `9109ad3` on `initial` CLEAN; and `evidence/` holding exactly two feature directories, each a
`certificate.json` + `certificate.txt` pair (5394 / 5381 and 4644 / 4651 bytes as measured), BOTH schema
`testenv/certificate/v3`, and both unchanged after every citation read (citation writes nothing).
KNOWN GAP, RE-OBSERVED AND NOT FIXED HERE (reported in L16 and still true): after the clean run the tags
`testenv/agentdoc-server:local` / `:web:local` carry the clean stamps and the ids the record names, but the
RUNNING `server`/`web` containers were not recreated (`docker compose up -d --build` printed "Running", and
their uptime predates both runs); `llmwiki` WAS recreated. The frontend identity is identical in both runs
(clean tree, and `web/Dockerfile` copies only manifests/`tsconfig`/`vite.config.ts`/`index.html`/`src`, so
the untracked proof file never entered an image), so no measured fact here is false — but `certify` reads
IMAGE LABELS, never the running container's image id, and the `up` page's "the process that starts is the
code in the checkout" remains optimistic for a service compose declines to recreate.
SECOND IMPERFECTION, STILL TRUE: both v3 records' `images[]` list `testenv/llmwiki:local` twice
(`llmwiki` and `migrate-llmwiki` render one tag), and `certificate.txt` prints it twice.
COMMANDS WITH EXIT CODES, in order (all `./bin/testenv` calls with `TESTENV_PACK` exported): state reads on
the four repositories + schema read of the two v2 records (0) · backend one-line append (0) ·
`git status --short` + `git diff --stat` (0) · frontend file creation (0) · status + diff --stat (0) ·
`./bin/testenv certify --feature two-agents --working-tree --replace` (**0**) · `cat` of both record
files (0) · `./bin/testenv citation --local-only` (**0**) · `git checkout --` backend (0) · `rm
web/PROOF-UNTRACKED.md` (0) · status + HEAD reads (0) · `./bin/testenv citation --local-only` (**1**,
PART B refusal) · `./bin/testenv certify --feature two-agents-clean --replace` (**0**) · `cat` of both
record files (0) · `./bin/testenv citation` no flag (**0**) · `ls scenarios/` + `sed -i` one byte (0) ·
pair `git status --short` + `git diff --stat` (0) · `./bin/testenv citation` no flag (**1**, PART D
refusal) · `git -C pair checkout --` (0) · pair status + HEAD (0) · `./bin/testenv citation` no flag
(**0**) · `ls -la`/`sha256sum`/schema+tool.commit reads (0) · `docker image inspect` ×3 (0) ·
`docker ps` (0) · `sha256sum` of the artifact (0) · final state reads on the four repositories (0).
Scratch logs live in `/tmp/t4-proof4/` (`wt.log`, `clean.log`), outside every repository.

L20 — THE FINAL RE-CERTIFICATION AT `48ce4ae`, AND THE DELIVERY LEFT IN THE STATE ITS OWN RECORD DESCRIBES.
Both records on disk carried `tool.commit ce8eb7d` and were therefore refused by the equality rule (S5c);
they were RE-TAKEN here, in this unit, at `48ce4aeeaaef0a9c84196304dba714f35b9fcdec` — the head that
carries L19 — and nothing from any earlier run was reused. The core HEAD did not move: no commit, no
amend, no rebase, no `git add`, no stash; the only write in this repository is this entry. Every
`./bin/testenv` invocation carried `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc`.
ORDER MATTERS AND WAS OBSERVED: the PUBLISHABLE record was taken FIRST, while both components were still
clean, and the LOCAL-ONLY record second, after the two deliberate edits — because mode `committed` requires
clean trees and mode `working-tree` requires the opposite.
1. THE PUBLISHABLE RECORD. `./bin/testenv certify --feature two-agents-clean --replace` → **exit 0**,
`mode committed`, `publishable: true`, plan printing both components `dirty=no changed=0 untracked=0
diffHash=sha256:e3b0c44298fc1c14` and the pair clean with `evidence/` excluded; stamps phase
`testenv/llmwiki:local diff=sha256:e3b0c44298fc1c14`, `testenv/agentdoc-server:local diff=sha256:e3b0c44298fc1c14`,
`ignored: provider-stub (not a component this manifest declares)`; scenario 3/3, artifact
`artifacts/20261214T213943Z/scenario-all-junit.xml`
(`sha256:f1693623601469c1bf30c67530e6dea1c74ef3c4b0671d429f2665c1cc091b07`). The record is
`sha256:edb28ba7f2b3367de30ef0fb70b734467e3ffe1d3a0d669ece25f0f0a64fa941` — printed by `certify` and
confirmed with `sha256sum` — and it is one of the two DELIVERED records of this feature, so unlike L19 this
entry may name it: `48ce4ae` is the head that carries this entry too, and it will only change if the head
moves again, at which point the rule retires the record out loud instead of silently.
2. THE LOCAL-ONLY RECORD, IN THE TWO-AGENT SHAPE. Backend: ONE tracked comment line appended to
`packages/wiki/src/dimensions/index.ts` — dirty-by-tracked-edit (`M`, 1 insertion, `dirty=yes changed=1
untracked=0`). Frontend: a NEW UNTRACKED `web/PROOF-UNTRACKED.md` — uncommitted-by-untracked-path
(`?? web/PROOF-UNTRACKED.md`, `git diff --stat` EMPTY, so `dirty=no changed=0 untracked=1` with
`diffHash` at the clean constant and `untrackedDigest sha256:4924351003cb59b9cb7c6030bb8ebce42dceae03259f1455837ef43374c56001`
NON-clean). `./bin/testenv certify --feature two-agents --working-tree --replace` → **exit 0**, `mode
working-tree (LOCAL-ONLY)`, `publishable: false`, record
`sha256:4d8219a632c0bcc8cf4d79fb6b117fa34a559ee92be1a1010c62994e66518486` (printed and confirmed), scenario
3/3, artifact `artifacts/20261214T214044Z/scenario-all-junit.xml`
(`sha256:31d1129b681d3dbaf89bdd8ff5013ca07c0a13dd58f9c3ca4a2b83a62fe9d9f7`). The pair block carries `head`
beside `headInformational` plus `headTreeHash sha256:204bd952…` and
`comparedFields: ["headTreeHash","diffHash","untracked","untrackedDigest"]`.
3. THE RECORDS ARE CITABLE WHERE THEY STAND. `citation` on the publishable record, NO flag → **exit 0**,
`citation: CITABLE`, with `PASS 4. the record's tool.commit 48ce4aeeaaef0a9c84196304dba714f35b9fcdec IS
this HEAD` — read out of the block, not assumed. `citation --local-only` on the LOCAL-ONLY record →
**exit 0**, `citation: CITABLE`, `PASS 5` recording the claim as the human's and `PASS 6` matching all
THREE identities (components by `head`/`diffHash`/`untracked`, the pair by `headTreeHash`/`diffHash`/
`untracked`/`untrackedDigest`) while stating that the pair's head is printed and NEVER compared.
THE DELIVERY IS LEFT IN THE STATE ITS OWN RECORD DESCRIBES, DELIBERATELY: the two deliberate edits are NOT
reverted and the untracked file is NOT deleted, so the components stand exactly as the LOCAL-ONLY record
describes them — backend ` M packages/wiki/src/dimensions/index.ts`, frontend
`?? web/PROOF-UNTRACKED.md` — and both records stay citable in the delivered tree. A reader who cleans
those two components makes the LOCAL-ONLY record uncitable on the spot, because the record's subject is
those uncommitted bytes; that is the cost of describing uncommitted bytes, stated rather than hidden, and
it is the same cost S5(d) prices on purpose. Both component HEADs are untouched (`d5173379…` detached,
`eb5a430c…` on `main`) and no branch moved.
4. THE SUITES, all green at this head, exit code 0 each: `node --test scripts/certify.test.mjs` → 37 tests,
37 pass, 0 fail; `node --test scripts/citation.test.mjs` → 36 tests, 36 pass, 0 fail;
`node --test scripts/surface-sentences.test.mjs` → 3 tests, 3 pass, 0 fail;
`TESTENV_PACK=… node --test scenarios/lib/lane.population.test.mjs` → 6 tests, 6 pass, 0 fail (the sixth
being the exit-2 refusal of an unknown case name in the PAIR).
STATE: core `48ce4aeeaaef0a9c84196304dba714f35b9fcdec` on `feat/certify-working-tree`, NINE commits
(`48ce4ae`, `ce8eb7d`, `1b79338`, `5fc3075`, `f7ee772`, `24dc490`, `c2a96a6`, `b5bc442`, `243e3bb`),
`git status --short` showing only this entry; pair `aca520b6c33c8ec6d7f307b19105dbeaaea3b03e` with
`?? evidence/` as the whole of its status; main checkout `9109ad3` on `initial` CLEAN; `evidence/` holding
exactly two feature directories, each `certificate.json` (5394 / 5381 bytes) + `certificate.txt`
(4644 / 4651 bytes), BOTH schema `testenv/certificate/v3` and BOTH `tool.commit 48ce4ae…`:
`two-agents` → `4d8219a6…8486`, `two-agents-clean` → `edb28ba7…a941`.
WHAT THIS RUN DID NOT EXERCISE, named rather than implied: S2's stamp-MISMATCH refusal (unreachable through
`./bin/testenv`, since `up --build` re-stamps before `stamps` reads); S14's byte-identical no-op branch;
the v2→v3 schema refusal (the two v2 records had already been displaced in L19); and the check-4 machinery
refusal, which needs a commit this unit may not make. The two re-observed imperfections stand unchanged and
are NOT hidden here: both records' `images[]` list `testenv/llmwiki:local` twice (`llmwiki` and
`migrate-llmwiki` render one tag), and the running `server`/`web` containers were not recreated by
`docker compose up -d --build` (it printed "Running"), so those two containers predate the images the
records name — the frontend bytes are identical and the untracked proof file never entered an image, so no
measured fact is false, but `certify` reads image LABELS and never the running container's image id.
COMMANDS WITH EXIT CODES, in order (all `./bin/testenv` calls with `TESTENV_PACK` exported): state reads on
the four repositories + record schema/`tool.commit` read (0) · `./bin/testenv certify --feature
two-agents-clean --replace` (**0**) · `cat` both record files (0) · `sha256sum` the clean record (0) ·
`./bin/testenv citation` no flag (**0**) · backend one-line append (0) · `git status --short` +
`git diff --stat` (0) · frontend file creation (0) · status + diff --stat (0) · `./bin/testenv certify
--feature two-agents --working-tree --replace` (**0**) · `cat` both record files (0) · `sha256sum` the
LOCAL-ONLY record (0) · `./bin/testenv citation --local-only` (**0**) · both products' status + HEADs +
reflog tops (0) · `ls -la` evidence + both feature dirs (0) · `sha256sum` both records (0) · schema +
`tool.commit` read (0) · core/pair/main state reads (0) · `node --test scripts/certify.test.mjs` (**0**,
37/37) · `node --test scripts/citation.test.mjs` (**0**, 36/36) · `node --test
scripts/surface-sentences.test.mjs` (**0**, 3/3) · `node --test scenarios/lib/lane.population.test.mjs`
with the selector (**0**, 6/6). Scratch logs live in `/tmp/t4-proof5/` (`clean.log`, `wt.log`), outside
every repository.

L21 — THE FEATURE-CLOSE VERIFICATION'S THREE ADVISORIES, THE TWO REAL DEFECTS AMONG THEM, AND THE LAST
CODE CHANGE OF THIS FEATURE. One work unit; NOT committed by it. Measured at core HEAD
`f0dcd5c5fe178b901fb51c6da3f3bacf14209fbb`; every `./bin/testenv` invocation carried
`TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` (S10).
THE VERDICT THIS ENTRY ANSWERS: the feature-close verification returned **delivered as specified** — no
blocker — with THREE ADVISORIES. Two of them were REAL DEFECTS, and this unit fixes them, adds the three
probes it was handed, and corrects the stale document state. After this entry's commit the records are
re-taken and published at that head, and NO further core commit follows: this is the last code change.
ADVISORY 1 (REAL DEFECT, FIXED HERE) — A REFUSAL THAT EXPLAINED THE WRONG SUBJECT. `citation --local-only`
on a record whose frontend `untrackedDigest` had drifted printed `frontend: untrackedDigest was … — the
pair is compared by its CONTENT — headTreeHash, diffHash, the untracked count and untrackedDigest — and NOT
by its head, because this tool publishes records INTO the pair: committing one moves that head, and a
record must survive its own publication`. The verdict was right and the EXPLANATION was about a different
tree: it is the only kind of wrong sentence a reader cannot check, because it is true and it is not about
their subject. The cause was one builder: `cite()`'s check 6 concatenated the component differences and the
pair differences into one `problems` array and then appended the PAIR's sentence to whichever of them had
fired. It is now TWO reasons with TWO rules, each appended only to its own subject's difference, joined by
a space when both subjects moved — a component's drift explains the COMPONENT rule (`head`, the tracked
diff, the untracked set and the untracked content, because a LOCAL-ONLY record describes the uncommitted
bytes in those working trees), and only the pair's drift explains the PAIR rule (compared by content
because this tool publishes into the pair, in BOTH modes). Neither sentence borrows the other's, and the
live refusal below shows a component drift that never mentions `headTreeHash`, the content rule or
publication.
ADVISORY 2 (REAL DEFECT, FIXED HERE) — A DOUBLED PREFIX. `displacementOf` spelled `already exists with
sha256 ${before}` while `sha256()` already answers a `sha256:<hex>` string, so both values printed their
label twice: `already exists with sha256 sha256:c45fb7a8… and this run would write sha256 sha256:…`. The
claimed values were right, in the one sentence whose whole job is to let a reader tell two hashes apart.
It now reads `already exists with sha256:c45fb7a8… and this run would write sha256:75a25385…` — each value
written EXACTLY once. The existing S14 case could not see it (it counted `sha256:<64 hex>` tokens, and a
doubled label leaves the hex intact), which is exactly why the probe below counts the LABEL.
ADVISORY 3 (STALE DOCUMENT STATE, CORRECTED HERE) — two factual items, and the append this entry is:
  * THE HEADER SAID the base is `initial` (110d110). It is now `initial` 9109ad3 (measured with
    `git rev-parse initial` → `9109ad39676e378c883cfe4b2249e080204cc7fe`). A base is a FACT about the
    branch, not a log entry, so that line was corrected IN PLACE; nothing else in the header moved.
  * L19/L20 PIN RECORD HASHES THAT NO LONGER EXIST ON DISK, and they are NOT edited (a log entry is what
    was observed, not a live value). SUPERSEDED, named here instead: L20 pinned the publishable record at
    `sha256:edb28ba7f2b3367de30ef0fb70b734467e3ffe1d3a0d669ece25f0f0a64fa941` and the LOCAL-ONLY record at
    `sha256:4d8219a632c0bcc8cf4d79fb6b117fa34a559ee92be1a1010c62994e66518486`; those were the records taken
    at `48ce4ae`. The records on disk at THIS measurement carry `tool.commit f0dcd5c` and hash
    `sha256:dd47ac0ed7bd3d5828e14cf3d4474d88ed6b0cb76b1cd4e67a551b3c8af3a836` (`two-agents`) and
    `sha256:c45fb7a8eb6134ddc820252b072aa4139a66556cadd300bdd02ad2ea88632dd1` (`two-agents-clean`), and
    THOSE ARE SUPERSEDED TOO: the records this feature delivers are re-taken at the head that CARRIES this
    entry, because S5(c) compares `tool.commit` with HEAD by EQUALITY and this entry's own commit retires
    every record taken before it. Their hashes are in the DELIVERY REPORT and are deliberately NOT pinned
    here — a hash written in this file would be the hash of a record this file's own commit had already
    invalidated, which is the one shape of the defect that would survive in writing.
S13(c) IS NOT THE DELIVERED STATE, AND THE DELIVERY IS RIGHT TO BE THAT. S13(c) says the proof's deliberate
edits are reverted and both product checkouts stand CLEAN. THE DELIVERED TREES ARE NOT CLEAN, on purpose:
backend `d5173379…` detached with ` M packages/wiki/src/dimensions/index.ts`, frontend `eb5a430c…` on `main`
with `?? web/PROOF-UNTRACKED.md`. Those uncommitted bytes ARE the subject of the LOCAL-ONLY record this
feature delivers (`dirty=yes changed=1 untracked=0` for the backend, `dirty=no changed=0 untracked=1` with a
NON-clean `untrackedDigest` for the frontend), so cleaning them would make that record UNCITABLE on the
spot — correctly, because S5(d) prices exactly that: a record about bytes that no longer exist describes
something that no longer exists. S13(c) was a step of the PROOF (revert, show the drift refusal, come back
to clean for the publishable run); it was never a description of the state this branch is handed over in.
L20 SAID SO, and this entry confirms it as the delivered state rather than as a run that happened to leave
edits behind.
L20's PREDICTION, CORRECTED — THE PAIR IS CLEAN, AND THE CORE IS ONE COMMIT FURTHER THAN L20 EXPECTED.
L20 predicted "nine commits and an untracked `evidence/`". Measured now: the pair is CLEAN
(`git status --short` in `/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` prints NOTHING) at HEAD
`b6e9621` `chore(evidence): certify the two-agent pair in both modes`, because PUBLISHING THE RECORDS IS
ITSELF A COMMIT IN THE PAIR — which is the whole point of `headTreeHash` (S15g): the record survives its own
publication, so the pair no longer needs to be left with `?? evidence/`. And the COMMIT COUNT: L20's "nine"
was the count WHILE ITS OWN ENTRY WAS UNCOMMITTED; committing L20 made TEN; this entry's commit makes
ELEVEN, and the arithmetical reason is the same one that corrects L20 — the entry is itself a commit. The
number is stated as measured (`git rev-list --count initial..HEAD` = 10 before this entry, 11 at the head
that carries it) rather than as the round number the briefing expected, because a count a reader can check
with one command must not be the one number here that is off by one.
THE RECORDS ARE RE-TAKEN AT THE HEAD THAT CARRIES THIS ENTRY: both modes, with `--replace`, after that
commit and before the delivery report; their `tool.commit` is that head and ONLY that head, and their two
sha256 values are reported in the delivery report. Neither is written down here, for the reason above.
THE THREE PROBES THIS UNIT ADDS, with the RED and GREEN actually observed. They were run against a copy of
the PRE-FIX commit `f0dcd5c` (`git archive f0dcd5c` into a `mktemp -d` scratch directory outside every
repository) carrying only the new test files, so the failure is the CODE's and not the test's.
  1. "S5: a COMPONENT's drift explains the COMPONENT's own rule, and never borrows the PAIR's"
     (`scripts/citation.test.mjs`). It drifts the frontend's `untrackedDigest` — the live shape of the
     defect — and asserts BOTH halves: the component and its field are named WITH the component rule, and
     the four phrases of the pair's rule (`compared by its CONTENT`, `publishes records INTO the pair`,
     `survive its own publication`, `headTreeHash`) do NOT appear. The ABSENCE is the assertion that
     matters: the shipped sentence named `frontend` and `untrackedDigest` too, so a presence-only probe
     would have gone green on the defect it exists for. A second half moves BOTH subjects and asserts each
     keeps its own rule.
     RED, OBSERVED: `not ok` — `The input did not match the regular expression /a COMPONENT is compared on
     its OWN tree identity/`, with the whole shipped sentence in the failure's `Input:` (the pair's
     explanation, appended to a frontend difference). GREEN after the fix.
  2. "S1: the two components' identities are INDEPENDENT — an untracked path in one leaves the other CLEAN"
     (`scripts/certify.test.mjs`). Two scratch repositories; an untracked `PROOF-UNTRACKED.md` in the
     frontend; the backend is then asserted at the CLEAN CONSTANTS of BOTH fields (`diffHash` =
     `CLEAN_DIFF_HASH`, `untrackedDigest` = `CLEAN_UNTRACKED_DIGEST`, `untracked` 0, same `head`), and the
     two components' `headTreeHash`es are asserted different. This probe PASSES on the pre-fix code and is
     kept as the PIN it was handed over as: it is the fact a shared reader would silently break (a recorder
     that resolved both components through one listing would print two plausible identities and certify a
     frontend it never looked at).
     GREEN, OBSERVED, before and after the fix — it pins behaviour that was already correct.
  3. "S14: the displacement refusal writes each sha256 EXACTLY once" (`scripts/certify.test.mjs`). TWO
     `sha256:<64 hex>` tokens, each written ONCE, and the LABEL counted: `sha256` appears exactly TWICE in
     the sentence — never four — plus `no /sha256\s+sha256:/`. A token count alone cannot see a doubled
     prefix, which is why the existing S14 case stayed green on it.
     RED, OBSERVED: `not ok` — `the label is written once per value: certify: evidence/two-agents/
     certificate.json already exists with sha256 sha256:ee5f0a3e… and this run would write sha256
     sha256:6d9a11ab…` (4 label occurrences where 2 are correct). GREEN after the fix.
THE TWO LIVE REFUSALS, produced through `./bin/testenv` at this head.
  a. THE COMPONENT-DRIFT REFUSAL, on a fixture built by hand in `/tmp` from the delivered LOCAL-ONLY record
     with ONE component field changed (`components[frontend].untrackedDigest` → `sha256:7777…`). The
     fixture is that same record re-serialised by python's `json` (so non-ASCII characters are written as
     `\u2014` escapes) — a BYTE difference this entry states rather than hides; what the refusal below
     is a finding about is the FIELD, and `PASS 1..5` is what says the rest of the record was read and
     accepted exactly as the delivered one is:
     `./bin/testenv citation --certificate /tmp/component-drift-…/certificate.json --local-only` → **exit
     1**, `PASS 1..5` above it, then `REFUSED 6. frontend: untrackedDigest was sha256:7777… in the record
     and is now sha256:4924351003cb59b9… — a COMPONENT is compared on its OWN tree identity — `head`, the
     tracked diff (`diffHash`), the untracked set (`untracked`) and the untracked content
     (`untrackedDigest`) — because a LOCAL-ONLY record describes the uncommitted bytes in those working
     trees, so it stops being citable the moment THOSE bytes move.` — and NO `headTreeHash`, no
     `compared by its CONTENT`, no `survive its own publication` anywhere in the block or the verdict line.
     BEFORE the fix the same fixture printed the pair's paragraph where the component's rule belonged.
  b. THE DISPLACEMENT REFUSAL, on the delivered pair, WITHOUT `--replace`:
     `./bin/testenv certify --feature two-agents-clean` → **exit 1**, and the sentence is the SUBJECT
     verdict first — `refusing to name an uncommitted tree as if it were a commit — backend (HEAD
     d5173379…, diffHash sha256:3624519a527cb257, 1 tracked and 0 untracked path(s) differ from that HEAD);
     frontend (…, 0 tracked and 1 untracked path(s) differ from that HEAD): pass --working-tree …` — because
     in the DELIVERED state the components are the uncommitted trees this feature exists to describe, so
     the mode decision answers before the displacement can be reached. One flag later, same command, same
     absence of `--replace`: `./bin/testenv certify --feature two-agents-clean --working-tree` → **exit 1**,
     `certify: evidence/two-agents-clean/certificate.json already exists with
     sha256:c45fb7a8eb6134ddc820252b072aa4139a66556cadd300bdd02ad2ea88632dd1 and this run would write
     sha256:75a25385982960974428f0e7e921bf55b67052215204c9704244232250635327 — pass --replace to displace
     it, because a displaced record must be an act and not a side effect`. Each value appears ONCE, and the
     first is the delivered clean record's own hash.
THE SUITES, measured after this unit (exit codes captured directly, not through a pipe): `node --test
scripts/certify.test.mjs` → **39 tests, 39 pass, 0 fail, exit 0** (was 37; probes 2 and 3 added);
`node --test scripts/citation.test.mjs` → **37 tests, 37 pass, 0 fail, exit 0** (was 36; probe 1 added);
`node --test scripts/surface-sentences.test.mjs` → **3 tests, 3 pass, 0 fail, exit 0**;
`TESTENV_PACK=… node --test scenarios/lib/lane.population.test.mjs` → **6 tests, 6 pass, 0 fail, 0
skipped, exit 0**. The counts the verification measured (certify 37, citation 36, surface 3, lane 6) are
therefore each one, three and two cases larger where this unit added one, and unchanged where it did not.
PRESERVE: every earlier case that touches the code this unit changed was run and stayed green — the pair
drift in BOTH modes (which still reads `compared in BOTH modes` and `pair: diffHash was`), the pair's four
compared fields, the one-character head, the forged `comparedFields`, the untracked-only drift end to end,
the four-fields-a-component sentence, the four-label rule, and the S14 displacement case that the doubled
prefix had been hiding behind.
THE HELP PAGES, both **exit 0**, and NO SENTENCE IN THEM CHANGED: `scripts/cli.mjs` is not in this unit's
diff, because the pages already stated both rules and the code was the side that disagreed. The sentences
they carry, now true of the code as well: `citation --help`'s check-6 guarantee — "the recorded tree
identities still match — the PAIR in BOTH modes, compared on `headTreeHash`, `diffHash`, the untracked count
and `untrackedDigest`, and both components' `head`, `diffHash`, the untracked count and `untrackedDigest` as
well when the record is LOCAL-ONLY" — and its pair guarantee — "the pair is compared by its CONTENT, not by
its head: this tool publishes records INTO the pair, so committing one moves that head, and a record must
survive its own publication"; and `certify --help`'s displacement guarantee — "an existing record is never
overwritten as a side effect: without `--replace` the refusal prints BOTH sha256 values (the file's and the
one this run would write), because a displaced record has to be an act somebody can point at".
WHAT THIS UNIT CHANGED, and nothing else: `scripts/citation.mjs` (the two reasons, the two rules),
`scripts/certify.mjs` (the displacement sentence and the comment that says why), `scripts/citation.test.mjs`
(probe 1), `scripts/certify.test.mjs` (probes 2 and 3), and this document (the header base, this entry). No
`Makefile`, no pair write, no product write, no docker, no commit, no `git add`. The product checkouts were
READ only (`git status --short` and `git rev-parse`) and stand exactly as L20 left them.
WHAT THIS UNIT DOES NOT CLAIM: no live `certify` run (it may not build, may not write into the pair and may
not move the head before the delivery), so the re-taken records are the next unit's and their hashes are in
the delivery report; no review tool ran, and that absence is not an approval. The possibility that a record
taken at this head could disagree with the prose above is settled by the re-take itself, not by this entry.
RISK, stated rather than mitigated: item 3 (these sentences ARE the contract a reader checks, and one of them
explained a tree that had not moved — a wrong explanation is worse than a terse one, because it reads as
verified) and item 6 (a probe that pins a sentence rots into a tautology, so each new case asserts the
ABSENCE of the wrong explanation and the LABEL count a token count cannot see — probe 1 would have gone
green on the shipped defect without its `doesNotMatch` half, and probe 3 on the shipped defect without its
label count). Counterweights taken: the RED for both fixed probes was observed on a copy of the pre-fix
commit with only the new test files; both refusals were produced through `./bin/testenv` rather than through
the module's own door; and the record hashes L19/L20 disagree with are named as superseded instead of being
edited out of history.
Scratch state created by this unit, outside the worktree and NOT removed by it: `/tmp/red-probe-GxB5Ke`
(the pre-fix copy), `/tmp/component-drift-xIr9O3` (the forged fixture; an earlier `/tmp/component-drift-hFNhV1`
from a failed first attempt at the same edit), and the log/capture files `/tmp/fc-*.log`,
`/tmp/l21-citation-help.txt`, `/tmp/l21-certify-help.txt`.
