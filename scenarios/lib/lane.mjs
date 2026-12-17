#!/usr/bin/env node
/**
 * @file scenarios/lib/lane.mjs
 * @description THE LANE CLIENT: the only place that knows how to talk to a running lane.
 *
 * ## What this file is, and what it deliberately is NOT
 *
 * The cases are REAL `node:test` files, and they live in the PAIR — in the `scenarios/` directory
 * inside the pair directory the selector chose — never in this tree: this repository is FROZEN for
 * authoring, and its `AGENTS.md` names the pair's `AGENTS.md` as the document to read before writing
 * a case. What stays here is the MACHINERY: this file, and the lane it speaks to. There is no
 * scenario DSL and no second runner: a case is a test file, `test()` is a case, and `node --test`
 * decides.
 *
 * What a test file needs and should not re-derive is the LANE: which URL the backend answers on,
 * which Host its origin policy accepts, how a JSON-RPC `tools/call` is framed, how to poll a job
 * without sleeping, how a protected route's sign-in is PRESENTED, and how to read one number out of
 * the run's own database. That is this file, and it is the library the cases `import`. Its subject is
 * the transport, not the products.
 *
 * ## The session is MINTED here, never assembled by a case
 *
 * A deployment whose routes need a credential (a sign-in route that answers a session cookie) is
 * reachable from a case through {@link signIn} and nothing else: the case names the pair's three
 * facts — the route, the credential body and the cookie the answer sets — and this library keeps the
 * resulting cookie in a map no caller can read. There is deliberately no header bag on `http()` and
 * no cookie getter on the session, because a case that could build its own `Cookie:` header would be
 * a case reaching past the public interface to forge an identity, which is the one thing this seam
 * exists to prevent.
 *
 * THE BOUNDARY, stated because it is what keeps a case honest: this library exposes the lane's
 * PUBLIC interface — an MCP tool call, an HTTP route, one read-only query, a bounded poll. It offers
 * nothing that reaches internal storage, opens a database connection of its own, or imports product
 * code. A helper that did would be a defect and not a convenience: a case that asserts through
 * internals stops asserting what a consumer sees. `scenarios/README.md` states the same rule and
 * points at the pair's `AGENTS.md`, which is where a case's authoring contract now lives.
 *
 * ## Every endpoint is DERIVED, and an underivable one REFUSES
 *
 * `scripts/run-profile.mjs` is the one derivation: `RUN_ID` in, project, subnet, published ports and
 * per-run database names out. `scripts/pair.mjs` resolves the ROLES (`backend`, `frontend`) to the
 * components `repositories/manifest.yaml` declares, which is where the service keys come from. No
 * port, no database name and no product identifier is written in this file.
 *
 * A value that cannot be derived is a REFUSAL, not a default: `LaneRefusal`, message naming exactly
 * what is missing, and the CLI exits 2 — misuse, NOTHING started, which is the same contract every
 * other script in this repository keeps (`scripts/run-profile.mjs`, `scripts/repositories.mjs`).
 *
 * THE ONE SHARP EDGE, and it is measured rather than guessed: the backend validates the incoming
 * `Host` against the address it BOUND, so a request that arrives on the
 * published loopback port carrying `Host: 127.0.0.1:<port>` is answered 403. The MCP route is reached
 * on the loopback port exactly as the MCP route reaches it (the invocation this repository
 * already runs against a live backend); every other backend HTTP call presents the Host the origin
 * policy accepts — the run's static address and the container port — while still connecting to the
 * published loopback port.
 *
 * ## WHERE A CASE IS FOUND, and the three states a directory has
 *
 * The case directory is the PAIR's, and it is DERIVED through the joined door: `resolvePairRoot()`
 * answers the directory the pair selector chose, and {@link caseDirectory} joins it onto this
 * checkout's root and onto {@link PAIR_SCENARIOS_DIRECTORY}. Nothing here spells a path.
 *
 * And a directory that holds no case is answered as THREE states, never one — the same rule
 * `scripts/pack.mjs` keeps about a `pairs/` location: ABSENT (there is no such directory), EMPTY (it
 * exists and holds no `*`.test.mjs` file) and UNREADABLE (it exists and cannot be listed). Collapsing
 * them into "no names" is how a launcher reports an EMPTY GREEN about zero cases, which is the worst
 * sentence a test harness can print: `run` and `list` REFUSE on all three, each with its own
 * sentence naming the resolved absolute directory, and each saying that nothing was measured.
 *
 * ## The lane reaches a PAIR-side case through ONE exported path
 *
 * A case lives in another repository, so `./lib/lane.mjs` does not resolve from it. There is no
 * guessed relative path and no second copy of this library: {@link runnerEnvironment} — the ONE place
 * the child's environment is built — exports `TESTENV_LANE`, this file's absolute path, and the case
 * imports THAT.
 *
 * ## CLI
 *
 *   node scenarios/lib/lane.mjs list                # the case FILES in the PAIR's scenarios/, by name
 *
 * (`signIn` is not a subcommand: it mints a session for a CASE, and a shell invocation has nothing to
 * present it to.)
 *   node scenarios/lib/lane.mjs run [<name>]        # node --test over one case, or every case
 *   node scenarios/lib/lane.mjs check               # derive every endpoint and print them; refuse if one is missing
 *   node scenarios/lib/lane.mjs --artifacts-dir     # create and print this run's artifact directory
 *
 * `run` is a LAUNCHER, not a runner: it validates the population and the invocation, derives the
 * report path, and then `spawn`s node's own `--test` over the PAIR's case files, propagating its exit
 * code. The report is the RUNNER'S OWN (`--test-reporter=junit`, honouring the flags the installed
 * Node supports), and it lands in the run's artifact directory — red runs included, because a red
 * run's report is the only evidence of what it saw.
 *
 * Exit: 0 green (or listed/checked), 1 a case failed or the transport did, 2 misuse — an unknown
 * case, an unknown argument, an endpoint that cannot be derived, or a pair whose case directory
 * holds no case at all. Nothing is measured and nothing is started on 2.
 *
 * ## The run's STATUS RECORD, and why the verdict is written down
 *
 * GNU make reports EVERY failed recipe as exit 2, so a caller that only sees this process's status
 * cannot tell a case that FAILED from an invocation that was wrong — and reading the first as the
 * second tells a developer to fix their typing when the code is what broke. So every outcome that
 * reached the lane writes {@link writeScenarioStatus}'s record into the run's own artifact
 * directory, BESIDE `stack-id.txt` and never inside a per-invocation stamp, and carries the VERDICT
 * (`green` / `red` / `refused`) next to the runner's OWN exit code — a bare number could not keep a
 * refusal at 2 while a RED run becomes 1.
 *
 * Writing it is BEST EFFORT and never fatal: this library's exit code is decided by the run, not by
 * whether a file could be written.
 */

