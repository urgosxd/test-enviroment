# odd/tasks/fix-identity-proof-three-holes.md — the three holes the previous unit MEASURED and left, and the doors that must refuse them

Three holes: **HOLE 1** the tag hashes the tracked diff only, so an untracked change does not move it; **HOLE 2** a record's image requirement is the TAG plus its STAMP, never the docker image id; **HOLE 3** `certify` can measure containers that run older bytes.
Branch: `fix/identity-proof-three-holes`. Base: `initial` at `1fbcddebeceafa374448efb566bc4acd2ec82bf0`.
This unit adds no spec of its own: S1..S6 quote the Manager's assignment character for character, and S7 states the design the Lead fixed after reading the code, whose author is the Lead and NOT the user.

## Specs

S1 — HOLE 1, quoted verbatim, from odd/tasks/fix-identity-proof-three-holes (Manager assignment), L1:

```
the tag hashes the tracked diff only, so an UNTRACKED change does not move it. That is the two-agent case: the frontend's new file is untracked, so `eb5a430c5dcd-e3b0c44298fc1c14` stayed put while the bytes changed. Two different dirty states then share one image and the second certify reuses the first build. Fix: the tag token must be derived from the SAME identity the record carries — `head`, `diffHash` AND `untrackedDigest` — so any change in any of the three produces a different tag. Keep the tag short and readable; keep label and tag derived from one function. PROVE with the case that mattered: frontend with one untracked file → tag A; edit that same file → tag B; both images present; each record cites its own; a record at A is not satisfied by B.
```

S2 — HOLE 2, quoted verbatim, from odd/tasks/fix-identity-proof-three-holes (Manager assignment), L1:

```
resolved by the human's decision, verbatim: "el tag". A record's image requirement is the TAG plus its STAMP, never the docker image id. So: `citation`'s image check asks (a) does the tag exist on the host, and (b) does that image's stamp equal the recorded identity. A DIFFERENT id under the same tag with the same stamp is a rebuild of identical bytes and is ACCEPTABLE — that is the whole point. An absent tag still REFUSES for a LOCAL-ONLY record (nothing can rebuild uncommitted bytes). A tag that exists with a DIFFERENT stamp REFUSES — that is someone re-tagging bytes that are not ours, and it is the worse failure of the two. The id may stay in the record as INFORMATIONAL and must be labelled as such in the record schema and in `notCovered`; nothing may depend on it.
```

S3 — HOLE 3, quoted verbatim, from odd/tasks/fix-identity-proof-three-holes (Manager assignment), L1:

```
`certify` can measure containers running older bytes. D7 fixed `up`; `certify` can still read a stamp from a fresh image while the running container is older. Fix: before the scenario runs, `certify` reads each component's RUNNING container image id and compares it to the image it stamped; if they differ, recreate through the existing guard and RE-READ; if they still differ, REFUSE naming component, container id and stamped tag/id, and do NOT write a record. PROVE it: move a component's tree, certify WITHOUT calling `up`, and show either the recreate or the refusal — never a CERTIFIED over stale bytes.
```

S4 — PROOF SET, quoted verbatim, from odd/tasks/fix-identity-proof-three-holes (Manager assignment), L1:

```
   a. Hole 1's two-tag demonstration, with both images listed on the host by tag and stamp.
   b. Hole 2's three outcomes: same tag + same stamp but a rebuilt id → **CITABLE**; tag removed → REFUSED naming the tag; tag re-pointed at different bytes (or its stamp altered) → REFUSED naming the stamp mismatch. This is the check that proves the decision actually shipped.
   c. Hole 3's refusal or recreate, with the container id and the stamped value printed.
   d. Both records superseded and reissued at the new head — the EQUALITY rule retires them the moment the core moves, so this is not optional. And now observe the thing hole 2 was for: **re-certify twice over the SAME identities and show the second run does NOT invalidate the record it just made**, even though docker minted a new image id.
   e. The five-phase timings again for cold and repeat — the previous numbers were 56.8 s and 43.0 s; say whether your change moved them.
```

S5 — CONSTRAINTS, quoted verbatim, from odd/tasks/fix-identity-proof-three-holes (Manager assignment), L1:

```
`./bin/testenv` only; never `make`; never `--no-verify`; no push; no hooks; product checkouts untouched and left clean at `d5173379` detached and `eb5a430c`. Do not add a verb. Do not change the certificate schema version unless you must — if you do, one sentence in the report explaining why a v3 record cannot be read correctly.
```

