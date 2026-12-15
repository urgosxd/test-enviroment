# browser-case-is-a-case

Branch: `feat/browser-case-is-a-case` (base `main` at `cea1660dad6430adc2de91fd381a65f3f512b33e`), environment repository `test-wiki-agent`. One feature document, one branch.

## Specs

S1. **D1** — remove that entry. Replace it with one stating what the certificate can keep: the attached report is the authority on which cases ran and their verdict; nothing in the certificate inspects which technology a case used. Do not add any entry whose truth depends on inspecting a case. Schema stays `testenv/certificate/v3`, entry shape `{id,text}` stays, every other entry byte-identical.

S2. **D2** — prove a browser case works through the lane, live. Build ONE minimal browser case and run it via `./bin/testenv scenario`. It may live in the reference pair (`/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc/scenarios/`) if Playwright is ALREADY importable there — measure, install nothing. If it is not importable, build the case in a scratch pair under `mktemp -d` with `TESTENV_PACK`, and say so. The case must: import Playwright by a RESOLVED path (never a bare specifier); take the base URL from the run-derived profile or the pair's own declaration, never a literal port (a literal is a finding to report, not copy); wait with locator assertions and retries, never a fixed sleep, with a per-step timeout short enough that a failure NAMES the step; write screenshot/trace into the lane's artifact directory, not `/tmp` (find which env variable the lane hands the child and name it); close the browser in a `finally`. Show it green and paste the JUnit line naming it.

S3. **D3** — pin it: a test in the core's own suite failing if any `notCovered` entry again asserts that no browser ran, or if the `browser-flow` id returns. Show it RED against `cea1660` (`git show` that blob into a scratch dir, never checkout inside the worktree).

S4. **D4** — the pair's `AGENTS.md` gets a section under 12 lines: a browser case is a case; Playwright is the pair's dependency, not the core's; URL from the derived profile; evidence to the artifact directory; no fixed sleeps. Cite the file:line of the env var you measured.

S5. **PROOF**: the `notCovered` diff; the case's code; its green run and JUnit line; `certify` producing a record that no longer denies a browser; `citation` CITABLE on it; D3 RED/GREEN; the pair's existing case still 3/3; `git status` of all four repositories; six-verb `--help` unchanged.

S6. **CONSTRAINTS**: `./bin/testenv` only; never `make`; no push; no hooks; install nothing into the core or a product checkout; products left clean at `d5173379` detached and `eb5a430c`; no new verb or flag; no weakened refusal.

S7. **RETURN**: branch head, `git log --oneline main..HEAD`, `git show --stat`, every proof with exit codes, the env variable name, FAILED/SKIPPED/UNPROVEN named, `Risk:` (argue item 3: `notCovered` is what a reader trusts).

## Tasks

| ID | Spec | Route | Risk | Status | Commit | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | S1, S3 | gentle-ai-worker | item 3 | done | pending close-out | `node --test scripts/certify.test.mjs` RED 1 then GREEN 0 (69/69); new test `S3/D3: no \`notCovered\` entry again asserts that no browser ran, and the \`browser-flow\` id never returns` (scripts/certify.test.mjs:2204); `NOT_COVERED` index 2 is `case-report-is-the-authority` (scripts/certify.mjs:294-299) |
| T2 | S2 | gentle-ai-worker | none | pending | verification-only | — |
| T3 | S4 | gentle-ai-worker | none | pending | pending close-out | — |
| T4 | S5 | gentle-ai-worker + gentle-ai-verify | none | pending | verification-only | — |
| T5 | S6, S7 | gentle-ai-verify + gentle-ai-worker | none | pending | pending close-out | — |

## Log

L1 (user request, verbatim):

