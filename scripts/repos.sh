#!/usr/bin/env bash
#
# The repositories under test, exported into the calling shell.
#
#   . ./scripts/repos.sh        # REPO_MODE, REPO_BACKEND_DIR, REPO_FRONTEND_DIR, REPO_*_REF, …
#
# `repositories/manifest.yaml` DECLARES what this environment tests and `REPO_MODE` says how the
# declaration becomes a build source (`working-tree`, the default, or `clone`). This script is the
# seam that hands those values to anything that has to name a tree: compose build contexts, the
# upstream bind mounts, and the suite equivalence reference.
#
# It is deliberately a SEPARATE seam from `scripts/run-profile.sh` (which owns the per-run
# identity `RUN_ID`): "which code" and "which run" are two facts, and collapsing them would make
# either one look like a rename of the other.
#
# No defaults live here. An unknown `REPO_MODE`, an unreadable manifest or a missing clone is the
# derivation's own error message, never a quiet fallback to the sibling checkout.

if [ -n "${BASH_SOURCE[0]:-}" ] && [ "${BASH_SOURCE[0]}" != "${0}" ]; then
  # Sourced. `return` keeps the caller alive, so it can report the failure in its own words.
  repos_load() {
    local root output
    root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
    if ! output="$(node "${root}/scripts/repositories.mjs" --export)"; then
      echo "repos: the repository manifest or REPO_MODE='${REPO_MODE:-<unset>}' cannot be resolved; nothing may build" >&2
      return 1
    fi
    # The output is `export K='V'` lines, so evaluating it both sets AND exports every value.
    eval "${output}"
  }
  repos_load
  # shellcheck disable=SC2317  # reached only when sourced; the standalone branch below exits
  return $?
fi

# Executed: print the values and let the caller eval them.
set -uo pipefail
exec node "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/scripts/repositories.mjs" --export
