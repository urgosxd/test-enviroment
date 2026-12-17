# testenv — the recipes behind the six verbs.
#
#   ./bin/testenv doctor      answer ONE question: is this pair apt to be run
#   ./bin/testenv up          bring the stack up and seed its Stack
#   ./bin/testenv scenario    run the one multi-repository case against it
#   ./bin/testenv certify     write down what those two proved together, and what they did not
#   ./bin/testenv citation    decide whether that record may be cited today, and why not if it may not
#   ./bin/testenv down        stop and remove the containers and the network, keeping volumes
#
# `./bin/testenv` is the ONLY entry point a human types. These recipes are the mechanism behind it,
# and there is no `help` target: the six verbs ARE the surface, and `./bin/testenv help` is the
# page that describes them.
#
# `certify` is the ONLY one of the six that orchestrates others — the phases `plan`, `stamps` and
# `record`, plus the `up` and `scenario` recipes reached through `$(MAKE)` — because a certification
# is a SEQUENCE, and the order is part of the proof; the other five are one step each.
#
# ## The invariant
#
# EVERY docker command that COMPOSES or touches an IMAGE goes through the door for its kind, and
# never around it:
#
#   ./scripts/compose.sh …        (= docker compose -p <RUN_PROJECT> -f <the pair's compose file>)
#   ./scripts/image-door.sh …     (= docker image list / inspect / rm — its subcommands are list, id, remove)
#
# READINESS AND IMAGE IDENTITY ARE A THIRD KIND, and they are the only container reads in this
# repository: `scripts/wait-healthy.sh` reads a container's HEALTH (`docker inspect` on
# `.State.Health`) before a service is trusted as up, and `scripts/recreate-stale.mjs` reads a
# container's IMAGE ID (`docker inspect --format '{{.Image}}'`) to prove that the container which runs
# is the container built from the image the render resolves. Both compose nothing and touch no image,
# so neither door is their door, and neither is a way around one — no other docker command in this
# repository reads a container.
#
# COMPOSE ACTS go through `scripts/compose.sh`, which derives the run's identity
# (`scripts/run-profile.sh`) and resolves what is built (`scripts/repos.sh`, from the pair's
# `repositories/manifest.yaml`), so no value is spelled twice and a compose command that bypasses it
# cannot render at all: the pair's includes declare their inputs with no fallback.
#
# IMAGE ACTS go through `scripts/image-door.sh`, which is the one place images are listed, inspected
# or removed, and which REFUSES anything that is not an image — a container, a volume and a network
# are refused by name, before any act. `certify` reads an image's stamp labels and its id through
# that door, and the door is also what removes an image no record names; no recipe in this file
# types a `docker image …` command of its own.
#
# TWO DOORS AND NOT ONE, because composing and looking at an image are different facts: only the
# compose door needs a run identity, the pair's paths and the repository mode. Folding them would
# make every image read depend on a pair descriptor being present, and would put two kinds of act
# behind one surface whose refusals then have to be read twice. `AGENTS.md` states the same rule.
#
# ## RUN_ID
#
# `RUN_ID` is the only input. Unset (or `default`) is the documented single-run lane and yields the
# values this stack has always had; any other id derives its own project, network, subnet, backend
# static address, published host ports, database names, volumes, corpus directory and artifact
# directory. `RUN_ID=r1 ./bin/testenv up` and `RUN_ID=r2 ./bin/testenv up` are two runs side by side.
#
# ## What this file will never do
#
#   * chain a second `-f` across repositories (the pair's root file reaches the other repositories
#     through `include:`, so each side keeps its own relative paths);
#   * pass `-v` to `down`, or remove a volume at all: `down` keeps them and says so;
#   * sleep to fake readiness: every service is waited on through `scripts/wait-healthy.sh`, which
#     polls Docker's own health status and FAILS with the container's own error text.

SHELL := /bin/bash

