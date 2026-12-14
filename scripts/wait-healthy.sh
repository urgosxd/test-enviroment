#!/usr/bin/env bash
#
# Wait for one compose container to report `healthy`, on a real signal.
#
# ## Why `docker inspect` and not `sleep`
#
# S11 forbids papering over a failing start with a sleep, and S4 forbids sleeps
# outright. The condition here is Docker's own health status, which is computed from
# the service's healthcheck (a real HTTP request for an application service, `pg_isready`
# for a database). The loop polls that, and on timeout it FAILS: exit 1 with the container's
# last health log lines, so the report carries the actual error instead of a green
# tick that means nothing.
#
# Usage: scripts/wait-healthy.sh <service> [timeout-seconds]
#   Requires COMPOSE to be exported by the caller (the exact compose invocation with
#   --env-file/-p/-f), so this script never guesses the project or the file.

set -euo pipefail

readonly SERVICE="${1:?usage: wait-healthy.sh <service> [timeout-seconds]}"
readonly TIMEOUT="${2:-180}"
readonly COMPOSE="${COMPOSE:?set COMPOSE to the exact compose command for this project}"

readonly DEADLINE=$(( $(date +%s) + TIMEOUT ))
# The project is DERIVED from RUN_ID (S24): hardcoding `testenv-` here would wait on the default
# lane's container while a run's own container was the failing one.
readonly CONTAINER="${RUN_PROJECT:-testenv}-${SERVICE}-1"

echo "wait: ${SERVICE} (${CONTAINER}) healthy within ${TIMEOUT}s"

while :; do
  # A container that has not been created yet is not an error: the caller may have
  # just asked compose to start it. Only a MISSING container at the deadline is.
  status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "${CONTAINER}" 2>/dev/null || echo "missing")"

  case "${status}" in
    healthy)
      echo "wait: ${SERVICE} -> healthy"
      exit 0
      ;;
    no-healthcheck)
      echo "error: ${SERVICE} has no healthcheck; this script only waits on real signals" >&2
      exit 1
      ;;
  esac

  if [ "$(date +%s)" -ge "${DEADLINE}" ]; then
    echo "error: ${SERVICE} did not become healthy within ${TIMEOUT}s (last status: ${status})" >&2
    echo "--- last health log ---" >&2
    docker inspect -f '{{range .State.Health.Log}}{{.ExitCode}} | {{.Output}}{{end}}' "${CONTAINER}" 2>&1 | tail -20 >&2 || true
    echo "--- compose ps ---" >&2
    ${COMPOSE} ps >&2 || true
    echo "--- last 40 log lines ---" >&2
    ${COMPOSE} logs --tail=40 "${SERVICE}" >&2 || true
    exit 1
  fi

  sleep 1
done