import { spawnSync } from "node:child_process";
import nodeHttp from "node:http";
import { mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// The Stack API's ONE reader, imported from the program that also runs inside the `server` container:
// the route, the body's member names, the id member and the statuses below are READ, never spelled here,
// so a swap edits `contracts/stack-api.json` and neither this CORE library nor that program.
import { loadStackApi } from "../../scripts/seed-stack.mjs";
import { resolvePairPath, resolvePairRoot } from "../../scripts/pack.mjs";
import { pairView } from "../../scripts/pair.mjs";
import { COMPOSE_NOT_MEASURED_PREFIX, deriveContainerPorts, profile, REPO_ROOT } from "../../scripts/run-profile.mjs";

/** The suffix that makes a file under the pair's `scenarios/` a case file rather than a document. */
export const CASE_SUFFIX = ".test.mjs";

/**
 * The PAIR-side subdirectory the cases live in, and WHY it is a constant of THIS repository.
 *
 * It is deliberately not an eighth path role in the pair's `pack.yaml`: the role vocabulary is CLOSED
 * at the seven `scripts/pack.mjs` declares, and a role is a path the PAIR declares and this repository
 * resolves — a case directory is neither. It travels WITH the pair by construction (it is a
 * subdirectory of the selected pair root), so no descriptor has to declare it and no pair has to
 * change to hold cases. The directory is derived, never typed: {@link resolvePairRoot} answers the
 * selected pair root and this name is joined onto it.
 */
export const PAIR_SCENARIOS_DIRECTORY = "scenarios";

/** One request's own ceiling, so a dead endpoint fails instead of holding a case open. */
const REQUEST_TIMEOUT_MS = 60_000;

/** The default bound on `waitJob`, and the default interval between two polls. */
const DEFAULT_JOB_TIMEOUT_MS = 180_000;
const DEFAULT_JOB_INTERVAL_MS = 1_000;

/** The MCP client identity and protocol version: the handshake is the transport's, not a GET. */
const CLIENT_INFO = Object.freeze({ name: "testenv-lane", version: "0.1.0" });
const PROTOCOL_VERSION = "2025-06-18";

/** The suite name the runner's JUnit report carries, so one run's cases are one group. */
const REPORT_SUITE = "scenarios";

/**
 * A REFUSAL: the lane cannot be reached because something the derivation owns is missing. It is
 * MISUSE (exit 2), not a red case — a case cannot be blamed for an endpoint nobody derived.
 */
export class LaneRefusal extends Error {
  constructor(message) {
    super(message);
    this.name = "LaneRefusal";
  }
}

/**
 * THE PAIR's case directory, absolute.
 *
 * Derived through the JOINED door and never spelled: `resolvePairRoot()` answers the directory the
 * pair selector chose (this checkout's own `pairs/<name>/`, the sibling `pairs/<name>/` beside it, or
 * `TESTENV_PACK`), and the answer is relative to THIS repository's root, so it is joined here. The
 * returned path is absolute because that is what a caller can act on and what a refusal must name.
 *
 * A pair the selector cannot answer is a REFUSAL naming the selector's own sentence, never a fallback
 * to this repository's directory: a lane pointed at a pair that is not there measures nothing.
 *
 * @param {{env?: NodeJS.ProcessEnv}} [options]
 * @returns {string} absolute path
 */
export function caseDirectory(options = {}) {
  const env = options.env ?? process.env;
  let pairRoot;
  try {
    pairRoot = resolvePairRoot({ root: REPO_ROOT, env });
  } catch (error) {
    throw new LaneRefusal(
      `the pair selector names no directory, so the case directory cannot be named (${error.message}). Nothing was started`,
    );
  }
  return path.join(REPO_ROOT, pairRoot, PAIR_SCENARIOS_DIRECTORY);
}

/**
 * THE POPULATION of one case directory: what it holds, and — when it holds nothing — WHY.
 *
 * The three non-`ok` kinds are three different facts about a lane, and they are answered apart on
 * purpose: a directory that does not EXIST is a pair that carries no cases, an EMPTY one is a pair
 * that carries the directory and no file, and an UNREADABLE one is a pair nobody could look inside.
 * Reading the third as the second is how a launcher prints an empty green about zero cases.
 *
 * @param {string} [directory] absolute; the pair's case directory when omitted
 * @returns {{directory: string, names: string[], kind: "ok"|"absent"|"empty"|"unreadable", detail: string}}
 */
export function casePopulation(directory = caseDirectory()) {
  let stat;
  try {
    stat = statSync(directory);
  } catch (error) {
    // ENOENT/ENOTDIR is "there is nothing here"; any other failure is "nobody could look", which is a
    // different sentence and must not become the same one.
    const absent = error.code === "ENOENT" || error.code === "ENOTDIR";
    return {
      directory,
      names: [],
      kind: absent ? "absent" : "unreadable",
      detail: absent ? "does not exist" : `cannot be read (${error.message})`,
    };
  }
  if (!stat.isDirectory()) {
    return { directory, names: [], kind: "absent", detail: "is not a directory" };
  }
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    return { directory, names: [], kind: "unreadable", detail: `cannot be listed (${error.message})` };
  }
  const names = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(CASE_SUFFIX))
    .map((entry) => entry.name.slice(0, -CASE_SUFFIX.length))
    .sort();
  if (names.length === 0) {
    return { directory, names, kind: "empty", detail: `exists and holds no \`*${CASE_SUFFIX}\` file` };
  }
  return { directory, names, kind: "ok", detail: `exists and holds ${names.length} case file(s)` };
}

/**
 * The REFUSAL for a case directory that holds no case: one sentence per STATE, each naming the
 * resolved absolute directory and each saying that nothing was measured.
 *
 * It returns the message rather than printing it, because the two commands that refuse here are not
 * the only readers a future one will have, and a sentence built inline is a sentence that drifts.
 *
 * @param {{directory: string, kind: string, detail: string}} population
 * @returns {LaneRefusal}
 */
function populationRefusal(population) {
  const { directory, kind, detail } = population;
  if (kind === "absent") {
    return new LaneRefusal(
      `the pair's case directory ${directory} ${detail}, so there is no case to run: the cases live in the PAIR, and a pair that carries no \`${PAIR_SCENARIOS_DIRECTORY}/\` directory carries none. NOTHING was measured — not one case could be looked for — and nothing was started`,
    );
  }
  if (kind === "empty") {
    return new LaneRefusal(
      `the pair's case directory ${directory} ${detail}, so there is no case to run: the directory is there and the case FILE is not. NOTHING was measured, and a pair with no case is not a green lane — nothing was started`,
    );
  }
  if (kind === "unreadable") {
    return new LaneRefusal(
      `the pair's case directory ${directory} ${detail}, so whether it holds a case is UNKNOWN: a directory nobody could list is not an empty one. NOTHING was measured and nothing was started`,
    );
  }
  throw new Error(`casePopulation answered kind "${kind}", which is not a refusal state`);
}

/** The case files under the pair's case directory, by name. Sorted, so two runs report the same order. */
export function caseNames(directory = caseDirectory()) {
  return casePopulation(directory).names;
}

// ---------------------------------------------------------------------------------------
// The endpoints: one derivation, one refusal
// ---------------------------------------------------------------------------------------

/**
 * The container ports of one run, DERIVED from the pair's rendered model.
 *
 * The lane needs a container port for one thing — the `Host` header the backend's origin policy
 * accepts — and a container port is a fact of the pair's rendered model, never a constant of this
 * core: one pair's frontend listens on 80 and another's on 8080. So the model is rendered through the
 * ONE compose door (`scripts/compose.sh config --format json`, with `TESTENV_COMPOSE_RENDER_ONLY=1` so
 * nothing is written), and the SAME derivation `scripts/run-profile.mjs` exports is applied to it.
 *
 * One render per process per run: the answer is CACHED, because every `http()` call resolves the
 * endpoints and a render per request would be a compose invocation per request.
 *
 * A mapping nobody could derive is a REFUSAL carrying the derivation's own sentence — never a default
 * port — so a lane pointed at an underivable mapping measures nothing instead of presenting a port no
 * pair declared.
 *
 * @param {Record<string, string|number>} values - the run's profile
 * @param {object} pair - the pair's vocabulary
 * @param {NodeJS.ProcessEnv} env
 * @returns {{backendTarget: number, frontendTarget: number}}
 */
const RENDERED_PORTS_BY_RUN = new Map();
function containerPortsOf(values, pair, env) {
  const key = `${values.RUN_ID}\u0000${values.RUN_PROJECT}`;
  const cached = RENDERED_PORTS_BY_RUN.get(key);
  if (cached !== undefined) return cached;
  const door = path.join(REPO_ROOT, "scripts", "compose.sh");
  const rendered = spawnSync(door, ["config", "--format", "json"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: { ...env, TESTENV_COMPOSE_RENDER_ONLY: "1" },
  });
  if (rendered.error !== undefined) {
    throw new LaneRefusal(
      `the container ports could not be derived: ${door} could not be run (${rendered.error.message}). Nothing was started`,
    );
  }
  if ((rendered.status ?? 1) !== 0) {
    const sentence = String(rendered.stderr ?? "")
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.startsWith(COMPOSE_NOT_MEASURED_PREFIX));
    if (sentence !== undefined) {
      throw new LaneRefusal(`${sentence.slice(COMPOSE_NOT_MEASURED_PREFIX.length)}. Nothing was started`);
    }
    const quoted =
      String(rendered.stderr ?? "")
        .trim()
        .split("\n")
        .slice(-3)
        .join(" | ") || "(no stderr)";
    throw new LaneRefusal(
      `the container ports could not be derived: docker compose config --format json exited ${rendered.status} through ${door} with TESTENV_COMPOSE_RENDER_ONLY=1 (${quoted}). Nothing was started`,
    );
  }
  let model;
  try {
    model = JSON.parse(String(rendered.stdout ?? ""));
  } catch (error) {
    throw new LaneRefusal(
      `the container ports could not be derived: the render through ${door} is not parsable JSON (${error.message}). Nothing was started`,
    );
  }
  const ports = deriveContainerPorts(model, values, pair);
  if (ports.notMeasured.length > 0) {
    throw new LaneRefusal(`${ports.notMeasured.join("; ")}. Nothing was started`);
  }
  RENDERED_PORTS_BY_RUN.set(key, ports);
  return ports;
}