# The derived profile. `$(shell …)` collapses newlines, so the script emits ONE line of `K=V` pairs
# and each pair is eval'd; there is no second copy of these values in this file.
PROFILE      := $(shell node scripts/run-profile.mjs --make)
$(foreach kv,$(subst |, ,$(PROFILE)),$(eval $(kv)))

# THE VOLUMES THIS PAIR'S DERIVATION PRODUCED, read out of the one profile above and spelled nowhere
# in this file: `scripts/run-profile.mjs` emits one entry per component the pair's manifest declares,
# under the volume variable the manifest itself names (`volume_key`, whose family is `RUN_VOLUME_*`),
# so those entries ARE the volumes this run keeps — in the order the derivation produced them, which
# is the order the manifest declares its components. Nothing here knows how many volumes a pair has,
# and nothing here knows their names: the profile is the source for both. `VOLUME_LIST` is the
# comma-separated report form, and it is EMPTY when the derivation answered no volume at all, which is
# what the `down` recipe's sentence degrades on rather than printing empty parentheses.
VOLUME_VARS  := $(filter RUN_VOLUME_%,$(foreach kv,$(subst |, ,$(PROFILE)),$(firstword $(subst =, ,$(kv)))))
VOLUME_NAMES := $(foreach var,$(VOLUME_VARS),$($(var)))
comma        := ,
VOLUME_LIST  := $(if $(VOLUME_NAMES),$(firstword $(VOLUME_NAMES))$(foreach name,$(wordlist 2,$(words $(VOLUME_NAMES)),$(VOLUME_NAMES)),$(comma) $(name)))

export RUN_ID RUN_TOKEN RUN_INDEX RUN_PROJECT RUN_NETWORK RUN_SUBNET RUN_BACKEND_ADDRESS \
       RUN_BACKEND_PORT RUN_WEB_PORT RUN_BACKEND_DB RUN_FRONTEND_DB RUN_SUITE_DB \
       $(VOLUME_VARS) RUN_WORKDIR RUN_ARTIFACTS RUN_ARTIFACTS_PATH

# The repositories under test, derived the same way (one `K=V|K=V` line). `REPO_MODE` unset is
# `working-tree`, which resolves to the manifest's own paths.
REPOS        := $(shell node scripts/repositories.mjs --make)
$(foreach kv,$(subst |, ,$(REPOS)),$(eval $(kv)))

PROJECT      := $(RUN_PROJECT)
COMPOSE      := ./scripts/compose.sh

# How long a container may take to report `healthy` before `up` fails loudly.
HEALTH_TIMEOUT ?= 180

# The provider's mode lives in a FILE (`workdir/provider-mode`), so it cannot be shadowed by compose
# interpolation. PER RUN: the corpus, that file and the miss diagnostics live under the run's own
# host directory, so two runs never share a workspace.
PROVIDER_MODE_FILE := $(RUN_WORKDIR)/provider-mode

.PHONY: doctor up repos scenario certify citation down

