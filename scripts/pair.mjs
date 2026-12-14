#!/usr/bin/env node
/**
 * @file scripts/pair.mjs
 * @description THE PAIR AS DATA: the manifest reader, and the vocabulary a swap RE-AUTHORS.
 *
 * ## The rule this file exists to make possible
 *
 * `repositories/manifest.yaml` has always declared WHICH code this environment tests (`path`, `ref`,
 * `require_clean`, `packages`). It did not declare what the code is CALLED, so the CORE — the
 * derivation, the compose entry point, the doctor, the isolation assertions, the collector — wrote
 * the products' own names into itself: a database token, a volume suffix, a host-port variable, a
 * service key, a DSN environment variable. Those literals are the leak
 * `scripts/agnosticism.mjs` measures, and the honest fix is not to rename them (the emitted values
 * must not move: a database or volume name that changes under a running environment is a silent
 * break) but to DECLARE them, once, where the pair is already declared, and READ them.
 *
 * So the manifest gained a vocabulary, and this module is its one reader:
 *
 *   lane / collector            which containers `up` starts, and which ones the collector logs
 *   <component>.service         its application container
 *   <component>.database_service / .migrate_service / .web_service   its other containers
 *   <component>.builds          the services built FROM its tree (packages: from a subtree)
 *   <component>.database        the token its per-run database is named after (`<token>_<run>`)
 *   <component>.suite_database  the same for a suite database
 *   <component>.data_volume     the docker volume's name suffix
 *   <component>.volume_key      the profile variable that carries that volume
 *   <component>.port_env        the host-port variable the compose include interpolates …
 *   <component>.port_from       … and the profile value that fills it
 *   <component>.database_url_keys / .suite_database_url_keys
 *                               the env keys whose DSN must name that database
 *   <component>.postgres_user_env
 *                               the Postgres role variable that component's env file declares
 *
 * A component's NAME is its ROLE: `backend` is the product under test, `frontend` is the driver.
 * The core may address those two roles — that is what "backend" and "frontend" mean in every
 * comment in this repository — while no product IDENTIFIER is written anywhere but here.
 *
 * ## Why the failure is loud and late
 *
 * The parser refuses an unknown key BY NAME (a manifest, not a DSL, exactly as before) and refuses
 * a value of the wrong shape. It does NOT require the vocabulary, because the provenance block is
 * readable from a manifest that declares only `path` and `ref` — but every consumer that needs a
 * name goes through `pairView()`, which refuses a component that does not declare the field it
 * asked for, naming the component and the field. A missing name is never defaulted: a default is
 * how the shared default database fallback used to hide.
 *
 * ## CLI
 *
 *   node scripts/pair.mjs --shell      # `PAIR_…='…'` assignments for `eval` in a shell script
 *   node scripts/pair.mjs --json       # the normalized view, as a document
 *
 * `--shell` deliberately does not `export`: these are values a script uses to NAME something it
 * passes on, not variables it hands to a container, so they do not belong in a command's
 * environment contract (`config/env-allowlist.yaml`).
 *
 * Exit: 0 the declaration was read; 1 it could not be read or is incomplete; 2 usage.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolvePairPath } from "./pack.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * WHERE the manifest is: asked of the descriptor, on every call, and never typed here.
 *
 * `pack.yaml` declares the pair manifest for the `manifest` role, so a pair that moves the file
 * edits ONE line of its own descriptor — and no core script has to learn the name. A literal here
 * would be the silent break the indirection exists to remove: the file would move, every command
 * would keep reading the old location, and nothing would say so.
 *
 * The door is the JOINED one (`resolvePairPath`), not the declaration: the manifest lives under the
 * pair root the descriptor declares, so a pair at `pairs/<name>` answers
 * `pairs/<name>/repositories/manifest.yaml` and a pair at the repository root answers exactly what it
 * answered before. Taking the declared string and joining this repository's root onto it was the
 * half-finished step: it resolves the DESCRIPTOR's spelling, never the pair root the descriptor names.
 *
 * The answer is ABSOLUTE, joined against the tree that was measured, because every consumer of
 * `loadManifest()` reads a file and a relative declaration would resolve against the caller's cwd.
 *
 * @param {{root?: string, paths?: string[]}} [options] `load()`'s own options, so a test measures a
 *   scratch tree instead of this repository.
 * @returns {string} the declared manifest path, absolute
 */
export function defaultManifest({ root = ROOT, paths } = {}) {
  return path.resolve(root, resolvePairPath("manifest", { root, paths }));
}

