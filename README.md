# testenv — one multi-repository scenario, nothing else

This repository is a **system-test environment**: it brings a two-repository stack up, runs **ONE**
scenario that proves the two products agree, and takes the stack down. That is the whole surface.

```bash
./bin/testenv up          # bring the stack up, wait on Docker's health, seed its Stack
./bin/testenv scenario    # run the ONE multi-repository case against it
./bin/testenv down        # remove the containers and the network; the volumes are KEPT
```

`./bin/testenv` is the only entry point. `./bin/testenv help` is the index and
`./bin/testenv help <command>` is one command's page.

## What it deliberately is NOT

There is **no certificate ladder, no gate and no feature validation** here. The previous history of
this repository carried a `certify` verb, a suite of gates over the environment's own rules, a
census, an evidence register and the records that justified them; all of it was deleted, and the
copy that still has it is the archive at `/home/urgosxd/Desktop/ofk/_archive-pre-reset/core`.
A verb that is not `up`, `scenario` or `down` is refused rather than unimplemented.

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
for the compose file it must render and for the Stack API document `up` seeds through. This
repository owns the derivation, the compose door, the launcher and the lane library; it tracks no
byte of the pair.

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
   `llmwiki`, then the frontend's `postgres-agentdoc`, `server`, `web` — with `--build`, so the
   process that runs is the code in the checkout, and waits on **Docker's own health status** for
   each one, never on a sleep;
4. provisions the Stack row and writes its id to `artifacts/<run>/stack-id.txt`.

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

## Journal

The previous history of this repository — the certificate ladder, the gates and their ODD records —
is preserved at `/home/urgosxd/Desktop/ofk/_archive-pre-reset/core` (with its full `.git`), and the
pair's at `/home/urgosxd/Desktop/ofk/_archive-pre-reset/pair`.