/**
 * The endpoint map for one run identity, derived and never typed.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{
 *   backend: {httpUrl: string, mcpUrl: string, host: string|null, service: string, database: string},
 *   frontend: {httpUrl: string, host: string|null, service: string, database: string},
 *   runId: string, artifacts: string,
 * }}
 */
export function endpoints(env = process.env) {
  let pair;
  try {
    pair = pairView();
  } catch (error) {
    throw new LaneRefusal(
      `the pair's declaration cannot be read, so no endpoint can be named (${error.message}). Nothing was started`,
    );
  }

  let values;
  try {
    values = profile(env.RUN_ID, pair, { root: REPO_ROOT });
  } catch (error) {
    throw new LaneRefusal(
      `RUN_ID '${env.RUN_ID ?? ""}' derives nothing usable, so no port, database or artifact directory can be named (${error.message}). Nothing was started`,
    );
  }

  const roles = pair.components.map((component) => component.name);
  const map = {
    runId: values.RUN_ID,
    artifacts: path.join(REPO_ROOT, values.RUN_ARTIFACTS_PATH),
    // The run's corpus on the HOST side. `scripts/compose.sh` creates `<workdir>/sources` and mounts
    // it into the backend, so this is the sanctioned input surface of a case — and the mount TARGET
    // it appears at is the pair's fact, declared by the case that uses it.
    workdir: path.join(REPO_ROOT, values.RUN_WORKDIR),
  };

  if (roles.includes("backend")) {
    const component = pair.byName.backend;
    if (component.service === undefined || component.databaseService === undefined) {
      throw new LaneRefusal(
        `the manifest's backend component declares no service or database_service, so its endpoint cannot be named. Nothing was started`,
      );
    }
    const containerPorts = containerPortsOf(values, pair, env);
    map.backend = {
      // The published loopback ports: they are the run's own (`RUN_BACKEND_PORT`), derived from RUN_ID.
      httpUrl: `http://127.0.0.1:${values.RUN_BACKEND_PORT}`,
      mcpUrl: `http://127.0.0.1:${values.RUN_BACKEND_PORT}/mcp`,
      // MEASURED: a foreign Host is 403, the BOUND address is accepted.
      // The MCP route keeps the natural Host — that is the invocation already run against a live
      // backend — so only the non-MCP surface presents this one, with the container port DERIVED from
      // the pair's rendered port mapping (the same derivation the base URLs come from).
      host: `${values.RUN_BACKEND_ADDRESS}:${containerPorts.backendTarget}`,
      service: component.service,
      database: component.databaseService,
      databaseName: values.RUN_BACKEND_DB,
    };
  }
  if (roles.includes("frontend")) {
    const component = pair.byName.frontend;
    if (component.webService === undefined || component.databaseService === undefined) {
      throw new LaneRefusal(
        `the manifest's frontend component declares no web_service or database_service, so its endpoint cannot be named. Nothing was started`,
      );
    }
    map.frontend = {
      httpUrl: `http://127.0.0.1:${values.RUN_WEB_PORT}`,
      host: null,
      service: component.webService,
      database: component.databaseService,
      databaseName: values.RUN_FRONTEND_DB,
    };
  }

  if (map.backend === undefined && map.frontend === undefined) {
    throw new LaneRefusal(
      `the manifest declares neither a backend nor a frontend component, so no role can be resolved to an endpoint. Nothing was started`,
    );
  }
  return map;
}

/** The role's entry, or a refusal naming the roles this pair actually declares. */
function roleOf(map, role) {
  const entry = map[role];
  if (entry === undefined) {
    throw new LaneRefusal(
      `"${role}" is not a role this pair declares (declared: ${Object.keys(map).filter((key) => map[key]?.httpUrl !== undefined).join(", ")}). Nothing was started`,
    );
  }
  return entry;
}

// ---------------------------------------------------------------------------------------
// Transport: one HTTP request, and the MCP handshake a tools/call needs
// ---------------------------------------------------------------------------------------

/**
 * One HTTP request, with exactly the headers the caller names.
 *
 * `node:http` rather than `fetch`: the `Host`
 * header has to be the value the origin policy accepts, and `fetch` derives (and may refuse to
 * override) it.
 */
function request(url, options = {}) {
  const { method = "GET", body = undefined, host = null, timeoutMs = REQUEST_TIMEOUT_MS, headers = {} } = options;
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const payload = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const outgoing = nodeHttp.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port === "" ? 80 : target.port,
        path: `${target.pathname}${target.search}`,
        method,
        headers: {
          accept: "application/json, text/event-stream",
          ...(host === null ? {} : { host }),
          ...(payload === undefined
            ? {}
            : { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }),
          ...headers,
        },
        timeout: timeoutMs,
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          text += chunk;
        });
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            text,
            contentType: String(response.headers["content-type"] ?? ""),
            session: response.headers["mcp-session-id"],
            // The credential a sign-in answer carries. Kept unparsed here: what NAMES a cookie is the
            // caller's fact, and a parser in the transport would be a second opinion about it.
            setCookie: response.headers["set-cookie"],
          }),
        );
      },
    );
    outgoing.on("timeout", () => outgoing.destroy(new Error(`no answer within ${timeoutMs} ms`)));
    outgoing.on("error", reject);
    if (payload !== undefined) outgoing.write(payload);
    outgoing.end();
  });
}

/** A JSON body, when the answer is one. `undefined` otherwise — never a guess. */
function jsonOf(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

/**
 * Decode a JSON-RPC reply that may be plain JSON or an SSE stream carrying the same message. A
 * streamable-HTTP server may choose either, and a client that understood one would report the other
 * as no answer at all.
 */
function decodeJsonRpc(text, contentType, id) {
  if (text.trim() === "") return undefined;
  if (!contentType.includes("text/event-stream")) return jsonOf(text);
  const frames = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const raw = line.slice("data:".length).trim();
    if (raw === "" || raw === "[DONE]") continue;
    try {
      frames.push(JSON.parse(raw));
    } catch {
      // A frame that is not JSON is not a JSON-RPC reply.
    }
  }
  if (frames.length === 0) return undefined;
  return frames.find((frame) => frame?.id === id) ?? frames[frames.length - 1];
}

/**
 * ONE HTTP call against a role's public surface.
 *
 * @param {"backend"|"frontend"} role
 * @param {"GET"|"POST"|"PUT"|"PATCH"|"DELETE"} method
 * @param {string} route - the path, starting at `/`
 * @param {unknown} [body] - sent as JSON when given
 * @param {{baseUrl?: string, timeoutMs?: number, env?: NodeJS.ProcessEnv, session?: object}} [options]
 *   - `baseUrl` is the ONE seam: a caller may point this client at another base URL (the offline
 *   proof does, at an in-process fake server). It is a PARAMETER and not an environment variable, so
 *   no run of a case can be silently redirected by a stray variable. `session` is the object
 *   {@link signIn} answered: it is the ONLY way a credential reaches a request, and an object this
 *   library did not mint is refused rather than sent.
 * @returns {Promise<{status: number, text: string, json: unknown}>}
 */
export async function http(role, method, route, body = undefined, options = {}) {
  const map = endpoints(options.env ?? process.env);
  const target = roleOf(map, role);
  const base = options.baseUrl ?? target.httpUrl;
  if (base === undefined || base.trim() === "") {
    throw new LaneRefusal(`role "${role}" has no HTTP endpoint in this run's derivation. Nothing was started`);
  }
  const cookie = cookieFor(options.session);
  let answer;
  try {
    answer = await request(`${base.replace(/\/+$/, "")}${route}`, {
      method,
      body,
      // A redirected base URL is NOT this lane: presenting its Host would prove nothing.
      host: options.baseUrl === undefined ? target.host : null,
      timeoutMs: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
      headers: cookie === undefined ? {} : { cookie },
    });
  } catch (error) {
    // NAMED, not raw: a transport failure has to say WHICH endpoint did not answer, or a red case
    // reads like an assertion failure.
    throw new Error(`the HTTP transport to ${base} (${method} ${route}) failed: ${error.message}`);
  }
  return { status: answer.status, text: answer.text, json: jsonOf(answer.text) };
}

