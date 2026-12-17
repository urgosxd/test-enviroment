# testenv repository contract

> **THIS REPOSITORY IS FROZEN FOR AUTHORING.** No case is written here any more, and no rule about
> how a case is written lives here. All authoring — the cases themselves and the rules for writing
> them — happens in the PAIR: read
> `/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc/AGENTS.md` **before** you write a case. What this
> repository keeps is the machinery: the derivation, the compose door, the CLI and the lane library
> the cases import (`scenarios/lib/lane.mjs`).

This repository holds **only the system-test environment**, and it does exactly one thing:
`./bin/testenv doctor`, `./bin/testenv up`, `./bin/testenv scenario`, `./bin/testenv certify`,
`./bin/testenv citation` and `./bin/testenv down`. One multi-repository scenario, nothing else. There
is no ladder and no feature validation here: what exists is ONE record per feature, binding two
component tree identities to one bring-up and one scenario, and a check that decides whether that
record may still be cited. The ladder that used to be here is preserved at
`/home/urgosxd/Desktop/ofk/_archive-pre-reset/core`.

## The topology

The CORE is this repository. The PAIR is a **separate git repository cloned BESIDE it** —
`/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc` in this workspace — and this tree tracks no byte of
it. Preserve that boundary: everything the stack is made of (the compose entry, the includes, the env
files, the repository manifest, the provider stub with its cassettes) belongs to the pair, and
everything that decides HOW it is run belongs here.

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

When a checkout does not sit beside the pair — a linked worktree, for instance — the pair is named
by the selector `TESTENV_PACK` with an absolute pair directory, because the `pairs/` and `../pairs/`
rules can only answer for a layout that has them.

## Hard rules

- **Authoring happens in the PAIR, never here.** A new case is a file under the pair's `scenarios/`,
  and the contract for writing one is the pair's `AGENTS.md`. What stays here is the lane library
  (`scenarios/lib/lane.mjs`) — machinery, imported by the cases through `TESTENV_LANE` — plus the
  derivation and the CLI. Adding a case to this tree would be adding one to a frozen repository.
- **Six verbs, and only six.** `scripts/cli.mjs`'s command table holds `doctor`, `up`, `scenario`,
  `certify`, `citation` and `down`; the `Makefile` holds exactly the recipes they call. The number is
  not free: a new verb is a decision about what this repository is, not a convenience, and each of
  the six exists to answer a question the other five cannot — `doctor` (is this pair apt to be run,
  answered BEFORE anything starts), `up` (bring the stack up, run the pair's one-shots, and is it
  healthy — the core seeds nothing), `scenario`
  (do the two products agree on the one flow — the cases live in the PAIR and are discovered there),
  `certify` (which bytes of which two components did that, and can an image prove it came from them),
  `citation` (may that record be cited TODAY), `down` (stop without destroying a schema). The sixth
  verb is the human's explicit decision, and the reason is the defect it removes: a wrong pair must
  fail at the DECLARATION and not inside compose, because a human should never have to read a docker
  error to discover that a role never resolved.
- **`./bin/testenv` is the only entry point** for those verbs. Do not teach a human to type `make`;
  the Makefile is the mechanism behind the CLI and has no help surface of its own.
- **Two doors, one job each: compose acts go through `scripts/compose.sh`, image acts through
  `scripts/image-door.sh`.** A COMPOSE command that bypasses `compose.sh` cannot render, because the
  pair's includes declare their inputs with no fallback — that is the enforcement, do not weaken it by
  adding defaults to the includes. An IMAGE command that bypasses `image-door.sh` is the same defect in
  the other half: the door is the one place images are listed, inspected or removed, it refuses
  anything that is not an image (a container, a volume and a network are refused by name), and
  `certify` reads its stamp labels and its image ids through it. They are two doors and not one because
  an image act renders no compose model and needs no run identity — one door for both would make a
  label lookup fail on a machine whose pair descriptor is missing — and because a door that does two
  jobs is a door whose refusals have to be read twice.
- **`down` never removes a volume.** A run's schema took a migration to build; a stray `down` must not
  be able to destroy it. Volumes are removed by a human, deliberately.
- **Readiness is Docker's health status**, through `scripts/wait-healthy.sh`. No sleeps, and no
  "started, therefore ready".
- **The pair's descriptor is read, never spelled.** `scripts/pack.mjs` declares the role vocabulary
  (the six roles) and the class ids (the three classes); the pair's `pack.yaml` supplies the paths.
  The two move together, by hand, in one commit. A declared path that resolves to no tracked path
  fails closed.
- **The pair seeds itself; the core seeds nothing.** The one-shots a pair declares in its manifest's
  `collector` run to completion before the lane, each one's combined output is captured in
  `workdir/<run>/one-shot.log` for the operator, and a non-zero exit fails `up` with that one-shot's
  own exit code. That is the agnostic mechanism: the pair seeds whatever it wants through a one-shot,
  and the core runs it to completion and never interprets its result. The core writes no identity
  file — the run identity is already `RUN_ID` / `RUN_PROJECT` and the artifact directory. A case that
  needs an identifier it created creates it over its own HTTP using the lane's opaque
  `uniqueCaseToken(label, env)`.
- **A component's git index must be readable.** `scripts/pack.mjs` resolves declarations against
  `git ls-files`; this checkout and the pair both need a readable index on the host.

## Evidence of a run

`up` writes no identity file: the run identity is the derived project name (`RUN_PROJECT`) and its
artifact directory `artifacts/<run>/`. The scenario writes the runner's own JUnit report to
`artifacts/<run>/<UTC stamp>/scenario-<label>-junit.xml` —
`<label>` is `all` for every case and the case's name for one — red runs included. `<run>` is the
DERIVED project name, not the `--run-id` value as typed (`--run-id freeze` derives `testenv-freeze-48`).
Both are gitignored output.

The RECORD is not part of that output and does not live in this repository: it lives in the PAIR,
under `evidence/<feature>/`, because the pair owns its records. It is a pair of files —
`certificate.json`, which the machine reads, and `certificate.txt`, which the human reads — and its
`notCovered` list carries the limit this document must not exceed: the record proves that THESE
bytes of two components brought the stack up and passed the one scenario, and it does NOT prove the
components' own suites, their contracts, a browser flow or anything about a real vendor.

## Memory of why things are the way they are

The measurement that justified a rule used to live beside the rule, in `odd/` records and evidence
certificates, and the PREVIOUS history's records are in the archive, not here. What this repository
carries of its own is `odd/tasks/` — the record of a feature being built — while what a feature
CERTIFIED lives in the pair's `evidence/`, not beside the rule it measured. When a rule in this
repository looks arbitrary, the archive at `/home/urgosxd/Desktop/ofk/_archive-pre-reset` is where the
old measurement is; do not re-import the machinery to get it back.
