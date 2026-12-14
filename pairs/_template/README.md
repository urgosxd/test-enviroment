# `pairs/_template` — the skeleton a new pair is a COPY of

A pair is ONE directory. Everything specific to the two products an environment tests lives inside
`pairs/<name>/`; everything that SURVIVES a swap lives in the core (`bin/`, `scripts/`,
`packages/core/`, `config/agnosticism.yaml`, `config/single-writer.yaml`). This directory is the
SHAPE of a pair with none of a pair's content in it, and it is derived from the one pair that exists
today: every line below was read off that pair's own files, not invented.

## Before you copy: the COPY needs its own classification entry

`config/agnosticism.yaml` in the core classifies EVERY tracked path, and its entry for this page
covers `pairs/_template/**` — the skeleton, BY NAME. A copy at `pairs/<new>` matches that entry for
nothing, and the scanner FAILS CLOSED rather than guessing: an untouched copy earns thirteen
`UNCLASSIFIED` verdicts from `./bin/testenv test-agnosticism` (exit 1), one per tracked path it
ships, plus one `matches no tracked path — a glob that matches nothing measures nothing` for every
entry still spelling the pair the copy replaced. So copying is two acts, not one: the bytes, and the
copy's paths in that file's `pair:` list beside the `_template` entry, which stays — the skeleton
keeps its own.

An entry is `- path: <glob>` and NOTHING else. Measured: a second key on an entry is refused by
name — `FAIL: config/agnosticism.yaml: pair: entry <n>: unknown key "reason" (allowed: path)` — so
a reason lives in the comment above the entry, which is how every entry in that file already carries
one.

And the copy goes green in STAGES, not at once. Until its declared assets exist,
`TESTENV_PACK=pairs/<new> ./bin/testenv doctor-pack` reports the copy's own unresolved declarations
(`VERDICT: INCONSISTENT — 7 of 7 class(es) declared, 18 declared path(s), 11 unresolved`, measured on
an untouched copy) instead of `CONSISTENT`, and the eleven files it names are the work order. Then
`doctor-pack` goes green first and says only that the pair is DECLARED — it does not read what it
resolves, so eleven one-line files were enough when this was measured — `test-agnosticism` next,
once every tracked path of the copy is classified, and `test-cli` last, because it wants the pair's
REAL assets and fails naming them.

## What is here, and what is deliberately NOT

Here: `pack.yaml` — the descriptor, the same shape a real pair's has, with one `- path:` value per
role for the new pair to supply — eleven placeholder files for the seven classes, and this page.
ELEVEN and not seven, because a class does not own exactly one location: the `stack` class declares
two (`compose/`, `stubs/`) and `critical-flow` declares two (`playwright/`, `scenarios/ui/`), while
two directories serve more than one class (`suites/` holds the red set AND the divergence record,
`config/` holds the allowlist beside the two declarations the `invariants` class names). Nine of the
eleven mark a class location; the last two mark the pair's own RECORD (`odd/tasks/`, `workdir/`),
which no class declares.

Not here, on purpose: no cassette, no contract document, no manifest content, no certificate, no
task record, no compose include, no env file. A placeholder is not a path the descriptor declares,
so it cannot be mistaken for one: the placeholder says so in its first line and is deleted the
moment the real file exists.

A pair carries its OWN `pack.yaml`: copying this directory is how a new pair starts, and the copy is
the new pair's declaration from the first edit. Nothing in the core reads this skeleton's descriptor.
The class ids, the eighteen role ids and the two anchors are CORE vocabulary declared in
`scripts/pack.mjs`; a descriptor supplies a shape sentence, a path and optionally a base per entry,
and can neither invent a class nor omit a role.

## How a new pair starts

1. `cp -r pairs/_template pairs/<new>` — copied, never edited here.
2. Open `pairs/<new>/pack.yaml` and set `root:` to `pairs/<new>`. The SELECTOR (below) must choose
   the directory `root:` declares, or the loader REFUSES naming both — a copy that forgets this line
   is visible instead of silently measuring somewhere nobody chose.
3. Re-point each `- path:` value at the bytes the new pair actually ships, and delete each
   placeholder file as the real file lands.
