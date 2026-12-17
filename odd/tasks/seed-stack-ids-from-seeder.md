# seed-stack-ids-from-seeder — Stack ids come from the seeder, not from a listing

Branch: `fix/seed-stack-ids-from-seeder` · Base: `5283526d8c5dbb3b9f63aa7ca1f920344b4ef754` (`main`), environment repository `test-wiki-agent`. One feature document, one branch. Core machinery: six verbs, their flags and the descriptor vocabulary unchanged; `stack_api.list` becomes OPTIONAL in `contracts/stack-api.json`.

## Specs

S1. D1, verbatim from the assignment:
> **D1** — in `seed()`, replace discovery-by-listing with the ids the seeder produced, in this order: (1) `STACK_IDS_FILE` if set and readable, JSON mapping `{slug: uuid}` from the seeder's own output shape (read the shape, do not invent one); (2) otherwise the last `MENTRA_TENANT_IDS=` line of the seeder's output — capture it, or read it with `docker compose logs --no-log-prefix <service>`, since today that stdout is lost. Choose the entry for the configured domain (`SEED_STACK_DOMAIN` or whatever the core already uses), validate non-empty and whitespace-free, write it where the caller reads it (stdout → `stack-id.txt`). Keep the `list` path ONLY as a fallback when the contract declares one and no seeder ids exist. If neither, FAIL naming which of the two was missing — never pick another id, never write an empty one.

S2. D2, verbatim from the assignment:
> **D2** — make `list` OPTIONAL in `contracts/stack-api.json`; a pair that cannot honestly declare one must still satisfy the contract. Prefer making an existing key optional over inventing a new descriptor key; if you must add one, say why in one sentence.

S3. D1/D2 — Lead ruling for the id sources, order and refusals (`scripts/seed-stack.mjs`):
- Resolution order inside `seed()`: (1) `STACK_IDS_FILE` when set and non-empty; (2) the last `MENTRA_TENANT_IDS=` occurrence in the captured seeder output, read from the file the `up` recipe wrote (`SEEDER_OUTPUT_FILE`); (3) the declared `list` path only when the contract declares one and neither (1) nor (2) produced ids; (4) neither → exit 1 with ONE sentence naming BOTH missing facts: no seeder ids (which source was absent) and no declared `list`.
- `STACK_IDS_FILE` set but unreadable, non-JSON, not a JSON object `{slug: uuid}`, missing the configured-domain entry, or holding an id that is empty or contains whitespace → refusal naming the path and the defect. It never falls through to (2) or (3) and never selects another slug's id.
- `SEEDER_OUTPUT_FILE` set but unreadable → refusal naming the path. Readable without any `MENTRA_TENANT_IDS=` marker → no seeder ids from this source (proceed to (3)). Marker present but its value is not a JSON object / lacks the configured-domain slug / its id is empty or bears whitespace → refusal naming the marker line and the defect; never fall through, never pick another slug's id.
- Domain is the existing `SEED_STACK_DOMAIN` (default `testenv`). Ids from every source pass the same validation as the existing `requireId`: one non-empty scalar token with no whitespace. With seeder ids, `seed()` makes NO HTTP request (no list, no create) and prints `id\n` on stdout.
- `parseStackApi` accepts a missing `list`; `list`'s fields are validated only when present; the same-method-and-path ambiguity refusal applies only when `list` is present; `create` stays required and unchanged. No new descriptor key is added (no `current` part): the synthetic multi-tenant pair declares `create` only, and its `GET /tenants/current` / listing routes are the pair's own HTTP behaviour, not a new contract member.

S4. D1/D2 — Lead ruling for the `Makefile` capture and the lane library:
- `up` captures each derived one-shot's combined output into `$(RUN_WORKDIR)/one-shot.log` (truncated before the one-shot loop, appended per one-shot), keeps the output visible to the operator, and keeps the one-shot's own exit-code propagation and the existing seed guards (non-zero seed exit, empty or whitespace id) in effect; no bash-only construct (`PIPESTATUS`) in the recipe. The seed step passes `SEEDER_OUTPUT_FILE=$(RUN_WORKDIR)/one-shot.log` to `scripts/seed-stack.mjs` alongside the existing inputs.
- `scenarios/lib/lane.mjs`'s `uniqueStack()` tolerates a declaration without `list`: it never dereferences an absent `api.list`; on a create CONFLICT with no declared `list` it fails with a sentence naming the absent `list` part (no TypeError, no guessed route).

