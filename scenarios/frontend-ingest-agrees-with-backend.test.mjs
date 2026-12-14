/**
 * @file scenarios/frontend-ingest-agrees-with-backend.test.mjs
 * @description THE ONE SCENARIO. In one line: it proves that the SAME document crosses the
 * frontend's ingest hop, the backend's MCP surface and the backend's own wiki as one fact — same
 * job, same source, same slug — and it does NOT prove that the frontend uses the backend's MCP
 * TOOLS, which no route on this lane does.
 *
 * It drives ONE hop: `POST /api/ingest/jobs` (`src/api/ingest-routes.ts:252`) forwards
 * `{source, compile}` to the backend's `/api/ingest` with `async` FORCED, answers the backend's `202`,
 * and re-publishes every job snapshot at `GET /api/ingest/jobs/:id`. The facts a case must name —
 * the sign-in route and its cookie, the credentials, the mount target, the table — are this pair's,
 * and are written HERE rather than in the library.
 *
 * MEASURED on the live default lane: `POST /api/login` with the account below answers 200 and sets
 * `sid=…`; the start answers `202 {jobId: "ing_…", status: "queued", ingest: {...}, compile: {...}}`;
 * the snapshot settles at `ingest.status` and `compile.status` both `"succeeded"` in about a second;
 * and the compiled page lands BESIDE its source in the run's corpus directory as
 * `<stem>-<8 hex>.md` while its `slug` is the source's stem.
 *
 *   ./bin/testenv scenario --scenario frontend-ingest-agrees-with-backend
 *
 * ## What this file does NOT prove — and it is the point of its name
 *
 * It does NOT prove that the frontend uses the MCP TOOLS, because on this lane it cannot. The four
 * measured blockers are:
 *   1. the ONLY frontend surface that reaches the backend's MCP tools is an agent TURN
 *      (`server/src/api/routes.ts:462` → `server/src/api/turn-service.ts:69` →
 *      `server/src/pi/tenant-runtime.ts:631`), and it needs a model; no frontend route calls an MCP
 *      tool on its own;
 *   2. the live frontend runs with `MCP_SERVER_URL` EMPTY, so `tenant_mcp` answers 0 rows and the
 *      tenant is built with ZERO MCP servers — no account holds a single tool grant;
 *   3. the one turn driven against this lane died as `run_failed "Stream ended without
 *      finish_reason"` because the provider stub answers non-streaming JSON, so no tool call was
 *      ever emitted;
 *   4. a protected frontend route needs a session cookie that a bare `http()` cannot present — which
 *      is why `signIn` exists in `scenarios/lib/lane.mjs`.
 * If that changes, the MCP half is a DIFFERENT case; this one keeps its own claim exactly as wide as
 * what it measures.
 *
 * ## The flow it does drive, and where its facts come from
 *
 * `POST /api/ingest/jobs` is the frontend's own server-side hop (`src/api/ingest-routes.ts:252`): it
 * forwards `{source, compile}` to the backend's `/api/ingest` with `async` FORCED, answers the
 * backend's `202`, and re-publishes every job snapshot at `GET /api/ingest/jobs/:id`. The facts a
 * case must name — the sign-in route and its cookie, the credentials, the mount target, the table —
 * are this pair's, and are written HERE rather than in the library.
 *
 * MEASURED on the live default lane: `POST /api/login` with the account below answers 200 and sets
 * `sid=…`; the start answers `202 {jobId: "ing_…", status: "queued", ingest: {...}, compile: {...}}`;
 * the snapshot settles at `ingest.status` and `compile.status` both `"succeeded"` in about a second;
 * and the compiled page lands BESIDE its source in the run's corpus directory as
 * `<stem>-<8 hex>.md` while its `slug` is the source's stem.
 *
 *   ./bin/testenv scenario run frontend-ingest-agrees-with-backend
 */

import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";