4. Write the files class by class — the seven sections below say what each must CONTAIN.
5. `TESTENV_PACK=pairs/<new> ./bin/testenv doctor-pack` — INCONSISTENT while any declared path is
   missing, and its own `PROBLEMS` section is the work order. CONSISTENT means DECLARED; it never
   means the pair works. Then the fast gates, `up`, and `test-contracts`.

## The selector: WHICH pair a run is about

The pair root is SELECTED, never assumed. `TESTENV_PACK` names it — repository-root-relative, or
absolute — and every gate, the shell door and the descriptor loader read the pair through that one
selection. With `TESTENV_PACK` unset, a `pairs/` directory answers with its SINGLE immediate
subdirectory whose name is not `_template`: the skeleton is excluded BY NAME, so auto-detection can
never resolve to it, and selecting it takes an explicit `TESTENV_PACK=pairs/_template` — a
deliberate act by a human, never a default. `pairs/` holding NO candidate, or TWO or more, is a
REFUSAL: exit 2, an empty stdout, every candidate named, `TESTENV_PACK` named as the remedy. That
refusal is the feature, not a nuisance — a loader that guessed would resolve a pair's paths
somewhere nobody chose.

## The two rules the moves taught

**Rule 1 — a `base: repository` declaration is one whose bytes stay in the CORE's own tree.**
`root:` applies to all eighteen declarations, so a pair that declares a path the core owns would
have the loader look for it INSIDE the pair, where it never is. Three declarations carry the
repository anchor today, and they are exactly the three that do not travel: the classification
authority (`config/agnosticism.yaml`), the single-writer declaration (`config/single-writer.yaml`)
and the boundary's extractor (`scripts/contracts.mjs`). Every other declaration relies on the
`pair` default and is joined onto `root:`. A swap re-authors those three IN PLACE and keeps their
anchor; it moves everything else.

**Rule 2 — the compose file's relative references resolve from the COMPOSE directory.** The compose
file sits at `pairs/<name>/compose/`, one level below the pair root and three below the checkout
root, and Compose resolves a relative reference against the DECLARING file's own directory. So a
reference to something that stays at the checkout root keeps THREE parent segments
(`../../../scripts/…`), while a reference to something inside the pair drops to ONE
(`../playwright/fixtures`, `../stubs/provider`). A build `dockerfile:` is resolved against the
build CONTEXT, not against the compose file, so it cannot be made relative at all: it is handed the
absolute root the compose door derives. Both depths are proven by the render, never by arithmetic.

The run workdir is the ONE target that belongs to the pair by INTENT and is still reached at THREE
segments from the checkout root (`../../../${RUN_WORKDIR}/…`): the run state is DERIVED by the core
and has no descriptor role yet, so every consumer and every mount resolves it from the checkout
root. That is the residual the last section states, and it is why no one-segment workdir reference
exists anywhere in a pair today.

## What a new pair must provide, class by class

### 1. `environment-contract` — `testenv-multirepo/references/doctrine.md` §12 row 4

Declares `config/env-allowlist.yaml` (role `env-allowlist`) and `suites/env-divergences.yaml` (role
`env-divergences`).

- **`config/env-allowlist.yaml`** — a version, the PLATFORM BASELINE (the variable names Docker and
  the base images inject, declared so they are not silently absent), and one entry per command the
  environment runs, each with the names it may read (`allow:`) and the names it must have
  (`require:`), every one carrying the reason it is legitimately there. It is compared against the
  REAL surface — the rendered compose model, the live container's own environment, and each script
  surface's documented dry run — by `./bin/testenv env --audit`, so the file is a contract and not a
  reading of the compose files.
- **`suites/env-divergences.yaml`** — one row per knob, with its state (a value, or `absent` when the
  lane deliberately does not define it) and the reason, naming the alternative that was rejected. It
  is compared against the products' own `env.test` files and against upstream CI by
  `./bin/testenv env-provenance`. Two rules make it a check: a knob the lane defines must have a row,
  and a row for a knob the lane does not define must say `absent`.

### 2. `stack` — `testenv-multirepo/references/doctrine.md` §12 row 6