S6 — RETURN, quoted verbatim, from odd/tasks/fix-identity-proof-three-holes (Manager assignment), L1:

```
branch head, `git log --oneline initial..HEAD`, `git show --stat`, both record JSONs, every proof with exit code and the decisive line, the timings, `git status` of all four repositories, FAILED/SKIPPED/UNPROVEN named, `Risk:`. If a hole turns out to be deeper than described, report it with the measurement instead of widening the unit.
```

S7 — the design the Lead fixed after reading the code, which a worker must NOT re-decide. AUTHOR: LEAD, NOT THE USER — this spec is not quoted from any user, it is the Lead's own declaration, and its source is odd/tasks/fix-identity-proof-three-holes (Lead design), L2:

```
The design constraints the Lead fixed after reading the code, which a worker must NOT re-decide:
(a) the tag grammar becomes `<head12>-<diff16>-<untracked12>`, all lowercase hex, and `UNIDENTIFIED_TREE_TAG` becomes `unknown-unknown-unknown`; ONE function (`tagOf` in scripts/image-tag.mjs) derives the tag, and nothing else computes a tag.
(b) `scripts/image-freshness.mjs`'s `stampOf` must stop being a SECOND computation of "what git says": for a component it DELEGATES to `scripts/repositories.mjs`'s `treeIdentity` and maps its fields. `treeIdentity`'s own contract is NOT widened (48 pinned cases), except that the untracked digest primitive gains a pathspec so the provider-stub subtree keeps an honest untracked value.
(c) NO new image label is added (`testenv.stamp.untracked`): the pair repository's compose includes declare the labels and are outside this commission's edit surface, and the tag already carries the third component of the identity.
(d) the certificate schema id STAYS `testenv/certificate/v3`: no check depends on the docker image id any more, so a v3 record written before this change is still read correctly; only `images[].id` is renamed to `images[].idInformational`.
(e) `certify`'s phases are `plan`, `stamps`, `record` and the Makefile runs `plan → up → stamps → scenario → record`; certify NEVER runs the scenario. The stale-container guard therefore runs in `stamps` (recreate allowed, before the scenario) and re-checks in `record` (NO recreate — the scenario already ran — and no record is written when it is stale).
(f) `certify` must not become a new container reader: it calls `scripts/recreate-stale.mjs`'s exported readers, so the only `docker inspect` on a container stays in that module.
```

## Tasks

- [x] T1 — One identity, one tag. Spec: S1, S7a-c. Route: gentle-ai-worker. Status: done. Commit: pending close-out.
  Scope: `scripts/image-tag.mjs`, `scripts/image-freshness.mjs`, `scripts/repositories.mjs`, `scripts/certify.mjs`'s stamp comparison, `scripts/image-freshness.test.mjs`, `scripts/certify.test.mjs`.
  Verification:
      node --test scripts/image-freshness.test.mjs
      node --test scripts/certify.test.mjs
  Proof required: a case where an ALREADY-UNTRACKED file is edited and the tag moves; a case where the tag says A and the recorded identity says B and the stamp comparison refuses it.
  Evidence: image-freshness `# tests 20 / # pass 20 / # fail 0`, certify `# tests 51 / # pass 51 / # fail 0`, surface-sentences `# tests 4 / # pass 4 / # fail 0`, all exit 0 — including the correction round's literal `tagOf` pin, `compareStamps` ORDER case and S7b one-owner case. See L5 and L6.
- [ ] T2 — The image requirement is the TAG plus its STAMP. Spec: S2, S7d. Route: gentle-ai-worker. Status: pending. Commit: pending close-out.
  Scope: `scripts/citation.mjs`, `scripts/certify.mjs` (record composer + the `notCovered` list), `scripts/cli.mjs`'s citation page sentences, `scripts/citation.test.mjs`, `scripts/certify.test.mjs`.
  Verification:
      node --test scripts/citation.test.mjs
      node --test scripts/certify.test.mjs
  Proof required: the three outcomes of S4b as unit cases, and an assertion that no case asks the image door for an IMAGE ID.
- [ ] T3 — certify refuses or recreates a stale running container. Spec: S3, S7e-f. Route: gentle-ai-worker. Status: pending. Commit: pending close-out.
  Scope: `scripts/certify.mjs`, `scripts/cli.mjs`'s certify page sentences, `scripts/certify.test.mjs`, and — ONLY if a tracked sentence became false — `Makefile` and `AGENTS.md`, with `scripts/surface-sentences.test.mjs` kept green.
  Verification:
      node --test scripts/certify.test.mjs
      node --test scripts/surface-sentences.test.mjs
      node --test scripts/citation.test.mjs scripts/certify.test.mjs scripts/image-freshness.test.mjs scripts/recreate-stale.test.mjs scripts/surface-sentences.test.mjs
