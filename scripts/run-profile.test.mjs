/**
 * @file scripts/run-profile.test.mjs
 * @description S1/S4/S9/S11: THE PUBLIC BASE URL IS DERIVED, not a literal — and the port it names
 * belongs to a named constant, so the leak the second machine reported cannot come back.
 *
 * ## What this file is
 *
 *   node --test scripts/run-profile.test.mjs
 *
 * The reported defect: `scripts/run-profile.mjs` composed `RUN_PUBLIC_BASE_URL` with a literal
 * container port where the two neighbouring container ports are named constants, so the port had no
 * declared home and no test would notice it drifting. The fix is a constant beside the other two, and
 * the composition reads it. THIS IS THE REGRESSION PIN: case 3 asserts the digit run survives on ONE
 * line only — the constant's own declaration — so it fails against the pre-fix source, where the only
 * spelling was the composition, and passes after it. (An assertion that the digits appear NOWHERE
 * would be unsatisfiable: they ARE the constant's value.)
 *
 * ## What is measured, and what is NOT claimed
 *
 * Case S11 of the feature document is explicit: the assignment PREDICTED that `run-profile verify`
 * would fail at base, and the measurement says it does not, because the pair's frontend include
 * interpolates `${RUN_PUBLIC_BASE_URL:?...}` from the SAME derivation — both sides of the comparison
 * come from one source. So this file does NOT assert a verify failure and does not pretend to have
 * reproduced one: it proves S4 by the DERIVATION and pins it.
 *
 * ## Hermetic
 *
 * No daemon, no container, no network, no git history, and no scratch directory: the pair view is a
 * hand-built one in the shape `scripts/pair.mjs` emits (`pairView()`), used the way
 * `scripts/lane-status-record.test.mjs` uses it, so a value that came from here cannot be mistaken
 * for one read off a product. `profile()` only READS `artifacts/`, so nothing is written into the
 * repository.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as runProfile from "./run-profile.mjs";

/** This checkout. Derived from the file's own location, never from the caller's cwd. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULE = path.join(ROOT, "scripts", "run-profile.mjs");

/** The module's bytes: the SOURCE-level assertions read these, never a paraphrase of them. */
const SOURCE = readFileSync(MODULE, "utf8");

/**
 * The container port this change gives a home. Spelled as a LITERAL here on purpose: the whole point
 * is to pin the value the reference pair emits, and a test that only compared the constant to itself
 * would move with it.
 */
const PUBLIC_CONTAINER_PORT = 8080;

/** The reference pair's service and product names: NONE of them may appear in the core's derivation. */
const REFERENCE_LITERALS = /db-llmwiki|provider-stub|migrate-llmwiki|postgres-agentdoc|llmwiki|agentdoc/;

/**
 * A pair view shaped like `pairView()`'s output, with names that are NOT the reference pair's: a
 * value that came from here cannot be mistaken for one read off a product.
 */
const PAIR = (() => {
  const backend = {
    name: "backend",
    service: "portal-api",
    databaseService: "postgres-portal",
    database: "portal",
    suiteDatabase: "portal_suite",
    volumeKey: "RUN_VOLUME_PORTAL",
    dataVolume: "portal_data",
  };
  const frontend = {
    name: "frontend",
    service: "portal-server",
    webService: "portal-web",
    databaseService: "postgres-portal-web",
    database: "portalweb",
    volumeKey: "RUN_VOLUME_PORTALWEB",
    dataVolume: "portalweb_data",
  };
  return { components: [backend, frontend], byName: { backend, frontend } };
})();

/**
 * The same shape carrying the REFERENCE pair's frontend service name, so the byte-identical value the
 * running reference pair interpolates is pinned here without reading the pair off this host.
 */
const REFERENCE_SHAPED_PAIR = (() => {
  const frontend = { ...PAIR.byName.frontend, service: "server", webService: "web" };
  return { ...PAIR, components: [PAIR.byName.backend, frontend], byName: { backend: PAIR.byName.backend, frontend } };
})();

/**
 * The port fragment a base URL SPELLS: what a running stack compares its own bindings against. Read
 * off the text, never through `new URL()`, because URL normalizes a default `:80` away to the empty
 * string and the fixed in-container web port is exactly `:80`.
 */
function portOf(url) {
  const match = /:(\d+)$/.exec(url);
  return match === null ? "" : match[1];
}

// ---------------------------------------------------------------------------------------
// 1. The public base URL is composed from the named constant, and its value did not move
// ---------------------------------------------------------------------------------------

test("1. RUN_PUBLIC_BASE_URL is composed from the exported container-port constant for both run ids", () => {
  assert.equal(
    runProfile.FRONTEND_CONTAINER_PORT,
    PUBLIC_CONTAINER_PORT,
    `the frontend server's in-container port must stay ${PUBLIC_CONTAINER_PORT}: a base URL that moves under a running pair is a silent break, not a refactor`,
  );

  for (const runId of ["default", "alpha"]) {
    const derived = runProfile.profile(runId, PAIR);
    assert.equal(
      derived.RUN_PUBLIC_BASE_URL,
      `http://${PAIR.byName.frontend.service}:${PUBLIC_CONTAINER_PORT}`,
      `RUN_ID=${runId} derived RUN_PUBLIC_BASE_URL=${JSON.stringify(derived.RUN_PUBLIC_BASE_URL)}; it must name the frontend service and the container port ${PUBLIC_CONTAINER_PORT}`,
    );
    assert.equal(
      portOf(derived.RUN_PUBLIC_BASE_URL),
      String(runProfile.FRONTEND_CONTAINER_PORT),
      `RUN_ID=${runId}: the port in RUN_PUBLIC_BASE_URL must be the exported constant, not a digit typed at the composition site`,
    );
  }

  // The value the running reference pair interpolates, byte for byte: only the service name comes
  // from the pair's declaration, the port from the constant.
  for (const runId of ["default", "alpha"]) {
    const derived = runProfile.profile(runId, REFERENCE_SHAPED_PAIR);
    assert.equal(
      derived.RUN_PUBLIC_BASE_URL,
      `http://server:${PUBLIC_CONTAINER_PORT}`,
      `RUN_ID=${runId} must still emit http://server:${PUBLIC_CONTAINER_PORT} for the reference pair's declared frontend service`,
    );
  }
});

