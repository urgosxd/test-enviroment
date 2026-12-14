# scenarios/ — a case is a real test file

A **case** is a `node:test` file in this directory, run by node's own runner against the lane that is
UP. There is no scenario format and no second runner. `scenarios/lib/lane.mjs` is the only thing that
knows how to talk to a lane.

There is **ONE** case: `frontend-ingest-agrees-with-backend.test.mjs`. Its header states, in one
line, what it proves and what it does not.

```
./bin/testenv scenario                                       # every case, through node --test
./bin/testenv scenario --scenario frontend-ingest-agrees-with-backend
```

## Writing a case

```js
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { expectToolError, mcp, uniqueStack } from "./lib/lane.mjs";

test("an unknown stackId is REJECTED, and the rejection creates nothing", async () => {
  const unknown = `no-such-stack-${randomUUID()}`;
  expectToolError(await mcp("list_pages", { stackId: unknown }), /stack/i, "list_pages");
});
```

What the library offers — and it is the whole of its surface: `mcp(tool, args)` (a real JSON-RPC
`initialize` + `tools/call`, whose answer exposes the success result AND the tool error with its
text), `http(role, method, route, body, { session })`, `signIn(role, { route, body, cookie })`,
`sql(role, query)` (ONE read-only statement), `waitJob(jobId, { until, path | probe })` (bounded
polling), `uniqueStack(label)` (a Stack no other case shares), `corpusDirectory()`,
`artifactDirectory()`, and the two assertion helpers `expectToolError` / `expectToolOk`.

`signIn` exists because a protected route is unreachable without the credential its deployment asks
for: three facts are the PAIR's (the route, the credential body, and the NAME of the cookie the
answer sets), the library keeps the cookie's VALUE, and `http()`'s `session` option is the only way
it reaches a request. A session this library did not mint is REFUSED rather than sent, so there is no
header bag and no cookie getter — a case cannot forge an identity and call it a transport problem.

## The rules a case must obey

1. **Assert every observable effect, through the public interface.** A case asserts what a CONSUMER
   can see: the tool's answer, its error state and message, the state the data was left in. Never
   internal storage, never a product import, never a database connection of its own.
2. **A negative case asserts the error AND the state invariant.** "It was rejected" is half a case:
   the other half is that the rejected call wrote NOTHING (a `sql()` count) and that nothing else
   moved. A fresh Stack per case (`uniqueStack`) is what keeps those counts readable.
3. **No sleeps.** Readiness is a poll on a condition with a deadline — `waitJob` — and a wait that
   never settles THROWS with the last state it observed, the poll count and the deadline.
4. **Helpers live only in `scenarios/lib/`.** A helper in a case file that reaches product code, a
   product database, or internal storage is a defect and not a convenience.
5. **Roles, not product names.** The library resolves `backend` and `frontend` through the pair's
   `repositories/manifest.yaml` and derives every port, database name and URL from
   `scripts/run-profile.mjs`. Tool names, routes, table names and the corpus mount target ARE this
   pair's facts, so they belong in a case — and a shape nobody measured carries an
   `# UNVERIFIED against a live lane` comment instead of a claim.

## Where the evidence lands

`./bin/testenv scenario` writes the RUNNER'S OWN report — `artifacts/<run>/scenario-<name>-junit.xml`
— for a GREEN run and for a RED one, because a red run's report is the only evidence of what it
actually saw. On a Node without the reporter flags the runner still runs and the launcher says the
report is not written, rather than failing on a flag that is not there.

## What a case assumes about the lane

The stack is UP (`./bin/testenv up`), the run identity is the one you want (`RUN_ID`, the default
lane when unset), and the corpus directory is this run's own (`workdir/sources`, or
`workdir/<project>/sources` for an isolated run). A case that ingests a document writes it there:
that is INPUT, and what the case asserts is what the product compiled from it.
