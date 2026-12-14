#!/usr/bin/env bash
#
# The ONE way this repository lists, inspects or removes an IMAGE.
#
#   ./scripts/image-door.sh list <repository>...   # this pair's images: ref, id, labels
#   ./scripts/image-door.sh id <image>             # the image's id, or a non-zero exit
#   ./scripts/image-door.sh remove <image>         # remove ONE image, and say what it did
#
# ## Why there are two doors, and not one
#
# `scripts/compose.sh` is the door for COMPOSE acts: it derives the run's identity and the pair's
# paths, and a compose command that bypasses it cannot render at all. An IMAGE act is not a compose
# act — `docker image inspect` renders no model and needs no run identity — so it has its own door,
# beside the other one, and `AGENTS.md` states the pair of rules. Two doors with one job each, never
# two ways to do one job: every `docker image …` invocation in this repository goes through THIS
# file, which is why `scripts/certify.mjs` asks this script for an image's labels and id instead of
# spawning `docker` itself.
#
# The alternative — one door for everything — would put the run profile, the pair selector and the
# repository mode in front of every image read, and would make a label lookup fail on a machine whose
# pair descriptor is missing. The two facts ("what the stack is made of" and "what happened to this
# stack") are read from different places, so they have different doors, and this header is where a
# reader is told that rather than left to infer it.
#
# ## What it refuses, and it is part of the contract
#
# THIS DOOR ACTS ON IMAGES ONLY. A container, a volume and a network are refused BY NAME, before any
# act: `remove` on a container id would be a deletion nobody asked for, and a door that "tries anyway"
# is a door whose refusals are comments. Anything that is not one of the three subcommands is refused
# the same way (exit 2, nothing done) — there is no `prune`, no `system`, no general garbage
# collection here, because which image may go is a decision the RECORDS make (`certify`) and not a
# convenience this script may offer.
#
# ## The output shape, and why `list` carries the labels
#
# `list` prints one line per image, TAB separated:
#
#   <repository>:<tag>   <image id>   <the image's labels as JSON, or `null`>
#
# The labels belong here and not in a fourth subcommand: the stamps this environment proves are
# LABELS (`scripts/image-freshness.mjs` writes them at build time), so the door that reads an image
# already has everything a caller may ask about it, and `certify` reads the stamp of an image and the
# id of an image through ONE place. A tag and an id alone would leave the labels to a second caller
# with a second `docker` invocation, which is exactly the second door this file exists to remove.
#
# `list` takes REPOSITORIES, never a wildcard and never nothing: an empty argument list is refused,
# so this door cannot enumerate a host's images.
#
# ## Exit codes
#
#   0  the act was done, and (for `id`/`remove`) it was an image
#   1  Docker refused the act on an image, or could not be reached — the sentence names it
#   2  misuse: no subcommand, an unknown subcommand, a missing argument, or a reference that is not
#      an image — and NOTHING was done

set -uo pipefail

readonly PROG="scripts/image-door.sh"
readonly THREE="list <repository>..., id <image>, remove <image>"

die_usage() {
  printf '%s: %s\n' "${PROG}" "$1" >&2
  exit 2
}

die_failed() {
  printf '%s: %s\n' "${PROG}" "$1" >&2
  exit 1
}

# WHICH KIND OF OBJECT a reference is, asked in this order: an image first, because that is what this
# door is for, and then the three kinds it must refuse BY NAME. `nothing` is its own answer: a name
# that resolves to no object at all is a typo, not a container.
kind_of() {
  local reference="$1"
  docker image inspect "${reference}" >/dev/null 2>&1 && { printf 'image\n'; return 0; }
  docker container inspect "${reference}" >/dev/null 2>&1 && { printf 'container\n'; return 0; }
  docker volume inspect "${reference}" >/dev/null 2>&1 && { printf 'volume\n'; return 0; }
  docker network inspect "${reference}" >/dev/null 2>&1 && { printf 'network\n'; return 0; }
  printf 'nothing\n'
}