test("2. the composition names the constant instead of typing a port", () => {
  const line = SOURCE.split("\n").find((text) => text.includes("RUN_PUBLIC_BASE_URL:"));
  assert.ok(line !== undefined, "scripts/run-profile.mjs no longer composes RUN_PUBLIC_BASE_URL at all");
  assert.match(
    line,
    /RUN_PUBLIC_BASE_URL: `http:\/\/\$\{[^}]+\}:\$\{FRONTEND_CONTAINER_PORT\}`/,
    `RUN_PUBLIC_BASE_URL must be composed as http://<frontend service>:<constant>; the line reads ${line.trim()}`,
  );
});

// ---------------------------------------------------------------------------------------
// 3. THE REGRESSION PIN: the literal port digits live ONLY at the constant's declaration
// ---------------------------------------------------------------------------------------

test("3. the literal is spelled ONLY as the constant's declaration — no composition keeps the port", () => {
  // The digits have to exist somewhere: they ARE the constant's value. So the pin is exact rather
  // than absolute — the digit run may appear on ONE line, the declaration, and nowhere else. A
  // composition, a `verify` comparison or a comment that spells it again fails here, and against
  // the pre-fix source this reports line 248: the composition the report found.
  const declaration = `export const FRONTEND_CONTAINER_PORT = ${PUBLIC_CONTAINER_PORT};`;
  const hits = SOURCE.split("\n")
    .map((text, index) => ({ number: index + 1, text: text.trim() }))
    .filter(({ text }) => text.includes(String(PUBLIC_CONTAINER_PORT)));
  assert.deepEqual(
    hits.map(({ text }) => text),
    [declaration],
    `scripts/run-profile.mjs must spell the container port literal ${PUBLIC_CONTAINER_PORT} ONLY where the constant declares it (${declaration}); it also spells it on line(s) ${hits
      .filter(({ text }) => text !== declaration)
      .map(({ number }) => number)
      .join(", ") || "—"}. Any second spelling is the leak: the port belongs to the named constant beside BACKEND_CONTAINER_PORT and WEB_CONTAINER_PORT, and every composition and comparison must read it.`,
  );
});

// ---------------------------------------------------------------------------------------
// 4. A different run id derives different PUBLISHED ports; the in-container ports stay FIXED
// ---------------------------------------------------------------------------------------

test("4. two run ids derive DIFFERENT published ports while the in-container ports stay FIXED", () => {
  const ids = ["default", "alpha", "beta"];
  const derived = ids.map((id) => runProfile.profile(id, PAIR));

  // The HOST side of the mapping is DERIVED: it must differ per run, or two runs collide.
  for (const key of ["RUN_BACKEND_PORT", "RUN_WEB_PORT"]) {
    const values = derived.map((p) => p[key]);
    assert.equal(
      new Set(values).size,
      ids.length,
      `${key} is the DERIVED (published, host-side) port and must differ per run id; ${ids.map((id, at) => `${id}=${values[at]}`).join(", ")}`,
    );
  }

  // The CONTAINER side is FIXED: only the host side of the mapping moves, never the port inside.
  const backendInContainer = derived.map((p) => portOf(p.RUN_INGEST_BASE_URL));
  const frontendInContainer = derived.map((p) => portOf(p.RUN_E2E_BASE_URL));
  const publicInContainer = derived.map((p) => portOf(p.RUN_PUBLIC_BASE_URL));
  for (const [label, ports, expected] of [
    ["RUN_INGEST_BASE_URL", backendInContainer, String(runProfile.BACKEND_CONTAINER_PORT)],
    ["RUN_E2E_BASE_URL", frontendInContainer, String(runProfile.WEB_CONTAINER_PORT)],
    ["RUN_PUBLIC_BASE_URL", publicInContainer, String(runProfile.FRONTEND_CONTAINER_PORT)],
  ]) {
    assert.equal(
      new Set(ports).size,
      1,
      `${label} names an IN-CONTAINER port, which is FIXED and must not move with the run id; ${ids.map((id, at) => `${id}=${ports[at]}`).join(", ")}`,
    );
    assert.equal(
      ports[0],
      expected,
      `${label} must keep the fixed in-container port ${expected}; it reads ${ports[0]}`,
    );
  }
});

// ---------------------------------------------------------------------------------------
// 5. The core still carries no product identifier (the claim the file header makes)
// ---------------------------------------------------------------------------------------

test("5. the module contains no product identifier", () => {
  const matches = [...SOURCE.matchAll(new RegExp(REFERENCE_LITERALS.source, "g"))].map((match) => match[0]);
  assert.deepEqual(
    matches,
    [],
    `scripts/run-profile.mjs claims to contain no product identifier, but spells ${JSON.stringify(matches)}; the pair's names are DECLARED in its manifest and read through scripts/pair.mjs`,
  );
});
