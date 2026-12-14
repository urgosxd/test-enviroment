# testenv repository contract

> **THIS REPOSITORY IS FROZEN FOR AUTHORING.** No case is written here any more, and no rule about
> how a case is written lives here. All authoring — the cases themselves and the rules for writing
> them — happens in the PAIR: read
> `/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc/AGENTS.md` **before** you write a case. What this
> repository keeps is the machinery: the derivation, the compose door, the CLI and the lane library
> the cases import (`scenarios/lib/lane.mjs`).

This repository holds **only the system-test environment**, and it does exactly one thing:
`./bin/testenv up`, `./bin/testenv scenario`, `./bin/testenv down`. One multi-repository scenario,
nothing else. There is no certificate ladder, no gate and no feature validation here; the history
that carried them is preserved at `/home/urgosxd/Desktop/ofk/_archive-pre-reset/core`.

## The topology

The CORE is this repository. The PAIR is a **separate git repository cloned BESIDE it** —
`/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` in this workspace — and this tree tracks no byte of
it. Preserve that boundary: everything the stack is made of (the compose entry, the includes, the env
files, the repository manifest, the provider stub with its cassettes, the Stack API document) belongs
to the pair, and everything that decides HOW it is run belongs here.

**A case is a file of the PAIR**, under its own `scenarios/<contrato>.test.mjs`. `scenario` resolves
that directory through the pair selector (`resolvePairRoot()` in `scripts/pack.mjs`), runs the case
files it finds there, and hands the child the lane's absolute path as `TESTENV_LANE` so a case in
another repository imports this checkout's machinery. A pair whose `scenarios/` does not exist, is
empty, or cannot be read is REFUSED with exit 2 and one sentence per state — a directory nobody could
look at is never an empty green.

The two product repositories are **read-only inputs** named by the pair's manifest
(`/home/urgosxd/Desktop/ofk/llm-wiki-compiler` and `/home/urgosxd/Desktop/ofk/AgentDocumentor`).
Never write into them, never check them out, never move their HEAD: the backend is pinned at
`d5173379` detached and stays there.

## Hard rules

- **Authoring happens in the PAIR, never here.** A new case is a file under the pair's `scenarios/`,
  and the contract for writing one is the pair's `AGENTS.md`. What stays here is the lane library
  (`scenarios/lib/lane.mjs`) — machinery, imported by the cases through `TESTENV_LANE` — plus the
  derivation and the CLI. Adding a case to this tree would be adding one to a frozen repository.
- **Three verbs, and only three.** `scripts/cli.mjs`'s command table holds `up`, `scenario` and
  `down`; the `Makefile` holds exactly the recipes they call. A new verb is a decision about what
  this repository is, not a convenience — do not add one to serve a single investigation.
- **`./bin/testenv` is the only entry point** for those verbs. Do not teach a human to type `make`;
  the Makefile is the mechanism behind the CLI and has no help surface of its own.
- **Every docker command goes through `scripts/compose.sh`.** The pair's includes declare their
  inputs with no fallback, so a bypassing invocation cannot render — that is the enforcement, do not
  weaken it by adding defaults to the includes.
- **`down` never removes a volume.** A run's schema took a migration to build; a stray `down` must not
  be able to destroy it. Volumes are removed by a human, deliberately.
- **Readiness is Docker's health status**, through `scripts/wait-healthy.sh`. No sleeps, and no
  "started, therefore ready".
- **The pair's descriptor is read, never spelled.** `scripts/pack.mjs` declares the role vocabulary
  (the seven roles) and the class ids (the three classes); the pair's `pack.yaml` supplies the paths.
  The two move together, by hand, in one commit. A declared path that resolves to no tracked path
  fails closed.
- **A component's git index must be readable.** `scripts/pack.mjs` resolves declarations against
  `git ls-files`; this checkout and the pair both need a readable index on the host.

## Evidence of a run

A successful bring-up writes the seeded Stack id to `artifacts/<run>/stack-id.txt`; the scenario
writes the runner's own JUnit report to `artifacts/<run>/<UTC stamp>/scenario-<label>-junit.xml` —
`<label>` is `all` for every case and the case's name for one — red runs included. `<run>` is the
DERIVED project name, not the `--run-id` value as typed (`--run-id freeze` derives `testenv-freeze-48`).
Both are gitignored output.

## Memory of why things are the way they are

The measurement that justified a rule used to live beside the rule, in `odd/` records and evidence
certificates. Those are in the archive, not here. When a rule in this repository looks arbitrary, the
archive at `/home/urgosxd/Desktop/ofk/_archive-pre-reset` is where the measurement is; do not
re-import the machinery to get it back.