/**
 * Invoke ONE MCP tool over a real JSON-RPC 2.0 handshake: `initialize`, `notifications/initialized`,
 * then `tools/call` with the arguments.
 *
 * The answer is the parsed envelope, and BOTH shapes of "it did not work" land in the SAME place,
 * because a negative case has to be able to assert either one:
 *
 *   `{ isError: true, text }`   the protocol's own error channel (`result.isError` plus its text)
 *   `{ isError: true, text }`   a JSON-RPC `error` — the transport's channel, its message as `text`
 *   `{ isError: false, text, json }`  a result whose text content IS the tool's payload
 *
 * @param {string} tool - the tool name, as the contract declares it
 * @param {Record<string, unknown>} [args] - the tool's own argument names and values
 * @param {{endpoint?: string, timeoutMs?: number, env?: NodeJS.ProcessEnv}} [options]
 * @returns {Promise<{status: number, isError: boolean, text: string, json: unknown, raw: unknown}>}
 */
export async function mcp(tool, args = {}, options = {}) {
  if (typeof tool !== "string" || tool.trim() === "") {
    throw new LaneRefusal("mcp() needs a tool name; nothing was started");
  }
  const map = endpoints(options.env ?? process.env);
  const endpoint = options.endpoint ?? roleOf(map, "backend").mcpUrl;
  if (endpoint === undefined || endpoint.trim() === "") {
    throw new LaneRefusal("role \"backend\" has no MCP endpoint in this run's derivation. Nothing was started");
  }
  // The MCP route keeps the NATURAL Host: that is the invocation an MCP client already runs
  // against a live backend, and the only one this environment has measured.
  const host = null;

  let nextId = 1;
  let session;
  const post = async (message) => {
    let reply;
    try {
      reply = await request(endpoint, {
        method: "POST",
        host,
        body: message,
        timeoutMs: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
        headers: session === undefined ? {} : { "mcp-session-id": session },
      });
    } catch (error) {
      // A transport failure names the endpoint: "it failed" without a subject is not a diagnosis.
      throw new Error(`the MCP transport to ${endpoint} failed (${message.method}): ${error.message}`);
    }
    if (reply.session !== undefined) session = reply.session;
    return { ...reply, payload: decodeJsonRpc(reply.text, reply.contentType, message.id) };
  };

  const initialize = await post({
    jsonrpc: "2.0",
    id: nextId++,
    method: "initialize",
    params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
  });
  if (initialize.status !== 200) {
    throw new Error(`the MCP handshake failed: initialize answered HTTP ${initialize.status} (${initialize.contentType || "no content-type"})`);
  }
  if (initialize.payload?.result === undefined) {
    throw new Error(
      `the MCP handshake failed: initialize returned no result (${JSON.stringify(initialize.payload?.error ?? initialize.payload ?? null)})`,
    );
  }
  await post({ jsonrpc: "2.0", method: "notifications/initialized" });

  const call = await post({ jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name: tool, arguments: args } });
  if (call.status !== 200) {
    throw new Error(`tools/call for "${tool}" answered HTTP ${call.status} (${call.contentType || "no content-type"})`);
  }
  if (call.payload === undefined) {
    throw new Error(`tools/call for "${tool}" answered neither JSON nor an SSE frame: the reply cannot be read`);
  }
  if (call.payload.error !== undefined) {
    const error = call.payload.error;
    return {
      status: call.status,
      isError: true,
      text: String(error?.message ?? JSON.stringify(error)),
      json: undefined,
      raw: call.payload,
    };
  }

  const result = call.payload.result;
  if (result === undefined) {
    throw new Error(`tools/call for "${tool}" returned no result (${JSON.stringify(call.payload)})`);
  }
  const text = Array.isArray(result.content)
    ? result.content
        .filter((item) => item !== null && typeof item === "object" && item.type === "text")
        .map((item) => String(item.text ?? ""))
        .join("\n")
    : "";
  return { status: call.status, isError: result.isError === true, text, json: jsonOf(text), raw: call.payload };
}

// ---------------------------------------------------------------------------------------
// signIn: the one credential a protected route needs, MINTED here and never read back
// ---------------------------------------------------------------------------------------

/**
 * The sessions this process minted, and the `Cookie` each one presents.
 *
 * A WeakMap keyed by the object the caller holds, rather than a property on it: the cookie IS a
 * credential, and an accessor would be the escape hatch that lets a case forge a `Cookie:` header of
 * its own. Nothing outside this module can reach the value, and the only door that reads it is
 * {@link http}.
 */
const SESSIONS = new WeakMap();

/** The Set-Cookie lines of one answer, as strings — one line or several, never a guess. */
function setCookieLines(header) {
  if (Array.isArray(header)) return header.map(String);
  if (typeof header === "string") return [header];
  return [];
}

/** The NAMES an answer set, in order — never a value, because a value is a credential. */
function cookieNamesOf(header) {
  return setCookieLines(header).map((line) => String(line).split("=")[0].trim()).filter((name) => name !== "");
}

/** The value of the named cookie, or `undefined` when the answer did not set that one. */
function cookieValueOf(header, name) {
  for (const line of setCookieLines(header)) {
    const pair = String(line).split(";")[0];
    const separator = pair.indexOf("=");
    if (separator < 0) continue;
    if (pair.slice(0, separator).trim() !== name) continue;
    const value = pair.slice(separator + 1).trim();
    if (value !== "") return value;
  }
  return undefined;
}

/**
 * The `Cookie` header for the session a caller presented — or a REFUSAL, never a header of its own.
 *
 * @param {unknown} session
 * @returns {string|undefined}
 */
function cookieFor(session) {
  if (session === undefined) return undefined;
  const cookie = SESSIONS.get(session);
  if (cookie === undefined) {
    throw new LaneRefusal(
      "http() was given a `session` this library did not mint. Present the object signIn() answered: the credential is the library's to keep, and a hand-built Cookie would be a case forging an identity",
    );
  }
  return cookie;
}

/**
 * SIGN IN against a role's own route and answer the SESSION a protected route needs presented.
 *
 * Three facts are the PAIR's, so the case names them and this library guesses none of them: the
 * route, the credential body the deployment asks for, and the name of the cookie its answer sets.
 * Everything else is the transport's, including the cookie's VALUE, which no caller can read back.
 *
 * A refused sign-in THROWS with the route, the status and the answer's own text: it is a fact about
 * the lane this case cannot assert around, and a session that was never minted must not be presented
 * as if it had been.
 *
 * @param {"backend"|"frontend"} role
 * @param {{route: string, body: unknown, cookie: string, baseUrl?: string, timeoutMs?: number,
 *          env?: NodeJS.ProcessEnv}} options
 * @returns {Promise<object>} an opaque session, usable as `http()`'s `session` option
 */
export async function signIn(role, options = {}) {
  const route = typeof options.route === "string" ? options.route.trim() : "";
  if (route === "") {
    throw new LaneRefusal("signIn() needs `route`: the sign-in path is the pair's fact, and this library will not guess it");
  }
  if (options.body === undefined || options.body === null) {
    throw new LaneRefusal("signIn() needs `body`: the credentials a deployment asks for are the pair's fact, and this library will not invent them");
  }
  const cookieName = typeof options.cookie === "string" ? options.cookie.trim() : "";
  if (cookieName === "") {
    throw new LaneRefusal("signIn() needs `cookie`: WHICH cookie the answer sets is the pair's fact, and a case that guessed it would present an empty credential");
  }

  const map = endpoints(options.env ?? process.env);
  const target = roleOf(map, role);
  const base = options.baseUrl ?? target.httpUrl;
  if (base === undefined || base.trim() === "") {
    throw new LaneRefusal(`role "${role}" has no HTTP endpoint in this run's derivation. Nothing was started`);
  }

  let answer;
  try {
    answer = await request(`${base.replace(/\/+$/, "")}${route}`, {
      method: "POST",
      body: options.body,
      // A redirected base URL is not this lane: presenting its Host would prove nothing.
      host: options.baseUrl === undefined ? target.host : null,
      timeoutMs: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
    });
  } catch (error) {
    throw new Error(`the HTTP transport to ${base} (POST ${route}) failed: ${error.message}`);
  }

  if (answer.status < 200 || answer.status > 299) {
    throw new Error(
      `${route} refused the sign-in: HTTP ${answer.status} ${JSON.stringify(String(answer.text ?? "").slice(0, 300))}`,
    );
  }
  const value = cookieValueOf(answer.setCookie, cookieName);
  if (value === undefined) {
    const names = cookieNamesOf(answer.setCookie);
    throw new Error(
      `${route} answered HTTP ${answer.status} and set no \`${cookieName}\` cookie ` +
        `(it set: ${names.length === 0 ? "none" : names.join(", ")}), so there is no session to present`,
    );
  }

  const session = Object.freeze({ role });
  SESSIONS.set(session, `${cookieName}=${value}`);
  return session;
}

