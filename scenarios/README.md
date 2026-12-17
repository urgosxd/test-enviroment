# scenarios/ — the lane library, and where the cases actually live

**The cases do NOT live here any more.** This repository is frozen for authoring: a case is a file of
the PAIR, under `<pair>/scenarios/<contrato>.test.mjs`, and the rules for writing one are the pair's
`AGENTS.md` (`/home/urgosxd/Desktop/ofk/pairs/llmwiki-agentdoc/AGENTS.md`). Read it before writing a
case; nothing in the core teaches that any more.

## What stays here

`scenarios/lib/lane.mjs` — the machinery: the only thing that knows how to talk to a running lane.
`./bin/testenv scenario` resolves the PAIR's `scenarios/` directory through the pair selector, runs the
case files there with node's own runner, and exports this file's absolute path to the child as
`TESTENV_LANE`, because `./lib/lane.mjs` cannot resolve across two repositories.

```bash
./bin/testenv scenario --scenario frontend-ingest-agrees-with-backend
```

A pair whose `scenarios/` does not exist, exists and holds no case file, or cannot be read is
**REFUSED with exit 2** and a sentence per state, naming the resolved absolute directory: no child ran,
so nothing was measured. An empty directory is not a green lane.

## The rules a case must obey

They are stated, with this pair's own facts, in the pair's `AGENTS.md` — the document that replaced the
five rules this file used to carry. In one line each, because the map should not point at nothing: assert
what a consumer sees (never internal storage); a negative case asserts the error AND that nothing was
written; no sleeps, bounded polls that expire naming the last state they saw; own your state with a
opaque per-case token (`uniqueCaseToken`); roles in the machinery, product names in the case.

## Where the evidence lands

`./bin/testenv scenario` writes the RUNNER'S OWN report —
`artifacts/<run>/<UTC stamp>/scenario-<label>-junit.xml`, where `<label>` is `all` for every case and the
case's name for one, and `<run>` is the DERIVED project name (`--run-id freeze` derives
`testenv-freeze-48`), not the id as typed — for a GREEN run and for a RED one, because a red run's
report is the only evidence of what it actually saw. The output is gitignored. On a Node without the
reporter flags the runner still runs and the launcher says the report is not written, rather than
failing on a flag that is not there.
