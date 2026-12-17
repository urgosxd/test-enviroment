/**
 * @file scripts/run-profile.mjs
 * @description THE derivation of a per-run isolated stack. One identity in, every value out.
 *
 * ## Why a single module
 *
 * Per-run isolation is not a rename. The backend validates the incoming `Host` header against
 * the address it BOUND, so the backend's application container must keep a STATIC address on the
 * run's network; without it the frontend→backend hop answers `403`. From that follows the shape of
 * this file: the network name needs a subnet, the subnet needs an index, the index can also carry
 * the published ports, and the address lives inside the subnet — so subnet, static address,
 * published ports, database names, volume names, base URLs and the host work directories are all
 * ONE fact viewed seven ways. Deriving them in seven places is how they drift, so they are derived
 * here once.
 *
 * ## The identity
 *
 * `RUN_ID` is the only knob. Unset (or empty, or the literal `default`) is the documented
 * single-run alias and yields EXACTLY the values the stack has always had: project `testenv`,
 * `testenv_testnet`, `10.213.240.0/24`, `10.213.240.10`, `4173`, `8088`, the pair's three
 * `<database>_test` names, `workdir/`. That is what keeps the default lane unchanged rather than
 * "migrated".
 *
 * Any other id derives:
 *
 *   index       = 1 + fnv1a(<id>) % 99          (verbatim id, so case is significant)
 *   subnet      = 10.213.<index>.0/24          (one /24 per run, never the default's 240)
 *   address     = 10.213.<index>.10            (the hop: the backend's static address)
 *   ports       = 4173 + index*10, 8088 + index*10   (4183..5163 and 8098..9078)
 *   databases   = <backend>_<token>, <frontend>_<token>, <backend suite>_<token>
 *   volumes     = <project>_<volume suffix>, one per declared component
 *   project     = testenv-<token>-<index>      (Docker prefixes containers/network/volumes)
 *
 * THE NAMES THAT ARE THE PAIR'S — the database tokens, the volume suffixes and the profile
 * variable names that carry them — are DECLARED in `repositories/manifest.yaml` and read here
 * through `scripts/pair.mjs`; this file contains no product identifier. The emitted values are
 * therefore byte-identical to the ones this derivation always produced, which is the only
 * acceptable outcome: a database or volume name that moves under a running environment is a silent
 * break, not a refactor.
 *
 * `index` stays in `1..99` for a measured reason: the largest derived host port is 5163 and the
 * largest derived web port is 9078, so no derived port can ever be the human's 5434 (S10), and
 * the port blocks of two indices can never touch.
 *
 * The DATABASE token is the sanitized, lowercased id (`R1` and `r1` both yield `r1`) while the
 * index hashes the VERBATIM id, so those two ids are distinct runs with distinct projects,
 * subnets and ports that nevertheless derive the SAME database names. That is deliberate: it is
 * the collision `scripts/run-profile.mjs verify` must catch with a readable message when it compares
 * the rendered model against this derivation.
 *
 * ## The artifact directory: composed ONCE, and read from the world
 *
 * Two facts need the run's artifact directory and they need the SAME one:
 *
 *   - CREATION. The directory of a run that does not exist yet has to be NAMED before it can be
 *     created, so composition is unavoidable there — there is nothing to read yet.
 *   - READING. The directory of a run that DOES exist is a fact in the world, discovered by
 *     listing `artifacts/`.
 *
 * Composing it in every place that needs it is how those two become two truths about one run.
 * So the composition lives in ONE exported function ({@link artifactsPath}) and in no other file:
 * `scripts/run-profile` is the single derivation, and the two emitted values say which is which —
 * `RUN_ARTIFACTS_PATH` is the creation target, `RUN_ARTIFACTS` is the directory that EXISTS
 * (discovered by {@link artifactsDirectory} listing the parent, `""` when the run has produced
 * nothing yet, which is the normal state of a fresh run and of a fresh clone).
 *
 * ## The loud failures
 *
 * Two ids are refused outright instead of being mapped onto something safe: an id that sanitizes
 * to nothing (`---`), and the token the default lane owns (`test`/`TEST`, which would silently
 * derive the DEFAULT lane's database names). "Anything you cannot safely derive must FAIL LOUDLY
 * rather than silently fall back to the shared default" is the rule this module enforces at
 * derivation time, and `verifyModel` enforces it a second time on the RENDERED compose model,
 * before a container exists. Nothing here has a default database name.
 *
 * ## The container ports are DERIVED from the pair's own render, and there is no constant
 *
 * Only the PUBLISHED host side of a mapping moves with the run id; the CONTAINER side belongs to the
 * pair (one pair's frontend listens on 80, another's on 8080), so this module may not spell it. The
 * one derivation reads the target of each service's port mapping out of the rendered model — the
 * backend service's mapping and the frontend web service's mapping — and produces BOTH the three base
 * URLs (`derivedBaseUrls`) and the subjects `verifyModel` compares against them. One derivation feeds
 * the URL and the check, so the contradiction of enforcing one port and declaring another cannot
 * exist. A service whose mapping is unusable (none, a non-numeric target, or several mappings with no
 * single one published on this run's host port) is NOT MEASURED with its own sentence naming the
 * service — never a silent default and never a FAIL.
 *
 * `profile` therefore carries NO `*_BASE_URL` key: those URLs are underivable before a render. They are
 * derived inside `scripts/compose.sh` (the one compose door) from a throwaway discovery render, and
 * exported for the real command: `node scripts/run-profile.mjs --base-urls` reads that render on stdin
 * and prints the shell-eval-able assignments, or exits 1 with a sentence prefixed
 * `compose: NOT MEASURED: `.
 *
 * ## CLI
 *
 *   node scripts/run-profile.mjs --export        # `export K='V'` lines, for `eval`
 *   node scripts/run-profile.mjs --make          # `K := V` lines, for `$(eval)`
 *   node scripts/run-profile.mjs --json           # the profile as JSON
 *   node scripts/run-profile.mjs table [ID ...]   # the human-readable derived-value table
 *   node scripts/run-profile.mjs verify < model.json   # compare a rendered model to the profile
 *   node scripts/run-profile.mjs --base-urls < model.json   # the three derived URLs, for `eval`
 *
 * `verify` prints one `FAIL:` line per mismatched value and one `NOT MEASURED:` line per subject the
 * unusable mapping left unmeasured, and exits non-zero on any FAIL or NOT MEASURED.
 */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { pairView } from "./pair.mjs";