S5. D3, verbatim from the assignment:
> **D3** — prove on a synthetic pair in `mktemp -d`: contract with NO `list` (only create/current), seeder printing `MENTRA_TENANT_IDS={"slug":"<uuid>"}`, Stack API answering 401 to any listing. Then `up` exit 0, the id in `stack-id.txt` EQUALS the uuid the seeder printed, `scenario` green, `down` volumes kept. Plus two refusals: seeder prints no ids; id containing whitespace.

S6. D4, verbatim from the assignment:
> **D4** — the reference pair must not regress: its declared `list` (or seeder) still yields an id; `up` → `scenario` 3/3 → `down` volumes kept. If its backend is off its pin, say so; never check out a product repo.

S7. D5, verbatim from the assignment:
> **D5** — committed tests for the seeder-ids path, the file path, the list fallback and both refusals; RED against `5283526` (`git archive` into a scratch dir, never checkout in the worktree), GREEN at head. The recipe's capture of the seeder output is part of the fix and must be pinned.

S8. CONSTRAINTS and RETURN, verbatim from the assignment:
> CONSTRAINTS: `./bin/testenv` only; never `make`; no push; no hooks; no new verb or flag; product checkouts and the pair read-only (scratch pairs in `mktemp -d`, cleaned up); no weakened refusal; six-verb `--help` unchanged unless a sentence would otherwise be false (then list every changed byte).
>
> RETURN: branch head, `git log --oneline main..HEAD`, `git show --stat`, D3's transcript with the seeded id and the seeder's printed uuid side by side, D4, RED/GREEN, any premise here you measured wrong, FAILED/SKIPPED/UNPROVEN, `Risk:` (item 3 — the Stack id is what every certificate names).

S9. MEASURED PREMISES (recorded so no task claims a false premise):
- No seeder exists on disk in the reference pair (`/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc`) or anywhere under `/home/urgosxd/Desktop/ofk/`: the pair holds only `contracts/stack-api.json`, `scenarios/`, compose files, env files, stubs and the manifest. The reference pair's id comes from its declared `list`. The `MENTRA_TENANT_IDS={"slug":"<uuid>"}` shape is therefore taken from the assignment text only; no real multi-tenant pair checkout exists on this host to read it from.
- The worktree has no sibling `pairs/` directory, so every gate run in it needs `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc`; the main checkout's `pairs/` holds two candidate directories (`.pi` and `llmwiki-agentdoc`) so auto-selection would refuse there too.
- `scripts/pack.mjs` declares the `stack-api` role as a file path and does not validate the internal keys of `contracts/stack-api.json`; the single reader of its shape is `parseStackApi` in `scripts/seed-stack.mjs`, which `scenarios/lib/lane.mjs` imports.
- Existing tests: `scripts/seed-stack.test.mjs` (imports `main()`; local `node:http` servers; bash stub for the recipe block) and `scripts/seed-stack.verifier.test.mjs`; runner `node --test <file>`. No recipe test currently asserts the `up` seed step's capture or guards.

## Tasks

| T | Spec | Route | Risk | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1,S2,S3,S4 — seeder ids (`STACK_IDS_FILE`, captured `MENTRA_TENANT_IDS=` line via `SEEDER_OUTPUT_FILE`), optional `list`, list fallback only when no seeder ids, both refusals, lane library tolerates absent `list`, recipe capture pinned; committed tests | gentle-ai-worker | item 3 | pending close-out |
| T2 | S7 — verification-only: RED at `5283526` (`git archive` scratch) and GREEN at head for the committed tests, including the recipe's capture of the seeder output | gentle-ai-verify | none | pending |
| T3 | S5,S6 — verification-only: D3 synthetic multi-tenant pair live transcript with side-by-side ids plus both refusals; D4 reference pair regression (or off-pin report) | gentle-ai-verify | none | pending |
| T4 | S8 — docs-only close-out: fill real SHAs, verifier verdict, failed/skipped/pending checks, log | gentle-ai-worker + ship | none | pending |

