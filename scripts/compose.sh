#!/usr/bin/env bash
#
# The ONE way this repository talks to Docker Compose.
#
#   ./scripts/compose.sh config            ./scripts/compose.sh up -d provider-stub
#   ./scripts/compose.sh --profile tiers run --rm -T backend-unit
#
# The service keys are the PAIR's (`compose/*.include.yml` names them), so an example here is this
# pair's instance; the values this script exports are derived from `RUN_ID` and are not.
#
# ## Why this exists
#
# Compose interpolation cannot compute. Every run-scoped value (project, subnet, static address,
# published ports, the three database names, the work directory) therefore has to exist in the
# process environment before `docker compose` renders the model, and a second, hand-maintained
# copy of those values in a compose file or an env file is exactly the silent fallback this
# feature exists to remove.
#
# So the includes declare `${RUN_BACKEND_DB:?…}` and friends with NO fallback: a compose command
# that did not come through this script FAILS LOUDLY instead of rendering the pair's shared default
# database on the shared network. `scripts/run-profile.sh` derives every value from `RUN_ID` and
# this script hands that same environment to Compose, for EVERY invocation, including `config`.
#
# ## What it does not do
#
# No `--env-file` (S9: a CLI env file feeds interpolation for every included file), no second
# `-f` (S2), and no `-v`: destroying a volume is never a compose operation here, so `down` removes
# the containers and the project network and the volumes are kept. It also creates the
# run's host work directory, because Docker would otherwise create the bind-mount target as root.
# `TESTENV_COMPOSE_RENDER_ONLY=1` is a render-only mode: the model is rendered and the run's host
# work directory is not created, so a read-only check can render without writing anything.
#
# THE THREE BASE URLS ARE DERIVED HERE, from one throwaway discovery render of the pair with the same
# `-p`/`-f`: their ports are the targets of the pair's own port mappings, and a mapping nobody could
# derive refuses the whole command as NOT MEASURED instead of starting anything on a guessed port.

set -uo pipefail

readonly COMPOSE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# THE REPOSITORY ROOT, EXPORTED FOR THE COMPOSE TEMPLATES THAT NEED AN ABSOLUTE PATH ---------
# `dockerfile:` is resolved against the BUILD CONTEXT, never against the compose file, so a file of
# OURS that a service builds with an upstream context can only be named absolutely. A literal
# absolute path in the include would be a second copy of where this checkout lives (and it is wrong
# in a linked worktree by construction), so the root is DERIVED here, once, from this script's own
# location and exported for the render: the pair's compose bytes name WHERE inside the tree their
# file is, and this is the tree. Required (`:?`), never defaulted — a compose command that
# bypasses `scripts/compose.sh` still cannot render, by design (S24).
#
# THIS IS THE CORE's ROOT, and it is the only tree it names: the pair's compose bytes use it for the
# run's own host directories (the corpus, the provider-mode file, the healthcheck) and never for the
# pair's own location — that is a SELECTION, and it arrives through `-f` below.
export TESTENV_ROOT="${COMPOSE_ROOT}"

# THE PAIR'S PATHS, asked of the descriptor and never spelled here -------------------------
# WHICH file renders this pair is the PAIR's declaration, not a fact of the machinery: `pack.yaml`
# declares it for the `compose-file` role, so a swap edits its own descriptor and not this script.
# Asked FIRST, before the run profile, because an unusable pair must be refused with THIS script's
# own sentence: the first refusal a reader sees must belong to the door they came through. The
# assignment is CHECKED, because `eval` of an empty string SUCCEEDS — a door that cannot answer
# aborts with exit 1 and never reaches the `docker compose` below with an empty `-f`.
pair_paths="$(node "${COMPOSE_ROOT}/scripts/pack-path.mjs" --shell)" || {
  echo "compose: the pair descriptor cannot answer; nothing may proceed" >&2
  exit 1
}
eval "${pair_paths}"

# shellcheck source=scripts/run-profile.sh
. "${COMPOSE_ROOT}/scripts/run-profile.sh" || exit 1

# WHAT is built, as a separate fact from WHICH RUN: the manifest declares the components, and
# `REPO_MODE` turns the declaration into a build source (`working-tree`, the default, or `clone`,
# which builds the run's clones of the declared refs under `runs/`). Every build context and every
# upstream bind mount in the includes interpolates these values with no fallback, so a compose
# command outside this script cannot render at all.
# shellcheck source=scripts/repos.sh
. "${COMPOSE_ROOT}/scripts/repos.sh" || exit 1

