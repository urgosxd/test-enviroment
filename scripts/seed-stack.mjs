#!/usr/bin/env node
/**
 * @file scripts/seed-stack.mjs
 * @description Make sure the backend has a Stack, and print its id.
 *
 * ## Why this exists (a finding, not a convenience)
 *
 * `AKS_STACK_ID` in `.env.test.backend` names the Stack a request FALLS BACK to; it does not create
 * one. A fresh database has an EMPTY `stacks` table, so the listing answers `[]`, the frontend refuses
 * to start an ingest with
 *
 *   400 {"error":"unknown_stack","message":"no Stack \"00000000-…-0000000000001\" exists."}
 *
 * and the UI's Stack control has nothing to list. Provisioning the Stack is therefore an explicit
 * environment step — the create route on the backend — and it is idempotent: the route answers the
 * CONFLICT status for a domain that already exists, which this script treats as "already seeded" and
 * resolves by reading the listing.
 *
 * ## The route is the PAIR'S DECLARATION, not a literal here
 *
 * The verbs, the two paths, the create body's member names, the id member and the three statuses used
 * to be spelled in this file AND again in `uniqueStack()` of `scenarios/lib/lane.mjs` — which is CORE,
 * so a swap had to edit the machinery to call a different backend. They now live in ONE pair-side
 * document — the `stack-api` role of the pair descriptor, inside the pair directory (`T4` moved it
 * there beside the MCP snapshot) — read by the ONE parser below; the lane library imports that parser.
 * Nothing was redesigned: every value declared there is what the two call sites did before the move.
 *
 * ## How the declaration reaches the CONTAINER
 *
 * This program runs INSIDE the `server` container, where the pair's tree is not necessarily mounted, so
 * the caller SENDS it: ONE variable, `STACK_API_DECLARATION`, whose VALUE IS THE DOCUMENT'S BYTES. The
 * container then validates the same bytes with the same parser — there is no host-side mode and no
 * second parser, and no value is taken on trust: an unset, empty or malformed variable is exit **2**
 * with NOTHING started, because a request built from a route this reader invented would be a Stack
 * nobody declared, discovered only as a red case somewhere else.
 *
 *   eval "$(node scripts/pack-path.mjs --shell)"
 *   docker compose ... exec -T -e STACK_API_DECLARATION="$(cat "${PAIR_PATH_STACK_API}")" server \
 *     node --input-type=module < scripts/seed-stack.mjs
 *
 * Order of the two checks, and why: the declaration first (2, nothing started), then
 * `INGEST_API_BASE_URL` (1, the existing refusal), then the request.
 *
 * Output: the Stack id alone on the last stdout line, so a shell can capture it.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_IO = { out: process.stdout, err: process.stderr };

// ---------------------------------------------------------------------------------------
// The declaration: one document, one parser, two readers
// ---------------------------------------------------------------------------------------

/**
 * WHERE the committed declaration lives is NOT this module's knowledge: it is the pair descriptor's
 * answer for the `stack-api` role, and the HOST caller resolves it (`scripts/pack-path.mjs --shell`
 * prints it as `PAIR_PATH_STACK_API`, and `scenarios/lib/lane.mjs` asks `scripts/pack.mjs` directly).
 *
 * ## Why there is no default here, stated because it used to be one
 *
 * This module had `DEFAULT_STACK_API_FILE = new URL("../contracts/stack-api.json", import.meta.url)`,
 * and it had to go for TWO reasons that point the same way:
 *
 *   1. it was a LITERAL of the pair's layout, so the day the pair moved the contracts into
 *      `pairs/<name>/` (T4) it kept naming a file nobody ships, and the only reader that noticed was
 *      an `ENOENT` from `readFileSync` inside {@link loadStackApi};
 *   2. and it CANNOT be replaced by the descriptor's door in place, because of how this program
 *      travels: `docker compose exec -T server node --input-type=module < scripts/seed-stack.mjs`
 *      feeds the SOURCE on stdin, so the module's resolution base is the container's working
 *      directory, and ANY relative import is unresolvable there — `import "./pack.mjs"` fails with
 *      `ERR_MODULE_NOT_FOUND` before a single line of this program runs.
 *
 * So the resolution happens on the HOST, where the repository is, and it travels as an ARGUMENT — the
 * same shape the document itself already travels in (`STACK_API_DECLARATION`, whose value is the
 * bytes, precisely because "contracts/ is not necessarily mounted"). A missing argument is a REFUSAL
 * that names the role, never a guess at a location this program cannot know.
 */

