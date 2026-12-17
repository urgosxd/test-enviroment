# core-knows-no-stack — the core stops seeding product entities

Branch: `feat/core-knows-no-stack` · Base: `main` at `388345b568ab54248fa58ae5e2e3389f5c5038cf`, environment repository `test-wiki-agent`. One feature document, one branch. Six verbs, every flag and the other six descriptor roles unchanged; the `stack-api` role leaves the vocabulary (7 → 6).

## Specs

S1. D1, verbatim from the assignment:

```text
**D1 — remove the seeding from the core.** Delete `scripts/seed-stack.mjs` and its tests, the Stack-API contract (`list` / `create` / `domain_field` / `id_field` and its parser), the variables `SEED_STACK_DOMAIN` / `SEED_STACK_NAME` / `STACK_IDS_FILE` / `STACK_API_DECLARATION`, the seeding step in the `up` recipe, and `stack-id.txt` from the artifacts. `up` no longer seeds and no longer writes an id. Say exactly which pair-facing declarations disappear and what a pair must do instead.
```

S2. D2, verbatim from the assignment:

```text
**D2 — the pair seeds itself, with what the core already has.** The one-shots a pair declares in its collector already run to completion and their exit code now fails `up`. That is the agnostic mechanism: the pair seeds whatever it wants, the core does not interpret the result. Document that in the core `AGENTS.md` and make the `up` help say what it now does and does not do (a sentence that no longer matches is a defect — list every changed byte, and keep the six verbs and every flag).
```

S3. D3, verbatim from the assignment:

```text
**D3 — anything in the core that READS the seeded id must be resolved honestly.** Check `certify`/`citation` (does the record name a Stack id?), the lane's case helpers (`uniqueStack` creates via the contract — if the contract is gone, what does a case use?), `doctor`, and `up`'s summary line. For each: either remove the dependency or replace it with the opaque run id the core already derives. Do NOT leave a helper that quietly stops working, and do NOT invent a new descriptor key to replace the old one — if something cannot be resolved without one, say so and stop instead of adding it.
```

S4. D4, verbatim from the assignment:

```text
**D4 — prove it on a SYNTHETIC pair** (`mktemp -d`, built by you, cleaned after): a pair whose one-shot seeds its own entity and prints whatever it likes, no Stack-API contract at all, no `stack-id.txt`. `doctor` → `up` → `scenario` → `down` green, and `up` prints no Stack id. Then the reference pair: say precisely what breaks there (it declares a Stack API today) and what its owner must do — do not edit the pair.
```

S5. D5, verbatim from the assignment:

```text
**D5 — tests**: the core's own suite updated — every test that asserted seeding removed or rewritten, plus a committed test proving `up` no longer seeds and that no core file mentions the removed names (a grep-based pin, RED at `388345b`, GREEN at head). Run the whole core suite, not just the touched files, and report the count.
```

S6. CONSTRAINTS, verbatim from the assignment:

```text
CONSTRAINTS: **core only** — no pair file, no product repo, no push, no hooks, no `make`, `./bin/testenv` only, no new verb or flag. Do NOT depend on the other machine's pair: if a proof would need it, mark it UNPROVEN. If the retirement cannot be completed in one unit without a decision from the human, stop at the smallest coherent point and say exactly what is left.
```

S7. Lead ruling — what disappears, exactly (D1):

