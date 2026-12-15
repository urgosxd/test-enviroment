# fix-red-is-not-misuse — a RED lane reports exit 1, never "misuse"

Feature branch: `fix/red-is-not-misuse` · Base: `initial` @ `c3d1578d02307691873752bc3299d035a5544421` · One concern: the exit-code truth of `./bin/testenv scenario`.

## Specs

S1. When the lane RAN and failed, the CLI exits **1** and prints the lane's own sentence: «lane ran and failed → exit **1**, sentence `lane: RED — the runner exited N`, naming the report path.» The word `misuse` must not appear anywhere in that output.

S2. The mechanism is fixed, not the prose: «**the recipe records the lane's real exit status in the run's artifact directory, and the CLI reads it.**» The recorded status is the RUNNER's own exit code N, not make's 2 and not lane's normalised 1, because S1's sentence names N.

S3. Genuine misuse is unchanged: «invocation actually wrong (unknown verb, unknown flag, bad combination) → exit **2**, unchanged.» Nothing is started and stdout stays empty.

S4. An unreadable record is neither green nor a typo: «lane status RECORD not readable → the CLI must say it could not determine the lane's status and must NOT say "misuse". «I could not look» is never «you typed it wrong».» The CLI exits 1 (never 2) and its sentence names that it could not determine the lane's status.

S5. The documented contract does not move: «KEEP THE DOCUMENTED CONTRACT STABLE: the pair's `AGENTS.md` documents exit 2 for a named refusal (pair `scenarios/` absent, empty, unlistable). Those do not change — they are invocation-level refusals and stay 2. Only a RUN that happened gets 1.» Verbatim, pair `AGENTS.md:105`: «Exit 2 is a refusal, not a result: the launcher names WHICH state it found — the pair's `scenarios/` absent, empty, or unreadable (`scenarios/lib/lane.mjs:234`, refused at `:1196`) — and nothing was measured.» Consequence for S2: the record carries the VERDICT (ran-green / ran-red / refused-before-measuring), not only a number, or the CLI cannot keep refused-before-measuring at 2 while a RED run becomes 1.

S6. Proof (a), live, in this order: «Break one assertion in the PAIR's case (the case lives there now), run `./bin/testenv scenario --run-id red1 --scenario <name>`, and paste: the exit code (**1**), the sentence, the absence of the word `misuse`, and the report path. Restore the case and prove the restore (`sha256` equals `git show HEAD:`).»

S7. Proof (b): «Green again: exit 0, `lane: GREEN`.»

S8. Proof (c): «Genuine misuse: `./bin/testenv scenario --bogus` → exit 2, 0 bytes stdout. And `./bin/testenv certify --nonsense` → 2. These must be untouched.»

S9. Proof (d): «The named refusals still 2: point `--scenario` at a name that does not exist, and at a pair whose `scenarios/` is temporarily empty. Restore.»

S10. Proof (e): «A failure that is NOT the case: make `up` fail (a port already bound, or a bad compose include you restore) → exit 1 with the honest sentence, never 2.»

S11. Proof (f): «The missing-record branch: with the status record removed by hand, the CLI names that it could not determine the lane's status and does not claim misuse.»

S12. Proof (g): «The differential that protects the other five verbs: `up`, `down`, `certify`, `citation`, `doctor` `--help` and their exit codes on a bad flag are BYTE-IDENTICAL to `initial`.»

S13. Constraints: «`./bin/testenv` only; never `make`; never `--no-verify`; no push; no hooks; product checkouts untouched and left clean. One concern: exit-code truth. Do not touch the certificate, the tags or the prune.»

## Tasks