/** A refusal that starts `path:line: `, so a reader can open the line it names. */
function refusalAt(source, line, message) {
  return new Error(`${source}:${line}: ${message}`);
}

/** The line of `"key"`, searched from the character offset `from`, for `path:line` evidence. */
function lineFrom(text, from, key) {
  const at = text.indexOf(`"${key}"`, from);
  if (at === -1) return Math.max(1, text.split("\n").length);
  return text.slice(0, at).split("\n").length;
}

/** `JSON.parse`, with a syntax error turned into `path:line:` plus the words V8 already used. */
function parseJsonDocument(text, source) {
  try {
    return JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const named = /line (\d+) column \d+/.exec(message);
    const position = /position (\d+)/.exec(message);
    const line = named !== null ? Number(named[1]) : position !== null ? text.slice(0, Number(position[1])).split("\n").length : 1;
    throw refusalAt(source, line, `this document is not JSON (${message}), and the Stack API is a JSON declaration, so nothing was started.`);
  }
}

/** One of the two declared parts, or a refusal naming the part. */
function declaredPart(api, name, source, text, from) {
  const part = api[name];
  if (part === undefined) {
    throw refusalAt(
      source,
      lineFrom(text, from, name),
      `'stack_api.${name}' is not declared — the document declares BOTH the 'list' and the 'create' part, and a reader that guessed the missing one would call a route nobody agreed on. Nothing was started.`,
    );
  }
  if (part === null || typeof part !== "object" || Array.isArray(part)) {
    throw refusalAt(source, lineFrom(text, from, name), `'stack_api.${name}' is not an object of its own fields (got ${JSON.stringify(part)}); nothing was started.`);
  }
  return { part, at: Math.max(0, text.indexOf(`"${name}"`, from)) };
}

/** A required non-empty string member, or a refusal naming the part and the field. */
function stringField(part, partName, field, source, text, at) {
  const value = part[field];
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    throw refusalAt(
      source,
      lineFrom(text, at, partName),
      `${partName} does not declare '${field}' — every member of the Stack API is a fact about ONE backend, so it is declared and never guessed, and nothing was started.`,
    );
  }
  if (typeof value !== "string") {
    throw refusalAt(source, lineFrom(text, at, field), `${partName} declares '${field}' as ${JSON.stringify(value)}, and it must be a non-empty string; nothing was started.`);
  }
  return value;
}

/** A declared HTTP verb: an uppercase token, refused by name when it is anything else. */
function methodField(part, partName, source, text, at) {
  const method = stringField(part, partName, "method", source, text, at);
  if (!/^[A-Z]+$/.test(method)) {
    throw refusalAt(
      source,
      lineFrom(text, at, "method"),
      `${partName} declares 'method' as ${JSON.stringify(method)}, which is not an uppercase HTTP verb (GET, POST, ...): a lowercase verb would be sent as written, so it is refused here and nothing was started.`,
    );
  }
  return method;
}

/** A declared route: a path that starts at `/`. */
function pathField(part, partName, source, text, at) {
  const route = stringField(part, partName, "path", source, text, at);
  if (!route.startsWith("/")) {
    throw refusalAt(
      source,
      lineFrom(text, at, "path"),
      `${partName} declares 'path' as ${JSON.stringify(route)}, and a route must start with "/": it is appended to the base URL by both readers, so a path relative to nothing is refused here and nothing was started.`,
    );
  }
  return route;
}