/** The id whose profile is the documented single-run stack. */
export const DEFAULT_RUN_ID = "default";

/** The repository root. The artifacts tree is READ relative to it, never spelled again. */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The one directory every run's output lives under. */
const ARTIFACTS_ROOT = "artifacts";

/** The database token the default lane owns; `RUN_ID=test` would derive its names. */
const RESERVED_TOKEN = "test";

/** One /24 per run, inside a range this host does not use (see the file header). */
const INDEX_MIN = 1;
const INDEX_MAX = 99;

/** The default lane's block, kept exactly as it always was. */
const DEFAULT_INDEX = 240;

/**
 * The prefix the compose door's refusal carries on stderr, and the one `doctor` keys on: one spelling,
 * so the door and the check that judges it cannot drift about what NOT MEASURED looks like.
 */
export const COMPOSE_NOT_MEASURED_PREFIX = "compose: NOT MEASURED: ";

/**
 * The target of ONE service's port mapping, read out of the rendered model.
 *
 * Selection, stated once: a service declaring exactly one mapping uses it; a service declaring several
 * resolves by the run's PUBLISHED host port; zero entries, a missing or non-numeric target, or several
 * mappings with no single one published on that port is NOT MEASURED with its own sentence naming the
 * service and why. There is no default: a port a pair did not declare is a port nobody measured.
 *
 * @param {object} model - `docker compose ... config --format json` output
 * @param {string} service - the rendered service whose mapping is read
 * @param {string|number} publishedPort - the run's derived PUBLISHED host port
 * @returns {{target?: number, notMeasured?: string}}
 */