- [ ] T4 — The live proof set and the reissued records. Spec: S4. Route: gentle-ai-verify for the measurements, gentle-ai-worker if a fix is needed. Status: pending. Commit: pending close-out.
  Verification: S4a-e, each with the exact command, its exit code and the decisive line. Records are written by the tool only (`./bin/testenv certify`), never by hand, and the pair's `evidence/` is the only place they land.
- [ ] T5 — Close-out: the document's own Commit fields and the Log. Spec: none of its own; it fills the Commit cells above. Route: none — bookkeeping only, and the parent owns the commit. Status: pending. Commit: this commit.
- [x] T0 — Create this document. Spec: none — it precedes T1..T5 and states no behaviour. Route: gentle-ai-worker. Status: done. Commit: pending close-out, because this unit is not committed and no SHA is invented for it. Evidence: `wc -l odd/tasks/fix-identity-proof-three-holes.md` → 117; `grep -c '^S[0-9]' odd/tasks/fix-identity-proof-three-holes.md` → 7.

## Log

L1 — the Manager's assignment, verbatim, character for character and with no line reflowed:

```
FIRST: `command -v git docker bash` — no shell and no delegation: reply exactly "NO EXECUTOR TOOLS" and stop.

BASE: `initial` at `1fbcddebeceafa374448efb566bc4acd2ec82bf0`. READ FIRST: `scripts/certify.mjs`, `scripts/citation.mjs`, `scripts/image-freshness.mjs`, the `up` recreate guard, and the pair's `evidence/two-agents*/certificate.json`. The previous unit MEASURED three holes and deliberately left them. You close them. A sibling branch (`feat/doctor-pair-is-apt`) may land first and add one verb; if your rebase conflicts in `scripts/cli.mjs`, keep both sides — your edit there is one help sentence.

HOLE 1 — the tag hashes the tracked diff only, so an UNTRACKED change does not move it. That is the two-agent case: the frontend's new file is untracked, so `eb5a430c5dcd-e3b0c44298fc1c14` stayed put while the bytes changed. Two different dirty states then share one image and the second certify reuses the first build. Fix: the tag token must be derived from the SAME identity the record carries — `head`, `diffHash` AND `untrackedDigest` — so any change in any of the three produces a different tag. Keep the tag short and readable; keep label and tag derived from one function. PROVE with the case that mattered: frontend with one untracked file → tag A; edit that same file → tag B; both images present; each record cites its own; a record at A is not satisfied by B.

HOLE 2 — resolved by the human's decision, verbatim: "el tag". A record's image requirement is the **TAG plus its STAMP**, never the docker image id. So: `citation`'s image check asks (a) does the tag exist on the host, and (b) does that image's stamp equal the recorded identity. A DIFFERENT id under the same tag with the same stamp is a rebuild of identical bytes and is ACCEPTABLE — that is the whole point. An absent tag still REFUSES for a LOCAL-ONLY record (nothing can rebuild uncommitted bytes). A tag that exists with a DIFFERENT stamp REFUSES — that is someone re-tagging bytes that are not ours, and it is the worse failure of the two. The id may stay in the record as INFORMATIONAL and must be labelled as such in the record schema and in `notCovered`; nothing may depend on it.

HOLE 3 — `certify` can measure containers running older bytes. D7 fixed `up`; `certify` can still read a stamp from a fresh image while the running container is older. Fix: before the scenario runs, `certify` reads each component's RUNNING container image id and compares it to the image it stamped; if they differ, recreate through the existing guard and RE-READ; if they still differ, REFUSE naming component, container id and stamped tag/id, and do NOT write a record. PROVE it: move a component's tree, certify WITHOUT calling `up`, and show either the recreate or the refusal — never a CERTIFIED over stale bytes.

PROOF SET — live, nothing pre-existing:
   a. Hole 1's two-tag demonstration, with both images listed on the host by tag and stamp.
   b. Hole 2's three outcomes: same tag + same stamp but a rebuilt id → **CITABLE**; tag removed → REFUSED naming the tag; tag re-pointed at different bytes (or its stamp altered) → REFUSED naming the stamp mismatch. This is the check that proves the decision actually shipped.
   c. Hole 3's refusal or recreate, with the container id and the stamped value printed.
   d. Both records superseded and reissued at the new head — the EQUALITY rule retires them the moment the core moves, so this is not optional. And now observe the thing hole 2 was for: **re-certify twice over the SAME identities and show the second run does NOT invalidate the record it just made**, even though docker minted a new image id.
   e. The five-phase timings again for cold and repeat — the previous numbers were 56.8 s and 43.0 s; say whether your change moved them.

CONSTRAINTS: `./bin/testenv` only; never `make`; never `--no-verify`; no push; no hooks; product checkouts untouched and left clean at `d5173379` detached and `eb5a430c`. Do not add a verb. Do not change the certificate schema version unless you must — if you do, one sentence in the report explaining why a v3 record cannot be read correctly.

RETURN: branch head, `git log --oneline initial..HEAD`, `git show --stat`, both record JSONs, every proof with exit code and the decisive line, the timings, `git status` of all four repositories, FAILED/SKIPPED/UNPROVEN named, `Risk:`. If a hole turns out to be deeper than described, report it with the measurement instead of widening the unit.
```