/** A declared HTTP status: an integer in 200..599. */
function statusField(part, partName, field, source, text, at) {
  const value = part[field];
  if (value === undefined || value === null) {
    throw refusalAt(
      source,
      lineFrom(text, at, partName),
      `${partName} does not declare '${field}' — which answer means "done" and which means "already there" ARE the pair's fact, so it is declared and never guessed, and nothing was started.`,
    );
  }
  if (!Number.isInteger(value) || value < 200 || value > 599) {
    throw refusalAt(
      source,
      lineFrom(text, at, field),
      `${partName} declares '${field}' as ${JSON.stringify(value)}, which is not an integer HTTP status in 200..599; nothing was started.`,
    );
  }
  return value;
}

/**
 * Parse the Stack API declaration.
 *
 * `text` is the document's CONTENTS, so this is a pure reader with no filesystem of its own: a rule
 * case hands it a string and observes the refusal, and {@link loadStackApi} is the only caller that
 * touches a disk. The container run calls it on `STACK_API_DECLARATION`'s value, which is exactly
 * what `loadStackApi` read on the host — one parser, the same bytes, both sides.
 *
 * Every refusal opens with `source:line: ` and names the field, because a reader has to be able to
 * open the line and know what to fix; none of them falls back to a default.
 *
 * @param {string} text - the document's contents.
 * @param {string} [source] - a path, or `STACK_API_DECLARATION`, used in every refusal.
 * @returns {{list: object, create: object}} the two parts, with every member VALIDATED and frozen.
 */
export function parseStackApi(text, source = "<stack-api>") {
  const document = parseJsonDocument(text, source);
  if (document === null || typeof document !== "object" || Array.isArray(document)) {
    throw refusalAt(source, 1, "this document is not a declaration: it must be a JSON object with a 'version' and a 'stack_api' object, and nothing was started.");
  }
  if (document.version !== 1) {
    throw refusalAt(source, lineFrom(text, 0, "version"), `this declaration is version ${JSON.stringify(document.version)} and this reader reads version 1; a version it does not read is refused rather than half-read, and nothing was started.`);
  }

  const apiAt = text.indexOf('"stack_api"');
  const api = document.stack_api;
  if (api === null || typeof api !== "object" || Array.isArray(api)) {
    throw refusalAt(
      source,
      lineFrom(text, 0, "stack_api"),
      `no 'stack_api' object${api === undefined ? "" : ` (it is ${JSON.stringify(api)})`} — this document is what names the route both this program and the lane library call, and an absent declaration is not an empty one. Nothing was started.`,
    );
  }

  const list = declaredPart(api, "list", source, text, Math.max(0, apiAt));
  const create = declaredPart(api, "create", source, text, Math.max(0, apiAt));

  const listMethod = methodField(list.part, "list", source, text, list.at);
  const listPath = pathField(list.part, "list", source, text, list.at);
  const listOk = statusField(list.part, "list", "ok_status", source, text, list.at);
  const listDomain = stringField(list.part, "list", "domain_field", source, text, list.at);

  const createMethod = methodField(create.part, "create", source, text, create.at);
  const createPath = pathField(create.part, "create", source, text, create.at);
  const createOk = statusField(create.part, "create", "ok_status", source, text, create.at);
  const createConflict = statusField(create.part, "create", "conflict_status", source, text, create.at);
  const createId = stringField(create.part, "create", "id_field", source, text, create.at);
  const createDomain = stringField(create.part, "create", "domain_field", source, text, create.at);

  const bodyAt = text.indexOf('"body"', create.at);
  const body = create.part.body;
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw refusalAt(
      source,
      lineFrom(text, create.at, "body"),
      `create does not declare 'body' as {name_field, domain_field} (got ${JSON.stringify(body)}) — the create request's member names are this declaration's, so they are never guessed. Nothing was started.`,
    );
  }
  const bodyName = stringField(body, "create.body", "name_field", source, text, Math.max(0, bodyAt));
  const bodyDomain = stringField(body, "create.body", "domain_field", source, text, Math.max(0, bodyAt));

  // ONE method on ONE path cannot be two parts: the answer would be ambiguous, and every reader would
  // have to invent a rule for it. The two parts of this document differ by VERB, which is why two
  // parts on one path is declared and not a duplicate.
  if (listMethod === createMethod && listPath === createPath) {
    throw refusalAt(
      source,
      lineFrom(text, create.at, "path"),
      `'list' and 'create' both declare ${listMethod} ${listPath} — the same method and path declared twice makes every answer ambiguous (which part does a ${listOk} or a ${createOk} belong to?), so it is refused and nothing was started.`,
    );
  }

  return Object.freeze({
    list: Object.freeze({ method: listMethod, path: listPath, ok_status: listOk, domain_field: listDomain }),
    create: Object.freeze({
      method: createMethod,
      path: createPath,
      ok_status: createOk,
      conflict_status: createConflict,
      body: Object.freeze({ name_field: bodyName, domain_field: bodyDomain }),
      id_field: createId,
      domain_field: createDomain,
    }),
  });
}