// ---------------------------------------------------------------------------------------
// Assertion helpers: the two shapes a case asserts, and nothing that reaches inside
// ---------------------------------------------------------------------------------------

/**
 * Assert that a tool REFUSED, with the text a case expects.
 *
 * The point of the helper is the pair of assertions it makes together: the tool is in its error
 * state AND the message says something a reader can recognise. A negative case that only asserted
 * "it threw" would pass on a typo in the tool name, and one that only asserted the text would pass
 * on a success that happened to mention the word.
 *
 * @param {object} envelope - the answer `mcp()` returned
 * @param {RegExp} matcher - the message the case expects
 * @param {string} [subject] - what failed, in the case's own words
 */
export function expectToolError(envelope, matcher, subject = "the tool") {
  if (envelope?.isError !== true) {
    throw new Error(
      `${subject} was expected to REFUSE, and it answered isError=${envelope?.isError} with ${JSON.stringify(String(envelope?.text ?? "").slice(0, 400))}`,
    );
  }
  const text = String(envelope.text ?? "");
  if (!matcher.test(text)) {
    throw new Error(`${subject} refused, but the message does not match ${matcher}: ${JSON.stringify(text.slice(0, 400))}`);
  }
}

/**
 * Assert that a tool SUCCEEDED, and hand back its parsed payload: the mirror of
 * {@link expectToolError}, so the positive cases are as explicit as the negative ones.
 *
 * @param {object} envelope
 * @param {string} [subject]
 * @returns {unknown} the parsed JSON payload, when the answer carried one
 */
export function expectToolOk(envelope, subject = "the tool") {
  if (envelope?.isError !== false) {
    throw new Error(
      `${subject} was expected to SUCCEED, and it answered isError=${envelope?.isError} with ${JSON.stringify(String(envelope?.text ?? "").slice(0, 400))}`,
    );
  }
  return envelope.json;
}

// ---------------------------------------------------------------------------------------
// waitJob: a bounded poll that FAILS LOUDLY rather than hanging
// ---------------------------------------------------------------------------------------

/**
 * Poll a job's own route until it reaches a TERMINAL state, with a deadline.
 *
 * No sleeps to fake readiness: every iteration asks the lane again and the deadline is checked
 * against the clock. A wait that never settles THROWS, and the message carries the last state it
 * observed, the poll count and the deadline — a timeout is a diagnosis, never a silent stop.
 *
 * What a job IS is the caller's: a case supplies either `path` (the HTTP route that names it) or
 * `probe` (an async function that asks the public interface and answers the record), and this
 * library polls and decides. A route or a tool name guessed here would be a guess in the wrong file.
 *
 * @param {string} jobId - the job to poll
 * @param {{path?: string, probe?: () => Promise<unknown>, until: string|string[], field?: string,
 *          timeoutMs?: number, intervalMs?: number, role?: "backend"|"frontend",
 *          env?: NodeJS.ProcessEnv, baseUrl?: string}} options
 * @returns {Promise<{text: string, json: unknown, status: number}>} the answer that reached a
 *   terminal state
 */