function targetOfService(model, service, publishedPort) {
  const declared = model?.services?.[service]?.ports;
  const entries = Array.isArray(declared) ? declared : [];
  if (entries.length === 0) {
    return {
      notMeasured: `the container port of service '${service}' cannot be derived: the rendered model declares no port mapping for it`,
    };
  }
  let chosen;
  if (entries.length === 1) {
    chosen = entries[0];
  } else {
    const matches = entries.filter((entry) => String(entry?.published) === String(publishedPort));
    if (matches.length === 0) {
      return {
        notMeasured: `the container port of service '${service}' cannot be derived: it declares ${entries.length} port mappings and none is published on host port ${publishedPort}, so the target is ambiguous`,
      };
    }
    if (matches.length > 1) {
      return {
        notMeasured: `the container port of service '${service}' cannot be derived: ${matches.length} port mappings are published on host port ${publishedPort}, so the target is ambiguous`,
      };
    }
    chosen = matches[0];
  }
  const raw = chosen?.target;
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^\d+$/.test(text) || Number(text) <= 0) {
    return {
      notMeasured: `the container port of service '${service}' cannot be derived: its port mapping declares no numeric target (target is ${JSON.stringify(raw ?? null)})`,
    };
  }
  return { target: Number(text) };
}

/**
 * THE one derivation of the container ports, read out of the rendered model.
 *
 * @param {object} model - `docker compose ... config --format json` output
 * @param {Record<string, string|number>} p - the run's profile (the PUBLISHED host ports are its values)
 * @param {object} [pair] - the pair's vocabulary; read from the manifest when absent
 * @returns {{backendTarget: number|undefined, frontendTarget: number|undefined,
 *            backendSentence: string|null, frontendSentence: string|null, notMeasured: string[]}}
 */
export function deriveContainerPorts(model, p, pair = undefined) {
  const view = pair ?? pairView();
  const backend = view.byName.backend;
  const frontend = view.byName.frontend;
  const backendPort = targetOfService(model, backend.service, p.RUN_BACKEND_PORT);
  const frontendPort = targetOfService(model, frontend.webService, p.RUN_WEB_PORT);
  const notMeasured = [backendPort.notMeasured, frontendPort.notMeasured].filter((sentence) => sentence !== undefined);
  return {
    backendTarget: backendPort.target,
    frontendTarget: frontendPort.target,
    backendSentence: backendPort.notMeasured ?? null,
    frontendSentence: frontendPort.notMeasured ?? null,
    notMeasured,
  };
}

/**
 * The three base URLs, built from the SAME derivation the checks read.
 *
 * The hop is the backend's BOUND address and the backend's derived container target; both public and
 * E2E base URLs name the frontend web service — the service the mapping belongs to — and its derived
 * target. When either mapping is unusable the answer carries the derivation's sentences and NO URL: an
 * invented port would be the false statement this derivation exists to remove.
 *
 * @param {object} model - `docker compose ... config --format json` output
 * @param {Record<string, string|number>} p - the run's profile
 * @param {object} [pair] - the pair's vocabulary; read from the manifest when absent
 * @returns {{notMeasured: string[], RUN_INGEST_BASE_URL?: string, RUN_PUBLIC_BASE_URL?: string, RUN_E2E_BASE_URL?: string}}
 */
export function derivedBaseUrls(model, p, pair = undefined) {
  const view = pair ?? pairView();
  const frontend = view.byName.frontend;
  const ports = deriveContainerPorts(model, p, view);
  if (ports.backendSentence !== null || ports.frontendSentence !== null) {
    return { notMeasured: ports.notMeasured };
  }
  const publicBaseUrl = `http://${frontend.webService}:${ports.frontendTarget}`;
  return {
    notMeasured: [],
    RUN_INGEST_BASE_URL: `http://${p.RUN_BACKEND_ADDRESS}:${ports.backendTarget}`,
    RUN_PUBLIC_BASE_URL: publicBaseUrl,
    RUN_E2E_BASE_URL: publicBaseUrl,
  };
}

/** FNV-1a over the verbatim id: small, dependency-free, and stable across Node versions. */
function fnv1a(value) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * The database/project token for an id: lowercase, `[^a-z0-9]` collapsed to `_`, trimmed and
 * capped so `<prefix>_<token>` stays a legal Postgres identifier.
 */