- [x] T1 — Write this feature document: header, S1–S13, this task table, and `## Log` with L1. · Spec: — · Route: gentle-ai-worker · Risk: none · Status: done · Commit: pending close-out · Evidence: document created
- [ ] T2 — Record the lane's real outcome: the scenario recipe's child (`scenarios/lib/lane.mjs`) writes the run's status record into its own artifact directory — verdict (`green`/`red`/`refused`) plus the runner's exit code and the report path — for EVERY outcome that reached the lane, and keeps writing nothing when the CLI refused the invocation. · Spec: S2, S5 · Route: gentle-ai-worker · Risk: item 3
- [ ] T3 — Read the record in the CLI and stop inferring misuse from make's status: red → exit 1 with `lane: RED — the runner exited N` + report path; green → 0; refused-before-measuring → 2 with its named refusal unchanged; record absent/unreadable → exit 1 with a could-not-determine sentence and never `misuse`; delete `refusalIsMisuse` from `scenario`; move `helpText()`'s EXIT CODES block and the `scenario` page's exit codes with the behaviour. TDD: the hermetic tests are written and observed RED first. · Spec: S1, S3, S4, S6 · Route: gentle-ai-worker · Risk: item 3
- [ ] T4 — Pin the differential: a committed hermetic test proving `up`, `down`, `certify`, `citation`, `doctor` keep exit 0 on `--help` and exit 2 with 0 bytes stdout on a bad flag, byte-identical to `initial`, and that `scenario --bogus` / `certify --nonsense` are untouched. · Spec: S8, S12 · Route: gentle-ai-worker · Risk: item 3
- [ ] T5 — Live proof (a)–(g) in this worktree under `--run-id`, with the pair case broken and restored (`sha256` vs `git show HEAD:`) and both repositories left clean. · Spec: S6, S7, S9, S10, S11 · Route: gentle-ai-verify (verification-only) · Risk: item 3
- [ ] T6 — Close out: fill every Commit SHA returned by `ship` and confirmed by a read-only `git log`, record the verifier verdict and the final commit here. · Spec: — · Route: gentle-ai-worker + ship · Risk: none

## Log

L1. The user's assignment, verbatim:

> Project assignment for branch fix/red-is-not-misuse:
>
> FIRST: `command -v git docker bash` — no shell and no delegation: reply exactly "NO EXECUTOR TOOLS" and stop.
>
> BASE: `initial` at `c3d1578d02307691873752bc3299d035a5544421`. READ FIRST: `scripts/cli.mjs` (the command table, `refusalIsMisuse`, the exit-code mapping), the `Makefile`'s `scenario` recipe, `scripts/scenario-runner` (or whatever runs the lane), and the pair's `AGENTS.md` section on exit codes.
>
> THE DEFECT, measured twice by two different agents and never fixed: **when a case is RED, `./bin/testenv scenario` reports `REFUSED (exit 2) … misuse`, and its own sentence says the invocation was wrong.** The truth in that moment is the opposite: the invocation was right and the code is wrong. The lane's own `lane: RED — the runner exited 1` and the JUnit `<failure>` are correct — the CLI's sentence contradicts them. A tool that tells a developer «you typed it wrong» when the test failed is the exact class of lie this repository exists to remove.
>
> WHY IT HAPPENS, and do not paper over it: `make` maps any failed recipe to status 2, and `scenario` declares `refusalIsMisuse: true`, so the CLI cannot tell a lane failure from a typo. The fix is mechanical, not cosmetic: **the recipe records the lane's real exit status in the run's artifact directory, and the CLI reads it.** Then: lane ran and failed → exit **1**, sentence `lane: RED — the runner exited N`, naming the report path; invocation actually wrong (unknown verb, unknown flag, bad combination) → exit **2**, unchanged; lane status RECORD not readable → the CLI must say it could not determine the lane's status and must NOT say "misuse". «I could not look» is never «you typed it wrong».
>
> KEEP THE DOCUMENTED CONTRACT STABLE: the pair's `AGENTS.md` documents exit 2 for a named refusal (pair `scenarios/` absent, empty, unlistable). Those do not change — they are invocation-level refusals and stay 2. Only a RUN that happened gets 1. If you believe that line must move, say so and stop; do not move it silently.
>
> PROOF, live, in this order: a. Break one assertion in the PAIR's case, run `./bin/testenv scenario --run-id red1 --scenario <name>`, paste exit code (**1**), the sentence, the absence of the word `misuse`, and the report path; restore the case and prove the restore (`sha256` equals `git show HEAD:`). b. Green again: exit 0, `lane: GREEN`. c. Genuine misuse: `./bin/testenv scenario --bogus` → exit 2, 0 bytes stdout; `./bin/testenv certify --nonsense` → 2; untouched. d. The named refusals still 2: `--scenario` at a name that does not exist, and at a pair whose `scenarios/` is temporarily empty; restore. e. A failure that is NOT the case: make `up` fail (a port already bound, or a bad compose include you restore) → exit 1 with the honest sentence, never 2. f. The missing-record branch: with the status record removed by hand, the CLI names that it could not determine the lane's status and does not claim misuse. g. The differential for the other five verbs: `up`, `down`, `certify`, `citation`, `doctor` `--help` and their exit codes on a bad flag BYTE-IDENTICAL to `initial`.
>
> CONSTRAINTS: `./bin/testenv` only; never `make`; never `--no-verify`; no push; no hooks; product checkouts untouched and left clean. One concern: exit-code truth. Do not touch the certificate, the tags or the prune.