L2 — Lead: convention gate resolved; skills = testenv-multirepo (mandatory); design constraints fixed as S7.

L3 — Lead: evidence read (scripts/certify.mjs, scripts/citation.mjs, scripts/image-tag.mjs, scripts/image-freshness.mjs, scripts/recreate-stale.mjs, scripts/repositories.mjs treeIdentity, the pair's evidence/two-agents{,-clean}/certificate.json); the two records DO share tag eb5a430c5dcd-e3b0c44298fc1c14 with different ids, which is S1 measured in the record itself.

L4 — T0 closed: this document created, one work unit, DOCUMENTATION ONLY (this file and nothing else), NOT committed and NOT staged. Observed proof, from `/home/urgosxd/.herdr/worktrees/test-wiki-agent/fix-identity-proof-three-holes`: `wc -l odd/tasks/fix-identity-proof-three-holes.md` → 117, and `grep -c '^S[0-9]' odd/tasks/fix-identity-proof-three-holes.md` → 7, the anchors reading S1..S7 with no eighth; `git status --short` prints exactly one line, `?? odd/tasks/fix-identity-proof-three-holes.md`; the branch is `fix/identity-proof-three-holes` at `1fbcddebeceafa374448efb566bc4acd2ec82bf0`, which is the base S1..S6 name. No requirement was added to S1..S6: each was copied from the assignment text given to this unit character for character, and the only moves are the ones declared here — the Manager's `HOLE n — ` lead-in and its bold emphasis moved into each spec's own label and prose (S2's emphasised `TAG plus its STAMP` reads `TAG plus its STAMP`), the `PROOF SET` header became S4's label, and no word changed; the check that this is true of one copy rather than two claims is a byte comparison of each spec block against the same block inside L1, which reported True for all six. S7 is declared as the Lead's, not the user's, in its own label. T0's row is `[x]` from the proof above; `Commit: pending close-out`, because this unit is not committed and no SHA is invented for it.

L5 — T1 closed (one identity, one tag; S1, S7a-c). ONE WORK UNIT, one slice: `scripts/image-tag.mjs` (grammar `^[0-9a-f]{12}-[0-9a-f]{16}-[0-9a-f]{12}$`, `UNIDENTIFIED_TREE_TAG` = `unknown-unknown-unknown`, `tagOf` on three all-or-nothing parts, docblock rewritten with the third segment's reason), `scripts/repositories.mjs` (the untracked primitive gains a pathspec and the new export `untrackedDigestUnder`; `treeIdentity`'s shape and values untouched), `scripts/image-freshness.mjs` (`stampOf` DELEGATES to `treeIdentity` for `kind: "repo"` and asks `untrackedDigestUnder` for a subtree; no new export variable), `scripts/certify.mjs` (`compareStamps` compares the TAG as an additional, last finding), the two test files, and ONE header sentence in `scripts/stamps.sh` that had become false. Plus ONE comment block in `scripts/compose.sh` (lines 73-77), which had also become false and was repaired in this SAME work unit: comment-only, no executed line touched (`git diff -U0 scripts/compose.sh`, with the `#` lines filtered out, prints nothing), verified by a second worker independent of the author. Nothing else was written and nothing was committed.
  RED, observed before any implementation: `node --test scripts/image-freshness.test.mjs` → `# tests 18 / # pass 13 / # fail 5`, exit 1, the decisive one being `not ok 8 … two different dirty states answered ONE tag — the second build reuses the first image, and the record that names it names bytes nobody built`, with `expected: 'cb186dd97176-e3b0c44298fc1c14'` and `actual: 'cb186dd97176-e3b0c44298fc1c14'` (the third `untracked` segment absent, so the edit moved nothing); the other four were `tagOf` answering a two-part tag for `KNOWN`, `unknown-unknown` instead of `unknown-unknown-unknown`, a clean tree and an untracked file answering the SAME tag, and a subtree stamp with `untrackedDigest: undefined`. `node --test scripts/certify.test.mjs` → `# tests 50 / # pass 49 / # fail 1`, exit 1: `not ok 23 … Expected values to be strictly equal: 0 !== 1` — the tag-mismatch case exited 0 because the comparison did not read the tag.
  GREEN, after the change: the three contracted commands, each run in the foreground — `node --test scripts/image-freshness.test.mjs` → exit 0, `# pass 18 / # fail 0`; `node --test scripts/certify.test.mjs` → exit 0, `# pass 50 / # fail 0` (the 48 pre-existing cases included, none relaxed); `node --test scripts/surface-sentences.test.mjs` → exit 0, `# pass 4 / # fail 0`.
  PRESERVE / differential: `treeIdentity` was compared byte-for-byte between a `git archive initial` copy in a throwaway temp directory and this tree over four scratch checkouts — clean, tracked-dirty, one-untracked, and two-untracked with `excludePaths` — reporting `treeIdentity byte-identical=true` for each, and `untrackedDigestUnder(name, dir, {}) === treeIdentity(...).untrackedDigest` for each, so the whole-tree identity (the field `provenance` and `certify` read) did not move. Two pre-existing fixtures had to stop asserting a state the new rule correctly refuses, and NO expectation was relaxed: `scripts/certify.test.mjs`'s `stampsFor` rendered every image as `:local` (a tag the comparison now refuses) and the prune fixture spelled two-part tags; both now DERIVE the tag from the identity their labels carry.
  Convention: the tag is the WHOLE identity, `<head12>-<diff16>-<untracked12>`, and `tagOf` in `scripts/image-tag.mjs` is its ONE derivation — nothing else may compute a tag.
  Convention: `tagOf` is all-or-nothing; a stamp missing any of the three parts answers `unknown-unknown-unknown`, never a tag with an invented segment, and the untracked part it reads is the DIGEST (from `untrackedDigest` when the stamp carries a whole identity, from `untracked` when a caller projects the three parts) — never the count.
  Convention: the image tag is a contract consumed outside this module (the pair's compose interpolates it and every existing certificate names an old-shape tag), so a grammar change re-tags every existing record; that is what T4's reissue exists for.
  Convention: NO new image label (`testenv.stamp.untracked`) — the third part of the identity lives in the tag, because the pair's compose includes declare the labels and are outside this commission.
  Convention: `certify` compares the TAG as an ADDITIONAL, LAST finding, and only after the labels agree, so the more specific label sentence is never replaced by the general one.
  FINDING, once outside this unit's edit surface and repaired INSIDE it after all: `scripts/compose.sh:75` spelled the old grammar (`<head12>-<diff16>`), so that sentence had become false — it was corrected in this same work unit, comment-only with no executed line touched, and verified by a second worker. The unit's write surface therefore includes `scripts/compose.sh` and `scripts/stamps.sh` as well.
  LIMITATION: the live `node scripts/image-freshness.mjs --export` cannot run in this worktree at all — it exits 1 with `pack.yaml: the descriptor cannot be read (ENOENT …)` because this checkout carries no `pack.yaml`, which is the base state and not this unit's doing; the stamps are therefore proven by scratch-repository cases only, and the live proof set stays T4's.

L6 — CORRECTION ROUND on T1, after an independent verifier inspected the delivered unit. Two defects and four gaps, all fixed in place, design untouched. (1) DEFECT, a docblock line at COLUMN 1: `scripts/certify.mjs`'s `compareStamps` docblock had `differently (nobody can say which one ran), and an image whose TAG is not the tag this identity` starting at column 1 instead of ` * `. Prefix restored; proof: `grep -n '^[^ *]' scripts/certify.mjs | head -40` now reports only the shebang, `/**` openers, `import`/`export`/`const` lines and `#!/usr/bin/env node` — no interior docblock line among them — and `node --check scripts/certify.mjs` exits 0. (2) DEFECT, L5 contradicted the tree: its closing FINDING claimed `scripts/compose.sh:75` was "NOT repaired", while the sentence HAD been corrected comment-only in the same work unit; that sentence and the "nothing else was written" claim are corrected in place above, not deleted or reworded away. (3) GAP, Risk item 6: `scripts/certify.test.mjs`'s `stampsFor` and `OWN_TAG_*` derived their tags by CALLING `tagOf`, so a regression in segment ORDER or WIDTH would be mirrored by the fixture. ONE new case in `scripts/image-freshness.test.mjs` pins `tagOf` to a HARD-CODED literal from the pair's own record — `tagOf({head: "d5173379e8be41eb2ea8055755f735b78e8e915b", diff: "sha256:c8904b38955ce542", untrackedDigest: "sha256:79e86531efe459b5cbefec9cedaf0840a26db3ac1d68d9cba9dc9ebf217653e3"}) === "d5173379e8be-c8904b38955ce542-79e86531efe4"`, with the widths 12/16/12 asserted separately. The two `certify` fixtures still derive their tags; with the literal present the derivation is a consistency check. (4) GAP, the ORDER of `compareStamps`' findings was unproven: ONE new case in `scripts/certify.test.mjs` gives one image whose label head/diff DO NOT match AND whose tag is foreign, and asserts EXACTLY one problem, labelled by `is stamped head` with both of its values, and NOT carrying the tag vocabulary (`carries the tag`, the foreign tag, the identity's own tag, `not the bytes this phase resolved`). (5) GAP, two pre-existing cases asserted a render the tool can never emit: the two-part tags `eb5a430c5dcd-0123456789abcdef` and `001122334455-3624519a527cb257` in `scripts/image-freshness.test.mjs` are now THREE-part (`FRONTEND_TAG = "eb5a430c5dcd-0123456789abcdef-e3b0c44298fc"`, `STUB_TAG = "001122334455-3624519a527cb257-e3b0c44298fc"`) and `deadbeefcafe-0123456789abcdef` likewise; `TAG_GRAMMAR` validation was deliberately NOT added to `verifyModel`. (6) GAP, S7b was only proven behaviourally: ONE new case imports `untrackedDigestUnder` and `treeIdentity` from `./repositories.mjs` and asserts, in a scratch repo (clean and then with one untracked file), that `untrackedDigestUnder(name, dir, {}) === treeIdentity(name, dir).untrackedDigest` and that `stampOfRepo(directory)` answers `treeIdentity`'s `head`/`diffHash`/`untracked`/`untrackedDigest` field for field — "one owner, no second computation" as an assertion. Fixture is `mkdtemp` under `os.tmpdir()`, removed in `t.after`.
  GREEN, the three contracted commands, each in the foreground: `node --test scripts/image-freshness.test.mjs` → exit 0, `# tests 20 / # pass 20 / # fail 0` (18 pre-existing + 2 new); `node --test scripts/certify.test.mjs` → exit 0, `# tests 51 / # pass 51 / # fail 0` (50 pre-existing + 1 new); `node --test scripts/surface-sentences.test.mjs` → exit 0, `# tests 4 / # pass 4 / # fail 0`. No pre-existing case was relaxed, skipped, or edited except the two-part literals of item 5, which were tightened to the grammar the tool emits.
  RED: NOT OBTAINABLE for the three new cases, and said plainly rather than staged. Each is an ADDITION over behaviour that already ships correctly, so against this tree it is green on first run; the honest substitute is a mutation check on a throwaway copy of `scripts/` in `mktemp -d` (never in this worktree, never committed), and it was run: with the LABEL finding moved to run AFTER the tag finding, the new ORDER case fails (`# tests 1 / # pass 0 / # fail 1`) while the tag-only case still passes — so the ORDER case is what holds the order; and with `tagOf` mutated to emit `diff` before `head`, the new literal case fails (`# tests 1 / # pass 0 / # fail 1`) while `scripts/certify.test.mjs`'s derived fixtures still PASS — the verifier's Risk-item-6 gap, demonstrated rather than argued. Both mutations were reverted by deleting the scratch copy; `git status --short` shows no scratch path.
  VERIFIER SCRATCH REMOVED: `rm -rf /tmp/t1verify-dUAsUh` → exit 0, and `ls -d /tmp/t1verify-dUAsUh` reports `No such file or directory`.