/**
 * Read the declaration from `file` — the path the HOST caller resolved from the pair descriptor.
 *
 * @param {string|URL} file - the declared document's path, resolved where the repository is (see the
 *   block above: this module cannot resolve it itself, and inventing a default is what T4 removed).
 * @returns {{list: object, create: object}} as {@link parseStackApi}.
 * @throws {Error} when no path was supplied, or when the file cannot be read — always a sentence.
 */
export function loadStackApi(file) {
  const supplied = file === undefined || file === null ? "" : String(file).trim();
  if (supplied === "") {
    throw new Error(
      "loadStackApi: no declaration was supplied. WHERE the Stack API document lives is the pair descriptor's answer for the `stack-api` role (printed by `scripts/pack-path.mjs --shell` as PAIR_PATH_STACK_API), and this program runs from STDIN inside the container, where a relative import cannot reach the repository — so the HOST caller resolves the path and passes it. Nothing was started.",
    );
  }
  const resolved = file instanceof URL ? fileURLToPath(file) : path.resolve(supplied);
  if (!existsSync(resolved)) {
    throw new Error(
      `${resolved}: the Stack API declaration does not exist — both this program and scenarios/lib/lane.mjs call the route declared there, and neither will call a route invented here. Nothing was started.`,
    );
  }
  return parseStackApi(readFileSync(resolved, "utf8"), resolved);
}

// ---------------------------------------------------------------------------------------
// The program: one idempotent Stack, from the declared route
// ---------------------------------------------------------------------------------------

/** A backend answer that is not a Stack. Reported as a message; the program exits 1 on it. */
class SeedFailure extends Error {}

/** One JSON request against the backend. */
async function call(baseUrl, method, route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  return { status: response.status, text, parsed };
}

/**
 * Find (or create) the Stack the run falls back to, and answer its id.
 *
 * @param {{list: object, create: object}} api - the validated declaration.
 * @param {{baseUrl: string, domain: string, name: string}} settings
 * @param {{out: object, err: object}} io
 * @returns {Promise<string>} the Stack id, as the declared `id_field` names it.
 */
async function seed(api, settings, io) {
  const { baseUrl, domain, name } = settings;

  const findExisting = async () => {
    const listed = await call(baseUrl, api.list.method, api.list.path);
    if (listed.status !== api.list.ok_status || !Array.isArray(listed.parsed)) {
      throw new SeedFailure(`cannot read ${api.list.path}: HTTP ${listed.status} ${listed.text.slice(0, 300)}`);
    }
    return listed.parsed.find((stack) => stack?.[api.list.domain_field] === domain);
  };

  let stack = await findExisting();
  if (stack === undefined) {
    const body = { [api.create.body.name_field]: name, [api.create.body.domain_field]: domain };
    const created = await call(baseUrl, api.create.method, api.create.path, body);
    if (created.status === api.create.ok_status && created.parsed?.[api.create.id_field]) {
      stack = created.parsed;
      io.err.write(`seed-stack: created "${domain}" as ${stack[api.create.id_field]}\n`);
    } else if (created.status === api.create.conflict_status) {
      // Raced, or a previous run left it behind: the listing is the authority.
      stack = await findExisting();
      if (stack === undefined) {
        throw new SeedFailure(`seed-stack: ${api.create.conflict_status} for "${domain}" but the listing does not show it`);
      }
      io.err.write(`seed-stack: "${domain}" already existed as ${stack[api.create.id_field]}\n`);
    } else {
      throw new SeedFailure(`seed-stack: create failed HTTP ${created.status} ${created.text.slice(0, 300)}`);
    }
  } else {
    io.err.write(`seed-stack: "${domain}" already exists as ${stack[api.create.id_field]}\n`);
  }

  return String(stack[api.create.id_field]);
}