L2. Measured baseline before any write (read-only, by `gentle-ai-verify`): branch `fix/red-is-not-misuse` at `c3d1578d02307691873752bc3299d035a5544421` = `initial`, tree clean, `git log --oneline initial..HEAD` empty. Docker 29.7.2 reachable; the DEFAULT lane's ports are already bound by `testenv-web-1`/127.0.0.1:8088 and `testenv-llmwiki-1`/127.0.0.1:4173, so every live proof must run under `--run-id`. Pair `scenarios/` holds exactly one case: `frontend-ingest-agrees-with-backend.test.mjs`. `odd/tasks/` holds no document for this feature before T1.

L3. T1 closed: this document created in one work unit, DOCUMENTATION ONLY — this file is the only path written, nothing staged, nothing committed, no SHA invented, so T1's cell reads `Commit: pending close-out`. SLICE BOUNDARY: T1 ends here; T2 is the first work unit that touches a tracked non-documentation path (`scenarios/lib/lane.mjs`), and the core's first commit on this branch is T2's.

(1) SKILLS, read before any repository read: `.atl/skill-registry.md` and `/home/urgosxd/.pi/agent/skills/testenv-multirepo/SKILL.md`, both read in full → `skill_resolution: paths-injected`. The line this whole feature is measured against is quoted from that skill, character for character: «A command's exit codes: `0` green, `1` something it ran failed, `2` misuse and NOTHING was started. Read `2` as "fix the invocation", never as "the gate is red".» THE DEFECT THIS FEATURE REMOVES IS A DIRECT VIOLATION OF THAT SENTENCE: a RED lane today answers 2, which the skill itself tells every reader to interpret as "fix the invocation" — the exact inversion S1 corrects.

(2) FINDING, reported and NOT acted on, because it lies outside this unit's edit surface and outside this feature's one concern: that skill's LADDER TABLE IS STALE AGAINST THIS REPOSITORY'S SIX-VERB CONTRACT, and it is worse than a count mismatch. The table has FOURTEEN rows (numbered `0`..`13`, which is why the commission calls it the "13-verb" ladder) and names `preflight`, `config`, `provenance`, `doctor`, `test-cli`, `test-agnosticism`, `up`, `db-isolation`, `test-contracts`, `verify`, `test-all`, `e2e`, `certify`, `citation`. Measured against the base, read-only: `node -e 'import("./scripts/cli.mjs").then(m=>console.log(m.COMMANDS.map(c=>c.name).join(", ")))'` answers `up, scenario, certify, citation, down, doctor` — SIX verbs — and `grep -rn "preflight\|provenance\|test-cli\|test-agnosticism\|db-isolation\|test-contracts\|test-all\|\be2e\b\|promote" scripts/cli.mjs` answers NOTHING. So TEN of the table's verbs do not exist in this repository, the table OMITS the two this feature is about (`scenario`) and the one S12 protects (`down`), and the paragraph after the table describes `certify --track` and `testenv promote` as the two writing verbs — neither of which is a `COMMANDS` entry. The skill's RULES and its exit-code sentence still hold; only that ladder is a copy of a surface this repository no longer has, and repairing it is a separate work unit nobody has commissioned.