# BRING IT UP. WHAT is started and IN WHAT ORDER is the PAIR's declaration, and the core invents
# neither: `scripts/pair.mjs --shell` emits `lane` (the boot order: the containers `up` starts, in this
# order, and the ones it waits on Docker health for) and `collector` (the lane plus the one-shot
# migrate, which exits 0 by design and must never be judged unhealthy), so the ONE-SHOT SET is DERIVED
# as `collector` minus `lane`. WHICH of those services exist, WHICH declare a `healthcheck` and WHICH a
# `build:` comes from ONE render through the compose door (`scripts/compose.sh config --format json`).
#
# BOTH FACTS BECOME THE BLOCK BELOW INSIDE THIS RECIPE, never in a `$(shell …)` at parse time — a
# parse-time render would run for `doctor` and `down` too. `scripts/lane-services.mjs --shell` derives
# the plan and prints eval-able assignments, and the recipe `eval`s them exactly the way it `eval`s
# `scripts/pack-path.mjs --shell` further down. The assignment is CHECKED rather than bare, because
# `eval` of an empty string SUCCEEDS: a plan nobody could derive aborts with its own sentence, exit 1.
#
# THE ONE-SHOT SET RUNS TO COMPLETION BEFORE THE LANE, and compose's own `depends_on` conditions
# (`service_healthy`, `service_completed_successfully`) are what order its prerequisites. A ONE-SHOT
# THAT EXITS NON-ZERO FAILS `up` WITH ITS OWN EXIT CODE AND ONE STDERR SENTENCE NAMING THE SERVICE:
# `docker compose up <service>` answers 0 regardless of the container's exit code, so the recipe asks
# compose for `--abort-on-container-exit --exit-code-from <the one-shot>`, captures that code and
# exits with it verbatim — never `|| exit 1`, which would replace a one-shot's own code with 1. Then,
# per lane service, in lane order: BUILD -> RECREATE -> WAIT.
#
# `--build` on every start that declares a `build:` builds from the current trees, and Docker's own
# cache decides what is rebuilt. A lane service the render says declares `build:` is started with
# `--force-recreate`, because the core cannot know which service reads a mounted file once at startup
# and the pair declares no such key; one that declares no `build:` is started without it. A rebuilt
# image does NOT by itself replace a running container — `docker compose up` leaves one alone when only
# its image moved — so "the process that runs is the code in the checkout" is made true by
# `scripts/recreate-stale.mjs`: after a service is built and started, and BEFORE
# `scripts/wait-healthy.sh` waits on it, the container is RECREATED when its running image id differs
# from the id the rendered model resolves, and left untouched when it already runs that id. Readiness
# is therefore measured on the container that now runs the new bytes, and a container that still
# answers an old id after its recreation is a FAILURE naming both ids, never a green. Only a service
# that declares `build:` is guarded: one that builds nothing has an image that never moves with the
# tree.
#
# A LANE SERVICE THAT DECLARES NO `healthcheck` IS NAMED AND NOT WAITED ON, and that is never a
# failure — the one-shot migrate exits 0 by design. A RENDERED SERVICE ABSENT FROM `lane` is NAMED and
# not started. There is NO SLEEP ANYWHERE: readiness is Docker's own health status through
# `scripts/wait-healthy.sh`, and a lane entry the render does not declare is a FAILURE naming both the
# manifest entry and the rendered service set.
#
# A LANE START NEVER TOUCHES DEPENDENCIES: every lane service is started with `--no-deps`, because
# the one-shot loop and the lane order have already started everything the service needs. A start
# that let compose walk `depends_on` would re-create and RE-RUN the one-shot migration and restart a
# database mid-lane, and would re-evaluate `service_completed_successfully` against a recreated
# one-shot container; `scripts/recreate-stale.mjs` passes the same flag for the same reason
# (`up -d --no-deps --force-recreate`). The ONE-SHOT start deliberately does NOT pass it: compose's
# own `depends_on` conditions are what start and wait on the one-shot's prerequisites.
#
# The Stack row is provisioned HERE because `AKS_STACK_ID` names the Stack a request falls back to
# and does NOT create one: a fresh volume answers `GET /stacks` with `[]`, and the frontend then
# refuses an ingest with `400 unknown_stack`. `seed-stack.mjs` is idempotent, so a normal bring-up
# needs no manual step.
up: repos
	@mkdir -p $(RUN_WORKDIR)/sources $(RUN_WORKDIR)/misses $(RUN_ARTIFACTS_PATH)
	@printf 'mode=%s\nmax_requests=%s\n' "$${PROVIDER_MODE_REQUEST:-stub}" "$${REAL_MAX_REQUESTS:-20}" > $(PROVIDER_MODE_FILE)
	@up_plan="$$(node $(CURDIR)/scripts/lane-services.mjs --shell)" || { echo "up: the up plan cannot be derived; nothing may proceed" >&2; exit 1; }; \
		eval "$${up_plan}"; \
		for note in "$${UP_NOTES[@]}"; do echo "up: $${note}"; done; \
		: > $(RUN_WORKDIR)/one-shot.log; \
		for one_shot in "$${UP_ONE_SHOT[@]}"; do \
			echo "up: one-shot '$${one_shot}' runs to completion before the lane"; \
			$(COMPOSE) up --build --abort-on-container-exit --exit-code-from "$${one_shot}" "$${one_shot}" > $(RUN_WORKDIR)/one-shot.step 2>&1; \
			one_shot_code=$$?; \
			cat $(RUN_WORKDIR)/one-shot.step; \
			cat $(RUN_WORKDIR)/one-shot.step >> $(RUN_WORKDIR)/one-shot.log; \
			if [ "$${one_shot_code}" -ne 0 ]; then \
				echo "up: one-shot '$${one_shot}' failed with exit code $${one_shot_code}" >&2; \
				exit "$${one_shot_code}"; \
			fi; \
		done; \
		for index in "$${!UP_LANE_SERVICE[@]}"; do \
			service="$${UP_LANE_SERVICE[$$index]}"; \
			if [ "$${UP_LANE_BUILD[$$index]}" = "1" ]; then \
				$(COMPOSE) up -d --build --no-deps --force-recreate "$${service}" || exit 1; \
				node scripts/recreate-stale.mjs "$${service}" || exit 1; \
			else \
				$(COMPOSE) up -d --no-deps "$${service}" || exit 1; \
			fi; \
			if [ "$${UP_LANE_HEALTH[$$index]}" = "1" ]; then \
				COMPOSE='$(COMPOSE)' ./scripts/wait-healthy.sh "$${service}" $(HEALTH_TIMEOUT) || exit 1; \
			fi; \
		done
	@# THE STACK API DOCUMENT IS THE PAIR'S, so WHERE it is comes from the descriptor: `pack.yaml`
	@# declares it for the `stack-api` role and `scripts/pack-path.mjs --shell` prints the block this
	@# recipe `eval`s. The assignment is CHECKED rather than bare, because `eval` of an empty string
	@# SUCCEEDS: a descriptor that cannot answer aborts the recipe with its own sentence and exit 1.
	@# SEEDING IS AN HTTP CALL FROM THE HOST against the backend's Stack API, at the run's published
	@# loopback port (`127.0.0.1:${RUN_BACKEND_PORT}`): no `compose exec`, no `node` required inside any
	@# container, and no frontend service needed. Only STDOUT is captured into STACK_ID — the script's
	@# stderr passes through so the operator sees the HTTP response it names. A non-zero exit, an empty
	@# STACK_ID or one bearing whitespace FAILS here, names what it got, and NEVER writes stack-id.txt;
	@# the file is written only after both guards pass.
	@pair_paths="$$(node $(CURDIR)/scripts/pack-path.mjs --shell)" || { echo "up: the pair descriptor cannot answer; nothing may proceed" >&2; exit 1; }; \
		eval "$${pair_paths}"; \
		STACK_ID="$$(STACK_API_DECLARATION="$$(cat "$${PAIR_PATH_STACK_API}")" INGEST_API_BASE_URL="http://127.0.0.1:$${RUN_BACKEND_PORT}" SEEDER_OUTPUT_FILE="$${RUN_WORKDIR}/one-shot.log" node scripts/seed-stack.mjs)"; \
		seed_code=$$?; \
		if [ "$${seed_code}" -ne 0 ]; then echo "up: seeding the Stack failed: seed-stack exited $${seed_code}; leaving $(RUN_ARTIFACTS_PATH)/stack-id.txt unchanged" >&2; exit 1; fi; \
		case "$${STACK_ID}" in ""|*[[:space:]]*) echo "up: seed-stack answered an unusable Stack id (got: '$${STACK_ID}'); leaving $(RUN_ARTIFACTS_PATH)/stack-id.txt unchanged" >&2; exit 1;; esac; \
		printf '%s\n' "$${STACK_ID}" > $(RUN_ARTIFACTS_PATH)/stack-id.txt; \
		echo "up: Stack $${STACK_ID} (seeded or already present) in $(RUN_ARTIFACTS_PATH)/stack-id.txt"
	@echo "up: OPEN target — AKS_API_KEY is empty; the graph and MCP routes need no key"