function tokenOf(raw, pair) {
  const token = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24)
    .replace(/_+$/g, "");
  if (token === "") {
    throw new Error(
      `RUN_ID '${raw}' cannot be derived: it sanitizes to an empty token, so no database, project or subnet can be named after it. Use letters or digits.`,
    );
  }
  if (token === RESERVED_TOKEN) {
    const owned = pair.components.map((component) => `${component.database}_${RESERVED_TOKEN}`).join(" / ");
    throw new Error(
      `RUN_ID '${raw}' is reserved: it would derive ${owned}, the names the default single-run lane owns. Pick another id.`,
    );
  }
  return token;
}

/**
 * THE canonical form of a run's artifact directory — and the ONLY place this path is composed.
 *
 * Creation and reading need one value, not two: a run that does not exist yet has to be named
 * before it can be created (composition is unavoidable there), and a run that DOES exist is
 * discovered by listing `artifacts/`. If both composed the name themselves there would be no
 * single fact to compare, which is exactly the defect this function closes.
 *
 * Never compose this path anywhere else: take `RUN_ARTIFACTS_PATH` (creation target) or
 * `RUN_ARTIFACTS` (the directory that exists) from {@link profile} instead. Appending a further
 * subpath to one of those values — `${RUN_ARTIFACTS_PATH}/scenario-status.json` — is NOT a second
 * derivation and is expected.
 *
 * @param {string} runId - the run identity; unset/empty/`default` is the single-run alias.
 * @param {string} project - that run's compose project (`RUN_PROJECT`).
 * @returns {string} the artifacts directory, relative to the repository root.
 */
export function artifactsPath(runId, project) {
  const id = String(runId ?? "").trim();
  return id === "" || id === DEFAULT_RUN_ID ? ARTIFACTS_ROOT : `${ARTIFACTS_ROOT}/${project}`;
}

/**
 * The derived directory, and whether it EXISTS — answered by LISTING its parent, never by
 * assuming that a composed path is a real one.
 *
 * A missing directory is not an error and not a red: it is a run that has not produced anything
 * yet, which is the normal state of a fresh run (and of a fresh clone, where `artifacts/` is
 * gitignored output).
 *
 * @param {string} runId
 * @param {string} project
 * @param {{root?: string}} [options] - `root` defaults to this repository; a scratch tree is how
 *   the rule is asserted without writing into the real one.
 * @returns {{path: string, exists: boolean}}
 */
