# odd/tasks/identity-image-tags.md — the image tag as TREE IDENTITY, record-governed retention, a LOCAL-ONLY record that refuses, and the stale-process defect

Four defects, and the last one is the most important: **D5** the tag overwrites the previous build so a record names images that no longer exist; **D5b** nothing governs which images survive, so the RECORDS must; **D6** a `LOCAL-ONLY` record stays citable while its stamped image is gone; **D7** `up` does not recreate containers whose image id changed, so a `certify` can measure a process built from OLD bytes and report CERTIFIED.

Branch: `feat/identity-image-tags`. Base: `initial` (`5fd279f9ad13c10e52aae9d2c77dd4d179d8b786`); the pair is at `08c08caf2013bfed67d50e0b2e8a4c94b05f65ea`.
This unit adds NO spec beyond D5, D5b, D6 and D7: S1..S4 quote the Manager's four defects character for character, and S5..S6 quote the proof set and the hygiene rule that bind them. A fifth defect, if one is found, is reported and left for its own unit.

## Specs

S1 — D5, quoted verbatim from the Manager's assignment:
**D5 — the image tag becomes the TREE IDENTITY, and the label and the tag become one fact.** Today `imageSuffix()` returns `local`, so every certify OVERWRITES the previous build of the same tag; measured: a dirty run's images were gone from the daemon minutes later, and the delivered `LOCAL-ONLY` record names ids that no longer exist. Tag by `(head, diffHash)` so identical bytes reuse an image, one changed byte rebuilds one component, two different dirty states keep BOTH images, and the stamp is provable instead of overwritten. The pair's `image:` lines spell the tag; the token comes from `scripts/image-freshness.mjs` so tag and label cannot drift apart.

S2 — D5b, quoted verbatim from the Manager's assignment:
**D5b — retention is governed by the RECORDS.** Before writing its record, `certify` prunes images with this pair's naming that **no record in the pair's `evidence/` names**. It must SKIP pruning entirely — not prune partially — if any record is unreadable. Say in the help page what it removes and what it never removes. No general GC.

S3 — D6, quoted verbatim from the Manager's assignment:
**D6 — a `LOCAL-ONLY` record must REFUSE when its stamped image is gone**, naming the missing id. A `publishable: true` record must NOT depend on the local daemon at all: its clean SHAs let anyone rebuild. Reason: uncommitted bytes cannot be rebuilt by anyone, ever, so a record naming an absent image verifies nothing. Third proof: certify a dirty tree, delete its image, cite it, see the refusal with the id.

S4 — D7, quoted verbatim from the Manager's assignment:
**D7 — the stale-process defect, and this one outranks the tag.** The previous unit measured that after `up --build` rebuilt the images, the `server` and `web` containers were **NOT recreated**. So a `certify` can read stamps from fresh images while the case runs against a container built from OLD bytes, and report CERTIFIED. That is a green measuring a process nobody verified — the exact lie this repository exists to prevent. Make `up` recreate any container whose image id differs from the running one, and PROVE it: `docker ps` image id before, rebuild, `up`, `docker ps` image id after, equal to the new image's id. If the fix belongs in the pair's compose (e.g. a missing `pull_policy` or a pinned `container_name`), say so and fix it there with its own commit.

S5 — the proof set, quoted verbatim from the Manager's assignment:
**PROOF SET, and no pre-existing evidence counts:**
   a. The two-agent case again: one dirty component (tracked change) and one with an untracked file, `certify --working-tree`. Show the identities, the NEW tags, the stamps read back equal, scenario 3/3.
   b. **Both current records must be superseded, and say which rule retires each**: `two-agents` (LOCAL-ONLY) is retired by D6 — its images are gone; `two-agents-clean` (publishable) is retired by the EQUALITY rule — landing this unit changes the core HEAD, so its `tool.commit` no longer equals HEAD. Then re-issue both at the new head.
   c. D6's refusal, with the missing id. D5b's prune, showing a named image survives and an unnamed one goes. D7's before/after image ids.
   d. The measurements, which the previous unit owed and did not take: **cold total wall time**, **immediate repeat of the SAME identities**, per-phase (`plan`, `build`, `up+health`, `scenario`, `record`), CACHED-vs-rebuilt per component, and proof that a repeat writes FRESH record bytes rather than reusing the old ones. If a repeat rebuilds anything, name it with the number — that is a defect to report, not to hide.
   e. `--help` for five verbs still reads as one sentence, and the two new pages gained no sentence they cannot keep.