/**
 * The manifest this repository ships, unless `REPO_MANIFEST` names another one.
 *
 * AN IMPORT-TIME SNAPSHOT, and never the decision. `loadManifest()` asks the descriptor on EVERY
 * call (`file` → `REPO_MANIFEST` → {@link defaultManifest}) and never reads this constant, which is
 * what makes a MOVED pair answer its moved path; the snapshot exists for the importers that want the
 * path itself (`scripts/scenario.test.mjs` hands it straight back to `loadManifest`).
 *
 * RESOLVED INSIDE {@link importSnapshot}, ON PURPOSE. The REFUSAL belongs to the CALL: `main()`
 * turns a thrown Error into one `pair: <sentence>` line, and a throw HERE would escape at MODULE TOP
 * LEVEL — before that catch exists — so the CLI would print a stack trace where the house shape is a
 * sentence naming its subject. A descriptor that cannot answer therefore leaves this constant
 * `undefined` and the module still loads: nothing is claimed, and every consumer that needs the path
 * goes through `loadManifest()` and receives the refusal there, in the shape it must have. The two
 * inputs that reach it are the ones a move produces — the manifest moved with the descriptor not yet
 * updated, and a tree with no index — so this is a real branch and not a defensive flourish.
 */
export const DEFAULT_MANIFEST = importSnapshot();

/** {@link defaultManifest} for the import-time snapshot, with the refusal DEFERRED to the call. */
function importSnapshot(options) {
  try {
    return defaultManifest(options);
  } catch {
    return undefined;
  }
}

/** The list-valued component keys: every other key is a scalar. */
const LIST_KEYS = new Set(["packages", "builds", "database_url_keys", "suite_database_url_keys"]);

/** The only keys a component may declare. A manifest, not a DSL: unknown keys are an error. */
export const COMPONENT_KEYS = new Set([
  "path",
  "ref",
  "require_clean",
  "packages",
  "note",
  // THE PAIR'S VOCABULARY. Declared, so the core reads it instead of writing it.
  "service",
  "database_service",
  "migrate_service",
  "web_service",
  "builds",
  "database",
  "suite_database",
  "data_volume",
  "volume_key",
  "port_env",
  "port_from",
  "database_url_keys",
  "suite_database_url_keys",
  "postgres_user_env",
]);

/** Top-level keys, in the order a reader meets them. */
export const TOP_LEVEL_KEYS = new Set(["version", "lane", "collector", "components"]);

/**
 * The fields `pairView()` normalizes, as `[manifestKey, viewField]`. One table, so a field cannot
 * exist in the reader and be forgotten by the view.
 */
const FIELDS = [
  ["path", "path"],
  ["ref", "ref"],
  ["require_clean", "requireClean"],
  ["note", "note"],
  ["packages", "packages"],
  ["builds", "builds"],
  ["service", "service"],
  ["database_service", "databaseService"],
  ["migrate_service", "migrateService"],
  ["web_service", "webService"],
  ["database", "database"],
  ["suite_database", "suiteDatabase"],
  ["data_volume", "dataVolume"],
  ["volume_key", "volumeKey"],
  ["port_env", "portEnv"],
  ["port_from", "portFrom"],
  ["database_url_keys", "databaseUrlKeys"],
  ["suite_database_url_keys", "suiteDatabaseUrlKeys"],
  ["postgres_user_env", "postgresUserEnv"],
];

/** The fields a component cannot be derived without, as `[viewField, manifestKey, why]`. */
const REQUIRED_FIELDS = [
  ["service", "service", "the service key of its application container"],
  ["database", "database", "the token its per-run database is named after"],
  ["dataVolume", "data_volume", "the name suffix of its docker volume"],
  ["volumeKey", "volume_key", "the profile variable that carries that volume"],
];

// ---------------------------------------------------------------------------------------
// The manifest
// ---------------------------------------------------------------------------------------