export async function waitJob(jobId, options = {}) {
  if (typeof jobId !== "string" || jobId.trim() === "") {
    throw new LaneRefusal("waitJob() needs a job id; nothing was started");
  }
  const hasPath = typeof options.path === "string" && options.path.trim() !== "";
  const hasProbe = typeof options.probe === "function";
  if (!hasPath && !hasProbe) {
    throw new LaneRefusal(
      "waitJob() needs `path` or `probe`: what names a job is the pair's fact, and this library will not guess it",
    );
  }
  const role = options.role ?? "backend";
  const until = (Array.isArray(options.until) ? options.until : String(options.until ?? "").split(","))
    .map((state) => String(state).trim())
    .filter((state) => state !== "");
  if (until.length === 0) {
    throw new LaneRefusal("waitJob() needs `until`: at least one terminal state it accepts");
  }
  const field = options.field ?? "status";
  const timeoutMs = options.timeoutMs ?? DEFAULT_JOB_TIMEOUT_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_JOB_INTERVAL_MS;
  const deadline = Date.now() + timeoutMs;

  /** One look at the job, through whichever door the caller declared. */
  const observe = async () => {
    if (hasProbe) {
      const record = await options.probe();
      const state = record === null || typeof record !== "object" ? undefined : record[field];
      return { status: undefined, state, text: undefined, json: record };
    }
    const answer = await http(role, "GET", options.path, undefined, {
      baseUrl: options.baseUrl,
      env: options.env,
      // Bounded by the REMAINING deadline too: one request can never outlive the wait.
      timeoutMs: Math.max(1_000, Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now())),
    });
    const state = answer.json === undefined ? undefined : answer.json[field];
    return { status: answer.status, state, text: answer.text, json: answer.json };
  };

  let polls = 0;
  for (;;) {
    polls += 1;
    const seen = await observe();
    if (until.includes(String(seen.state))) return { text: seen.text, json: seen.json, status: seen.status };
    if (Date.now() >= deadline) {
      throw new Error(
        `waitJob(${jobId}) did not reach ${until.join(" or ")} within ${timeoutMs} ms; ` +
          `last observed ${field}=${seen.state === undefined ? "(absent)" : String(seen.state)}` +
          `${seen.status === undefined ? "" : ` (HTTP ${seen.status})`} after ${polls} poll(s)`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

// ---------------------------------------------------------------------------------------
// sql: ONE read-only query against the run's own database
// ---------------------------------------------------------------------------------------

/**
 * The rule `sql()` enforces, exported so it can be PROVEN without a database: ONE statement, and it
 * is a read. It is the whole of the write-detection this library claims — a statement that passes
 * here is not therefore harmless, it is merely not obviously a write.
 *
 * @param {string} query
 * @returns {boolean}
 */
export function isReadOnlyQuery(query) {
  const normalized = query.trim();
  if (!/^(select|with)\b/i.test(normalized)) return false;
  // One statement only: a second `;` is how a read becomes a write.
  return !normalized.replace(/;\s*$/, "").includes(";");
}

/**
 * Run ONE read-only query against a role's own database and return its text output, trimmed.
 *
 * This is how a case proves the STATE INVARIANT of a rejected call — "nothing was written" — instead
 * of claiming it. It goes through `scripts/compose.sh` (the ONE compose entry point) into the role's
 * per-run database, and it reads; it never connects anywhere else and never writes.
 *
 * The query is held to being a single `select`/`with` statement HERE, before a container is asked:
 * a helper that would run `delete` on request is a helper that turns a typo into data loss.
 *
 * @param {"backend"|"frontend"} role
 * @param {string} query
 * @param {{env?: NodeJS.ProcessEnv}} [options]
 * @returns {string} the query's output, trimmed — a count arrives as `"3"`, not `3`
 */
export function sql(role, query, options = {}) {
  if (typeof query !== "string" || query.trim() === "") {
    throw new LaneRefusal("sql() needs a query; nothing was started");
  }
  if (!isReadOnlyQuery(query)) {
    throw new LaneRefusal(
      `sql() runs ONE read-only statement (a single \`select\`/\`with\`), and got ${JSON.stringify(query.trim().slice(0, 120))}. Nothing was started`,
    );
  }
  const map = endpoints(options.env ?? process.env);
  const target = roleOf(map, role);
  if (target.database === undefined || target.databaseName === undefined) {
    throw new LaneRefusal(`role "${role}" has no database in this run's derivation. Nothing was started`);
  }
  const answer = spawnSync(
    path.join(REPO_ROOT, "scripts", "compose.sh"),
    [
      "exec",
      "-T",
      "-e",
      `LANE_SQL=${query}`,
      "-e",
      `LANE_DB=${target.databaseName}`,
      target.database,
      "sh",
      "-lc",
      'psql -v ON_ERROR_STOP=1 -tAc "$LANE_SQL" -d "$LANE_DB" -U "$POSTGRES_USER"',
    ],
    { encoding: "utf8" },
  );
  if (answer.error !== undefined) {
    throw new Error(`the database could not be read through scripts/compose.sh (${answer.error.message})`);
  }
  if (answer.status !== 0) {
    throw new Error(
      `psql refused ${role}'s query (exit ${answer.status}): ${(answer.stderr ?? "").trim().split("\n").slice(-3).join(" ") || "(no stderr)"}`,
    );
  }
  return String(answer.stdout ?? "").trim();
}

// ---------------------------------------------------------------------------------------
// uniqueStack: a Stack no other case shares
// ---------------------------------------------------------------------------------------

/** Case-local counter, so two stacks asked for with the SAME label are still different. */
let stackCounter = 0;

/**
 * The Stack API as DECLARED, read through the ONE parser `scripts/seed-stack.mjs` exports.
 *
 * The library and the seeding program are the two readers of the Stack API document, and they share
 * the parser precisely so they cannot drift: a route corrected in the document is corrected on both
 * sides, and neither can call a route the other does not know.
 *
 * WHERE the document is, is asked HERE and passed in: `scripts/seed-stack.mjs` travels to the
 * container on STDIN, so it cannot resolve a relative import at all (T4's finding), and the pair
 * descriptor's `stack-api` role is this library's to ask — through the JOINED door, because the
 * document lives inside the pair directory.
 *
 * A missing or malformed declaration is a REFUSAL naming the file — thrown, because a library has no
 * exit code — and never a default: a guessed route would create a Stack nobody declared and the case
 * would fail somewhere else entirely, with an answer that points at the wrong thing.
 *
 * The wrapper adds CONTEXT and never a second claim: the reader's own refusals already end with
 * "Nothing was started", so appending it here again read as
 * `... Nothing was started.. Nothing was started`. The claim is stated ONCE — by the cause when the
 * cause makes it, by this line only for the failure that arrives without one (a file that exists but
 * cannot be read escapes the reader as a bare filesystem error).
 *
 * @returns {{list?: object, create: object}}
 */
function stackApi() {
  try {
    return loadStackApi(path.join(REPO_ROOT, resolvePairPath("stack-api")));
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    const claim = /nothing was started/i.test(cause) ? "" : ". Nothing was started";
    throw new LaneRefusal(
      `the Stack API declaration could not be read (the \`stack-api\` role of the pair descriptor): ${cause}${claim}`,
    );
  }
}

/**
 * The IDENTITY of a per-case Stack, minted without touching the lane: a domain unique to this run,
 * this label and this call.
 *
 * Why a DOMAIN and not an id: the backend mints Stack ids (the create route answers success with one,
 * and `scripts/seed-stack.mjs` is this repository's program that does exactly that). A library that
 * invented an id would be lying about who owns the primary key — so it mints the identity the backend
 * KEYS on, and {@link uniqueStack} turns it into an id through the route that owns the creation. The
 * member NAMES are the declaration's (`contracts/stack-api.json`, `create.body`), so this object is
 * the create request's body as declared, with one value for both members.
 *
 * @param {string} label - what the case calls itself, so a Stack in the database names its case
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Record<string, string>} the declared `create.body` member names, both the minted domain
 */
export function uniqueStackIdentity(label, env = process.env) {
  if (typeof label !== "string" || label.trim() === "") {
    throw new LaneRefusal("uniqueStackIdentity() needs a label: a Stack in the database must name its case");
  }
  const api = stackApi();
  const map = endpoints(env);
  stackCounter += 1;
  const token = String(map.runId)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "default";
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  // The counter is the per-process uniqueness AND the reading of a failure: it is in the domain, so a
  // red artifact names exactly which Stack the case created.
  const domain = `testenv-${token}-${slug}-${process.pid}-${stackCounter}`;
  return { [api.create.body.name_field]: domain, [api.create.body.domain_field]: domain };
}

/**
 * Create (or find) a Stack for THIS case and return its id.
 *
 * Two cases never share a Stack: the domain is unique per process and per call, so a case's writes
 * cannot leak into another case's assertions, and a re-run does not inherit the previous run's rows.
 * The declared CONFLICT status is not a failure — it means the domain already exists, and the listing
 * is then the authority (the same rule `scripts/seed-stack.mjs` applies, for the same reason). The
 * `list` part is OPTIONAL in the declaration: a declaration without one never has its absent route
 * dereferenced, and a create CONFLICT with no declared `list` fails with a sentence naming the absent
 * part rather than guessing a route.
 *
 * Every part of the call — the verb, the route, the body's member names, the id member and the two
 * statuses — comes from `contracts/stack-api.json`, which `scripts/seed-stack.mjs` also reads: this
 * library used to be the second copy of that route.
 *
 * @param {string} label
 * @param {{env?: NodeJS.ProcessEnv, baseUrl?: string}} [options]
 * @returns {Promise<string>} the Stack id
 */
export async function uniqueStack(label, options = {}) {
  const api = stackApi();
  const identity = uniqueStackIdentity(label, options.env ?? process.env);
  const domain = identity[api.create.body.domain_field];
  const created = await http("backend", api.create.method, api.create.path, identity, options);
  const createdId = created.json?.[api.create.id_field];
  if (created.status === api.create.ok_status && typeof createdId === "string" && createdId !== "") return createdId;
  if (created.status === api.create.conflict_status) {
    if (api.list === undefined) {
      throw new Error(
        `uniqueStack could not resolve "${domain}": the route answered ${api.create.conflict_status}, and the Stack API declaration has no 'list' part to resolve it with (no listing route is guessed)`,
      );
    }
    const listed = await http("backend", api.list.method, api.list.path, undefined, options);
    const listedId = (Array.isArray(listed.json) ? listed.json.find((stack) => stack?.[api.list.domain_field] === domain) : undefined)?.[
      api.create.id_field
    ];
    if (typeof listedId === "string" && listedId !== "") return listedId;
    throw new Error(
      `uniqueStack could not resolve "${domain}": the route answered ${api.create.conflict_status}, and the listing does not show it (HTTP ${listed.status})`,
    );
  }
  throw new Error(
    `uniqueStack could not create a Stack for "${domain}": HTTP ${created.status} ${JSON.stringify(String(created.text ?? "").slice(0, 300))}`,
  );
}

// ---------------------------------------------------------------------------------------
// The artifact: the RUNNER'S OWN report, in this run's artifact directory
// ---------------------------------------------------------------------------------------

/**
 * The run's corpus directory on the HOST side, created if it is missing. A case that ingests a
 * document writes it here and gives the tool the path the backend sees — the mount target is the
 * pair's fact, so it is declared by the case and never guessed by this library.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function corpusDirectory(env = process.env) {
  const directory = path.join(endpoints(env).workdir, "sources");
  mkdirSync(directory, { recursive: true });
  return directory;
}

/**
 * This run's artifact directory, created if it does not exist — and it is the SAME directory the
 * collector uses: `${RUN_ARTIFACTS_PATH}/<UTC stamp>`, honouring the collector's own `ARTIFACTS_DIR`
 * and `ARTIFACTS_STAMP`, so a case run lands beside the logs of the run it describes.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string} absolute path
 */
export function artifactDirectory(env = process.env) {
  const configured = (env.ARTIFACTS_DIR ?? "").trim();
  if (configured !== "") {
    const directory = path.resolve(configured);
    mkdirSync(directory, { recursive: true });
    return directory;
  }
  const map = endpoints(env);
  const stamp =
    (env.ARTIFACTS_STAMP ?? "").trim() ||
    new Date().toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[-:]/g, "");
  const directory = path.join(map.artifacts, stamp);
  mkdirSync(directory, { recursive: true });
  return directory;
}

/** The status record's decided name: ONE file, in the run's own artifact directory. */
export const SCENARIO_STATUS_FILE = "scenario-status.json";

/**
 * The variable the CLI hands its child so the record can be tied to the INVOCATION that must produce
 * it. Spelled ONCE, here, and imported by `scripts/scenario-status.mjs` and `scripts/cli.mjs`: the
 * writer reads it, the CLI writes it, and two literals would be two names for one thing.
 *
 * It exists because a record on disk is not automatically THIS run's verdict. The recipe clears the
 * record and then runs the lane, and the clear can fail (an artifact directory nobody may write into)
 * — `make` then stops at that line and the lane never runs. Without this tie, the CLI would read the
 * PREVIOUS run's record and answer for it: green for a run that measured nothing, or `misuse` for a
 * refusal this run never made. So the CLI generates a fresh opaque value per invocation, the lane
 * writes it into the record, and a record carrying any other value (or none) is not an outcome here.
 *
 * ABSENT UNDER `certify`, deliberately: `certify` hands no value, its sub-make runs this same recipe,
 * and the record then carries `null` — which is exactly why the reader must accept a null invocation
 * as a READABLE record rather than a broken one.
 */
export const SCENARIO_INVOCATION_VARIABLE = "TESTENV_SCENARIO_INVOCATION";

/** The verdicts a record may carry — CLOSED, because a caller's 2-versus-1 decision reads it. */
const SCENARIO_VERDICTS = ["green", "red", "refused"];

/**
 * The run's UN-STAMPED artifact directory — the directory the Makefile calls
 * `$(RUN_ARTIFACTS_PATH)`, the one `up` writes `stack-id.txt` into.
 *
 * Derived from the SAME single source of truth the Makefile reads (`scripts/run-profile.mjs`'s
 * `profile()`), never composed here and never reused from {@link artifactDirectory}: that one answers
 * the STAMPED per-invocation directory the JUnit report lands in, and a record written there would be
 * invisible to the next invocation — which is the whole point of clearing it between runs.
 *
 * `pair` exists for the same reason `profile()` takes one: a caller that already resolved the pair
 * hands it over, and a hermetic test can answer with a fixture instead of a product checkout.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {object} [pair] - the pair's vocabulary; read from the manifest when absent
 * @returns {string} absolute path
 */
export function runArtifactsDirectory(env = process.env, pair = undefined) {
  const values = profile(env.RUN_ID, pair ?? pairView(), { root: REPO_ROOT });
  return path.join(REPO_ROOT, values.RUN_ARTIFACTS_PATH);
}

/**
 * Write the run's status record into `directory`, creating it if it is missing, and answer its path.
 *
 * THE SCHEMA IS CLOSED and every key is always present, `null` included:
 *
 *   {"verdict":"green"|"red"|"refused", "code":<integer|null>, "label":<string|null>,
 *    "report":<repo-relative JUnit path|null>, "reason":<string|null>,
 *    "invocation":<string|null>, "finished":<ISO-8601 UTC>}
 *
 * `code` is the RUNNER'S own exit status, never the caller's normalised 1 and never make's 2; it is
 * `null` for a refusal, which measured nothing.
 *
 * `invocation` is {@link SCENARIO_INVOCATION_VARIABLE} as this process received it — the opaque value
 * the CLI generated for the invocation whose lane this record describes — and `null` when the process
 * was handed none (under `certify`'s sub-make, which records a run nobody ties to a `scenario`
 * invocation). The caller compares it: a record from a DIFFERENT invocation is not an outcome here,
 * whatever verdict it carries, because the run that should have written it never got to.
 *
 * ATOMIC ENOUGH TO BE READ WHILE IT IS WRITTEN: the record is written to a temporary file in the SAME
 * directory and then `rename`d over the target, so a reader sees either the previous record or this
 * one — never a half-written file, and never an empty one after a failed write.
 *
 * @param {string} directory - the run's UN-STAMPED artifact directory
 * @param {{verdict: string, code?: number|null, label?: string|null, report?: string|null, reason?: string|null}} outcome
 * @returns {string} the record's absolute path
 */
export function writeScenarioStatus(directory, outcome) {
  const verdict = outcome?.verdict;
  if (!SCENARIO_VERDICTS.includes(verdict)) {
    throw new TypeError(
      `${SCENARIO_STATUS_FILE}: '${verdict}' is not a verdict this record can carry (${SCENARIO_VERDICTS.join(", ")})`,
    );
  }
  // THE TIE TO THIS INVOCATION, read from the process the recipe started: `make` exports its own
  // environment to every recipe line, so the value the CLI handed the child is the value this process
  // holds — no flag, no second route for it. Empty counts as absent, so a variable set to "" cannot
  // make two different invocations look like one.
  const invocation = (process.env[SCENARIO_INVOCATION_VARIABLE] ?? "").trim();
  const record = {
    verdict,
    code: outcome.code ?? null,
    label: outcome.label ?? null,
    report: outcome.report ?? null,
    reason: outcome.reason ?? null,
    invocation: invocation === "" ? null : invocation,
    finished: new Date().toISOString(),
  };
  mkdirSync(directory, { recursive: true });
  const target = path.join(directory, SCENARIO_STATUS_FILE);
  const temporary = path.join(directory, `.${SCENARIO_STATUS_FILE}.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(temporary, `${JSON.stringify(record)}\n`, "utf8");
  renameSync(temporary, target);
  return target;
}

/**
 * Record one outcome of this invocation, BEST EFFORT: a record that cannot be written never changes
 * this process's exit status, and `quiet` is what a refusal passes so its own sentence stays the only
 * line on stderr.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {object} outcome - the record's fields, see {@link writeScenarioStatus}
 * @param {{quiet?: boolean}} [options]
 * @returns {string|undefined} the record's path when it was written
 */
function recordLaneOutcome(env, outcome, { quiet = false } = {}) {
  try {
    return writeScenarioStatus(runArtifactsDirectory(env), outcome);
  } catch (error) {
    if (!quiet) {
      console.error(
        `lane: the run's status record could not be written (${error.message}); the verdict above stands, and the record is absent`,
      );
    }
    return undefined;
  }
}