S6 — hygiene, quoted verbatim from the Manager's assignment: the product checkouts are READ-ONLY INPUTS.
**HYGIENE, and it is not optional: the product checkouts are READ-ONLY INPUTS.** The previous unit left `../llm-wiki-compiler` with ` M packages/wiki/src/dimensions/index.ts` and `../AgentDocumentor` with an untracked `web/PROOF-UNTRACKED.md`, justified as "those bytes are the record's subject". Wrong: a demo's dirt does not get to live in a read-only product repo. Make your own dirt during your own proofs and **leave both checkouts clean at `d5173379` detached and `eb5a430c`**; the records you issue will name them clean. State it in the report.
The companion rules S6 carries, quoted verbatim from the Manager's assignment: `./bin/testenv` is the only entry point; never type `make`; never `--no-verify`; no push; no hooks. Never commit in a product repo, never check anything out there. One unit per concern: the audit trail gets its own commits, and each schema change gets its own sentence in the report.

## Tasks

- [x] T1 — the contract document and the two product checkouts returned to clean. Spec: S6. Route: gentle-ai-worker. Status: done. Commit: pending close-out
- [ ] T2 — D5: the tag becomes the tree identity, computed once in `scripts/image-freshness.mjs` and spelled by the pair's `image:` lines. Spec: S1. Route: gentle-ai-worker. Status: pending. Commit: pending close-out
- [ ] T3 — D5b: `certify` prunes only what no record names, and skips entirely when a record cannot be read; the help page says both. Spec: S2. Route: gentle-ai-worker. Status: pending. Commit: pending close-out
- [ ] T4 — D6: a `LOCAL-ONLY` record refuses when its stamped image is gone; a publishable one never asks the daemon. Spec: S3. Route: gentle-ai-worker. Status: pending. Commit: pending close-out
- [ ] T5 — D7: `up` recreates a container whose image id differs from what the compose model resolves. Spec: S4. Route: gentle-ai-worker. Status: pending. Commit: pending close-out
- [ ] T6 — the proof set and the measurements, then both records re-issued at the new head. Spec: S5. Route: gentle-ai-worker (runs) + gentle-ai-verify (independent verification). Status: pending. Commit: pending close-out
- [ ] T7 — close-out: every Commit cell, the verifier verdict, the final Log entry. Spec: S5, S6. Route: gentle-ai-worker. Status: pending. Commit: pending close-out

T2..T6 are ROUTES chosen by the Lead, not estimates of size; each commit is one work unit, and no task is done until its row names `Status: done` with observed evidence behind it.

## Log

L1 — the assignment, verbatim (Manager, branch feat/identity-image-tags). Four blocks quoted character for character; the four defects, the proof set and the hygiene rule are NOT repeated here because ## Specs quotes them in full (S1..S6), and a second copy would be a second promise about one contract.

  [1] the first instruction, verbatim:
FIRST: `command -v git docker bash` — no shell and no delegation to executors: reply exactly "NO EXECUTOR TOOLS" and stop.

  [2] the base line, verbatim:
BASE: `initial` at `5fd279f9ad13c10e52aae9d2c77dd4d179d8b786` (core), pair at `08c08caf2013bfed67d50e0b2e8a4c94b05f65ea`. READ FIRST: the core's `scripts/certify.mjs` and `scripts/citation.mjs` as delivered, the pair's `evidence/two-agents/certificate.json` and `evidence/two-agents-clean/certificate.json`, the pair's `AGENTS.md`, and `testenv docs` — the previous unit's own feature document, which records the reasoning, the schema v1→v2→v3 migration and the two incidents. Do not re-derive what that document already proves.

  [3] the constraints, verbatim:
CONSTRAINTS: `./bin/testenv` is the only entry point; never type `make`; never `--no-verify`; no push; no hooks. Never commit in a product repo, never check anything out there. One unit per concern: the audit trail gets its own commits, and each schema change gets its own sentence in the report.

  [4] the return list, verbatim:
RETURN: branch head, `git log --oneline initial..HEAD`, `git show --stat`, both new record JSONs, every proof with exit code and the decisive line, the five-phase timings, the superseded-and-reissued table, `git status --short` of all four repositories, FAILED/SKIPPED/UNPROVEN named, and `Risk:`. Do not add spec beyond D5/D5b/D6/D7 — if you find a fifth defect, report it and leave it for its own unit.

L1b — T1's correction, from the independent inspection's advisory 1: L1 described the assignment instead of carrying it. What changed is L1's TEXT, not the contract — S1..S6 were already byte-identical to the Manager's words (the inspection confirmed each by full-line equality), and no T# row moved.

L1a — this document is created by T1 of the plan, before the first source write, and adds no spec beyond S1..S4.