Declares `docker-compose.test.yml` (role `compose-file`), `compose/` (role `compose-dir`),
`.env.test.backend` (role `env-backend`), `.env.test.frontend` (role `env-frontend`) and `stubs/`
(role `stubs-dir`). The stub is declared HERE and not by a class of its own: it is the producer the
includes build and mount, and the seven classes are the doctrine's census.

- **`docker-compose.test.yml`** — the project name and the `include:` list: one per side, plus the
  one that serves the stub, whose address lives on the run's own network. The per-run INPUTS (subnet,
  static address, published ports, database names, work directory) are NOT demanded here: they are
  required with no fallback inside the INCLUDES, which is what the root file's own header says
  ("the includes declare those inputs with no fallback") and what a `grep` for the `${…:?…}` form
  measures — the root file carries that form in its header comment only. That is the point: an
  include that renders without its run's identity is the silent shared lane this environment
  removes, so a compose invocation that bypasses the compose door cannot render at all.
- **`compose/`** — one include per side carrying that side's services, images, healthchecks,
  volumes, published ports and env file; the images the ladder builds for the pair; and the E2E
  flow's hop record — which containers the flow leaves evidence for, in the order that evidence is
  read — which the ladder's own E2E door reads BEFORE it starts anything and refuses as misuse when
  it is absent or malformed. Every relative reference obeys Rule 2, and it is an include that
  demands the run's derived inputs (that is where the demand lives).
- **`.env.test.backend`** / **`.env.test.frontend`** — the two interpolation sources, committed
  because they hold deliberately fake values and are the reviewable description of each side's
  environment. Two mechanical rules: NO variable name appears in BOTH files (where the two products
  would share one, each side gets a side-scoped name and the include's `environment:` block maps it
  into the container), and the includes' `environment:` blocks stay authoritative while these files
  only feed interpolation. The stack identity, the provider base URLs pointing at the stub, and the
  dimension the pair's schema pins belong here.
- **`stubs/`** — the provider the pair talks to instead of a real vendor: a server that answers
  offline and deterministically, the recorded exchanges it replays, the key function those
  recordings are addressed by, the endpoints identity file, the image that runs it, and its own test.

### 3. `boundary` — `testenv-multirepo/references/doctrine.md` §12 rows 1-2

Declares `contracts/mcp-tools.json` (role `mcp-tools`), `contracts/backend-anchors.json` (role
`backend-anchors`), `contracts/stack-api.json` (role `stack-api`) and `scripts/contracts.mjs` (role
`contracts-extractor`, `base: repository`).

- **`contracts/mcp-tools.json`** — the tool snapshot, produced from the NEW server by the
  environment's own update command so that its diff is the review: a tool count and one entry per
  tool with its input schema. A pair with no MCP surface says so in writing instead.
- **`contracts/backend-anchors.json`** — the anchors the extractor reads, one entry per route,
  router, prefix and regex anchor, each naming the file, the pattern and why it anchors there, so a
  move in the new backend's source layout FAILS the static contract naming the anchor and the file
  instead of producing anything a reader could diff.
- **`contracts/stack-api.json`** — the stack API the pair's client calls, transcribed operation by
  operation with its method, path, ok status, and a conflict status only where that operation
  declares one.
- **`scripts/contracts.mjs`** — the extractor, CORE and re-authored in place: it reads the new
  backend's source layout, its router DSL and its client module. It does not travel with the pair,
  which is what its `base: repository` says.

### 4. `known-failures` — `testenv-multirepo/references/doctrine.md` §12 row 3

Declares `suites/expected-failures.yaml` (role `expected-failures`).

- **`suites/expected-failures.yaml`** — the harvested red set: a version and one entry per failing
  test with its tier, its file, the test's full name, the verdict, the mechanism, whether it is
  removable and a review date. The full suite run may exit 0 only when the failing set equals it
  ENTRY FOR ENTRY; a failure that is not there is a regression and an entry that did not fail is
  stale, and both fail the run by name. An entry nobody can measure stays OUT, which keeps the run
  red — the correct outcome, not something to paper over.

### 5. `critical-flow` — `testenv-multirepo/references/doctrine.md` §12 row 5

Declares `playwright/` (role `playwright-dir`) and `scenarios/ui/` (role `scenario-ui-dir`).