## Log

L1. THE ASSIGNMENT, verbatim:

```text
Project assignment for branch fix/seed-stack-ids-from-seeder:

FIRST: `command -v git docker bash node`. No shell: reply exactly "NO EXECUTOR TOOLS" plus your tool list and stop. Delegation (ship / gentle-ai-worker / gentle-ai-verify) is enough if you have it.

BASE: `main` at `5283526d8c5dbb3b9f63aa7ca1f920344b4ef754`. READ FIRST: `scripts/seed-stack.mjs` (its `seed()`, `findExisting()`, `listStacks()`, `call()`, the conflict re-list, the stdout write), `Makefile` where the one-shot runs and where the Stack is seeded, the pair's `contracts/stack-api.json`, and the reference pair's seeder.

THE DEFECT, reported by a second pair whose backend is MULTI-TENANT: `seed-stack.mjs` discovers the Stack id by LISTING (GET the `list` path declared in `contracts/stack-api.json`). In that pair the only reachable route is `GET /tenants/current`, which by design requires an already-selected tenant — so an honest `list` cannot exist. The core's assumption ("every pair exposes a list reachable without selection credentials") is false for a multi-tenant API, and while it holds `up` fails 401 forever and no certificate can exist.

THE HUMAN'S DECISION (option c): **the ids come from the seeder, not from a listing.**

**D1** — in `seed()`, replace discovery-by-listing with the ids the seeder produced, in this order: (1) `STACK_IDS_FILE` if set and readable, JSON mapping `{slug: uuid}` from the seeder's own output shape (read the shape, do not invent one); (2) otherwise the last `MENTRA_TENANT_IDS=` line of the seeder's output — capture it, or read it with `docker compose logs --no-log-prefix <service>`, since today that stdout is lost. Choose the entry for the configured domain (`SEED_STACK_DOMAIN` or whatever the core already uses), validate non-empty and whitespace-free, write it where the caller reads it (stdout → `stack-id.txt`). Keep the `list` path ONLY as a fallback when the contract declares one and no seeder ids exist. If neither, FAIL naming which of the two was missing — never pick another id, never write an empty one.

**D2** — make `list` OPTIONAL in `contracts/stack-api.json`; a pair that cannot honestly declare one must still satisfy the contract. Prefer making an existing key optional over inventing a new descriptor key; if you must add one, say why in one sentence.

**D3** — prove on a synthetic pair in `mktemp -d`: contract with NO `list` (only create/current), seeder printing `MENTRA_TENANT_IDS={"slug":"<uuid>"}`, Stack API answering 401 to any listing. Then `up` exit 0, the id in `stack-id.txt` EQUALS the uuid the seeder printed, `scenario` green, `down` volumes kept. Plus two refusals: seeder prints no ids; id containing whitespace.

**D4** — the reference pair must not regress: its declared `list` (or seeder) still yields an id; `up` → `scenario` 3/3 → `down` volumes kept. If its backend is off its pin, say so; never check out a product repo.

**D5** — committed tests for the seeder-ids path, the file path, the list fallback and both refusals; RED against `5283526` (`git archive` into a scratch dir, never checkout in the worktree), GREEN at head. The recipe's capture of the seeder output is part of the fix and must be pinned.

CONSTRAINTS: `./bin/testenv` only; never `make`; no push; no hooks; no new verb or flag; product checkouts and the pair read-only (scratch pairs in `mktemp -d`, cleaned up); no weakened refusal; six-verb `--help` unchanged unless a sentence would otherwise be false (then list every changed byte).

RETURN: branch head, `git log --oneline main..HEAD`, `git show --stat`, D3's transcript with the seeded id and the seeder's printed uuid side by side, D4, RED/GREEN, any premise here you measured wrong, FAILED/SKIPPED/UNPROVEN, `Risk:` (item 3 — the Stack id is what every certificate names).
```