/**
 * The reporters the INSTALLED Node supports — measured, never assumed: `--test-reporter=junit` and
 * `--test-reporter-destination` exist from Node 20, and on anything older the launcher runs the
 * suite without them and SAYS SO, instead of failing on a flag that is not there.
 *
 * @returns {{supported: boolean, version: string}}
 */
export function reporterSupport() {
  const version = process.versions.node;
  const major = Number(version.split(".")[0]);
  return { supported: Number.isFinite(major) && major >= 20, version };
}

/**
 * The environment the RUNNER gets: this file's own absolute path, and one variable removed.
 *
 * `TESTENV_LANE` IS EXPORTED HERE because the runner's environment is built in exactly ONE place, and
 * a case now lives in the PAIR: `./lib/lane.mjs` does not resolve from another repository, and a
 * relative guess or a second copy of this library would be the two ways that stays broken. So the
 * child is handed this file's ABSOLUTE PATH (`fileURLToPath`, never a `file:` URL — no exported
 * variable in this repository carries a URL, and `scripts/compose.sh` hands its children an absolute
 * `TESTENV_ROOT` for the same reason). A case imports it and refuses loudly when it is absent.
 *
 * MEASURED, and it is why the removal below exists: a `node --test` child that inherits
 * `NODE_TEST_CONTEXT` believes it IS a test child and SKIPS every file it was given — printing
 * "skipping running files" and exiting 0. A launcher that propagated it would report GREEN about zero
 * cases, which is the worst failure this repository knows how to have. So one variable is removed
 * here, and the proof of it is a `node --test` child that spawned the runner from INSIDE
 * a test run, exactly the situation that exposed it).
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {NodeJS.ProcessEnv}
 */
export function runnerEnvironment(env = process.env) {
  const clean = { ...env };
  delete clean.NODE_TEST_CONTEXT;
  clean.TESTENV_LANE = fileURLToPath(import.meta.url);
  return clean;
}

/**
 * The launcher's `--test` arguments: node's own runner over these files, plus the runner's report
 * into `reportPath`. Exported because it is the ONE place the reporter wiring lives — the offline
 * proof runs the same arguments rather than a second copy of them.
 *
 * @param {string[]} files
 * @param {string} reportPath
 * @returns {string[]}
 */
export function runnerArguments(files, reportPath) {
  const reporters = reporterSupport();
  if (!reporters.supported) return ["--test", ...files];
  return [
    "--test",
    "--test-reporter=spec",
    "--test-reporter=junit",
    "--test-reporter-destination=stdout",
    `--test-reporter-destination=${reportPath}`,
  ].concat(files);
}

// ---------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------

function usage(stream) {
  stream.write(
    [
      "usage: node scenarios/lib/lane.mjs list",
      "       node scenarios/lib/lane.mjs run [<name>]",
      "       node scenarios/lib/lane.mjs check",
      "       node scenarios/lib/lane.mjs --artifacts-dir",
      "",
      "  a CASE is a real node:test file in the PAIR's scenarios/ (`<name>.test.mjs`), run by node's own runner",
      "  the cases live in the PAIR this run's selector chose; this checkout holds the lane they import",
      "  exit: 0 green (or listed/checked), 1 a case failed, 2 misuse, an underivable endpoint,",
      "        or a pair whose scenarios/ holds no case file — nothing is measured on 2",
      "",
    ].join("\n"),
  );
}

/**
 * `check`: derive every endpoint and PRINT it, so a refusal names what is missing — plus the case
 * directory it resolved and the population it read, so a run states WHERE it looked.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {{directory: string, names: string[], kind: string, detail: string}} [known] the population
 *   `run` already read, so one invocation does not list the same directory twice
 */
