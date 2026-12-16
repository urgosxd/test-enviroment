#!/usr/bin/env bash
#
# The derived per-run profile, exported into the calling shell.
#
#   . ./scripts/run-profile.sh        # sourced: every RUN_* value becomes an exported variable
#
# `RUN_ID` is the ONLY input, and `scripts/run-profile.mjs` is the only implementation (see its
# header for the derivation and for why there is no fallback). Sourcing this file is how a script
# knows the run's project, network, subnet, address, published ports, database names, volumes,
# work directory and artifact directory without ever spelling one of them out.
#
# THE THREE BASE URLS ARE NOT HERE: they name a CONTAINER port, which is a fact of the pair's rendered
# model that does not exist before a render. `scripts/compose.sh` — the one compose door — derives them
# from its discovery render and exports them for the real command; this script derives nothing about
# ports inside the network.
#
# Deliberately NOT a list of defaults: when the derivation refuses an id, this script refuses
# too, so a caller cannot end up with half a profile and a shared default in the other half.

if [ -n "${BASH_SOURCE[0]:-}" ] && [ "${BASH_SOURCE[0]}" != "${0}" ]; then
  # Sourced. `return` keeps the caller alive, so it can report the failure in its own words.
  run_profile_load() {
    local root output
    root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
    if ! output="$(node "${root}/scripts/run-profile.mjs" --export)"; then
      echo "run-profile: RUN_ID='${RUN_ID:-<unset>}' cannot be derived; nothing may start" >&2
      return 1
    fi
    eval "${output}"
    export RUN_ID RUN_TOKEN RUN_INDEX RUN_PROJECT RUN_NETWORK RUN_SUBNET RUN_BACKEND_ADDRESS \
      RUN_BACKEND_PORT RUN_WEB_PORT RUN_BACKEND_DB RUN_FRONTEND_DB RUN_SUITE_DB \
      RUN_VOLUME_LLMWIKI RUN_VOLUME_AGENTDOC RUN_WORKDIR RUN_ARTIFACTS RUN_ARTIFACTS_PATH
  }
  run_profile_load
  # shellcheck disable=SC2317  # reached only when sourced; the standalone branch below exits
  return $?
fi

# Executed: print the derived values and let the caller eval them.
set -uo pipefail
exec node "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/scripts/run-profile.mjs" --export