L2 — T1 closed (this document plus the two hygiene commands), one work unit, NOT committed, and no source byte written. Observed proof, in the order it was taken, from `/home/urgosxd/.herdr/worktrees/test-wiki-agent/feat-identity-image-tags`:
  * STATE BEFORE, measured and not assumed: `git -C /home/urgosxd/Desktop/ofk/llm-wiki-compiler status --short` → ` M packages/wiki/src/dimensions/index.ts`, exit 0; `git -C /home/urgosxd/Desktop/ofk/AgentDocumentor status --short` → `?? web/PROOF-UNTRACKED.md`, exit 0. Both heads already matched the assignment (`d5173379e8be41eb2ea8055755f735b78e8e915b`, `eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5`), so nothing was forced and no head moved.
  * THE TWO HYGIENE COMMANDS, exactly as commissioned and nothing else in either product repo:
    `git -C /home/urgosxd/Desktop/ofk/llm-wiki-compiler checkout -- packages/wiki/src/dimensions/index.ts` → exit 0;
    `rm -f /home/urgosxd/Desktop/ofk/AgentDocumentor/web/PROOF-UNTRACKED.md` → exit 0.
  * STATE AFTER: `git -C /home/urgosxd/Desktop/ofk/llm-wiki-compiler rev-parse HEAD` → `d5173379e8be41eb2ea8055755f735b78e8e915b`, exit 0, and its `status --short` prints NOTHING, exit 0; `git -C /home/urgosxd/Desktop/ofk/AgentDocumentor rev-parse HEAD` → `eb5a430c5dcd68713ef4dcd4f37d42cf91194cb5`, exit 0, and its `status --short` prints NOTHING, exit 0. Both checkouts are clean at the heads the assignment names.
  * POSITION, recorded because the assignment's words are `d5173379` detached and `eb5a430c`: `git -C …/llm-wiki-compiler rev-parse --abbrev-ref HEAD` → `HEAD` (detached, as required); `git -C …/AgentDocumentor rev-parse --abbrev-ref HEAD` → `main`, which is where that checkout's `eb5a430c` already sat and is the position this unit FOUND and leaves — no checkout, no branch move, no commit in either repository.
  * THE DOCUMENT'S OWN PROOF: `odd/tasks/identity-image-tags.md` exists; `git status --short` in this core checkout prints exactly one line, `?? odd/tasks/identity-image-tags.md`; `grep -c '^S[0-9]'` over the `## Specs` section reports 6, with the six anchors at S1..S6 and the companion sentence to S6 deliberately not beginning with an `S`+digit; and every quoted block was diffed byte for byte against a copy of the assignment's own text written to `/tmp/identity-image-tags-specs-ref.txt` — seven blocks (S1..S6 plus S6's companion rules), one occurrence each, `ALL_7_BLOCKS_BYTE_IDENTICAL: True` — that copy then removed, together with the extracted section file, and the removal reported.
  * ONE CORRECTION, recorded rather than smoothed: the first run of that count printed SEVEN, because the companion sentence's label read `S6's companion rules, …` and so matched `^S[0-9]` on its own. The label was reworded and the CHECK was not loosened; the count is 6 now, measured again on the file as it stands.
S6 is covered here — and only S6: this unit lands the contract document and returns the two product checkouts to clean. It writes no spec beyond S1..S6 and claims no behaviour of D5/D5b/D6/D7: T2..T7 own those, and none of them is done. T1's row is `[x]` from the proof above; `Commit: pending close-out`, because this unit is not committed and no SHA is invented.
  * THE INSPECTION THAT PRODUCED THIS CORRECTION, read-only, quoted as it returned and re-measured before the edit: `git status --short` → `?? odd/tasks/identity-image-tags.md` (one path, and nothing staged — `git diff --cached --stat` printed NOTHING, exit 0); `git diff --stat` printed NOTHING, exit 0; `git log --oneline initial..HEAD` printed NOTHING, exit 0; the `## Specs` section carried 6 anchors; the `## Tasks` section carried 7 rows with exactly one `[x]`; every Commit cell read literally `pending close-out` and no 40-hex sha appeared in any of them (`grep -cE 'Commit: [0-9a-f]{40}'` → 0); backend detached at `d5173379e8be…` clean; frontend on `main` at `eb5a430c5dcd…` clean; pair `08c08caf…` clean; the file was 61 lines with sha256 `d0fa10c1f23cce3dde4c1a07c4f7fe22408893ebb27bd9263b8106db41709f4e`.
  * THE PROBE TEST THE INSPECTOR OFFERED, and why the Lead declined it: `scripts/odd-doc.test.mjs` would have pinned this document's shape (its anchors, its rows, its Commit cells) as a suite case. Declined on three grounds — this unit's Risk is none, so nothing here needs a durable regression net; a test that hard-codes ONE document's path rots on the next feature's document and would then be deleted or disabled rather than fixed; and the returned plan authorizes the writer's own self-verification instead of a separate verifier. So nothing was added to `scripts/`, and the anchors plus the byte-identity diff of L1's blocks are the check.
  * THE FRONTEND CHECKOUT SITS ON BRANCH `main` AT `eb5a430c5dcd…`, not detached, and that is the position the assignment named for it; moving it would itself violate S6's "never check anything out there". Recorded so a later reader does not read the missing `detached` as an unpaid item.