import {
  corpusDirectory,
  expectToolOk,
  http,
  mcp,
  signIn,
  sql,
  uniqueStack,
  waitJob,
} from "./lib/lane.mjs";

/**
 * The lane's deterministic account, DECLARED by the environment and obviously fake: this is the
 * `DEFAULT_USERS` value the frontend container runs with (`compose/frontend.include.yml`, sourced from
 * `.env.test.frontend`). A deployment that changes it makes `signIn` throw with the route and the
 * `401` it got, which is a red that names where to look instead of an assertion nobody can read.
 */
const ACCOUNT = { route: "/api/login", body: { user: "alice", password: "testenv-fake-password" }, cookie: "sid" };

/** The mount target this run's corpus appears at inside the backend container. */
const MOUNT = "/work/sources";

/** The corpus files this case caused — its INPUT and the page the product compiled beside it. */
const written = [];

after(() => {
  // MEASURED: the compiled page is `<source stem>-<8 hex>.md`. Removing by that prefix is what makes
  // a re-run start from the same place; the stem carries a UUID, so no other case's file matches.
  for (const file of written) {
    const stem = path.basename(file).replace(/\.md$/, "");
    for (const name of readdirSync(corpusDirectory())) {
      if (name === path.basename(file) || name.startsWith(`${stem}-`)) rmSync(path.join(corpusDirectory(), name), { force: true });
    }
  }
});

/** One corpus document, with the path the BACKEND sees and the stem the compiled page is slugged by. */
function corpusDocument(label) {
  const stem = `${label}-${randomUUID()}`;
  const host = path.join(corpusDirectory(), `${stem}.md`);
  writeFileSync(host, `# ${label}\n\nA fixed document the frontend ingest hop is asked to compile: ${label}.\n`);
  written.push(host);
  return { label, stem, host, source: `${MOUNT}/${stem}.md` };
}

/**
 * The words a job's two dimensions end on.
 *
 * MEASURED: a successful hop reaches `succeeded` on BOTH. `failed` is UNVERIFIED against a live lane
 * (the term expected for an unsuccessful compile); it is here so that answer stops the wait and is
 * asserted, rather than becoming a timeout that hides which dimension failed.
 */
const TERMINAL = new Set(["succeeded", "failed"]);

/** Sign in as the lane's own account — the credential the frontend's protected routes require. */
function signInAsLaneAccount() {
  return signIn("frontend", ACCOUNT);
}

/** The backend's own count of the pages THIS case's Stack holds for THIS slug. */
function pageCount(stackId, stem) {
  return sql("backend", `select count(*) from wiki.pages where stack_id = '${stackId}' and slug = '${stem}'`);
}

// ---------------------------------------------------------------------------------------
// 1. the hop carries THIS document, and the backend's own surface proves it arrived
// ---------------------------------------------------------------------------------------