/**
 * The exported entry point: this program's whole execution, in a function, so IMPORTING the module
 * starts nothing (the lane library imports it for {@link loadStackApi}).
 *
 * @param {string[]} [argv] - the arguments, without `node` and the script name. This program takes
 *   none; the parameter exists so every program in this repository is entered the same way.
 * @param {{out: {write(chunk: string): unknown}, err: {write(chunk: string): unknown}}} [io]
 * @param {{env?: NodeJS.ProcessEnv, declaration?: string}} [options] - `declaration` overrides
 *   `STACK_API_DECLARATION` (a rule case's probe); the process's own environment by default.
 * @returns {Promise<0|1|2>} 0 the Stack exists and its id was printed; 1 the backend answered
 *   something that is not a Stack; 2 the declaration could not be used — NOTHING started.
 */
export async function main(argv = [], io = DEFAULT_IO, options = {}) {
  const env = options.env ?? process.env;
  const declaration = options.declaration ?? env.STACK_API_DECLARATION ?? "";
  if (declaration.trim() === "") {
    io.err.write(
      "seed-stack: REFUSING to start: STACK_API_DECLARATION is not set or is empty. The route this program calls is the pair's declaration (the `stack-api` role of the pair descriptor, whose path the host prints as PAIR_PATH_STACK_API) and the container receives it as THAT variable's value, so the caller must send it: nothing was started.\n",
    );
    return 2;
  }

  let api;
  try {
    api = parseStackApi(declaration, "STACK_API_DECLARATION");
  } catch (error) {
    io.err.write(`seed-stack: REFUSING to start: ${error instanceof Error ? error.message : String(error)}\n`);
    io.err.write("seed-stack: 2 = nothing started: no request was sent, so no Stack was created and no id was printed.\n");
    return 2;
  }

  const baseUrl = (env.INGEST_API_BASE_URL ?? "").trim();
  if (baseUrl === "") {
    io.err.write("INGEST_API_BASE_URL is not set; refusing to guess the backend address\n");
    return 1;
  }

  try {
    io.out.write(`${await seed(api, { baseUrl, domain: env.SEED_STACK_DOMAIN ?? "testenv", name: env.SEED_STACK_NAME ?? "testenv" }, io)}\n`);
    return 0;
  } catch (error) {
    io.err.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

/**
 * Is this module the PROGRAM of this process?
 *
 * Two shapes, both measured in this repository:
 *
 *   `node scripts/seed-stack.mjs`                        `process.argv[1]` is the file
 *   `node --input-type=module < scripts/seed-stack.mjs`  the module arrives on STDIN and
 *                                                        `process.argv[1]` is UNDEFINED
 *
 * The SECOND is how every call site feeds this program to the `server` container
 * (`scripts/contracts.sh`, `scripts/e2e.sh`, `scripts/scenario-ui.sh`, `scripts/real-lane.sh` and the
 * Makefile). Node names an eval'd module `[eval1]`, which is the only marker it gives; without that
 * arm the container run would import this module, start nothing and exit 0 with an EMPTY stack id — a
 * silent no-op, worse than any refusal. Importing the module (the lane library, and
 * `scripts/scenario.test.mjs`) matches neither shape and therefore does nothing.
 */
function invokedAsProgram() {
  const argv1 = process.argv[1];
  if (argv1 !== undefined) return import.meta.url === pathToFileURL(argv1).href;
  return /\/\[eval\d*\]$/.test(new URL(import.meta.url).pathname);
}

if (invokedAsProgram()) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`seed-stack: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    },
  );
}