# A reference this door will not act on, named for what it actually is. One sentence per kind, because
# "refused" without the kind sends a human looking for an image that was never the subject.
refuse_not_an_image() {
  local reference="$1" kind="$2"
  case "${kind}" in
    container)
      printf "%s: '%s' is a CONTAINER, not an image — this door acts on IMAGES only, and a container, a volume and a network are refused here by name\n" "${PROG}" "${reference}" >&2
      ;;
    volume)
      printf "%s: '%s' is a VOLUME, not an image — this door acts on IMAGES only, and a container, a volume and a network are refused here by name\n" "${PROG}" "${reference}" >&2
      ;;
    network)
      printf "%s: '%s' is a NETWORK, not an image — this door acts on IMAGES only, and a container, a volume and a network are refused here by name\n" "${PROG}" "${reference}" >&2
      ;;
    *)
      printf "%s: '%s' is not an image — no image, container, volume or network carries that name here, and this door acts on IMAGES only\n" "${PROG}" "${reference}" >&2
      ;;
  esac
  exit 2
}

require_image() {
  local reference="$1" kind
  kind="$(kind_of "${reference}")" || die_failed "the kind of '${reference}' could not be asked"
  [ "${kind}" = "image" ] || refuse_not_an_image "${reference}" "${kind}"
}

subcommand="${1:-}"
if [ "$#" -gt 0 ]; then shift; fi

case "${subcommand}" in
  list)
    [ "$#" -gt 0 ] || die_usage "list needs at least one repository — this door never enumerates a host's images; the three subcommands are: ${THREE}"
    lines=()
    for repository in "$@"; do
      # `reference=<repository>:*` asks for the tags of THIS repository only, and the equality test
      # below is what makes that literal: a tag is appended to a repository name and never merged
      # into a neighbour's (`testenv/llmwiki` must not answer for `testenv/llmwiki-migrations`).
      while IFS= read -r reference; do
        [ -n "${reference}" ] || continue
        case "${reference}" in *"<none>"*) continue ;; esac
        [ "${reference%:*}" = "${repository}" ] || continue
        inspected="$(docker image inspect --format '{{.Id}} {{json .Config.Labels}}' "${reference}" 2>/dev/null)" || continue
        # The id carries no space and the labels are compact JSON, so the FIRST space is the boundary
        # between them and a label VALUE may still contain spaces safely.
        lines+=("${reference}"$'\t'"${inspected%% *}"$'\t'"${inspected#* }")
      done < <(docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=${repository}:*")
    done
    [ "${#lines[@]}" -gt 0 ] || exit 0
    printf '%s\n' "${lines[@]}" | sort
    ;;

  id)
    [ "$#" -eq 1 ] || die_usage "id takes exactly ONE image (got $# argument(s)); the three subcommands are: ${THREE}"
    require_image "$1"
    id="$(docker image inspect --format '{{.Id}}' "$1" 2>/dev/null)" || die_failed "the id of '$1' could not be read"
    [ -n "${id}" ] || die_failed "the id of '$1' came back empty"
    printf '%s\n' "${id}"
    ;;

  remove)
    [ "$#" -eq 1 ] || die_usage "remove takes exactly ONE image (got $# argument(s)); the three subcommands are: ${THREE}"
    require_image "$1"
    # Docker's own report (Untagged/Deleted) goes to stderr: stdout is this door's machine interface
    # and a caller parses it. The line a human reads about a removal is printed by the caller that
    # decided to remove, with the tag and the id.
    docker image rm "$1" >&2 || die_failed "Docker refused to remove the image '$1'"
    ;;

  "")
    die_usage "no subcommand — this door acts on IMAGES only; the three subcommands are: ${THREE}"
    ;;

  *)
    die_usage "'${subcommand}' is not a subcommand — this door acts on IMAGES only; the three subcommands are: ${THREE}"
    ;;
esac
