# testenv — one multi-repository scenario, nothing else

This repository is a **system-test environment**: it answers whether the pair is apt to be run, brings
a two-repository stack up, runs **ONE** scenario that proves the two products agree, writes down what
those two proved together, decides whether that record may still be cited, and takes the stack down —
`doctor`, `up`, `scenario`, `certify`, `citation`, `down`. That is the whole surface.

```bash
./bin/testenv doctor      # is this pair apt to be run — read-only, before anything starts
./bin/testenv up          # bring the stack up and run the pair's one-shots, wait on Docker's health
./bin/testenv scenario    # run the ONE multi-repository case against it
./bin/testenv certify     # write down what those two proved together, and what they did not
./bin/testenv citation    # decide whether that record may be cited today, and why not if it may not
./bin/testenv down        # remove the containers and the network; the volumes are KEPT
```

`./bin/testenv` is the only entry point. `./bin/testenv help` is the index and
`./bin/testenv help <command>` is one command's page.

## What it deliberately is NOT

There is **no ladder and no feature validation** here. What exists is ONE record per feature,
binding two component tree identities to one bring-up and one scenario, and a check that decides
whether that record may still be cited. The previous history of this repository carried the ladder
itself — a suite of gates over the environment's own rules, a census, an evidence register and the
records that justified them — and all of that was deleted; the copy that still has it is the archive
at `/home/urgosxd/Desktop/ofk/_archive-pre-reset/core`. A verb that is not one of the six above is
refused rather than unimplemented.

## The topology

Two repositories, and this is the one without any product code:

```
ofk/
├── test-wiki-agent/                 THIS repository — the machinery, FROZEN for authoring
├── pairs/llmwiki-agentdoc/          the PAIR — its own git repository: the cases in `scenarios/`,
│                                    the compose entry and includes, the env files, the repository
│                                    manifest and the provider stub
├── llm-wiki-compiler/               product, read-only input (the backend)
└── AgentDocumentor/                 product, read-only input (the frontend)
```

The pair decides **what the stack is made of**: `scripts/compose.sh` asks the pair's own `pack.yaml`
for the compose file it must render. The pair also seeds itself through the one-shots its manifest
declares; the core runs them and never interprets their result. This repository owns the derivation,
the compose door, the launcher and the lane library; it tracks no byte of the pair.

**The CASES live in the pair**, in its own `scenarios/`: `./bin/testenv scenario` resolves that
directory through the pair selector, and the lane's absolute path reaches the child as
`TESTENV_LANE`. This repository is frozen for authoring — the rules for writing a case are in the
pair's `AGENTS.md`.

The products' paths, refs and vocabulary are declared once, in the pair's
`repositories/manifest.yaml`, and every build context and bind mount interpolates from it. The
compose model refuses to render without the derived values, so a `docker compose` invocation that
bypasses `scripts/compose.sh` fails loudly instead of starting a half-configured stack.

## RUN_ID

`RUN_ID` is the only input. Unset (or `default`) is the documented single lane; any other id derives
its own project, network, subnet, backend address, published ports, database names, volumes, corpus
directory and artifact directory:

```bash
RUN_ID=r1 ./bin/testenv up          # a second, isolated run beside the first
RUN_ID=r1 ./bin/testenv down
```

`--run-id <id>` is the same decision as a validated flag.

## What `up` does

1. derives the run's identity and the repositories it builds (`scripts/run-profile.mjs`,
   `scripts/repositories.mjs`);
2. writes the provider stub's mode file (`workdir/<run>/provider-mode`, mode `stub`);
3. starts the boot lane in dependency order — `db-llmwiki`, `provider-stub`, `migrate-llmwiki`,
   `llmwiki`, then the frontend's `postgres-agentdoc`, `server`, `web` — with `--build`, and then, for
   the `llmwiki` service and the frontend's `server` and `web`, recreates every container whose running
   image id is not the id the rendered compose model resolves (`scripts/recreate-stale.mjs`, before
   readiness is waited on): a rebuilt image does not by itself replace a running container, so that
   recreation is what makes the process that runs the code in the checkout, and a container that still
   answers an old image id after it is a failure naming both ids, never a green. It waits on
   **Docker's own health status** for each one, never on a sleep;
4. runs the pair's one-shots to completion — the agnostic way a pair seeds itself — and fails `up`
   with a one-shot's own exit code when it exits non-zero; the core seeds nothing, writes no
   identity file and never interprets a one-shot's result.

The provider stub's container is recreated on every `up`: its mode lives in a mounted file that the
process reads once at startup, so a previous run's mode must not survive.

## The one scenario

`pairs/llmwiki-agentdoc/scenarios/frontend-ingest-agrees-with-backend.test.mjs` — a file of the PAIR,
run from this checkout — the frontend starts an ingest, the backend does the work, and the same
document is read back through the backend's own MCP surface and one read-only query: same job, same
source, same slug. Its header states what it proves and what it does not. `scenarios/lib/lane.mjs`
stays here, because it is the only thing that knows how to talk to a running lane, and its report
lands in `artifacts/<run>/scenario-*.xml` — red runs included. A pair whose `scenarios/` holds no
case file is REFUSED (exit 2), never reported as an empty green.

## The record

`certify` writes ONE record per feature into the PAIR, at `evidence/<feature>/certificate.json` (the
machine) and `certificate.txt` (the human), because the pair owns its records: it names both
components' tree identities — uncommitted bytes included, marked `LOCAL-ONLY` — this core's own
commit, the scenario's artifact and sha256, the verdict, and what it does not cover.

`citation` decides whether that record may be cited TODAY, and refuses naming the reason when the
verdict is not `CERTIFIED`, when `--sha256` is not the file's hash, when the machinery moved, or when
a `LOCAL-ONLY` record's bytes are no longer the bytes it describes — a `LOCAL-ONLY` record being
citable only when a human passes `--local-only` in the same act.

## Journal

The previous history of this repository — the certificate ladder, the gates and their ODD records —
is preserved at `/home/urgosxd/Desktop/ofk/_archive-pre-reset/core` (with its full `.git`), and the
pair's at `/home/urgosxd/Desktop/ofk/_archive-pre-reset/pair`.