function checkCommand(env, known = undefined) {
  const map = endpoints(env);
  const population = known ?? casePopulation(caseDirectory({ env }));
  console.log(`lane: RUN_ID=${map.runId} — endpoints derived by scripts/run-profile.mjs, roles resolved through repositories/manifest.yaml`);
  for (const role of ["backend", "frontend"]) {
    const entry = map[role];
    if (entry === undefined) continue;
    console.log(
      `  ${role.padEnd(8)}http=${entry.httpUrl}${entry.mcpUrl === undefined ? "" : ` mcp=${entry.mcpUrl}`}` +
        ` host=${entry.host ?? "(natural)"} db=${entry.databaseName} service=${entry.database}`,
    );
  }
  console.log(`  artifacts=${path.relative(REPO_ROOT, map.artifacts)} (the collector's own directory)`);
  console.log(`  cases=${population.directory} (the PAIR's ${PAIR_SCENARIOS_DIRECTORY}/ — ${population.detail})`);
  return 0;
}

/**
 * A refusal printed as the misuse it is, and its exit code — the ONE place the 2 is decided.
 *
 * `record` is given only by `run`, the one subcommand whose outcome the caller reads back from disk:
 * `list` refuses without claiming anything about a run, so it writes no record. Passing it here (and
 * not at each of `run`'s refusal sites) is what keeps every refusal carrying the same schema, and the
 * write is QUIET so the sentence a human is reading is the only line on stderr.
 *
 * @param {unknown} error
 * @param {{env: NodeJS.ProcessEnv, label?: string|null}} [record]
 * @returns {number}
 */
function refusalExit(error, record = undefined) {
  if (!(error instanceof LaneRefusal)) throw error;
  console.error(`lane: REFUSE — ${error.message}`);
  if (record !== undefined) {
    recordLaneOutcome(
      record.env,
      { verdict: "refused", code: null, label: record.label ?? null, report: null, reason: error.message },
      { quiet: true },
    );
  }
  return 2;
}

/**
 * `list`: the case files in the PAIR's directory, by name — the absolute directory and the population
 * it measured are printed with them, and a directory holding no case is a REFUSAL, not an empty list.
 */
function listCommand(env) {
  let directory;
  try {
    directory = caseDirectory({ env });
  } catch (error) {
    return refusalExit(error);
  }
  const population = casePopulation(directory);
  if (population.kind !== "ok") return refusalExit(populationRefusal(population));
  console.log(
    `lane: ${population.names.length} case file(s) in ${population.directory} — the PAIR's ${PAIR_SCENARIOS_DIRECTORY}/, measured here and run from this checkout`,
  );
  const width = Math.max(...population.names.map((name) => name.length));
  for (const name of population.names) {
    console.log(`  ${name.padEnd(width)}  ${path.join(population.directory, `${name}${CASE_SUFFIX}`)}`);
  }
  return 0;
}

/** `run [<name>]`: node's own runner over one case, or every case, with the report beside them. */
function runCommand(name, env) {
  // The label this invocation runs under, decided ONCE: it names the report, the record and the
  // refusal, so no two of them can disagree about which case was asked for.
  const label = name === null ? "all" : name;
  // THE POPULATION AND THE INVOCATION ARE CHECKED BEFORE ANYTHING RUNS. A pair with no case file is
  // not a failed check — no child ever ran — so it is misuse (2), and it is decided BEFORE an endpoint
  // is derived: a lane that holds no case cannot be blamed for a red.
  let directory;
  try {
    directory = caseDirectory({ env });
  } catch (error) {
    return refusalExit(error, { env, label });
  }
  const population = casePopulation(directory);
  if (population.kind !== "ok") return refusalExit(populationRefusal(population), { env, label });
  if (name !== null && !population.names.includes(name)) {
    const reason = `there is no case "${name}" in the PAIR's case directory ${population.directory} (${path.join(population.directory, `${name}${CASE_SUFFIX}`)} does not exist).`;
    console.error(`lane: REFUSE — ${reason}`);
    console.error(`  available: ${population.names.join(", ")}`);
    console.error("  nothing was read from the lane and nothing was started");
    recordLaneOutcome(env, { verdict: "refused", code: null, label, report: null, reason }, { quiet: true });
    return 2;
  }
  try {
    // The derivation is validated next, so an underivable endpoint is refusal (2) instead of a red
    // case (1) — and the population already read is handed over, so the directory is listed once.
    checkCommand(env, population);
  } catch (error) {
    return refusalExit(error, { env, label });
  }

  const files =
    name === null
      ? population.names.map((entry) => path.join(directory, `${entry}${CASE_SUFFIX}`))
      : [path.join(directory, `${name}${CASE_SUFFIX}`)];

  const report = path.join(artifactDirectory(env), `scenario-${label}-junit.xml`);
  const reporters = reporterSupport();
  if (!reporters.supported) {
    // A Node without the flags is not a failure: the suite runs, and the LIMIT is printed so nobody
    // reads a missing report as a run that produced nothing.
    console.error(
      `lane: Node ${reporters.version} has no --test-reporter; the runner's report is NOT written, and the collector's own stdout capture is the only evidence of this run`,
    );
  }

  console.log(`lane: ${files.length} case file(s)${name === null ? "" : ` (${label})`} — run by node --test, report ${reporters.supported ? path.relative(REPO_ROOT, report) : "(unsupported on this Node)"}`);
  const result = spawnSync(process.execPath, runnerArguments(files, report), {
    cwd: REPO_ROOT,
    env: runnerEnvironment(env),
    stdio: "inherit",
  });
  if (result.error !== undefined) {
    console.error(`lane: the runner could not be started (${result.error.message})`);
    return 1;
  }
  const code = result.status ?? 1;
  // THE OUTCOME IS RECORDED BEFORE IT IS ANNOUNCED, and before this function answers: the caller that
  // only sees a status reads this file, and a record written after the sentence could be missing in a
  // run whose stdout was already read.
  recordLaneOutcome(env, {
    verdict: code === 0 ? "green" : "red",
    code,
    label,
    report: reporters.supported ? path.relative(REPO_ROOT, report) : null,
    reason: null,
  });
  console.log(
    code === 0
      ? `lane: GREEN — the runner exited 0${reporters.supported ? `; report ${path.relative(REPO_ROOT, report)}` : ""}`
      : `lane: RED — the runner exited ${code}${reporters.supported ? `; the report of what it saw is ${path.relative(REPO_ROOT, report)}` : ""}`,
  );
  return code === 0 ? 0 : 1;
}

export function main(argv, env = process.env) {
  const tokens = argv.flatMap((argument) => argument.split(/\s+/)).filter((token) => token !== "");
  const [command, ...rest] = tokens;

  if (command === undefined) {
    usage(process.stderr);
    return 2;
  }
  if (command === "--help" || command === "-h" || command === "help") {
    usage(process.stdout);
    return 0;
  }

  if (command === "--artifacts-dir") {
    if (rest.length > 0) {
      console.error(`lane: REFUSE — '--artifacts-dir' takes no argument (got '${rest[0]}')`);
      return 2;
    }
    try {
      console.log(artifactDirectory(env));
      return 0;
    } catch (error) {
      if (!(error instanceof LaneRefusal)) throw error;
      console.error(`lane: REFUSE — ${error.message}`);
      return 2;
    }
  }

  if (command === "list") {
    if (rest.length > 0) {
      console.error(`lane: REFUSE — 'list' takes no argument (got '${rest[0]}')`);
      usage(process.stderr);
      return 2;
    }
    return listCommand(env);
  }

  if (command === "check") {
    if (rest.length > 0) {
      console.error(`lane: REFUSE — 'check' takes no argument (got '${rest[0]}')`);
      return 2;
    }
    try {
      return checkCommand(env);
    } catch (error) {
      if (!(error instanceof LaneRefusal)) throw error;
      console.error(`lane: REFUSE — ${error.message}`);
      return 2;
    }
  }

  if (command === "run") {
    if (rest.length > 1) {
      console.error(`lane: REFUSE — 'run' takes AT MOST one case name (got ${rest.length}: ${rest.join(", ")})`);
      console.error("  nothing was read from the lane and nothing was started");
      return 2;
    }
    const name = rest.length === 0 ? null : rest[0];
    if (name !== null && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
      console.error(`lane: REFUSE — '${name}' is not a usable case name (letters, digits, '.', '-', '_')`);
      console.error("  nothing was read from the lane and nothing was started");
      return 2;
    }
    return runCommand(name, env);
  }

  console.error(`lane: REFUSE — '${command}' is not a subcommand; there are three: list, run, check`);
  usage(process.stderr);
  return 2;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    // A crash is not misuse: it never got far enough to decide what went wrong.
    console.error(`lane: ${error && error.stack ? error.stack : error}`);
    process.exitCode = 1;
  }
}