L2. T1 implemented (S1,S2,S3,S4) — work unit `seed ids from the seeder, optional list, captured one-shot output` (`scripts/seed-stack.mjs`, `Makefile`, `scenarios/lib/lane.mjs`, `scripts/seed-stack.test.mjs`, `scripts/seed-stack.verifier.test.mjs`, `scripts/up-recipe.test.mjs`; no `scripts/cli.mjs` help byte changed).
Convention: In `seed()`, resolve the Stack id strictly in order (1) `STACK_IDS_FILE` when non-empty (`{slug: id}` JSON), (2) the LAST `MENTRA_TENANT_IDS=` occurrence in `SEEDER_OUTPUT_FILE`, (3) declared `list` only when the contract declares one AND no seeder ids exist, (4) otherwise exit 1 with ONE sentence naming both missing facts; a set-but-defective seeder source refuses (exit 1, stdout empty, naming path/line and defect) and never falls through or picks another slug; seeder ids make NO HTTP request and stdout is the validated token + newline. `parseStackApi` accepts an absent `list` (present-key validation and ambiguity check only when present; `create` required). `Makefile` truncates `$(RUN_WORKDIR)/one-shot.log` before the one-shot loop, captures each one-shot's combined output, shows it, appends it, keeps the one-shot's own exit code (no `PIPESTATUS`), and passes `SEEDER_OUTPUT_FILE="$${RUN_WORKDIR}/one-shot.log"`; `uniqueStack()` never dereferences an absent `api.list` and names the absent part on a create CONFLICT. Both recipe test helpers substitute `$(RUN_WORKDIR)` into scratch and set `RUN_WORKDIR`.
Validation (all exit 0): `node --test scripts/seed-stack.test.mjs` 29/29 pass; `node --test scripts/seed-stack.verifier.test.mjs` 2/2 pass; `node --test scripts/up-recipe.test.mjs` 8/8 pass; `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc node --test scripts/cli-surface-differential.test.mjs scripts/surface-sentences.test.mjs` 15/15 pass; all other `scripts/*.test.mjs` files run with the same `TESTENV_PACK` passed (certify 69, citation 49, cli-exitcodes 15, compose door/render 2/3/2, doctor 31, image-freshness 20, lane-services 9, lane-status-record recipe/unit 8/9, port-literal-surface 2, recreate-stale 14, run-profile 8, scenario-status stale-recipe 3). RED was observed before implementation (8 new/updated seed-stack cases plus the new up-recipe capture case failed against the base implementation); no docker-dependent test was required, and T1 was proven with the focused hermetic suites only.

L3. Added durable probe `scripts/seed-stack.d5-probe.test.mjs` from T2's independent verification (subprocess/public-interface driver pinning `STACK_IDS_FILE`, last `MENTRA_TENANT_IDS=` in `SEEDER_OUTPUT_FILE`, the both-missing one-sentence refusal, and the whitespace-id refusal); T2 and T3 independent verification returned MET on behavior (T2's "tests committed / GREEN at head" item remains for T4's real commit), and T1 stays `pending close-out` with no SHA. Probe RED against base `5283526` (git archive scratch `/tmp/red-probe-KVBkzq`, removed): `node --test scripts/seed-stack.d5-probe.test.mjs` exit 1, 0/4 pass, 4/4 fail with `testCodeFailure` (base refuses `stack_api.list` absent / exits 2), no syntax errors. GREEN: `node --test scripts/seed-stack.d5-probe.test.mjs` exit 0, 4/4 pass. Re-ran: `node --test scripts/seed-stack.test.mjs` exit 0 29/29; `node --test scripts/seed-stack.verifier.test.mjs` exit 0 2/2; `node --test scripts/up-recipe.test.mjs` exit 0 8/8; `TESTENV_PACK=/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc node --test scripts/cli-surface-differential.test.mjs scripts/surface-sentences.test.mjs` exit 0 15/15. Cleanup: removed `/tmp/verify-t3-SQSec0`, `/tmp/verify-t1-emdyoA`, `/tmp/verify-t1-git-8lecVZ`; removed the five leftover proof volumes; no containers/networks remain for the four proof projects.