- Deleted files: `scripts/seed-stack.mjs`, `scripts/seed-stack.test.mjs`, `scripts/seed-stack.verifier.test.mjs`, `scripts/seed-stack.d5-probe.test.mjs`.
- Deleted symbols (`seed-stack.mjs`'s whole exported surface): `refusalAt`, `lineFrom`, `parseJsonDocument`, `declaredPart`, `stringField`, `methodField`, `pathField`, `statusField`, `parseStackApi`, `loadStackApi`, `SeedFailure`, `quoteBody`, `call`, `isValidIdToken`, `idDefect`, `jsonKind`, `requireId`, `seederId`, `seed`, `main`, `invokedAsProgram`, `DEFAULT_IO`.
- Deleted lane symbols: `stackApi`, `uniqueStackIdentity`, `uniqueStack`, and the `loadStackApi` / `parseStackApi` import at the top of `scenarios/lib/lane.mjs`.
- Deleted variables (Makefile and environment): `SEED_STACK_DOMAIN`, `SEED_STACK_NAME`, `STACK_IDS_FILE`, `STACK_API_DECLARATION`, `SEEDER_OUTPUT_FILE`, `PAIR_PATH_STACK_API`, `INGEST_API_BASE_URL` (deleted unless something else in the core reads it — report it if so), plus the recipe's `STACK_ID` and `seed_code` locals.
- Deleted contract members: the whole `contracts/stack-api.json` document the core parsed — `list{method,path,ok_status,domain_field}`, `create{method,path,ok_status,conflict_status,body{name_field,domain_field},id_field,domain_field}` — and the `stack-api` member of `ROLES` in `scripts/pack.mjs` (7 → 6), which fails closed on both an unknown role and an omitted one.
- Deleted artifact: `artifacts/<run>/stack-id.txt`, its writer, and the `up: Stack …` echo.
- Kept: the one-shots' `one-shot.log` capture in the `up` recipe. It is agnostic operator evidence that the core never parses.
- A pair must instead: delete its `stack-api` declaration from its `pack.yaml` (the core refuses the role by name); seed itself from a one-shot declared in its collector (the core runs it to completion and fails `up` on its non-zero exit); and, when a case needs an identifier it created, create it over its own HTTP with the lane's opaque `uniqueCaseToken(label, env)`.

S8. Lead ruling — the D3 answers per consumer, measured at `388345b`:

- `certify.mjs` / `citation.mjs`: NO dependency. Neither reads `stack-id.txt`, a Stack id or any `SEED_*` variable, and certificate schema `testenv/certificate/v3` has no Stack-id field. Nothing to remove; the schema is untouched. `certify.mjs`'s `notCovered` entry that names "the Stack API" is prose: rewrite it agnostically ONLY if `citation` never compares that string; if `citation` does compare it, leave it and report it as a gap for the human.
- `doctor.mjs`: NO dependency. Nothing to remove.
- `up`'s summary line: the `up: Stack …` echo is replaced by an agnostic line naming the derived run identity (`$(RUN_PROJECT)` and `$(RUN_ARTIFACTS_PATH)`). `up` prints no id of any kind. NO identity file is invented: the run identity already is the exported `RUN_ID` / `RUN_PROJECT` and the artifact directory name.
- The lane: `stackApi()`, `uniqueStackIdentity()` and `uniqueStack()` are deleted with the `seed-stack.mjs` import and the `resolvePairPath("stack-api")` lookup. In their place ONE agnostic primitive: `uniqueCaseToken(label, env)` returning a single opaque, whitespace-free, slug-safe string derived from the run identity the core already owns (run token + slugged label + pid + a module counter), issuing no HTTP and reading no declaration. The core must not know what a case uses that token for. No helper may quietly stop working.

S9. Lead ruling — D2 documentation and help:

- `AGENTS.md`: the `up` gloss ("is the stack healthy, and is the Stack seeded"), the topology item naming "the Stack API document", the sentence "A successful bring-up writes the seeded Stack id to `artifacts/<run>/stack-id.txt`", and "the seven roles" (→ six) are all rewritten in the same commit; and a new agnostic paragraph documents that a pair seeds itself through the one-shots its collector declares, that the core runs them to completion and fails `up` on a non-zero exit, and that the core never interprets their result.
- `scripts/cli.mjs`: the `up` summary, its `doesNot` entry and the index sentence change together (`cli-surface-differential.test.mjs` pins each verb's help byte-for-byte against the command table), and `surface-sentences.test.mjs`'s "seed the Stack" assertion is rewritten to the new sentence. Every changed byte is listed in the closing L# entry.
- Other prose naming the removed model moves in the same commit: `README.md`, `scenarios/README.md`, the `Makefile` comment, `.gitignore`, the `lane.mjs` comments that mention `stack-id.txt`, and the `pack.mjs` / `pack-path.mjs` comments.
- The `up` help must say what `up` now does and does not do: it starts the stack, runs the pair's one-shots to completion, fails on their exit code, and seeds nothing and interprets no result.

S10. Lead ruling — the D5 pin:

- New `scripts/no-seeding-surface.test.mjs`, shaped after `scripts/port-literal-surface.test.mjs` (`PIN:` docblock, one `test()` per rule, each message naming `file:line` and the defect the rule prevents).
- It enumerates tracked files through `git ls-files` (the pattern `scripts/pack.mjs` already uses) and excludes exactly three things: its own path, `odd/tasks/**` (the ODD record, which quotes the human's words verbatim) and `.atl/**` (the generated registry). Every other tracked file is scanned line by line.
- Pinned identifiers: `seed-stack`, `seedStack`, `stack-api`, `stack-api.json`, `stackId`, `stack-id`, `STACK_IDS_FILE`, `STACK_API_DECLARATION`, `SEED_STACK_DOMAIN`, `SEED_STACK_NAME`, `SEEDER_OUTPUT_FILE`, `PAIR_PATH_STACK_API`, `INGEST_API_BASE_URL`, `parseStackApi`, `loadStackApi`, `uniqueStack`, `uniqueStackIdentity`, `MENTRA_TENANT_IDS`, `domain_field`, `id_field`, `name_field`, `conflict_status`, `ok_status`. An identifier stays in the list only if no legitimate remaining use exists in the core; if one does, drop it and say which in L#.
- Second rule: the `up` recipe, read with the `recipeOf` / `isInvocation` shape of `scripts/surface-sentences.test.mjs`, invokes no seeding step and writes no `stack-id.txt`, and the one-shot loop still propagates its exit code.
- RED at `388345b` (a `git archive` of the base into a scratch directory, never a checkout in the worktree), GREEN at head.

S11. MEASURED PREMISES at `388345b` (recorded so no task claims a false premise):

- The only consumer of the contract is `scenarios/lib/lane.mjs`:120 (imports `loadStackApi` / `parseStackApi`), resolving it at `:1026-1028` through `resolvePairPath("stack-api")`. `certify.mjs`:708 and `run-profile.mjs`:285 mention `stack-id.txt` in comments only; `citation.mjs` and `doctor.mjs` have zero hits.
- The writer and invoker of `stack-id.txt` is the `up` recipe: `Makefile`:206 writes it, guards and messages at `:198,204,205,207`, the seed invocation at `:202`, a comment at `:158`.
- `scripts/pack.mjs`:420-428 holds `ROLES` (7 entries, `stack-api` last) and fails closed both on an unknown role (`:1161-1164`) and on an omitted one (`:1250-1254`); `PAIR_PATH_STACK_API` is derived at `scripts/pack-path.mjs`:17,38.
- Core test fixtures declaring the `stack-api` role, which go red the moment `ROLES` shrinks: `scripts/doctor.test.mjs`, `scripts/lane-services.test.mjs`:107-108,295, `scenarios/lib/lane.population.test.mjs`:269-270,296, `scripts/compose.door-not-measured.test.mjs`:75-76,127, `scripts/surface-sentences.test.mjs`:364-365,396.
- The lane already exposes the derived identity: `endpoints(env)` returns `runId` and `artifacts`, and the Makefile exports `RUN_ID RUN_TOKEN RUN_INDEX RUN_PROJECT` (`Makefile`:85-87).
- `testenv-cli/SKILL.md` lives outside this repository (so it cannot be edited here) and states the seeding in three places; it becomes false after this change. That is a gap for the human, not a task of this feature.
- `4b0310a` on the unmerged branch `fix/no-default-stack-domain` only tightened the domain rule of the mechanism deleted here. It is dead: do not merge it, do not revert it.
- No seeder exists anywhere on disk; the reference pair's id came from its declared `list`.
- TO MEASURE (not asserted): whether the one-shot exit code already failed `up` at the base, and the exact failure the reference pair now reports at the descriptor.

## Tasks

| T | Spec | Route | Risk | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1,S2,S3,S7,S8,S9,S10 — retire the seeding mechanism: delete `seed-stack.mjs` and its tests, the parser, the variables, the `up` seed step, `stack-id.txt`, the `stack-api` role; replace the lane helpers with one opaque token; rewrite the prose and the `up` help; add the grep pin; update every fixture and assertion that named the role or the seeding | gentle-ai-worker | item 3 | 04bbceb3204fcb44fc15a2fa13b10b57d127cea5 — done |
| T2 | S4,S5 — verification-only: D4 synthetic pair live transcript (`doctor` → `up` → `scenario` → `down`, `up` prints no Stack id), the reference pair's breakage report, the whole core suite count, and the pin's RED at `388345b` / GREEN at head | gentle-ai-verify | none | verification-only — MET at head 04bbceb3204fcb44fc15a2fa13b10b57d127cea5; synthetic pair (six roles, no Stack-API contract) doctor exit 0 APT, up exit 0 with no Stack id and no "up: Stack" line and no artifacts/**/stack-id.txt, one-shot output in workdir/<run>/one-shot.log, scenario GREEN exit 0, down exit 0 keeping both volumes; one-shot exit 7 → up fails naming exit code 7; reference pair doctor exit 1 FAIL descriptor naming role "stack-api" as not one of the 6 roles (plus a pre-existing backend checkout drift FAIL); whole suite 281 tests / 279 pass / 0 fail / 2 skipped; pin 6/6 at head, 0/6 at 388345b — done |
| T3 | S6,S11 — docs-only close-out: real SHAs, verifier verdict, failed/skipped/pending checks, log | gentle-ai-worker + ship | none | this close-out commit |

## Log

L1. THE ASSIGNMENT, verbatim:

```text
Project assignment for branch feat/core-knows-no-stack:

FIRST: `command -v git docker bash node`. No shell: reply exactly "NO EXECUTOR TOOLS" plus your tool list and stop. Delegation (ship / gentle-ai-worker / gentle-ai-verify) is enough if you have it.

BASE: `main` at `388345b568ab54248fa58ae5e2e3389f5c5038cf`. READ FIRST: `scripts/seed-stack.mjs`, the `stack-api.json` parser, `Makefile` (where the Stack is seeded and where `stack-id.txt` is written), `scripts/certify.mjs` and `scripts/citation.mjs` (do they name the seeded id?), `scripts/doctor.mjs`, `scenarios/lib/lane.mjs` (`uniqueStack`, `sql`, anything reaching the Stack API), and the core `AGENTS.md`.

THE HUMAN'S DECISION: **the core must stop seeding product entities.** The core is the test ENVIRONMENT: derive the run id, bring up the pair's compose, run its cases, certify, cite, down. It must not know what a "Stack", a "domain" or a seeding HTTP contract is. Four separate defects this session (a 8080 frontend port, `node` in the frontend container, a public listing, a default domain "testenv") were all the same shape: the core carrying the reference pair's product model.

**D1 — remove the seeding from the core.** Delete `scripts/seed-stack.mjs` and its tests, the Stack-API contract (`list` / `create` / `domain_field` / `id_field` and its parser), the variables `SEED_STACK_DOMAIN` / `SEED_STACK_NAME` / `STACK_IDS_FILE` / `STACK_API_DECLARATION`, the seeding step in the `up` recipe, and `stack-id.txt` from the artifacts. `up` no longer seeds and no longer writes an id. Say exactly which pair-facing declarations disappear and what a pair must do instead.

**D2 — the pair seeds itself, with what the core already has.** The one-shots a pair declares in its collector already run to completion and their exit code now fails `up`. That is the agnostic mechanism: the pair seeds whatever it wants, the core does not interpret the result. Document that in the core `AGENTS.md` and make the `up` help say what it now does and does not do (a sentence that no longer matches is a defect — list every changed byte, and keep the six verbs and every flag).

**D3 — anything in the core that READS the seeded id must be resolved honestly.** Check `certify`/`citation` (does the record name a Stack id?), the lane's case helpers (`uniqueStack` creates via the contract — if the contract is gone, what does a case use?), `doctor`, and `up`'s summary line. For each: either remove the dependency or replace it with the opaque run id the core already derives. Do NOT leave a helper that quietly stops working, and do NOT invent a new descriptor key to replace the old one — if something cannot be resolved without one, say so and stop instead of adding it.

**D4 — prove it on a SYNTHETIC pair** (`mktemp -d`, built by you, cleaned after): a pair whose one-shot seeds its own entity and prints whatever it likes, no Stack-API contract at all, no `stack-id.txt`. `doctor` → `up` → `scenario` → `down` green, and `up` prints no Stack id. Then the reference pair: say precisely what breaks there (it declares a Stack API today) and what its owner must do — do not edit the pair.

**D5 — tests**: the core's own suite updated — every test that asserted seeding removed or rewritten, plus a committed test proving `up` no longer seeds and that no core file mentions the removed names (a grep-based pin, RED at `388345b`, GREEN at head). Run the whole core suite, not just the touched files, and report the count.

CONSTRAINTS: **core only** — no pair file, no product repo, no push, no hooks, no `make`, `./bin/testenv` only, no new verb or flag. Do NOT depend on the other machine's pair: if a proof would need it, mark it UNPROVEN. If the retirement cannot be completed in one unit without a decision from the human, stop at the smallest coherent point and say exactly what is left.

RETURN: branch head, `git log --oneline main..HEAD`, `git show --stat`, the full list of removed files/symbols/vars, the D3 answers per consumer, D4's transcript, the whole-suite count, FAILED/SKIPPED/UNPROVEN, `Risk:` (argue item 3 — this removes a contract every pair consumed).
```

L2. Convention gate — skills injected into T1: /home/urgosxd/.pi/agent/skills/testenv-cli/SKILL.md (mandatory; the six-verb claims about seeding that this change falsifies — read, never edit, it lives outside this repository). The archived testenv-multirepo skill was rejected: it describes a 14-verb surface this repository does not have. No other registry skill applies.

L3. Manager evidence reused instead of re-deriving: `stack-id.txt` has no content reader in the core; `certify.mjs` artifact discovery opens only /^scenario-.*\.xml$/; `citation.mjs`, `doctor.mjs` zero hits. `4b0310a` on `fix/no-default-stack-domain` is dead. Leftovers in the main checkout (`artifacts/testenv-d3acme-21/`, `workdir/testenv-d3acme-21/`) belong to a stopped unit and are not this feature's evidence.

L4. T1 CLOSED, closes `T1` only (slice boundary: the retirement of the seeding surface across `Makefile`, the deleted seeder and its three test files, `scripts/pack.mjs` / `scripts/pack-path.mjs`, `scenarios/lib/lane.mjs`, `scripts/cli.mjs`, the prose files, and the fixtures/assertions; `Commit: pending close-out — done`, no SHA invented, nothing committed). Covers S1, S2, S3, S7, S8, S9, S10 (plus T1's share of S5 fixture updates).

DELETED: files `scripts/seed-stack.mjs`, `scripts/seed-stack.test.mjs`, `scripts/seed-stack.verifier.test.mjs`, `scripts/seed-stack.d5-probe.test.mjs`. Symbols (whole seed-stack export surface): `refusalAt`, `lineFrom`, `parseJsonDocument`, `declaredPart`, `stringField`, `methodField`, `pathField`, `statusField`, `parseStackApi`, `loadStackApi`, `SeedFailure`, `quoteBody`, `call`, `isValidIdToken`, `idDefect`, `jsonKind`, `requireId`, `seederId`, `seed`, `main`, `invokedAsProgram`, `DEFAULT_IO`; lane symbols `stackApi`, `uniqueStackIdentity`, `uniqueStack` and the `loadStackApi` import plus the `resolvePairPath` import; the library is replaced by ONE opaque `uniqueCaseToken(label, env)` (run token + slugged label + pid + module counter, no HTTP and no declaration). Variables/contract: `SEED_STACK_DOMAIN`, `SEED_STACK_NAME`, `STACK_IDS_FILE`, `STACK_API_DECLARATION`, `SEEDER_OUTPUT_FILE`, `PAIR_PATH_STACK_API`, the recipe's `STACK_ID` and `seed_code` locals, the whole `contracts/stack-api.json` contract the core parsed (`list{method,path,ok_status,domain_field}`, `create{method,path,ok_status,conflict_status,body{name_field,domain_field},id_field,domain_field}`) and the `stack-api` member of `ROLES` in `scripts/pack.mjs` (7 -> 6, which fails closed on an unknown role and on an omitted one). `INGEST_API_BASE_URL` was NOT deleted from the core and was DROPPED from the pin list: legitimate remaining consumers exist (`scripts/run-profile.mjs:417,477-478` compares the rendered frontend's declared env var; fixtures in `scripts/doctor.test.mjs`, `scripts/run-profile.test.mjs`, `scripts/compose.door-*.test.mjs`). Deleted artifact/writer: `artifacts/<run>/stack-id.txt`, its write and guards, and the `up: Stack ...` echo; kept the one-shots' `one-shot.log` capture.

PIN IDENTIFIERS ACTUALLY USED (S10, in `scripts/no-seeding-surface.test.mjs`): `seed-stack`, `seedStack`, `stack-api`, `stack-api.json`, `stackId`, `stack-id`, `STACK_IDS_FILE`, `STACK_API_DECLARATION`, `SEED_STACK_DOMAIN`, `SEED_STACK_NAME`, `SEEDER_OUTPUT_FILE`, `PAIR_PATH_STACK_API`, `parseStackApi`, `loadStackApi`, `uniqueStack`, `uniqueStackIdentity`, `MENTRA_TENANT_IDS`, `domain_field`, `id_field`, `name_field`, `conflict_status`, `ok_status`. Dropped: `INGEST_API_BASE_URL` (reason above). Exclusions are exactly its own path, `odd/tasks/**` and `.atl/**`; a tracked path absent on disk is skipped.

D3 ANSWERS: `certify.mjs`/`citation.mjs` — no Stack-id dependency and certificate schema `testenv/certificate/v3` has no Stack-id field; `citation.mjs` has zero `notCovered` references so it never compares that text, and `certify.mjs`'s `NOT_COVERED` contracts prose and artifact-finder comment were rewritten to drop the retired name; `doctor.mjs` untouched (no dependency); `up`'s summary echo replaced by `up: run $(RUN_PROJECT) — artifacts in $(RUN_ARTIFACTS_PATH)` and NO identity file invented; the lane helper is `uniqueCaseToken(label, env)` (above).

S8 `up` HELP — EVERY CHANGED BYTE in `scripts/cli.mjs` (all four changes; six verbs and every flag unchanged; `certify`'s `doesNot` prose also dropped `(the Stack API)` in the same commit, separate from the `up` page):
1. index line: `    ./bin/testenv up          bring the stack up and seed its Stack` -> `    ./bin/testenv up          bring the stack up and run its one-shots`.
2. `up` summary: `Bring the stack up: build what is stale, start it, recreate a container whose image moved, wait on Docker's health, seed the Stack` -> `Bring the stack up: run the pair's one-shots to completion, build what is stale, start the lane, recreate a container whose image moved, wait on Docker's health`.
3. guarantee bullet: `the Stack row is provisioned and its id is written to the run's artifact directory (`stack-id.txt`), because a fresh volume answers `GET /stacks` with nothing and the frontend then refuses an ingest` -> `the one-shots a pair declares in its collector — `collector` minus `lane` — run to completion before the lane, each one's combined output is captured in `workdir/<run>/one-shot.log` for the operator, and a non-zero exit fails `up` with that one-shot's OWN exit code: that is the agnostic way a pair seeds itself, and the core seeds nothing, writes no identity file and never interprets a one-shot's result`.
4. `doesNot` bullet: `it does not assert that the stack WORKS: `up` proves the containers are healthy and the Stack exists, and `./bin/testenv scenario` is what proves the two products agree` -> `it does not assert that the stack WORKS: `up` proves the containers are healthy, and it seeds nothing and interprets no one-shot result — `./bin/testenv scenario` is what proves the two products agree`.

PAIR-FACING SURFACE REMOVED, and what a pair must do instead: the `stack-api` role of `pack.yaml`, its `contracts/stack-api.json` document (list/create/domain_field/id_field/name_field/ok_status/conflict_status), `SEED_STACK_DOMAIN`, `SEED_STACK_NAME`, `STACK_IDS_FILE`, `STACK_API_DECLARATION`, `SEEDER_OUTPUT_FILE`, `PAIR_PATH_STACK_API`, `artifacts/<run>/stack-id.txt`, and the lane helpers `uniqueStack`/`uniqueStackIdentity`. A pair must delete its `stack-api` declaration from `pack.yaml` (the six-role vocabulary refuses the unknown role by name), seed itself from a one-shot declared in its collector (run to completion; a non-zero exit fails `up`), and create any per-case identifier over its own HTTP with the lane's opaque `uniqueCaseToken(label, env)`.

APPROVED OUT-OF-LIST EDIT: `scripts/compose.door-distinct-webservice.test.mjs` — exactly the retirement of its `stack-api` fixture declaration/path and `contracts/stack-api.json` write (moved `stubs-dir` to the still-required boundary class; its door-distinct-webservice assertions untouched). No other out-of-list file needed the retirement.

MEASURED PREMISES: "did the one-shot exit code already fail `up` at `388345b`" = TRUE: `Makefile:173-176` (`if [ "$${one_shot_code}" -ne 0 ]; then ... exit "$${one_shot_code}";` — the `exit` is line 175) already propagated the one-shot's own exit code. Reference pair breakage point (not edited, not measured live): its descriptor still declares the retired `stack-api` role, so `scripts/pack.mjs`'s load reports the unknown role `stack-api` is not one of the six roles and `doctor` answers NOT APT naming that role; its owner must delete the `stack-api` declaration/path from `pack.yaml`, seed through a collector one-shot, and move any case that used `uniqueStack` onto its own HTTP plus `uniqueCaseToken`.

TDD/VALIDATION: RED before deletion — `node --test scripts/no-seeding-surface.test.mjs` at base `388345b` -> exit 1, 2 tests / 0 pass / 2 fail (rule 1 `AGENTS.md:84` naming `stack-id`; rule 2 the `up` recipe invoking `node scripts/seed-stack.mjs`); GREEN at head — same command -> exit 0, 2 tests / 2 pass / 0 fail. New `uniqueCaseToken` case (lane.population test 8): RED against a `git archive 388345b` scratch copy (`/tmp/retire-seeding-diff-SXnvzD/base`, never the worktree) -> `the lane exports uniqueCaseToken(label, env)` false !== true, exit 1; GREEN at head — `node --test scenarios/lib/lane.population.test.mjs` -> exit 0, 8 tests / 7 pass / 1 skipped. WHOLE CORE SUITE (canonical: `node --test scripts/*.test.mjs scenarios/lib/lane.population.test.mjs`, foreground) -> exit 0, 277 tests / 275 pass / 0 fail / 2 skipped; both skips are the pre-existing no-pair-selector environment skips in a linked worktree (case 6 `lane.population`, case 156 `compose.render-only` S6). Shared-surface differential in `/tmp/retire-seeding-diff-SXnvzD`: for a six-role pair, base `pack-path --shell` exits 2 (`role "stack-api" is declared by NO class ... fails CLOSED`) while head exits 0 with the six `PAIR_PATH_*` assignments — exactly the requested 7 -> 6 contract removal; for a seven-role pair base prints the extra `PAIR_PATH_STACK_API` line and head omits it, with the other six answers unchanged. `git diff --check` exit 0. `certify`/`citation`/`doctor` suites green inside the whole run.

Convention: six verbs and every flag kept (no new verb, flag or descriptor key); the descriptor role vocabulary moved with the document in the same commit (7 -> 6, `scripts/pack.mjs` `ROLES` plus every fixture/doc sentence together); pin-test shape from `scripts/port-literal-surface.test.mjs` and `scripts/surface-sentences.test.mjs` (`PIN:` docblock, one `test()` per rule, `recipeOf`/`isInvocation` recipe read, `file:line` defect messages).

SCRATCH LEFT OUTSIDE THE WORKTREE for the parent: `/tmp/pin-red.txt`, `/tmp/core-suite.out`, `/tmp/retire-seeding-diff-SXnvzD/`. `git status --short` shows no tool cache or scratch inside the worktree. The independent verifier's four probe tests were folded verbatim into this pin file (`scripts/no-seeding-surface.test.mjs`; the separate `scripts/core-knows-no-stack.verify.test.mjs` was deleted so the only exclusion remains the pin path itself beside `odd/tasks/**` and `.atl/**`), covering the six-role fail-closed vocabulary, the seed-free `up` recipe, `uniqueCaseToken` with no HTTP/declaration, and certify/citation/doctor naming no seeded identity: `node --test scripts/no-seeding-surface.test.mjs` exit 0, 6 tests / 6 pass / 0 fail; a scratch copy with the work unit committed (`git add -A` in `/tmp/t1-commit-proof-independent-TzN7Jh`, an independent copy with the worktree's `.git` excluded, never the worktree) ran the same command with the pin file tracked and answered exit 0, 6/6 pass; whole core suite now 281 tests / 279 pass / 0 fail / 2 skipped (same two pre-existing no-pair-selector skips).

L5. T3 close-out. Independent verifier verdict at head 04bbceb3204fcb44fc15a2fa13b10b57d127cea5: S1–S11 met, no blockers. T1 committed as 04bbceb3204fcb44fc15a2fa13b10b57d127cea5 (28 files changed, 594 insertions, 1796 deletions). Whole core suite at head: node --test scripts/*.test.mjs scenarios/lib/lane.population.test.mjs → exit 0, 281 tests / 279 pass / 0 fail / 2 skipped (lane.population case 6 and compose.render-only S6, both pre-existing no-pair-selector skips). Pin at head 6 tests / 6 pass; at 388345b 6 tests / 0 pass / 6 fail. D4 transcript of record at head: doctor "APT — every check passed."; up exit 0 printing "up: run testenv-verify_synth_a2-86 — artifacts in artifacts/testenv-verify_synth_a2-86" with no Stack id, no "up: Stack" line and no stack-id.txt anywhere under artifacts/; the one-shot's own output in workdir/testenv-verify_synth_a2-86/one-shot.log; scenario GREEN; down exit 0 keeping both volumes. One-shot exit 7 → up fails naming the one-shot's exit code 7. Reference pair (read-only) doctor exit 1: FAIL descriptor — role "stack-api" is not one of the 6 roles the machinery declares; a second FAIL is pre-existing backend checkout drift (9d60133e checked out vs d5173379 declared).
- INCIDENT (disclosed): during the scratch committed-state proof a worker's scratch copy inherited the linked worktree's .git pointer file and briefly committed 642859a on the real branch; it was restored with git update-ref plus git read-tree 388345b and verified independently (HEAD 388345b, nothing staged, 26 tracked + 2 untracked entries, main checkout unaffected). 642859a is a dangling object. No worktree file and no history of main was altered.
- FAILED: none. SKIPPED: the two pre-existing suite skips above; an offered extra probe (uniqueCaseToken slug-safety + up help index) was not added because scripts/lane.population.test.mjs case 8 and scripts/surface-sentences.test.mjs already pin both halves. UNPROVEN: the reference pair's up and scenario were not run (it fails closed at the descriptor and its backend is off its declared ref); /home/urgosxd/.pi/agent/skills/testenv-cli/SKILL.md lives outside this repository and still states the seeding in three places — a gap for the human, not a task of this feature.
- Risk: item 3 — removes a contract every pair consumed: the stack-api role and the contracts/stack-api.json declaration contract.