test("the frontend's ingest hop compiles THIS document, and the backend's own tools read it back", async () => {
  const session = await signInAsLaneAccount();
  const stackId = await uniqueStack("frontend-ingest-agrees-with-backend/hop");
  const document = corpusDocument("frontend-ingest-hop");

  // THE FRONTEND'S OWN ANSWER: 202 with the backend's accepted job, because the hop forces `async`.
  const started = await http("frontend", "POST", "/api/ingest/jobs", { source: document.source, compile: true, stackId }, { session });
  assert.equal(started.status, 202, `the frontend did not accept the ingest: HTTP ${started.status} ${String(started.text).slice(0, 300)}`);
  const jobId = started.json?.jobId;
  assert.equal(typeof jobId, "string", `the frontend answered no jobId to poll: ${String(JSON.stringify(started.json)).slice(0, 400)}`);
  assert.notEqual(String(jobId).trim(), "", "the frontend answered an EMPTY jobId");

  // ONE bounded poll, through the FRONTEND, because the job is the frontend's own read surface. No
  // sleeps: `waitJob` asks again while the deadline holds, and a job that never settles THROWS with
  // the last state it saw instead of hanging.
  //
  // BOTH dimensions must be terminal before the wait stops, and that is a MEASURED correction rather
  // than caution: a snapshot was observed carrying a terminal `compile` while `ingest` was still
  // `running` ("journaling", attempt 1 ended), so a wait keyed on one dimension alone returns into a
  // state the assertions below would then read as a product defect.
  const settled = await waitJob(jobId, {
    until: ["settled"],
    intervalMs: 500,
    timeoutMs: 180_000,
    probe: async () => {
      const answer = await http("frontend", "GET", `/api/ingest/jobs/${jobId}?stackId=${stackId}`, undefined, { session });
      if (answer.status !== 200) {
        throw new Error(`the frontend answered HTTP ${answer.status} for job ${jobId}: ${String(answer.text).slice(0, 300)}`);
      }
      const ingest = answer.json?.ingest?.status;
      const compile = answer.json?.compile?.status;
      return { status: TERMINAL.has(ingest) && TERMINAL.has(compile) ? "settled" : "working", snapshot: answer.json };
    },
  });
  const snapshot = settled.json?.snapshot;

  // AGREEMENT #1 — the same JOB: the id the frontend answered is the id the backend reports back.
  assert.equal(snapshot?.id, jobId, `the snapshot names a different job than the start answered: ${String(JSON.stringify(snapshot?.id))} vs ${String(jobId)}`);
  // AGREEMENT #2 — the same SOURCE: the backend was handed THIS case's document, verbatim. The
  // frontend is the only caller in this case, and this path carries a fresh UUID.
  assert.equal(snapshot?.source, document.source, `the backend worked on a different source than this case wrote: ${String(snapshot?.source)}`);
  // Both dimensions the backend reports, because "compiled" is two facts and the page below depends
  // on the second one.
  assert.equal(snapshot?.ingest?.status, "succeeded", `the backend did not ingest this document: ${String(JSON.stringify(snapshot?.ingest)).slice(0, 400)}`);
  assert.equal(snapshot?.compile?.status, "succeeded", `the backend did not compile this document: ${String(JSON.stringify(snapshot?.compile)).slice(0, 400)}`);

  // AGREEMENT #3 — the BACKEND's state, through the backend's OWN MCP surface. This Stack was minted
  // by this case and the frontend's hop is the only thing that ever handed it a document, so a page
  // slugged with this stem cannot exist unless the hop carried THIS source across the two products.
  const listed = expectToolOk(await mcp("list_pages", { stackId, limit: 200 }), "list_pages after the frontend's ingest hop");
  const slugs = (Array.isArray(listed?.pages) ? listed.pages : []).map((page) => page?.slug);
  assert.ok(
    slugs.includes(document.stem),
    `the backend lists no page for the document the frontend forwarded (${document.stem}): the hop and the wiki disagree — ${String(JSON.stringify(slugs)).slice(0, 400)}`,
  );
  const page = expectToolOk(await mcp("read_page", { stackId, slug: document.stem }), "read_page of the page the hop compiled");
  assert.match(
    String(page?.body ?? ""),
    new RegExp(document.label),
    `the page the hop compiled does not carry this case's document: ${String(page?.body ?? "").slice(0, 400)}`,
  );

  // The job the FRONTEND started, as the backend's job-listing TOOL reports it: one job, that id.
  const jobs = expectToolOk(await mcp("ingest_jobs_list", { stackId }), "ingest_jobs_list after the hop");
  assert.equal(jobs?.count, 1, `the backend's job listing does not hold the one job the frontend started: ${String(JSON.stringify(jobs)).slice(0, 400)}`);
  assert.deepEqual((Array.isArray(jobs?.jobs) ? jobs.jobs : []).map((job) => job?.id), [jobId], "the listed job is not the id the frontend answered");

  // And the same page through ONE read-only query, keyed by identifiers this case created — never a
  // global count, because another unit writes to this lane while a case runs.
  assert.equal(pageCount(stackId, document.stem), "1", `the backend's own table disagrees with the two tools above: ${pageCount(stackId, document.stem)} row(s) for this Stack and slug`);
});

