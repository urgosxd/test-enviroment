# testenv repository contract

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

The two product repositories are **read-only inputs** named by the pair's manifest
(`/home/urgosxd/Desktop/ofk/llm-wiki-compiler` and `/home/urgosxd/Desktop/ofk/AgentDocumentor`).
Never write into them, never check them out, never move their HEAD: the backend is pinned at
`d5173379` detached and stays there.

## Hard rules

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
writes the runner's own JUnit report to `artifacts/<run>/scenario-*.xml`, red runs included. Both are
gitignored output.

## Memory of why things are the way they are

The measurement that justified a rule used to live beside the rule, in `odd/` records and evidence
certificates. Those are in the archive, not here. When a rule in this repository looks arbitrary, the
archive at `/home/urgosxd/Desktop/ofk/_archive-pre-reset` is where the measurement is; do not
re-import the machinery to get it back.