```
Project assignment for branch feat/browser-case-is-a-case:

FIRST: `command -v git docker bash node` — no shell and no delegation: reply exactly "NO EXECUTOR TOOLS" and stop.

BASE: `main` at `cea1660dad6430adc2de91fd381a65f3f512b33e`. A sibling branch is in flight (`fix/core-up-is-pair-agnostic`, currently at 48626bb, touching Makefile / compose.sh / run-profile.mjs / doctor.mjs). Keep your edits to `scripts/certify.mjs`'s `notCovered` list, a test, the reference pair's `scenarios/` and its `AGENTS.md`. You will rebase onto the merged head later.

THE DECISION (taken with the human): a browser case is a CASE, not a capability of the core. The lane already runs `node:test` files, Playwright is a Node library, so a pair's case may launch Chromium itself. The moment one does, the record's static sentence *"a browser flow end to end — no browser ran; the one scenario talks to the lane over HTTP"* (`scripts/certify.mjs`, the `browser-flow` entry of `notCovered`) is a FALSE STATEMENT inside a certificate.

**D1** — remove that entry. Replace it with one stating what the certificate can keep: the attached report is the authority on which cases ran and their verdict; nothing in the certificate inspects which technology a case used. Do not add any entry whose truth depends on inspecting a case. Schema stays `testenv/certificate/v3`, entry shape `{id,text}` stays, every other entry byte-identical.

**D2** — prove a browser case works through the lane, live. Build ONE minimal browser case and run it via `./bin/testenv scenario`. It may live in the reference pair (`/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc/scenarios/`) if Playwright is ALREADY importable there — measure, install nothing. If it is not importable, build the case in a scratch pair under `mktemp -d` with `TESTENV_PACK`, and say so. The case must: import Playwright by a RESOLVED path (never a bare specifier); take the base URL from the run-derived profile or the pair's own declaration, never a literal port (a literal is a finding to report, not copy); wait with locator assertions and retries, never a fixed sleep, with a per-step timeout short enough that a failure NAMES the step; write screenshot/trace into the lane's artifact directory, not `/tmp` (find which env variable the lane hands the child and name it); close the browser in a `finally`. Show it green and paste the JUnit line naming it.

**D3** — pin it: a test in the core's own suite failing if any `notCovered` entry again asserts that no browser ran, or if the `browser-flow` id returns. Show it RED against `cea1660` (`git show` that blob into a scratch dir, never checkout inside the worktree).

**D4** — the pair's `AGENTS.md` gets a section under 12 lines: a browser case is a case; Playwright is the pair's dependency, not the core's; URL from the derived profile; evidence to the artifact directory; no fixed sleeps. Cite the file:line of the env var you measured.

**PROOF**: the `notCovered` diff; the case's code; its green run and JUnit line; `certify` producing a record that no longer denies a browser; `citation` CITABLE on it; D3 RED/GREEN; the pair's existing case still 3/3; `git status` of all four repositories; six-verb `--help` unchanged.

**CONSTRAINTS**: `./bin/testenv` only; never `make`; no push; no hooks; install nothing into the core or a product checkout; products left clean at `d5173379` detached and `eb5a430c`; no new verb or flag; no weakened refusal.

**RETURN**: branch head, `git log --oneline main..HEAD`, `git show --stat`, every proof with exit codes, the env variable name, FAILED/SKIPPED/UNPROVEN named, `Risk:` (argue item 3: `notCovered` is what a reader trusts).
```

L2 (T1 closure — S1, S3; slice: core `notCovered` + its pinning test, Commit: pending close-out):

- **S1 DONE** — `scripts/certify.mjs` `NOT_COVERED` at index 2: the `browser-flow` entry is removed and replaced, at the same position, by `{ id: "case-report-is-the-authority", text: "which cases ran and their verdict — the attached report is the authority on both, and nothing in this certificate inspects which technology a case used" }`. Schema stays `testenv/certificate/v3`, entry shape `{id,text}` stays, every other entry byte-identical and in the same order. No entry's truth depends on inspecting a case. `scripts/cli.mjs` and `scripts/citation.mjs` untouched; no new verb or flag.
- **S3 DONE** — new test in `scripts/certify.test.mjs:2204`: `S3/D3: no \`notCovered\` entry again asserts that no browser ran, and the \`browser-flow\` id never returns`. It asserts the `browser-flow` id is absent from `NOT_COVERED`, no entry's text matches `/no browser\s+(ran|run|runs)\b/i`, `case-report-is-the-authority` appears exactly once and names the attached report as the authority, and the same absences hold over the composed record's `notCovered` and its `certificate.txt` rendering.
  - RED (old `NOT_COVERED`, base `cea1660`): `node --test scripts/certify.test.mjs` → exit 1, 69 tests / 67 pass / 2 fail; the two failures are the new S3/D3 test at `scripts/certify.test.mjs:2204` (assertion at `:2211`, `the browser-flow id is GONE from NOT_COVERED: ["component-suites","contracts","browser-flow","real-vendor","untracked-contents","three-trees","image-id"]`) and the pre-existing literal id-order pin at `scripts/certify.test.mjs:1708`, whose updated expectations name `"case-report-is-the-authority"` and therefore fail against the base tree's list.
  - GREEN (after the edit): `node --test scripts/certify.test.mjs` → exit 0, 69 tests / 69 pass / 0 fail.
  - The existing literal id-order test (`scripts/certify.test.mjs:1708`) pins `"case-report-is-the-authority"` at index 2 inside the same complete `deepEqual` (not weakened).
- Convention: skills loaded — `/home/urgosxd/.pi/agent/skills/testenv-cli/SKILL.md` and `/home/urgosxd/.pi/agent/npm/node_modules/gentle-pi/skills/work-unit-commits/SKILL.md`. Entry fixed: id `case-report-is-the-authority`, text `which cases ran and their verdict — the attached report is the authority on both, and nothing in this certificate inspects which technology a case used`.