- **`playwright/`** — the ONE critical browser path of the new pair, which is the certificate's
  scope: the spec that drives the flow, the fixture that flow reads or uploads, the runner image,
  its dependency manifest, and the config that names where its tests live. Run by
  `./bin/testenv e2e`. A DIFFERENT critical path is a new flow, never a new label.
- **`scenarios/ui/`** — the scenario tier's browser door beside it: the spec the browser lane drives
  and the config naming the directory it runs. It is NOT the ladder's flow, and `./bin/testenv
  scenario-ui` runs it. The scenario CASES themselves stay outside the pair: no role declares them.

### 6. `invariants` — `testenv-multirepo/references/doctrine.md` §12 row 7

Declares `config/agnosticism.yaml` (role `agnosticism-config`) and `config/single-writer.yaml` (role
`single-writer-config`), both `base: repository`.

- **`config/agnosticism.yaml`** — the classification of EVERY tracked path as reusable machinery or
  as the pair's own, the needles a core file may not name, and the escape valve for the ones that
  can only be excused with a reason and a review date. Green is an INVARIANT — every path classified,
  `0 UNDECLARED`, `0 STALE`, `0 UNCLASSIFIED` — and the printed counts are read as they come, never
  quoted as an expectation.
- **`config/single-writer.yaml`** — the declared paths whose bytes have ONE writer, with the
  commissioned record that covers each. A swap re-authors the paths, and this declaration is where
  it says so.

Both are CORE paths: a swap keeps the shape, edits the content in place, and does not move the
files.

### 7. `closing` — `testenv-multirepo/references/doctrine.md` §5, and that page's "what stays invariant"

Declares `repositories/manifest.yaml` (role `manifest`) and `evidence/README.md` (role
`evidence-readme`).

- **`repositories/manifest.yaml`** — the pair's declaration of WHAT this environment tests: a
  version, the lane the environment starts and expects healthy, the collector, and per component its
  path, ref, cleanliness, packages and the pair's VOCABULARY (service keys, database and volume
  tokens, port variables, DSN keys). One reader resolves it, and the derivation, the compose entry
  point, the isolation assertions and the collector read those values instead of spelling a product's
  name into machinery a swap is meant to reuse.
- **`evidence/README.md`** — the register's own page: what a durable certificate copy is, where it
  lives, and that the tool writes it rather than a human copying it. The role is the core's only
  handle on the register's DIRECTORY, so a swap moves the whole register by editing this one line in
  its descriptor. The commission records that cover declared files live beside it, in the register's
  `commissions` subdirectory.

## The records, and one residual stated as a residual

`evidence/`, `odd/` and `workdir/` travel with the pair like any other class: they are the pair's own
record, its own task documents, and the keeper for its run workdir.

`workdir/` is the one that needs saying plainly. A pair's `workdir/` is a TRACKED KEEPER: an empty
directory that git keeps so a fresh clone has the mount source before the first bring-up. The run
state itself is NOT there — the core DERIVES it at the checkout root from the run id, and today
every consumer and every compose mount resolves it from there. That is a RESIDUAL, and it is named
rather than hidden: the keeper is a directory no run currently writes into, until the run workdir
becomes a descriptor role of its own, with an id in the core vocabulary and a path in `pack.yaml`.
Until then a new pair supplies the keeper and nothing else.

## What selecting this skeleton measures

`TESTENV_PACK=pairs/_template ./bin/testenv doctor-pack` exits **1** with `VERDICT: INCONSISTENT — 7
of 7 class(es) declared, 18 declared path(s), 11 unresolved`. That is the measured answer, not a
defect and not a surprise: the seven classes ARE declared, the three core paths DO resolve, and the
eleven pair-anchored files are exactly the ones a new pair has not written yet. The `PROBLEMS`
section lists them by role and by path, which is why step 5 above calls it the work order. A reader
who selects the skeleton and finds this verdict has found the skeleton working as intended.

What it does NOT mean either way: `doctor-pack` measures DECLARATION, never behaviour. A pair with
all seven classes declared and every path tracked can still be red at every gate — the tiers, the
browser flow and the certify ladder are the assurance of record.