# WHICH BUILD of that code is inside each image: every image this environment builds carries the
# stamp of the whole tree it was built from (`scripts/image-freshness.mjs`) — the tracked diff and
# the untracked content alike — and that stamp's IDENTITY is the image's TAG
# (`STAMP_<COMPONENT>_TAG`, `<head12>-<diff16>-<untracked12>`), so an image's name says which bytes
# are inside it and two different builds cannot overwrite each other.
#
# NOTHING COMPARES THE STAMP WITH THE TREE BEFORE STARTING ANYTHING any more: that gate is gone
# (`scripts/image-freshness.mjs` says why in its header), and `up` passes `--build` on every start so
# Docker's own cache decides what is rebuilt. The stamp is what makes the running container's
# provenance READABLE — a label on the image and the tag on its name — not what keeps it honest.
# The includes interpolate these values with no fallback, so a compose command outside this script
# cannot render rather than build an unstamped image.
# shellcheck source=scripts/stamps.sh
. "${COMPOSE_ROOT}/scripts/stamps.sh" || exit 1

# THE PAIR'S VOCABULARY, declared once in `repositories/manifest.yaml` and read here: the variable
# names the includes interpolate are the pair's, and the core must not type them.
pair_vocabulary="$(node "${COMPOSE_ROOT}/scripts/pair.mjs" --shell)" || {
  echo "compose: the pair's vocabulary cannot be read from repositories/manifest.yaml; nothing may render" >&2
  exit 1
}
eval "${pair_vocabulary}"

# The project name is the run's, so containers, the network and the volumes are prefixed with it
# and two runs cannot touch each other's objects.
export COMPOSE_PROJECT_NAME="${RUN_PROJECT}"
# The published host ports. WHICH variable each include interpolates is the pair's, so the manifest
# declares it (`port_env`) beside the profile value that fills it (`port_from`), and this loop
# exports those names with THIS run's values. The CONTAINER ports are not spelled here: they are
# derived from the pair's rendered port-mapping targets by the discovery render below.
for pair_port in ${PAIR_PORTS}; do
  port_name="${pair_port%%=*}"
  port_from="${pair_port#*=}"
  export "${port_name}=${!port_from}"
done

# THE CONTAINER PORTS ARE DERIVED FROM THE PAIR'S OWN RENDER, and this door is where that happens.
# Compose interpolation cannot read a mapping's target back into an environment variable, so the three
# base URLs cannot be composed by `scripts/run-profile.sh` (which knows the run, not the pair's
# in-container wiring): they are derived HERE, from one throwaway render with the SAME `-p`/`-f` and a
# placeholder in their place, piped to the SAME derivation `scripts/run-profile.mjs` exports.
#
# THE PLACEHOLDER exists ONLY for this discovery render and never reaches the model a caller gets or a
# check: the real `docker compose` below runs with the derived URLs evaluated and exported. There is no
# `--no-interpolate` bypass: the discovery render interpolates the whole model, so the targets read out
# of it are the pair's real ones. A mapping nobody could derive aborts with the derivation's own
# sentence (`compose: NOT MEASURED: …`) and nothing is started — before the run's host directory is
# created, so a refused door writes nothing.
readonly PENDING_BASE_URL="http://pending.invalid"
pending_base_urls() {
  RUN_INGEST_BASE_URL="${PENDING_BASE_URL}" \
  RUN_PUBLIC_BASE_URL="${PENDING_BASE_URL}" \
  RUN_E2E_BASE_URL="${PENDING_BASE_URL}" \
  docker compose -p "${RUN_PROJECT}" -f "${COMPOSE_ROOT}/${PAIR_PATH_COMPOSE_FILE}" config --format json
}

rendered_model="$(pending_base_urls)" || {
  echo "compose: the discovery render failed; nothing may proceed" >&2
  exit 1
}
derived_urls="$(printf '%s' "${rendered_model}" | node "${COMPOSE_ROOT}/scripts/run-profile.mjs" --base-urls)" || exit 1
# Evaluated and exported, so the real compose call below interpolates the DERIVED URLs: `eval` of an
# empty answer cannot happen here because the assignment above exits 1 when the derivation refuses.
eval "${derived_urls}"
export RUN_INGEST_BASE_URL RUN_PUBLIC_BASE_URL RUN_E2E_BASE_URL

# The corpus, the provider-mode file and the miss diagnostics are host state, one directory per
# run: two runs sharing `workdir/` would share a corpus and a cassette counter.
if [ "${TESTENV_COMPOSE_RENDER_ONLY:-0}" != "1" ]; then
  mkdir -p "${COMPOSE_ROOT}/${RUN_WORKDIR}/sources" "${COMPOSE_ROOT}/${RUN_WORKDIR}/misses"
fi

# `-f` is the DECLARED file, joined onto this script's own root: the compose model is the same one
# it always rendered, and a pair that moves its compose file moves one line of `pack.yaml`.
exec docker compose -p "${RUN_PROJECT}" -f "${COMPOSE_ROOT}/${PAIR_PATH_COMPOSE_FILE}" "$@"