export function artifactsDirectory(runId, project, { root = REPO_ROOT } = {}) {
  const target = artifactsPath(runId, project);
  const parent = path.posix.dirname(target);
  const name = path.posix.basename(target);
  let listed = [];
  try {
    listed = readdirSync(path.join(root, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    listed = [];
  }
  return { path: target, exists: listed.includes(name) };
}

/**
 * The full derived profile for one run identity.
 *
 * @param {string} [runId] - `RUN_ID`; unset/empty/`default` is the single-run alias.
 * @param {object} [pair] - the pair's vocabulary; read from the manifest when absent.
 * @param {{root?: string}} [options] - the tree `artifacts/` is listed in (defaults here).
 * @returns {Record<string, string|number>} every value the stack interpolates.
 */
export function profile(runId = undefined, pair = undefined, options = {}) {
  const view = pair ?? pairView();
  const backend = view.byName.backend;
  const frontend = view.byName.frontend;
  const raw = (runId ?? "").trim();
  const isDefault = raw === "" || raw === DEFAULT_RUN_ID;

  const token = isDefault ? RESERVED_TOKEN : tokenOf(raw, view);
  const index = isDefault ? DEFAULT_INDEX : INDEX_MIN + (fnv1a(raw) % (INDEX_MAX - INDEX_MIN + 1));
  const id = isDefault ? DEFAULT_RUN_ID : raw;
  const project = isDefault ? "testenv" : `testenv-${token}-${index}`;
  const subnet = `10.213.${index}.0/24`;
  const address = `10.213.${index}.10`;
  // One volume per declared component, under the variable the manifest names for it: the VALUE is
  // derived from the project, the NAME is the pair's and is declared rather than typed here.
  const volumes = Object.fromEntries(view.components.map((component) => [component.volumeKey, `${project}_${component.dataVolume}`]));
  const directory = artifactsDirectory(id, project, options);

  return {
    RUN_ID: id,
    RUN_TOKEN: token,
    RUN_INDEX: index,
    RUN_PROJECT: project,
    RUN_NETWORK: `${project}_testnet`,
    RUN_SUBNET: subnet,
    RUN_BACKEND_ADDRESS: address,
    // PUBLISHED host ports: only the host side moves with the run id. The CONTAINER ports are NOT
    // spelled here — each one is derived from the pair's rendered port-mapping target by
    // `deriveContainerPorts`. The default lane keeps the two documented host ports literally (they
    // predate the index block); every other run takes its own block, so no derived port equals the default's.
    RUN_BACKEND_PORT: isDefault ? 4173 : 4173 + index * 10,
    RUN_WEB_PORT: isDefault ? 8088 : 8088 + index * 10,
    RUN_BACKEND_DB: `${backend.database}_${token}`,
    RUN_FRONTEND_DB: `${frontend.database}_${token}`,
    RUN_SUITE_DB: `${backend.suiteDatabase}_${token}`,
    // NO `*_BASE_URL` HERE: the three base URLs name a CONTAINER port, and a container port is a fact
    // of the pair's rendered model that does not exist before a render. They are derived by
    // `derivedBaseUrls` from that render, inside `scripts/compose.sh`, and never defaulted here.
    // Docker prefixes a project's volumes with the project name; named here so the run's shell can
    // export them for `scripts/compose.sh` (`scripts/run-profile.sh`) and so the `down` recipe can
    // name the two volumes it keeps.
    ...volumes,
    // Host-side derived state: the corpus/workspace mount, the provider-mode file, the miss
    // diagnostics and the artifact directory. Two runs must not share a corpus.
    RUN_WORKDIR: isDefault ? "workdir" : `workdir/${project}`,
    // The artifact directory in its TWO honest forms, both derived by the one function above:
    //   RUN_ARTIFACTS      — READ: the directory that exists on disk. `""` when the run has not
    //                        produced anything yet: that is the normal case, not an error.
    //   RUN_ARTIFACTS_PATH — the derived CREATION target. Creation and writes use this one;
    //                        reading the output of a completed run uses RUN_ARTIFACTS.
    RUN_ARTIFACTS: directory.exists ? directory.path : "",
    RUN_ARTIFACTS_PATH: directory.path,
  };
}

// ---------------------------------------------------------------------------------------
// Verification of the RENDERED model
// ---------------------------------------------------------------------------------------

/** The `environment` map of one rendered service, or undefined when the service is absent. */
function envOf(model, name) {
  return model?.services?.[name]?.environment;
}

/** Database name a DSN targets, or undefined. */
function dbOf(dsn) {
  if (typeof dsn !== "string" || dsn.trim() === "") return undefined;
  try {
    return new URL(dsn).pathname.replace(/^\//, "");
  } catch {
    return undefined;
  }
}

/**
 * Compare a rendered compose model against the derived profile.
 *
 * Every check is one derived value, so a failure names the field that did not go through the
 * derivation. Absent lane services are a FAILURE (the model must contain the stack); absent
 * TIER services are skipped, because the lane render does not carry the `tiers` profile, so a
 * lane render has none of them to compare.
 *
 * Port-dependent subjects (both services' published host ports, the frontend's
 * `INGEST_API_BASE_URL` and `PUBLIC_BASE_URL`) are compared against the container targets derived
 * from the SAME rendered model. When a service's mapping is unusable those subjects cannot be looked
 * at, so they land in `notMeasured` with the derivation's own sentence — never as a FAIL and never
 * as an invented default.
 *
 * @param {object} model - `docker compose ... config --format json` output.
 * @param {Record<string, string|number>} p - the profile to compare against.
 * @returns {{problems: string[], notMeasured: string[]}} one entry per mismatched value and one per
 *   subject the unusable mapping left unmeasured; both empty means the model is the derivation.
 */
export function verifyModel(model, p, pair = undefined) {
  const view = pair ?? pairView();
  const backend = view.byName.backend;
  const frontend = view.byName.frontend;
  const problems = [];
  const notMeasured = [];
  const markNotMeasured = (sentence) => {
    if (sentence !== null && !notMeasured.includes(sentence)) notMeasured.push(sentence);
  };
  const check = (label, actual, expected) => {
    if (actual === undefined) {
      problems.push(`${label} is ABSENT from the rendered model (expected ${JSON.stringify(expected)})`);
      return;
    }
    if (String(actual) !== String(expected)) {
      problems.push(`${label} is ${JSON.stringify(String(actual))}, but RUN_ID=${p.RUN_ID} derives ${JSON.stringify(String(expected))}`);
    }
  };

  check("compose project name", model?.name, p.RUN_PROJECT);
  check("testnet subnet", model?.networks?.testnet?.ipam?.config?.[0]?.subnet, p.RUN_SUBNET);
  check(
    `${backend.service} ipv4_address (the hop: it must be the address the backend binds)`,
    model?.services?.[backend.service]?.networks?.testnet?.ipv4_address,
    p.RUN_BACKEND_ADDRESS,
  );

  // ---- databases and DSNs ---------------------------------------------------------
  check(`${backend.databaseService}.POSTGRES_DB`, envOf(model, backend.databaseService)?.POSTGRES_DB, p.RUN_BACKEND_DB);
  check(`${frontend.databaseService}.POSTGRES_DB`, envOf(model, frontend.databaseService)?.POSTGRES_DB, p.RUN_FRONTEND_DB);
  check(`${backend.migrateService}.DATABASE_URL database`, dbOf(envOf(model, backend.migrateService)?.DATABASE_URL), p.RUN_BACKEND_DB);
  for (const key of backend.databaseUrlKeys) {
    check(`${backend.service}.${key} database`, dbOf(envOf(model, backend.service)?.[key]), p.RUN_BACKEND_DB);
  }
  for (const key of backend.suiteDatabaseUrlKeys) {
    check(`${backend.service}.${key} database`, dbOf(envOf(model, backend.service)?.[key]), p.RUN_SUITE_DB);
  }
  for (const key of frontend.databaseUrlKeys) {
    check(`${frontend.service}.${key} database`, dbOf(envOf(model, frontend.service)?.[key]), p.RUN_FRONTEND_DB);
  }
  // ---- the port-dependent subjects, against the container ports DERIVED from this model ---
  const ports = deriveContainerPorts(model, p, view);
  const published = (service, target) => {
    const entry = (model?.services?.[service]?.ports ?? []).find((port) => String(port.target) === String(target));
    return entry === undefined ? undefined : String(entry.published);
  };
  if (ports.backendSentence !== null) {
    markNotMeasured(ports.backendSentence);
  } else {
    check(
      `${frontend.service}.INGEST_API_BASE_URL`,
      envOf(model, frontend.service)?.INGEST_API_BASE_URL,
      `http://${p.RUN_BACKEND_ADDRESS}:${ports.backendTarget}`,
    );
    check(`${backend.service} published host port`, published(backend.service, ports.backendTarget), p.RUN_BACKEND_PORT);
  }
  if (ports.frontendSentence !== null) {
    markNotMeasured(ports.frontendSentence);
  } else {
    check(
      `${frontend.service}.PUBLIC_BASE_URL`,
      envOf(model, frontend.service)?.PUBLIC_BASE_URL,
      `http://${frontend.webService}:${ports.frontendTarget}`,
    );
    check(`${frontend.webService} published host port`, published(frontend.webService, ports.frontendTarget), p.RUN_WEB_PORT);
  }

  // ---- the workspace the corpus lives in -------------------------------------------
  const workMount = (model?.services?.[backend.service]?.volumes ?? []).find((volume) => volume.target === "/work");
  if (workMount === undefined) {
    problems.push(`${backend.service} has no /work mount; the corpus would not be run-scoped`);
  } else if (!String(workMount.source ?? "").replace(/\\/g, "/").endsWith(`/${p.RUN_WORKDIR}`)) {
    problems.push(`${backend.service} /work is ${JSON.stringify(workMount.source)}, but RUN_ID=${p.RUN_ID} derives ${JSON.stringify(p.RUN_WORKDIR)}`);
  }

  // ---- the run label the cross-run assertion enumerates siblings by -----------------
  check(
    `${backend.databaseService} label testenv.run.id`,
    model?.services?.[backend.databaseService]?.labels?.["testenv.run.id"],
    p.RUN_ID,
  );

  // ---- tier services, when the model carries the `tiers` profile -------------------
  const tierServices = ["backend-unit", "backend-db", "cross-repo", "backend-packaging", "suite-db-provision"];
  const present = tierServices.filter((name) => model?.services?.[name] !== undefined);
  if (present.length > 0 && present.length !== tierServices.length) {
    problems.push(`the tier profile is partially rendered (${present.length}/${tierServices.length} services)`);
  }
  for (const name of present) {
    const environment = envOf(model, name) ?? {};
    check(`${name}.SUITE_DATABASE`, environment.SUITE_DATABASE, p.RUN_SUITE_DB);
    check(`${name}.STACK_DATABASE`, environment.STACK_DATABASE, p.RUN_BACKEND_DB);
    for (const key of backend.suiteDatabaseUrlKeys) {
      check(`${name}.${key} database`, dbOf(environment[key]), p.RUN_SUITE_DB);
    }
  }

  return { problems, notMeasured };
}

// ---------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------

/** `export K='V'` lines for `eval "$(… --export)"`. */
function asExport(p) {
  return Object.entries(p)
    .map(([key, value]) => `export ${key}='${String(value).replace(/'/g, `'\\''`)}'`)
    .join("\n");
}

/**
 * ONE line of `K=V` pairs, `|`-separated, for a Makefile.
 *
 * `$(shell …)` collapses newlines to spaces, so a multi-line dump cannot be `$(eval)`-ed. One
 * line of pairs can: `$(foreach kv,$(subst |, ,$(PROFILE)),$(eval $(kv)))`.
 */
function asMake(p) {
  return Object.entries(p)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join("|");
}

/**
 * The derived-value table (Z1): one row per value, printed, never typed by hand.
 *
 * `RUN_PROJECT` carries an ANNOTATION because its value is a Docker project label and nothing
 * else: it is the sanitized form (docker accepts only `[a-z0-9_-]` in a project name), so it is
 * NOT the directory name and must never be read as one. The variable keeps its name — consumers
 * bind it — and the ROW says what it is. `RUN_ARTIFACTS` and `RUN_ARTIFACTS_PATH` are annotated
 * for the same reason: one is read from disk, the other is the creation target. The three base URLs
 * have no row: they are underivable before a render, so `profile()` does not carry them.
 */
const TABLE_ROWS = [
  ["RUN_PROJECT", "docker project label (NOT a directory name)"],
  ["RUN_NETWORK", ""],
  ["RUN_SUBNET", ""],
  ["RUN_BACKEND_ADDRESS", ""],
  ["RUN_BACKEND_PORT", ""],
  ["RUN_WEB_PORT", ""],
  ["RUN_BACKEND_DB", ""],
  ["RUN_FRONTEND_DB", ""],
  ["RUN_SUITE_DB", ""],
  ["RUN_WORKDIR", ""],
  ["RUN_ARTIFACTS", "read on disk (empty when the run has not produced one)"],
  ["RUN_ARTIFACTS_PATH", "derived creation target"],
];

function asTable(profiles, pair = undefined) {
  const view = pair ?? pairView();
  // One row per declared volume, in the order the manifest declares the components, inserted right
  // after the last database row so the volume names sit beside the names they are built from.
  const anchor = TABLE_ROWS.findIndex(([key]) => key === "RUN_SUITE_DB") + 1;
  const rows = [
    ...TABLE_ROWS.slice(0, anchor),
    ...view.components.map((component) => [component.volumeKey, ""]),
    ...TABLE_ROWS.slice(anchor),
  ];
  const width = Math.max(...rows.map(([key]) => key.length));
  const noteWidth = Math.max(...rows.map(([, note]) => note.length));
  const columns = profiles.map((p) => String(p.RUN_ID).padEnd(10));
  const lines = [];
  lines.push(`${"derived values".padEnd(width + noteWidth + 4)}  ${columns.join("  ")}`.trimEnd());
  lines.push(`${"-".repeat(width)}  ${"-".repeat(noteWidth)}  ${profiles.map(() => "-".repeat(10)).join("  ")}`.trimEnd());
  for (const [key, note] of rows) {
    const cells = profiles.map((p) => String(p[key]).padEnd(10));
    lines.push(`${key.padEnd(width)}  ${note.padEnd(noteWidth)}  ${cells.join("  ")}`.trimEnd());
  }
  return lines.join("\n");
}

async function main(argv) {
  const [command = "--export", ...rest] = argv;
  // ONE read of the pair's declaration per invocation, shared by the table, the profile and the
  // verification, so two of them can never disagree about a name.
  const pair = pairView();

  if (command === "table") {
    // `table` with no ids prints the run this shell would use; explicit ids let one command
    // show TWO runs side by side, which is the disjointness proof.
    const ids = rest.length > 0 ? rest : [process.env.RUN_ID];
    console.log(asTable(ids.map((id) => profile(id, pair)), pair));
    return 0;
  }

  if (command === "verify") {
    const p = profile(process.env.RUN_ID, pair);
    const raw = readFileSync(0, "utf8");
    let model;
    try {
      model = JSON.parse(raw);
    } catch {
      console.error("FAIL: probe unreadable — the rendered compose model is not JSON");
      return 1;
    }
    const { problems, notMeasured } = verifyModel(model, p, pair);
    for (const problem of problems) console.log(`FAIL: ${problem}`);
    for (const sentence of notMeasured) console.log(`NOT MEASURED: ${sentence}`);
    if (problems.length === 0 && notMeasured.length === 0) {
      console.log(
        `run-profile: OK — the rendered model IS RUN_ID=${p.RUN_ID} (project ${p.RUN_PROJECT}, subnet ${p.RUN_SUBNET}, ports ${p.RUN_BACKEND_PORT}/${p.RUN_WEB_PORT}, databases ${p.RUN_BACKEND_DB}/${p.RUN_FRONTEND_DB}/${p.RUN_SUITE_DB})`,
      );
      return 0;
    }
    console.error(
      problems.length > 0
        ? `run-profile: ${problems.length} rendered value(s) do not come from the derivation for RUN_ID=${p.RUN_ID}; nothing may be started. Every compose invocation must go through scripts/compose.sh.`
        : `run-profile: ${notMeasured.length} subject(s) could NOT be measured for RUN_ID=${p.RUN_ID}; nothing may be started. Every compose invocation must go through scripts/compose.sh.`,
    );
    return 1;
  }

  const p = profile(process.env.RUN_ID, pair);
  if (command === "--base-urls") {
    // THE DISCOVERY DOOR of `scripts/compose.sh`: one rendered model on stdin, the three derived base
    // URLs out as shell-eval-able assignments. A subject nobody could measure is exit 1 with the
    // door's own prefix, so the compose call aborts with THIS sentence and never starts anything.
    const raw = readFileSync(0, "utf8");
    let model;
    try {
      model = JSON.parse(raw);
    } catch {
      console.error(`${COMPOSE_NOT_MEASURED_PREFIX}the discovery render could not be read as a compose model (it is not JSON)`);
      return 1;
    }
    const urls = derivedBaseUrls(model, p, pair);
    if (urls.notMeasured.length > 0) {
      console.error(`${COMPOSE_NOT_MEASURED_PREFIX}${urls.notMeasured.join("; ")}`);
      return 1;
    }
    console.log(
      asExport({
        RUN_INGEST_BASE_URL: urls.RUN_INGEST_BASE_URL,
        RUN_PUBLIC_BASE_URL: urls.RUN_PUBLIC_BASE_URL,
        RUN_E2E_BASE_URL: urls.RUN_E2E_BASE_URL,
      }),
    );
  } else if (command === "--json") console.log(JSON.stringify(p, null, 2));
  else if (command === "--make") console.log(asMake(p));
  else if (command === "--export") console.log(asExport(p));
  else {
    console.error(`usage: run-profile.mjs [--export|--make|--json|--base-urls|table [RUN_ID...]|verify] (got '${command}')`);
    return 2;
  }
  return 0;
}

// Only run the CLI when executed, so the module stays importable by the test and by verify.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`run-profile: ${error.message}`);
      process.exit(1);
    });
}