# Clone mode materializes the declared refs into `runs/<run>/repos/<name>`. In working-tree mode
# this is a silent no-op, so `up` changes nothing for the default lane.
repos:
	@node scripts/repositories.mjs clone

# THE ONE CASE, and it lives in the PAIR: a scenario is a REAL `node:test` file under the pair's
# `scenarios/`, run by node's own runner against this run's live lane. `scenarios/lib/lane.mjs` in
# THIS checkout derives the endpoints, finds the case files in the pair the selector chose, validates
# the invocation, derives the report path and spawns the runner (exporting its own absolute path as
# `TESTENV_LANE`). `SCENARIO=<name>` runs one case, outside `--scenario <name>` on the CLI.
#
# THE STATUS RECORD IS CLEARED FIRST, and that is not tidiness: `scenarios/lib/lane.mjs` writes
# `$(RUN_ARTIFACTS_PATH)/scenario-status.json` for every outcome that reached the lane, so a record
# left by an earlier run is the one thing that could be read as THIS run's verdict. `make` cannot tell
# a failed case from a typo (it reports every failed recipe as 2), so the caller reads that file
# instead — and a stale GREEN would be the same lie in the other direction.
#
# The empty-expansion guard is here because `$(RUN_ARTIFACTS_PATH)` is DERIVED: if `run-profile`
# cannot answer, `mkdir -p` would be given nothing and `rm -f $(RUN_ARTIFACTS_PATH)/scenario-status.json`
# would name a file at the filesystem root. Nothing may be cleared, and nothing may run, until the run
# has a directory.
scenario:
	@test -n "$(RUN_ARTIFACTS_PATH)" || { echo "scenario: RUN_ARTIFACTS_PATH is empty, so this run has no artifact directory to clear and nothing was started" >&2; exit 2; }
	@mkdir -p $(RUN_ARTIFACTS_PATH)
	@rm -f $(RUN_ARTIFACTS_PATH)/scenario-status.json
	@node scenarios/lib/lane.mjs run $(SCENARIO)