// ---------------------------------------------------------------------------------------
// 2. with NO session the same write is REFUSED, and nothing is compiled
// ---------------------------------------------------------------------------------------

test("the same write with NO session is REFUSED, and the corpus document is left uncompiled", async () => {
  const session = await signInAsLaneAccount();
  const stackId = await uniqueStack("frontend-ingest-agrees-with-backend/no-session");
  const document = corpusDocument("frontend-ingest-no-session");

  // NO session: the same route, the same body, the credential absent. MEASURED: 401 unauthorized.
  const refused = await http("frontend", "POST", "/api/ingest/jobs", { source: document.source, compile: true, stackId });
  assert.equal(refused.status, 401, `an unauthenticated write was not refused: HTTP ${refused.status} ${String(refused.text).slice(0, 300)}`);
  assert.equal(refused.json?.error, "unauthorized", `the refusal does not say what it refused: ${String(refused.text).slice(0, 300)}`);

  // THE INVARIANT, through a door that answers: no job exists for this case's Stack...
  const jobs = expectToolOk(await mcp("ingest_jobs_list", { stackId }), "ingest_jobs_list of the refused Stack");
  assert.equal(jobs?.count, 0, `the refused write still started a job: ${String(JSON.stringify(jobs)).slice(0, 400)}`);
  // ...and the document was never compiled.
  assert.equal(pageCount(stackId, document.stem), "0", "the refused write still produced a page in the backend");

  // And the same door WITH the session still answers, so "nothing moved" is not "the route is dead".
  const alive = await http("frontend", "GET", `/api/ingest/jobs?stackId=${stackId}`, undefined, { session });
  assert.equal(alive.status, 200, `the authenticated read of the same route failed too: HTTP ${alive.status} ${String(alive.text).slice(0, 300)}`);
});

// ---------------------------------------------------------------------------------------
// 3. an unknown Stack is REFUSED by the frontend, and nothing reaches the wiki
// ---------------------------------------------------------------------------------------

test("an unknown Stack is REFUSED by the frontend, and nothing is compiled for the document", async () => {
  const session = await signInAsLaneAccount();
  const stackId = await uniqueStack("frontend-ingest-agrees-with-backend/unknown-stack");
  const document = corpusDocument("frontend-ingest-unknown-stack");

  // The frontend validates the Stack against the backend's own listing BEFORE creating a job
  // (`src/api/ingest-routes.ts:257`), because the backend accepts a well-formed unknown id with a 202
  // and then writes no row — a job id nobody could ever read back.
  const unknown = randomUUID();
  const refused = await http("frontend", "POST", "/api/ingest/jobs", { source: document.source, compile: true, stackId: unknown }, { session });
  assert.equal(refused.status, 400, `an unknown Stack was not refused: HTTP ${refused.status} ${String(refused.text).slice(0, 300)}`);
  assert.equal(refused.json?.error, "unknown_stack", `the refusal does not name its reason: ${String(refused.text).slice(0, 300)}`);
  assert.match(String(refused.json?.message), new RegExp(unknown), `the refusal does not name the id it refused: ${String(refused.text).slice(0, 300)}`);

  // THE INVARIANT: the document was not compiled anywhere — its slug is a fresh UUID, so a row would
  // be this case's doing and nothing else's — and this case's own Stack saw no job.
  const orphan = sql("backend", `select count(*) from wiki.pages where slug = '${document.stem}'`);
  assert.equal(orphan, "0", `a refused job still compiled the document: ${orphan} page(s) carry this case's slug`);
  const jobs = expectToolOk(await mcp("ingest_jobs_list", { stackId }), "ingest_jobs_list after a refused Stack");
  assert.equal(jobs?.count, 0, `a refused Stack still started a job on this case's Stack: ${String(JSON.stringify(jobs)).slice(0, 400)}`);
});