(3) THE DEFECT'S MECHANISM, located at the base so T2 and T3 start from the same reading, all four hits measured by `grep -n refusalIsMisuse scripts/cli.mjs`: `:118` is `scenario`'s OWN `refusalIsMisuse: true`, the declaration S1 removes; `:143`, `:193` and `:246` are the other verbs' comments saying they declare NONE — `:143` "NO `refusalIsMisuse`. GNU make reports EVERY failed recipe as exit 2 and cannot tell a refusal" — the same make-was-2 fact this feature turns from a comment on three verbs into a rule for all four; `:372` and `:578` are the two places that read the declaration (`:578`'s `if (plan.command.refusalIsMisuse === true && result.status === 2)` is the branch that types `misuse` over a red lane). The consequence for T2/T3 is recorded here rather than discovered twice: the property is not `scenario`-only prose, it is a table entry plus a status mapping, so a fix that edits a sentence and leaves `:578` alone changes nothing observable.

(4) THE DOCUMENT, as written: this file's four sections in the reference document's shape — a title line, a Feature/Branch/Base line, `## Specs`, `## Tasks`, `## Log` last — with S1..S13 copied from the commission character for character, every «…» fragment preserved as its own sentence, and L1 quoting the user's assignment in a `> ` block. One deviation from `odd/tasks/fix-identity-proof-three-holes.md` is reported rather than silently repaired: the commissioned body carries the `## Log` HEADING TWICE (line-separated, with nothing between them), where the reference document has it once. It was written EXACTLY as commissioned — "exactly this body" is the instruction this unit was given, and a worker who quietly deletes a line of a document whose quotes are the user's words is the same class of silent rewrite S5 forbids — so the duplication stands here and is named in this report for the parent to decide. No other line differs from the commissioned body.

(5) OBSERVED PROOF, each command in the foreground from `/home/urgosxd/.herdr/worktrees/test-wiki-agent/fix-red-is-not-misuse`: `git rev-parse initial` → `c3d1578d02307691873752bc3299d035a5544421`, equal to the SHA the header names, so the base line is measured and not copied; `grep -c "^- \[ \] T" odd/tasks/fix-red-is-not-misuse.md` → `5` before T1's row was checked and `4` after, the rows being T1..T6 with one now `[x]`; `grep -n "S1\|S13\|L1\|L2" odd/tasks/fix-red-is-not-misuse.md` → the S1, S13, L1 and L2 anchors all present, and the full anchor sweep reads S1..S13 and L1..L3 in order with no gap and no duplicate `S#`; `git status --short` → exactly one line, `?? odd/tasks/fix-red-is-not-misuse.md`. NO `testenv` VERB WAS RUN by this unit, as the commission directs: every measurement above is a read of a tracked file, an import of `COMMANDS`, or a `git` query, and none of them started, built or wrote anything outside this one path.

(6) WHAT THIS UNIT DID NOT DO, stated so no row above can be misread: no source line was touched, no test was written or run, `S1`..`S13` were not evaluated, and no T2..T6 work was started. T5's live proof set is UNPROVEN for now — nothing in (5) is evidence about exit codes, only about this document's existence and the base it names.