# Stops and removes the containers and the project network. NEVER `-v`: a stray `down` must not be
# able to destroy the schema that took a migration run to build. `--remove-orphans` is scoped to this
# run's project by `-p`, so it cannot reach another project's containers.
#
# THE REPORT NAMES THE VOLUMES THIS PAIR'S DERIVATION PRODUCED (`$(VOLUME_LIST)`, read out of the one
# profile and spelled nowhere here), so it is right for any pair and not only for the one this core
# was written on: a pair whose manifest declares other `volume_key` names gets ITS OWN names. When the
# derivation answers no volume at all the sentence says none were kept instead of printing empty
# parentheses, and the recipe still succeeds — removing the containers and the network is the act,
# and naming the volumes is only the report.
down:
	$(COMPOSE) down --remove-orphans
	@echo "down: containers and network of '$(PROJECT)' removed, $(if $(VOLUME_LIST),volumes kept ($(VOLUME_LIST)),no volume was declared for this run, so none were kept)"

# CERTIFY: what did these two trees prove together — and what did they not.
#
# The THREE phases of `scripts/certify.mjs` are visible here, in the order they must run, because the
# order IS the proof: `plan` refuses before anything is built (an unusable feature name, a dirty tree
# without --working-tree, an existing record without --replace); `up` builds and starts the lane;
# `stamps` proves the images carry the identity of the bytes that were built; the scenario runs; and
# `record` re-derives the identity, re-verifies the stamps and writes the pair's evidence. Nothing is
# shared between the phases through a file: each one re-reads git and the image labels, so a tree that
# moved half-way is caught instead of measured once and trusted.
#
# THE SCENARIO'S EXIT MUST REACH `record` and must not stop the recipe: a red run still writes its
# record, because a red run's record is the evidence of what it saw. So `status` captures the
# scenario's own code and is handed to `record`, which decides the verdict and the exit code.
#
# The boot order is NOT repeated here: `up` is the one owner of it, called through `$(MAKE)` so the
# derived profile is the same one, and no sleep is added anywhere.
#
# THE RUN IDENTITY IS THREADED, NOT ASSUMED. `RUN_ID` is the derivation's only input: `plan`, `stamps`
# and `record` derive the run's artifact directory from it (`scripts/certify.mjs`), and the scenario
# writes its JUnit report INTO that same directory. So all of them have to be talking about ONE lane,
# and the identity travels exactly the way the derivation reads it — the `RUN_ID` variable this file
# derives and exports above, passed to the two `$(MAKE)` calls explicitly instead of left to an
# environment that a caller may have stripped. The alternative is the failure this whole feature
# exists to prevent in a different place: a scenario run on the single-run lane whose report is
# certified under an isolated run's identity, or no report found at all. Nothing here defaults it,
# and nothing here spells a second way to pass it.
certify:
	node scripts/certify.mjs plan
	@RUN_ID='$(RUN_ID)' $(MAKE) --no-print-directory up
	node scripts/certify.mjs stamps
	@status=0; RUN_ID='$(RUN_ID)' $(MAKE) --no-print-directory scenario || status=$$?; node scripts/certify.mjs record --scenario-exit "$$status"