/** Drop a trailing `#` comment, leaving `#` inside a value alone (no value here needs one). */
function stripComment(line) {
  const index = line.search(/(^|\s)#/);
  return index === -1 ? line : line.slice(0, index);
}

function splitKey(content, where) {
  const match = /^([A-Za-z_][A-Za-z0-9_-]*):(?:\s+(.*))?$/.exec(content);
  if (match === null) {
    throw new Error(`${where}: '${content}' is not a 'key: value' line. This file is a manifest: 'version', 'lane', 'collector', 'components', and one block per component.`);
  }
  return { key: match[1], rest: match[2] ?? "" };
}

/** A scalar (string, boolean, or an inline `[a, b]` list) — the whole value vocabulary here. */
function scalar(raw, where) {
  const value = raw.trim();
  if (value === "") return "";
  const quoted = /^'(.*)'$/.exec(value) ?? /^"(.*)"$/.exec(value);
  if (quoted !== null) return quoted[1];
  const list = /^\[(.*)\]$/.exec(value);
  if (list !== null) return list[1].split(",").map((entry) => scalar(entry, where)).filter((entry) => entry !== "");
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}

/**
 * Parse the manifest. Deliberately a narrow reader for the shape this file declares: top-level
 * `version`, `lane`, `collector` and `components`, component names at 2 spaces, their keys at 4.
 * Anything else is an error naming the line, because a silent misread is exactly what a
 * declaration must not allow.
 *
 * @param {string} text - the file's contents.
 * @param {string} [source] - path or `<manifest>`, used in error messages.
 * @returns {{version: number, lane: string[], collector: string[], components: Record<string, object>}}
 */
export function parseManifest(text, source = "<manifest>") {
  const manifest = { version: undefined, lane: [], collector: [], components: {} };
  let inComponents = false;
  let component = null;

  text.split(/\r?\n/).forEach((rawLine, index) => {
    const where = `${source}:${index + 1}`;
    const line = stripComment(rawLine);
    if (line.trim() === "") return;
    const indent = /^\s*/.exec(line)[0].length;
    const content = line.trim();

    if (indent === 0) {
      const { key, rest } = splitKey(content, where);
      if (!TOP_LEVEL_KEYS.has(key)) {
        throw new Error(`${where}: unknown top-level key '${key}'. This file is a manifest, not a DSL: it declares 'version', 'lane', 'collector', 'components' and nothing else.`);
      }
      if (key === "version") {
        manifest.version = Number(scalar(rest, where));
        inComponents = false;
        component = null;
        return;
      }
      if (key === "lane" || key === "collector") {
        const list = scalar(rest, where);
        if (!Array.isArray(list)) {
          throw new Error(`${where}: '${key}' must be an inline list of service keys, in report order (got ${JSON.stringify(list)}).`);
        }
        manifest[key] = list;
        inComponents = false;
        component = null;
        return;
      }
      if (rest.trim() !== "") {
        throw new Error(`${where}: 'components' takes no value; it is a block of component names.`);
      }
      inComponents = true;
      component = null;
      return;
    }

    if (!inComponents) throw new Error(`${where}: indented content before 'components:'.`);

    if (indent === 2) {
      const name = content.replace(/:\s*$/, "");
      if (!/^[a-z][a-z0-9-]*$/.test(name) || !content.endsWith(":")) {
        throw new Error(`${where}: '${content}' is not a component name (a lowercase identifier followed by ':').`);
      }
      if (manifest.components[name] !== undefined) throw new Error(`${where}: component '${name}' is declared twice.`);
      component = { name };
      manifest.components[name] = component;
      return;
    }

    if (indent !== 4) {
      throw new Error(`${where}: unexpected indentation (${indent} spaces). A component's keys sit at 4 spaces.`);
    }
    if (component === null) throw new Error(`${where}: '${content}' is not inside a component.`);

    const { key, rest } = splitKey(content, where);
    if (!COMPONENT_KEYS.has(key)) {
      throw new Error(
        `${where}: '${component.name}.${key}' is not a component key. A component declares ${[...COMPONENT_KEYS].join(", ")} and nothing else.`,
      );
    }
    const value = scalar(rest, where);
    if (LIST_KEYS.has(key)) {
      if (!Array.isArray(value)) {
        throw new Error(`${where}: '${component.name}.${key}' must be an inline list, e.g. [a, b] (got ${JSON.stringify(value)}).`);
      }
      component[key] = value;
      return;
    }
    if (Array.isArray(value)) {
      throw new Error(`${where}: '${component.name}.${key}' is a single value, not a list.`);
    }
    component[key] = value;
  });

  if (manifest.version !== 1) {
    throw new Error(`${source}: unsupported manifest version ${JSON.stringify(manifest.version)}; this environment reads version 1.`);
  }
  const names = Object.keys(manifest.components);
  if (names.length === 0) throw new Error(`${source}: no components declared; the manifest names what this environment tests.`);
  for (const name of names) {
    const declared = manifest.components[name];
    if (typeof declared.path !== "string" || !path.isAbsolute(declared.path)) {
      throw new Error(`${source}: component '${name}' needs an ABSOLUTE 'path' (got ${JSON.stringify(declared.path)}).`);
    }
    if (typeof declared.ref !== "string" || declared.ref.trim() === "") {
      throw new Error(`${source}: component '${name}' needs a 'ref' (a branch name or a commit sha).`);
    }
    if (declared.require_clean !== undefined && typeof declared.require_clean !== "boolean") {
      throw new Error(`${source}: component '${name}'.require_clean must be true or false.`);
    }
  }
  return manifest;
}

/**
 * Read the manifest from `REPO_MANIFEST` (tests, unusual layouts) or the descriptor's declaration.
 *
 * THREE answers, in this order, and the order is the contract:
 *
 *   1. the `file` the caller named;
 *   2. `REPO_MANIFEST` — the seam `scripts/certify.mjs` hands its children, so a resolution that
 *      pre-empted it would be a regression;
 *   3. {@link defaultManifest} — the path `pack.yaml` declares for the `manifest` role, resolved
 *      NOW against `options`' tree.
 *
 * A descriptor that cannot answer refuses in `scripts/pack.mjs`'s own sentence, naming the role,
 * the class and the declaration; a manifest that cannot be parsed is refused by `parseManifest` by
 * component and key. Neither arrives as an empty view.
 */
export function loadManifest(file, { root = ROOT, paths } = {}) {
  const chosen = file || process.env.REPO_MANIFEST || defaultManifest({ root, paths });
  const resolved = path.resolve(chosen);
  return { ...parseManifest(readFileSync(resolved, "utf8"), resolved), path: resolved };
}

// ---------------------------------------------------------------------------------------
// The view: the pair's vocabulary, normalized, with every missing field refused by name
// ---------------------------------------------------------------------------------------

function refuse(source, componentName, key, why) {
  return new Error(`${source}: component '${componentName}' must declare '${key}' — ${why}. Nothing is defaulted: a name this environment cannot read is a name it must not invent.`);
}

/**
 * Normalize a loaded manifest into the facts the core reads.
 *
 * @param {object} [manifest] - from `loadManifest()` (the default) or a probe.
 * @returns {{lane: string[], collector: string[], components: object[], byName: Record<string, object>, ports: {name: string, from: string}[]}}
 */
export function pairView(manifest = loadManifest()) {
  const source = manifest.path === undefined ? "<manifest>" : manifest.path;
  const components = [];

  for (const [name, declared] of Object.entries(manifest.components)) {
    const entry = { name };
    for (const [key, field] of FIELDS) {
      const value = declared[key];
      if (value === undefined) {
        // A list field is always iterable: an absent `packages:` is an empty list, never undefined.
        if (LIST_KEYS.has(key)) entry[field] = [];
        continue;
      }
      entry[field] = LIST_KEYS.has(key) ? [...value] : value;
    }
    for (const [field, key, why] of REQUIRED_FIELDS) {
      if (typeof entry[field] === "string" && entry[field].trim() !== "") continue;
      throw refuse(source, name, key, why);
    }
    if ((entry.portEnv === undefined) !== (entry.portFrom === undefined)) {
      throw new Error(`${source}: component '${name}' declares 'port_env' and 'port_from' together or not at all: the export name and the value it carries are one fact.`);
    }
    components.push(entry);
  }

  const byName = Object.fromEntries(components.map((entry) => [entry.name, entry]));
  const ports = components.filter((entry) => entry.portEnv !== undefined).map((entry) => ({ name: entry.portEnv, from: entry.portFrom }));

  // `parseManifest` always produces both lists; a hand-built probe may omit them, and an omitted
  // list is an EMPTY list here. The consumer decides whether an empty lane is acceptable, and the
  // doctor refuses it rather than reporting a lane of zero services as green.
  return {
    lane: Array.isArray(manifest.lane) ? [...manifest.lane] : [],
    collector: Array.isArray(manifest.collector) ? [...manifest.collector] : [],
    components,
    byName,
    ports,
  };
}

// ---------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------

/** `PAIR_<NAME>_<FIELD>='value'` assignments: what a shell script needs, and nothing more. */
function asShell(view) {
  const lines = [];
  const emit = (key, value) => {
    const text = Array.isArray(value) ? value.join(" ") : String(value);
    if (text === "") return;
    lines.push(`${key}='${text.replace(/'/g, `'\\''`)}'`);
  };
  emit("PAIR_LANE", view.lane);
  emit("PAIR_COLLECTOR", view.collector);
  emit("PAIR_PORTS", view.ports.map((port) => `${port.name}=${port.from}`));
  for (const component of view.components) {
    const prefix = `PAIR_${component.name.toUpperCase().replace(/-/g, "_")}`;
    for (const [, field] of FIELDS) {
      if (field === "path" || field === "ref" || field === "requireClean" || field === "note") continue;
      if (component[field] === undefined) continue;
      emit(`${prefix}_${field.replace(/[A-Z]/g, (character) => `_${character}`).toUpperCase()}`, component[field]);
    }
  }
  return lines.join("\n");
}

function main(argv) {
  const [command = "--shell", ...rest] = argv;
  if (rest.length > 0) {
    console.error(`pair: unexpected argument '${rest[0]}'`);
    return 2;
  }
  if (command !== "--shell" && command !== "--json") {
    console.error(`usage: pair.mjs [--shell|--json] (got '${command}')`);
    return 2;
  }
  const view = pairView();
  if (command === "--json") {
    console.log(JSON.stringify(view, null, 2));
    return 0;
  }
  const text = asShell(view);
  if (text !== "") console.log(text);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`pair: ${error.message}`);
    process.exitCode = 1;
  }
}
