#!/usr/bin/env bash
#
# The image stamps, exported into the calling shell.
#
#   . ./scripts/stamps.sh        # STAMP_<COMPONENT>_{COMPONENT,HEAD,DIFF,MODE,ROOT}
#
# Every image this environment builds is labelled at build time with, for its component: the
# component name, the tree's `HEAD` sha, the stable tracked-diff hash `scripts/repositories.mjs`
# computes, the mode (`working-tree` / `clone`) and the tree root as built. The labels are
# interpolated by the includes with NO fallback, so a compose invocation that bypasses
# `scripts/compose.sh` cannot render — the same rule as the run profile and the repository mode.
#
# `scripts/image-freshness.mjs` is the ONE implementation of the stamp; this file only hands its
# values to Compose. It is a separate seam from `run-profile.sh` (which run) and `repos.sh` (which
# code) because "which build of that code is inside this image" is a third fact.
#
# A component whose stamp cannot be computed is exported as `unknown`, deliberately: the render must
# still work (so the model can be inspected and the stack can still start), and a label that says
# `unknown` is honest about a tree nobody could identify.

if [ -n "${BASH_SOURCE[0]:-}" ] && [ "${BASH_SOURCE[0]}" != "${0}" ]; then
  # Sourced. `return` keeps the caller alive, so it can report the failure in its own words.
  stamps_load() {
    local root output
    root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
    if ! output="$(node "${root}/scripts/image-freshness.mjs" --export < /dev/null)"; then
      echo "stamps: the image stamps cannot be derived; every image would be unprovable, so nothing may build" >&2
      return 1
    fi
    eval "${output}"
    export STAMP_BACKEND_COMPONENT STAMP_BACKEND_HEAD STAMP_BACKEND_DIFF STAMP_BACKEND_MODE STAMP_BACKEND_ROOT \
      STAMP_FRONTEND_COMPONENT STAMP_FRONTEND_HEAD STAMP_FRONTEND_DIFF STAMP_FRONTEND_MODE STAMP_FRONTEND_ROOT \
      STAMP_PROVIDER_STUB_COMPONENT STAMP_PROVIDER_STUB_HEAD STAMP_PROVIDER_STUB_DIFF STAMP_PROVIDER_STUB_MODE STAMP_PROVIDER_STUB_ROOT
  }
  stamps_load
  # shellcheck disable=SC2317  # reached only when sourced; the standalone branch below exits
  return $?
fi

# Executed: print the values and let the caller eval them.
set -uo pipefail
exec node "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/scripts/image-freshness.mjs" --export < /dev/null