# CITATION: may that record be cited TODAY, and if not, why not.
#
# A READ AND NOTHING ELSE: it WRITES nothing anywhere — not the record, not a log, not a marker — and it
# runs no compose act, no build and no network act. It does READ, and for a LOCAL-ONLY record one of
# those reads asks the IMAGE DOOR (`scripts/image-door.sh list <repository>`, ONE call per DISTINCT
# repository) whether the image that record names is still on this host. The requirement is the TAG plus
# its STAMP, never the docker image id: the tag must be listed by the host, and the `testenv.stamp.*`
# labels on that image must equal the identity the record carries. So a DIFFERENT id under the same tag
# with the same stamp is the same bytes rebuilt and is citable, while a tag wearing a stamp that is not
# ours is the WORSE of the two failures and refuses. Uncommitted bytes cannot be rebuilt by anyone,
# ever, so a record whose tag is gone verifies nothing. A PUBLISHABLE record asks the daemon NOTHING —
# its two commit SHAs let anyone rebuild those bytes. The seven checks and their order live in
# `scripts/citation.mjs`, which says what each one refuses; this recipe is only the door, and it is the
# door because `./bin/testenv` is the one entry point a human types.
#
# The inputs are ALREADY ON THE ENVIRONMENT: `./bin/testenv citation --certificate <path>` validates
# `--certificate`, `--sha256` and `--local-only` before a child process exists and exports
# CITATION_CERTIFICATE, CITATION_SHA256 and CITATION_LOCAL_ONLY, exactly as it does for certify. The
# recipe passes no argument and takes none, so there is one place a value is read and one spelling of
# it. The verdict line (`citation: CITABLE` / `citation: REFUSED - <reason>`) is printed here verbatim.
citation:
	@node scripts/citation.mjs

# ANSWER ONE QUESTION, READ-ONLY: is this pair apt to be run? A READ AND NOTHING ELSE — no docker call of
# its own beyond the version probe, no compose up, no build, and no write anywhere, not even the run's
# work directory: the render goes through `scripts/compose.sh` with `TESTENV_COMPOSE_RENDER_ONLY=1` on
# every invocation, which is the mode that skips the door's one filesystem write. The checks, the three
# verdict words and the reduction live in `scripts/doctor.mjs`, which says what each one refuses; this
# recipe is only the door, and it is the door because `./bin/testenv` is the one entry point a human types.
#
# `--json` travels as `DOCTOR_JSON=1` on the environment, exported by `./bin/testenv`, exactly as
# `citation`'s three inputs do. The recipe passes no argument and takes none.
#
# The recipe has NO prerequisite and is wired into nothing: a `doctor` that ran as part of `up` would be
# a check nobody asked for, and the whole point of the verb is that a human runs it BEFORE anything starts.
doctor:
	@node scripts/doctor.mjs
