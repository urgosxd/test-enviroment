#!/usr/bin/env bash
#
# The image stamps, exported into the calling shell.
#
#   . ./scripts/stamps.sh        # STAMP_<COMPONENT>_{TAG,COMPONENT,HEAD,DIFF,MODE,ROOT}
#                               #  + STAMP_SERVICE_<SERVICE>_TAG, one per built service
#
# Every image this environment builds is labelled at build time with, for its component: the
# component name, the tree's `HEAD` sha, the stable tracked-diff hash `scripts/repositories.mjs`
# computes, the mode (`working-tree` / `clone`) and the tree root as built. The labels are
# interpolated by the includes with NO fallback, so a compose invocation that bypasses
# `scripts/compose.sh` cannot render — the same rule as the run profile and the repository mode.
#
# `STAMP_<COMPONENT>_TAG` is the component's TREE IDENTITY as a docker tag — `<head12>-<diff16>-<untracked12>`,
# one segment per part of the identity the labels carry: the head, the tracked-diff hash, and the digest
# of the untracked paths AND their contents (an untracked edit moves no tracked diff, so without the
# third segment two different dirty states shared one tag) — derived from the same stamp by the same
# function (`scripts/image-tag.mjs`) — and the includes spell it as the image's `image:` reference. Tag
# and labels are therefore ONE fact, and the mode is a LABEL only: identical bytes reuse one image
# whatever built them.
#
# `STAMP_SERVICE_<SERVICE>_TAG` carries the SAME value under the name of each service the component
# builds, and it is what `scripts/repositories.mjs`'s `verifyModel` compares a rendered image's tag
# against — per service, so a compose entry that swapped two components' tag variables is refused
# instead of accepted. The service names below mirror the stamp table
# (`scripts/image-freshness.mjs`), exactly as the component names above do.
#
# `scripts/image-freshness.mjs` is the ONE implementation of the stamp and of its tag; this file
# only hands its values to Compose. It is a separate seam from `run-profile.sh` (which run) and
# `repos.sh` (which code) because "which build of that code is inside this image" is a third fact.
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
    export STAMP_BACKEND_COMPONENT STAMP_BACKEND_TAG STAMP_BACKEND_HEAD STAMP_BACKEND_DIFF STAMP_BACKEND_MODE STAMP_BACKEND_ROOT \
      STAMP_FRONTEND_COMPONENT STAMP_FRONTEND_TAG STAMP_FRONTEND_HEAD STAMP_FRONTEND_DIFF STAMP_FRONTEND_MODE STAMP_FRONTEND_ROOT \
      STAMP_PROVIDER_STUB_COMPONENT STAMP_PROVIDER_STUB_TAG STAMP_PROVIDER_STUB_HEAD STAMP_PROVIDER_STUB_DIFF STAMP_PROVIDER_STUB_MODE STAMP_PROVIDER_STUB_ROOT \
      STAMP_SERVICE_LLMWIKI_TAG STAMP_SERVICE_MIGRATE_LLMWIKI_TAG \
      STAMP_SERVICE_SERVER_TAG STAMP_SERVICE_WEB_TAG \
      STAMP_SERVICE_PROVIDER_STUB_TAG
  }
  stamps_load
  # shellcheck disable=SC2317  # reached only when sourced; the standalone branch below exits
  return $?
fi

# Executed: print the values and let the caller eval them.
set -uo pipefail
exec node "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/scripts/image-freshness.mjs" --export < /dev/null
