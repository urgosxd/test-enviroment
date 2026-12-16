#!/usr/bin/env node
/**
 * @file scripts/doctor.mjs
 * @description IS THIS PAIR APT TO BE RUN? — one read-only answer, in four groups, three words.
 *
 * ## The question, and the defect it removes
 *
 * A badly declared pair does not fail at the declaration today: it fails INSIDE compose, and the human
 * has to read a docker error to discover that a role never resolved. So this program asks the question
 * BEFORE anything starts, and it answers with the human's own three words:
 *
 *   * `APT` — every check PASSED;
 *   * `NOT APT` — at least one check FAILED, and every failure NAMES the declaration that did not
 *     resolve (the role and the path as the descriptor wrote them, the include as the yaml spells it,
 *     the ref and the commit the checkout is actually at);
 *   * `NOT MEASURED` — no failure, but at least one check could not be looked at, and the report says
 *     WHICH and WHY. «I could not look» is not «there is nothing there», and a doctor that reports APT
 *     on an unread pair is worse than no doctor. This repository has paid for that mistake twice.
 *
 * Precedence is declared, not incidental: one FAILED gives `NOT APT`; else one unmeasured gives
 * `NOT MEASURED`; else `APT`. `NOTE` is the fourth LABEL and never a fourth verdict — a dirty component
 * is reported with the words LOCAL-ONLY, because a record made over a dirty tree describes bytes nobody
 * can check out, and it is not inapt.
 *
 * ## READ-ONLY, and it is a construction rather than a promise
 *
 * Nothing is started and nothing is written. Two places make that true instead of claimed:
 *
 *   * the render goes through `scripts/compose.sh` — the ONE compose door — with
 *     `TESTENV_COMPOSE_RENDER_ONLY=1` ALWAYS in the child environment, which is the mode that skips the
 *     door's only filesystem write (`workdir/<run>/{sources,misses}`). It is never conditional and is
 *     never retried without it: a retry without the mode would silently create the run's host state as
 *     a side effect of checking that nothing would be created;
 *   * `docker info --format '{{.ServerVersion}}'` is the ONE docker call that is not a compose call, and
 *     it reads a version and nothing else. It is declared here and on the verb's page, because a probe
 *     a reader cannot enumerate is a probe they have to take on trust.
 *
 * ## The four groups, and what each check is allowed to say
 *
 * DECLARATIONS — the descriptor through `scripts/pack.mjs`'s own `load()` (its problems are one FAIL
 * line EACH, quoted verbatim: they already name class, path and role); then every declared path, where
 * ABSENT is a failure and UNREADABLE is NOT MEASURED; then the `include:` block of the declared
 * `compose-file`, each `path:` and `env_file:` resolved RELATIVE TO THE FILE THAT DECLARES IT, because
 * that is what compose does with an included file.
 *
 * COMPONENTS — the manifest, read by `scripts/pair.mjs`'s own reader; then four facts per component:
 * the clone exists, the declared ref EXISTS in it, the checkout is AT that ref, and whether the tree is
 * dirty. A detached HEAD is NORMAL here and is never a failure: a pinned component is legitimately
 * detached. And then a FIFTH, distinct line (S15): the image tag this component's bytes would produce —
 * `<head12>-<diff16>-<untracked12>`, the WHOLE tree identity, untracked content included, DERIVED through
 * `scripts/image-freshness.mjs`'s `stampOf` and `scripts/image-tag.mjs`'s `tagOf`, never read from the
 * environment — and whether an image carries it. Present is a PASS naming the image identity; ABSENT is a
 * NOTE saying NOT BUILT YET, because an unbuilt image is not an inapt pair; and a tag nobody could derive,
 * a daemon nobody could reach or a compose include that names no repository are NOT MEASURED, with the
 * reason. That line is PASS, NOTE or NOT MEASURED and has no way to reach NOT APT.
 *
 * CASE — the pair's case directory holds at least one case file (the names are printed), and each case
 * reaches the lane through `TESTENV_LANE`, which is the contract the pair's own `AGENTS.md` states. A
 * directory nobody could list is NOT an empty one.
 *
 * RUNTIME — only if it can be measured: the daemon answers a version, and the resolved model renders.
 * Both are NOT MEASURED with the reason when they cannot be reached, never a silent pass. Then two more
 * checks judge WHAT `up` WILL ACTUALLY DO against that rendered model, and neither reimplements a rule:
 * the rendered JSON model (`scripts/compose.sh config --format json`, with the render-only mode always on
 * the child environment) is fed to `scripts/lane-services.mjs`'s own `deriveUpPlan` — the exact
 * derivation `up` runs — so `addressable` FAILS when the pair's manifest declares a lane entry the render
 * does not declare, naming BOTH sides, and PASSES naming any lane service the render says declares no
 * `healthcheck` and any rendered service outside the lane; and the SAME model goes to
 * `scripts/run-profile.mjs`'s own `profile`/`verifyModel`, so `model-profile` FAILS when the model is not
 * the derivation for this run id, listing each failing subject — and is NOT MEASURED, with the
 * derivation's sentence, when a service's port mapping is unusable, because the container port those
 * subjects compare against is a fact of the render itself. The `render` check is NOT MEASURED too when
 * the compose door refuses with that same sentence (`compose: NOT MEASURED: …`), while it stays a FAIL
 * for any other render failure.
 *
 * ## One computation, two renderings
 *
 * {@link diagnose} runs every check ONCE and returns the checks, the counts, the verdict and the text
 * lines it built. {@link renderText} and {@link renderJson} only FORMAT that result: a `--json` that
 * re-read the trees would be a second answer to one question, and the two could disagree.
 *
 * ## CLI
 *
 *   node scripts/doctor.mjs            the report, then the verdict
 *   node scripts/doctor.mjs --json     the same checks, machine-readably, and nothing else on stdout
 *
 * Exit: 0 APT, 1 NOT APT or NOT MEASURED, 2 misuse (an unknown argument) with NOTHING measured.
 */

import { spawnSync } from "node:child_process";
import { accessSync, constants, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The CASE constants come from the lane's own library: the pair's case directory and the suffix that
// makes one file a case rather than a document are DECLARED there, and a second spelling here would be
// a second answer to "which files does this pair run".
import { CASE_SUFFIX, PAIR_SCENARIOS_DIRECTORY } from "../scenarios/lib/lane.mjs";
// THE TREE IDENTITY OF AN IMAGE IS DERIVED, and both halves come from the modules that already own
// them: `stampOf` computes a component's current stamp (`scripts/image-freshness.mjs` derives the
// values the compose render exports as `STAMP_<COMPONENT>_TAG`), and `tagOf` turns that stamp into the
// `<head12>-<diff16>-<untracked12>` grammar (`scripts/image-tag.mjs`), which names the WHOLE tree
// identity, untracked content included. A second derivation here would be a second answer to "which
// bytes is this image", and the tag and the render could disagree.
import { stampOf } from "./image-freshness.mjs";
import { serviceKeyOf, tagOf, UNIDENTIFIED_TREE_TAG } from "./image-tag.mjs";
// THE UP PLAN IS DERIVED BY THE MODULE `up` ITSELF RUNS: `deriveUpPlan` is the one rule that says what
// `up` starts and which of those services it can address, and a second copy here would be a doctor that
// judges something other than what the run path will do.
import { deriveUpPlan } from "./lane-services.mjs";
import { load as loadPack } from "./pack.mjs";
import { pairView, parseManifest } from "./pair.mjs";
// THE MODEL GATE IS `scripts/run-profile.mjs`'s OWN: `profile` derives this run's values and `verifyModel`
// compares the rendered model against them; nothing here re-implements a single comparison. The
// container ports those comparisons use are derived from the SAME rendered model, so a service whose
// port mapping is unusable leaves them NOT MEASURED with the derivation's own sentence — never FAIL.
import { COMPOSE_NOT_MEASURED_PREFIX, profile, verifyModel } from "./run-profile.mjs";
import { parseYamlLite } from "./yaml-lite.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The four labels a check may carry, and the three words a VERDICT may be. */
export const PASS = "PASS";
export const FAIL = "FAIL";
export const NOT_MEASURED = "NOT MEASURED";
export const NOTE = "NOTE";

export const APT = "APT";
export const NOT_APT = "NOT APT";
export const UNMEASURED = "NOT MEASURED";

/** The groups, in the order a reader reads them. The id is the JSON's `group`, the heading the page's. */
export const GROUPS = Object.freeze([
  { id: "declarations", heading: "DECLARATIONS" },
  { id: "components", heading: "COMPONENTS" },
  { id: "case", heading: "CASE" },
  { id: "runtime", heading: "RUNTIME" },
]);

/**
 * THE ONE DOCKER CALL THAT IS NOT A COMPOSE CALL, spelled once because it is a claim about this
 * program's whole footprint: it reads the daemon's version and starts nothing.
 */
export const DOCKER_PROBE = Object.freeze(["info", "--format", "{{.ServerVersion}}"]);

/** The mode that makes the compose door read-only, and the environment name is the door's own. */
export const RENDER_ONLY_ENV = "TESTENV_COMPOSE_RENDER_ONLY";

/** The environment spelling of `--json`, honoured when the flag is absent (the CLI passes it). */
export const JSON_ENV = "DOCTOR_JSON";

/** How many lines of the child's stderr a failed render quotes: enough to name the role never resolved. */
export const RENDER_STDERR_LINES = 4;

// ---------------------------------------------------------------------------------------
// Small readers: one sentence per failure, and the states that are NOT failures
// ---------------------------------------------------------------------------------------

/** The first line of anything: a refusal is one sentence, and a stack is not a refusal. */
function firstLine(value) {
  const text = String(value ?? "");
  const line = text.split("\n").find((entry) => entry.trim() !== "");
  return (line ?? "").trim();
}

/** "There is nothing here" as opposed to "nobody could look": the distinction the whole verb turns on. */
function isAbsent(error) {
  return error?.code === "ENOENT" || error?.code === "ENOTDIR";
}

/** How a parsed value is described, so a shape refusal names the shape it found. */
function shapeOf(value) {
  if (value === undefined) return "no value at all (the key is absent)";
  if (value === "") return 'the string ""';
  if (typeof value === "string") return `the string ${JSON.stringify(value)}`;
  if (Array.isArray(value)) return "a list";
  if (value === null) return "null";
  return `a ${typeof value}`;
}

/** The readers this process uses when it is NOT injected. Every one of them is a seam for the tests. */
function readers(io) {
  return {
    run: io.run ?? ((command, args = [], options = {}) => spawnSync(command, args, { encoding: "utf8", ...options })),
    readFile: io.readFile ?? ((file) => readFileSync(file, "utf8")),
    stat: io.stat ?? ((target) => statSync(target)),
    // The mode follows the KIND of thing declared: a directory needs `R_OK | X_OK` to be looked
    // inside, and a regular file needs `R_OK` alone — `X_OK` on a data file would refuse a perfectly
    // readable pair, which is the exact false refusal this check must never produce.
    accessRead:
      io.accessRead ??
      ((target) => {
        const info = statSync(target);
        accessSync(target, info.isDirectory() ? constants.R_OK | constants.X_OK : constants.R_OK);
      }),
    readdir: io.readdir ?? ((directory) => readdirSync(directory, { withFileTypes: true })),
    // THE TREE IDENTITY is a seam like every reader above: the tests pin a tag without depending on the
    // sha a fixture repository happened to get, and the derivation itself is `image-freshness.mjs`'s.
    stamp: io.stamp ?? ((definition, resolved) => stampOf(definition, resolved)),
  };
}

/**
 * THE REPOSITORIES a component's image tag hangs off, read out of the pair's own compose includes.
 *
 * The pair's `image:` lines are the ONLY place the repository names are spelled, so they are read and
 * never guessed: a line is a candidate only when it is `image:` whose value is
 * `repository:${STAMP_<COMPONENT>_TAG…}` with NO fallback (the shape the includes use, which is what
 * makes the tag the image's NAME rather than a suggestion). The variable prefix is derived from the
 * component by the ONE rule `scripts/image-tag.mjs` declares, so the spelling of a hyphenated component
 * cannot drift between the render and this reader.
 *
 * A component with no such line answers an EMPTY list, and the caller reports the bare tag and says the
 * repositories were not named rather than inventing one.
 *
 * @param {string} component the manifest's component name
 * @param {string[]} files the include files the declarations group already resolved, absolute
 * @param {(file: string) => string} readFile the injected reader
 * @returns {string[]} the repository names, in the order the includes spell them, without repetition
 */
function repositoriesFor(component, files, readFile) {
  const wanted = `STAMP_${serviceKeyOf(component)}_TAG`;
  const found = [];
  for (const file of files) {
    let text;
    try {
      text = readFile(file);
    } catch {
      // An include nobody could read was already reported by the declarations group. This reader does
      // not turn it into a second failure, and it does not invent a repository for it either.
      continue;
    }
    for (const line of String(text).split("\n")) {
      const match = /^\s*image:\s*["']?([A-Za-z0-9][A-Za-z0-9._/-]*):\$\{([A-Za-z0-9_]+)(?::[?-][^}]*)?\}/.exec(line);
      if (match === null || match[2] !== wanted) continue;
      if (!found.includes(match[1])) found.push(match[1]);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------------------
// The diagnosis: every check, exactly once
// ---------------------------------------------------------------------------------------

/**
 * Run every check and answer the checks, the counts, the verdict and the report's own lines.
 *
 * ONE computation, TWO renderings: the returned `checks` are what `--json` prints, and `lines` is what a
 * human reads. Neither rendering may re-read a tree, and the verdict is computed from the checks ALONE,
 * so the two can never disagree.
 *
 * @param {{root: string, env: Record<string, string|undefined>}} input where to measure, and the
 *   environment the pair selector and the render read
 * @param {{run: Function, readFile: Function, stat: Function, accessRead: Function, readdir: Function}} io
 *   every reader, so a case can drive components and runtime without a checkout, a daemon or a compose file
 * @param {string[]} [lines] the report's lines, appended to (owned by the caller, like `citation`'s block)
 * @returns {{verdict: string, pair: object, counts: object, checks: object[], lines: string[]}}
 */
export function diagnose(input, io, lines = []) {
  const root = input.root;
  const env = input.env ?? {};

  const headings = new Map(GROUPS.map((group) => [group.id, group.heading]));
  const checks = [];
  let currentGroup = null;
  const add = (group, id, verdict, subject, detail, extra) => {
    if (group !== currentGroup) {
      if (lines.length > 0) lines.push("");
      lines.push(headings.get(group) ?? group.toUpperCase());
      currentGroup = group;
    }
    // A CHECK MAY CARRY FACTS BESIDE ITS SENTENCE (S15): the image tag, the repositories it was read
    // from and whether an image carries it are ADDED to the five keys every check has and never replace
    // them, so `--json` stays a projection of the same computation instead of a second reading.
    checks.push(extra === undefined ? { group, id, verdict, subject, detail } : { group, id, verdict, subject, detail, ...extra });
    lines.push(`${verdict.padEnd(NOT_MEASURED.length)} ${id} — ${detail}`);
  };

  lines.push("doctor — is this pair apt to be run?");

  // ---------------------------------------------------------------------------------
  // DECLARATIONS — the descriptor, its declared paths, and the includes of its compose file
  // ---------------------------------------------------------------------------------
  let pack = null;
  try {
    pack = loadPack(root, { env });
  } catch (error) {
    // S13: the selector or the descriptor refused, so NOTHING below is a measurement — never a red.
    add(
      "declarations",
      "descriptor",
      NOT_MEASURED,
      "pack.yaml",
      `the pair could not be selected or its descriptor could not be read, so NO declaration was measured: ${firstLine(error)}`,
    );
  }

  if (pack !== null) {
    lines.push(`pair: ${pack.descriptor.pairRoot} — chosen by ${pack.descriptor.pairSource}`);
    if (pack.problems.length > 0) {
      // ONE LINE PER PROBLEM, verbatim: the strings `load()` returns already name class, path and role,
      // and a re-worded one would send the reader to a different line of a different file.
      for (const problem of pack.problems) add("declarations", "descriptor", FAIL, "the descriptor", problem);
    } else {
      const declaredPaths = pack.classes.reduce((total, klass) => total + klass.entries.length, 0);
      add(
        "declarations",
        "descriptor",
        PASS,
        pack.descriptor.located,
        `${pack.descriptor.located} declares ${pack.classes.length} class(es) and ${declaredPaths} declared path(s), and every one resolves to a tracked path of the pair`,
      );
    }

    const absent = [];
    const unreadable = [];
    const readable = [];
    for (const klass of pack.classes) {
      for (const entry of klass.entries) {
        const anchored = entry.joined;
        const absolute = path.resolve(root, anchored);
        const declaration = `the declared path "${entry.path}" (role "${entry.role}", class "${klass.id}")`;
        let info;
        try {
          info = io.stat(absolute);
        } catch (error) {
          if (isAbsent(error)) {
            absent.push(anchored);
            add("declarations", "declared-paths", FAIL, anchored, `${declaration} resolves to ${anchored}, which does not exist (${firstLine(error)})`);
          } else {
            unreadable.push(anchored);
            add(
              "declarations",
              "declared-paths",
              NOT_MEASURED,
              anchored,
              `${anchored} — ${declaration} — exists but cannot be read (${firstLine(error)}), so what it holds was NOT measured: «I could not look» is not «there is nothing there»`,
            );
          }
          continue;
        }
        try {
          io.accessRead(absolute);
        } catch (error) {
          unreadable.push(anchored);
          add(
            "declarations",
            "declared-paths",
            NOT_MEASURED,
            anchored,
            `${anchored} — ${declaration} — exists but cannot be read (${firstLine(error)}), so what it holds was NOT measured: «I could not look» is not «there is nothing there»`,
          );
          continue;
        }
        readable.push(`${anchored}${info?.isDirectory?.() ? "/" : ""}`);
      }
    }
    if (absent.length === 0 && unreadable.length === 0 && readable.length > 0) {
      add("declarations", "declared-paths", PASS, "every declared path", `${readable.length} declared path(s) resolve and are readable: ${readable.join(", ")}`);
    }
  } else {
    add("declarations", "declared-paths", NOT_MEASURED, "every declared path", "the descriptor could not be selected, so no declared path was looked at");
  }

  // THE INCLUDES: resolved against the directory of the file that DECLARES them, because that is what
  // compose does with an included file — the pair's own AGENTS.md says so, and resolving them against
  // this checkout would look for the pair's files inside the core.
  const entries = pack === null ? [] : pack.classes.flatMap((klass) => klass.entries);
  // The include files the declarations group RESOLVED, kept because the components group reads the
  // `image:` lines out of them (S15): a repository name is spelled in the pair's compose include and
  // nowhere else, so the file already proven readable is the file that is read — and one that could not
  // be resolved is not handed over as an empty one.
  const includePathFiles = [];
  const composeEntry = entries.find((entry) => entry.role === "compose-file");
  if (composeEntry === undefined) {
    add(
      "declarations",
      "compose-includes",
      NOT_MEASURED,
      "compose-file",
      pack === null
        ? "the descriptor could not be selected, so the pair's compose file was not looked at"
        : `the descriptor claims no "compose-file" role, so no include of the pair's compose file was looked at`,
    );
  } else {
    const composeRelative = composeEntry.joined;
    const composeAbsolute = path.resolve(root, composeRelative);
    let composeText = null;
    try {
      composeText = io.readFile(composeAbsolute);
    } catch (error) {
      if (isAbsent(error)) {
        add("declarations", "compose-includes", FAIL, composeRelative, `the declared compose file ${composeRelative} does not exist (${firstLine(error)}), so no include was measured`);
      } else {
        add("declarations", "compose-includes", NOT_MEASURED, composeRelative, `the declared compose file ${composeRelative} exists but cannot be read (${firstLine(error)}), so no include was measured`);
      }
    }
    if (composeText !== null) {
      let document = null;
      try {
        document = parseYamlLite(composeText, composeRelative);
      } catch (error) {
        add("declarations", "compose-includes", FAIL, composeRelative, `the declared compose file ${composeRelative} does not parse (${firstLine(error)}), so no include in it was measured`);
      }
      if (document !== null) {
        const includes = document.include;
        if (includes === undefined) {
          add("declarations", "compose-includes", PASS, composeRelative, `the declared compose file ${composeRelative} declares no "include:" block, so it has no include to resolve`);
        } else if (!Array.isArray(includes)) {
          add("declarations", "compose-includes", FAIL, composeRelative, `the declared compose file ${composeRelative} declares "include:" as ${shapeOf(includes)}, and a list of "- path:" items is required`);
        } else {
          const owner = path.dirname(composeAbsolute);
          const ownerRelative = path.dirname(composeRelative);
          const resolved = [];
          let everyOneResolved = true;
          for (const item of includes) {
            const declared = [];
            if (typeof item?.path === "string" && item.path.trim() !== "") declared.push({ kind: "path", value: item.path });
            else {
              everyOneResolved = false;
              add("declarations", "compose-includes", FAIL, "include", `an item of "include:" in ${composeRelative} carries no "path:" (it is ${shapeOf(item?.path)}), so nothing could be resolved for it`);
            }
            const envFiles = item?.env_file === undefined ? [] : Array.isArray(item.env_file) ? item.env_file : [item.env_file];
            for (const envFile of envFiles) declared.push({ kind: "env_file", value: envFile });

            for (const { kind, value } of declared) {
              const absolute = path.resolve(owner, String(value));
              let info;
              try {
                info = io.stat(absolute);
              } catch (error) {
                everyOneResolved = false;
                if (isAbsent(error)) {
                  add(
                    "declarations",
                    "compose-includes",
                    FAIL,
                    String(value),
                    `the include's ${kind} "${value}" (declared in ${composeRelative}, resolved relative to ${ownerRelative}/) is ${absolute}, which does not exist (${firstLine(error)})`,
                  );
                } else {
                  add(
                    "declarations",
                    "compose-includes",
                    NOT_MEASURED,
                    String(value),
                    `the include's ${kind} "${value}" (declared in ${composeRelative}) is ${absolute}, and it exists but cannot be read (${firstLine(error)}), so what it holds was NOT measured`,
                  );
                }
                continue;
              }
              try {
                io.accessRead(absolute);
              } catch (error) {
                everyOneResolved = false;
                add(
                  "declarations",
                  "compose-includes",
                  NOT_MEASURED,
                  String(value),
                  `the include's ${kind} "${value}" (declared in ${composeRelative}) is ${absolute}, and it exists but cannot be read (${firstLine(error)}), so what it holds was NOT measured`,
                );
                continue;
              }
              resolved.push(`${kind} ${value}${info?.isDirectory?.() ? "/" : ""}`);
              // ONLY an include's `path:` is a file that can carry an `image:` line; an `env_file` does not.
              if (kind === "path") includePathFiles.push(absolute);
            }
          }
          if (everyOneResolved && resolved.length > 0) {
            add("declarations", "compose-includes", PASS, composeRelative, `every include of ${composeRelative} resolves relative to ${ownerRelative}/: ${resolved.join(", ")}`);
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------
  // THE ONE DOCKER PROBE — asked HERE, reported under RUNTIME
  //
  // The COMPONENTS group needs to know whether the daemon can answer BEFORE it may ask it about an
  // image (S15), and asking twice would be two probes for one question. So it is asked once, here, and
  // its line is printed where a reader expects it: under RUNTIME, below.
  // ---------------------------------------------------------------------------------
  let dockerWhy = null;
  let dockerVerdict = PASS;
  let dockerDetail = "";
  {
    const probe = io.run("docker", [...DOCKER_PROBE], {});
    if (probe?.error) {
      dockerWhy = firstLine(probe.error.message);
      dockerVerdict = NOT_MEASURED;
      dockerDetail = `the docker CLI could not be run, so the daemon was NOT probed: ${dockerWhy}`;
    } else if ((probe?.status ?? 1) !== 0) {
      dockerWhy = firstLine(probe?.stderr) || `docker info exited ${probe?.status}`;
      dockerVerdict = NOT_MEASURED;
      dockerDetail = `docker info --format '{{.ServerVersion}}' answered ${probe?.status}, so the daemon is NOT reachable: ${dockerWhy}`;
    } else {
      const version = String(probe?.stdout ?? "").trim();
      dockerDetail = `docker info --format '{{.ServerVersion}}' answered ${version === "" ? "no version at all" : version} — the ONE docker call that is not a compose call, and it starts nothing`;
    }
  }

  // ---------------------------------------------------------------------------------
  // COMPONENTS — the manifest, then four facts per component
  // ---------------------------------------------------------------------------------
  let manifest = null;
  let manifestRelative = null;
  const manifestEntry = entries.find((entry) => entry.role === "manifest");
  if (manifestEntry === undefined) {
    add(
      "components",
      "manifest",
      NOT_MEASURED,
      "the manifest",
      pack === null
        ? "the descriptor could not be selected, so no component was looked at"
        : `the descriptor claims no "manifest" role, so no manifest was read and no component was looked at`,
    );
  } else {
    manifestRelative = manifestEntry.joined;
    const manifestAbsolute = path.resolve(root, manifestRelative);
    let manifestText = null;
    try {
      manifestText = io.readFile(manifestAbsolute);
    } catch (error) {
      if (isAbsent(error)) {
        add("components", "manifest", FAIL, manifestRelative, `the declared manifest ${manifestRelative} does not exist (${firstLine(error)}), so no component was measured`);
      } else {
        add("components", "manifest", NOT_MEASURED, manifestRelative, `the declared manifest ${manifestRelative} exists but cannot be read (${firstLine(error)}), so no component was measured`);
      }
    }
    if (manifestText !== null) {
      try {
        manifest = parseManifest(manifestText, manifestRelative);
      } catch (error) {
        // A declared manifest that will not parse is a FAILURE of the declaration, and the reader's own
        // sentence names the component and the key, so it is quoted rather than summarised.
        add("components", "manifest", FAIL, manifestRelative, `the declared manifest ${manifestRelative} cannot be used: ${firstLine(error)}`);
        manifest = null;
      }
    }
  }

  if (manifest !== null) {
    const names = Object.keys(manifest.components).sort();
    add("components", "manifest", PASS, manifestRelative, `the declared manifest ${manifestRelative} declares ${names.length} component(s): ${names.join(", ")}`);

    /**
     * S15 — THE SECOND COMPONENT FACT: the image tag this component's bytes would produce, and whether
     * an image carries it.
     *
     * The tag is DERIVED, never read. `scripts/image-freshness.mjs`'s `stampOf` computes the tree
     * identity and `scripts/image-tag.mjs`'s `tagOf` turns it into `<head12>-<diff16>-<untracked12>`, the
     * WHOLE tree identity — untracked content included — in the same one computation the compose render
     * exports as `STAMP_<COMPONENT>_TAG`. Reading that variable from the environment instead would be
     * reading the Makefile's exports, which S13 forbids for the same reason it forbids `PAIR_*`: an
     * unset variable would print a confident wrong answer about a pair nobody looked at.
     *
     * The REPOSITORY comes from the pair's own compose include, because that is the only place the
     * repository names are spelled; when none can be read, the bare tag is reported and the repositories
     * are named as NOT NAMED — never guessed.
     *
     * An image that is not here is NOT BUILT YET, which is not inapt. So this line is PASS, NOTE or
     * NOT MEASURED, and there is no branch in it that can reach NOT APT: a pair whose images are unbuilt
     * is a pair nothing has built yet, not a pair that is wrongly declared.
     */
    const imageLine = (name, directory) => {
      let stamp;
      try {
        stamp = io.stamp({ component: name, mode: "working-tree", tree: () => ({ dir: directory, kind: "repo" }) }, { mode: "working-tree" });
      } catch (error) {
        add("components", "image", NOT_MEASURED, name, `component "${name}": the tree identity this image tag would be derived from could not be computed (${firstLine(error)}), so whether an image carries it was NOT measured`, { tag: null, repositories: [], exists: null });
        return;
      }
      if (stamp?.status !== "ok") {
        add("components", "image", NOT_MEASURED, name, `component "${name}": the image tag could not be derived — ${stamp?.reason ?? "the stamp reported no reason"} — so whether an image carries the tag this tree would produce was NOT measured`, { tag: null, repositories: [], exists: null });
        return;
      }
      const tag = tagOf(stamp);
      if (tag === UNIDENTIFIED_TREE_TAG) {
        add("components", "image", NOT_MEASURED, name, `component "${name}": tree identity ${stamp.head}/${stamp.diff} is not a usable tag (it answers ${UNIDENTIFIED_TREE_TAG}), so no image name could be formed and whether one exists was NOT measured`, { tag: null, repositories: [], exists: null });
        return;
      }
      const repositories = repositoriesFor(name, includePathFiles, io.readFile);
      if (dockerWhy !== null) {
        // INHERITED, NOT INVENTED: the daemon already failed to answer, so this check does not spawn.
        add("components", "image", NOT_MEASURED, name, `component "${name}": the image tag ${tag} could not be looked for — the docker probe that gates it could not be measured (${dockerWhy}), so whether an image carries it was NOT measured`, { tag, repositories, exists: null });
        return;
      }
      if (repositories.length === 0) {
        add("components", "image", NOT_MEASURED, name, `component "${name}": the image tag ${tag} was derived, but the pair's compose include names NO repository for it, so the image identity could not be formed and whether an image carries that tag was NOT measured — the repositories were NOT NAMED, and none was guessed`, { tag, repositories: [], exists: null });
        return;
      }
      const door = path.join(root, "scripts", "image-door.sh");
      const present = [];
      const absent = [];
      const unaskable = [];
      for (const repository of repositories) {
        const reference = `${repository}:${tag}`;
        // THE ONE IMAGE DOOR, one reference at a time: `id` exits 0 for an image that is here and
        // refuses a name no image carries. A boolean made of `docker image inspect` here would be a
        // second way to look at an image, which is the defect the door exists to remove.
        const answer = io.run(door, ["id", reference], {});
        if (answer?.error) {
          unaskable.push(`${reference} (${firstLine(answer.error.message)})`);
          continue;
        }
        const status = answer?.status ?? 1;
        if (status === 0) present.push(reference);
        else if (status === 2) absent.push(reference);
        else unaskable.push(`${reference} (${firstLine(answer?.stderr) || `the door answered ${status}`})`);
      }
      if (unaskable.length > 0) {
        add("components", "image", NOT_MEASURED, name, `component "${name}": the image tag ${tag} could not be looked for through ${door} for ${unaskable.join(", ")}, so whether an image carries it was NOT measured`, { tag, repositories, exists: null });
        return;
      }
      if (absent.length === 0) {
        add("components", "image", PASS, name, `component "${name}": this tree's image tag ${tag} is CARRIED by ${present.join(", ")} — asked one reference at a time through ${door}, so the image those bytes produce is already built`, { tag, repositories, exists: true });
        return;
      }
      const built = present.length === 0 ? "" : ` (built: ${present.join(", ")})`;
      add("components", "image", NOTE, name, `component "${name}": the image tag ${tag} is NOT BUILT YET — no image carries ${absent.join(", ")} on this host${built}, asked one reference at a time through ${door}, and an unbuilt image is NOT INAPT: nothing about this pair's declaration is missing, the bytes have simply not been built yet`, { tag, repositories, exists: false });
    };

    for (const name of names) {
      const component = manifest.components[name];
      const relativeDirectory = String(component.path);

      // (a) the clone exists, and is a directory.
      let cloneInfo = null;
      try {
        cloneInfo = io.stat(relativeDirectory);
      } catch (error) {
        if (isAbsent(error)) {
          add("components", "clone", FAIL, name, `component "${name}" declares ${relativeDirectory}, which does not exist (${firstLine(error)})`);
        } else {
          add("components", "clone", NOT_MEASURED, name, `component "${name}" declares ${relativeDirectory}, which exists but cannot be read (${firstLine(error)}), so its git state was NOT measured`);
        }
      }
      if (cloneInfo !== null && !cloneInfo?.isDirectory?.()) {
        add("components", "clone", FAIL, name, `component "${name}" declares ${relativeDirectory}, which is not a directory`);
        cloneInfo = null;
      }
      if (cloneInfo === null) {
        imageLine(name, relativeDirectory);
        continue;
      }

      const git = (...args) => io.run("git", ["-C", relativeDirectory, ...args], {});

      // (b) the declared ref EXISTS in that clone: `cat-file -e <ref>^{commit}`, the ONE question that
      // distinguishes a ref nobody can resolve from a checkout that drifted.
      const catFile = git("cat-file", "-e", `${component.ref}^{commit}`);
      if (catFile?.error) {
        add("components", "ref", NOT_MEASURED, name, `component "${name}": git could not be run in ${relativeDirectory} (${firstLine(catFile.error.message)}), so whether its ref exists was NOT measured`);
      } else if ((catFile?.status ?? 1) !== 0) {
        add("components", "ref", FAIL, name, `component "${name}" declares the ref ${component.ref}, and ${relativeDirectory} holds no such commit (git cat-file -e ${component.ref}^{commit} answered ${catFile?.status}: ${firstLine(catFile?.stderr) || "no output"})`);
      } else {
        add("components", "ref", PASS, name, `component "${name}": the declared ref ${component.ref} exists in ${relativeDirectory}`);
      }

      // (c) the checkout is AT that ref. A detached HEAD is NORMAL — a pinned component is detached by
      // construction — so this compares SHAs and never asks which branch a checkout is on.
      const head = git("rev-parse", "HEAD");
      if (head?.error) {
        add("components", "checkout", NOT_MEASURED, name, `component "${name}": git could not be run in ${relativeDirectory} (${firstLine(head.error.message)}), so whether the checkout is at its ref was NOT measured`);
      } else if ((head?.status ?? 1) !== 0) {
        add("components", "checkout", NOT_MEASURED, name, `component "${name}": git rev-parse HEAD answered ${head?.status} in ${relativeDirectory} (${firstLine(head?.stderr) || "no output"}), so whether the checkout is at its ref was NOT measured`);
      } else {
        const answered = String(head?.stdout ?? "").trim();
        const at = answered === component.ref || answered.startsWith(component.ref);
        if (at) {
          add("components", "checkout", PASS, name, `component "${name}" is checked out at its declared ref ${component.ref} (HEAD ${answered})`);
        } else {
          add("components", "checkout", FAIL, name, `component "${name}" is at ${answered || "(no HEAD printed)"}, and its declared ref is ${component.ref}, so the code this pair builds is not the code it declares`);
        }
      }

      // (d) dirty: REPORTED, never a failure. `--untracked-files=no` because an untracked path is not
      // part of the tree a commit names; the count printed is of TRACKED modifications.
      const status = git("status", "--porcelain", "--untracked-files=no");
      if (status?.error) {
        add("components", "dirty", NOT_MEASURED, name, `component "${name}": git could not be run in ${relativeDirectory} (${firstLine(status.error.message)}), so whether the tree is dirty was NOT measured`);
      } else if ((status?.status ?? 1) !== 0) {
        add("components", "dirty", NOT_MEASURED, name, `component "${name}": git status answered ${status?.status} in ${relativeDirectory} (${firstLine(status?.stderr) || "no output"}), so whether the tree is dirty was NOT measured`);
      } else {
        const changed = String(status?.stdout ?? "")
          .split("\n")
          .filter((line) => line.trim() !== "");
        if (changed.length === 0) {
          // THE CLAIM NEVER EXCEEDS THE MEASUREMENT: the command is tracked-only on purpose (a record
          // names commits and the stable TRACKED-diff hash, and untracked bytes are not part of it), so
          // the sentence says what was measured — no tracked path modified or deleted — and never
          // "the working tree is clean", which `--untracked-files=no` cannot establish.
          add(
            "components",
            "dirty",
            PASS,
            name,
            `component "${name}": NO TRACKED PATH is modified or deleted (git status --porcelain --untracked-files=no answered nothing), so a record made now would name commits and a stable tracked-diff this checkout has — whether the tree carries UNTRACKED files is outside this measurement`,
          );
        } else {
          add(
            "components",
            "dirty",
            NOTE,
            name,
            `component "${name}": ${changed.length} tracked path(s) are modified in ${relativeDirectory}, so the tree is DIRTY — a dirty tree is not inapt, but any record made now is LOCAL-ONLY, because it would describe bytes nobody can check out`,
          );
        }
      }

      // (e) THE IMAGE THOSE BYTES WOULD PRODUCE (S15), LAST because it is the weakest of the facts: it
      // can report an UNBUILT image and a reason nobody could look, and it can never make the pair inapt.
      imageLine(name, relativeDirectory);
    }
  }

  // ---------------------------------------------------------------------------------
  // CASE — the case directory, its files, and the way each one reaches the lane
  // ---------------------------------------------------------------------------------
  let caseFiles = [];
  let caseDirectory = null;
  if (pack === null) {
    add("case", "scenarios", NOT_MEASURED, PAIR_SCENARIOS_DIRECTORY, "the descriptor could not be selected, so the pair's case directory was not looked at");
  } else {
    caseDirectory = path.resolve(root, pack.descriptor.pairRoot, PAIR_SCENARIOS_DIRECTORY);
    const noCase = `${PAIR_SCENARIOS_DIRECTORY}/ holds no *${CASE_SUFFIX}`;
    let directoryInfo = null;
    try {
      directoryInfo = io.stat(caseDirectory);
    } catch (error) {
      if (isAbsent(error)) {
        add("case", "scenarios", FAIL, `${PAIR_SCENARIOS_DIRECTORY}/`, `${noCase} — ${caseDirectory} does not exist (${firstLine(error)})`);
      } else {
        add("case", "scenarios", NOT_MEASURED, `${PAIR_SCENARIOS_DIRECTORY}/`, `${caseDirectory} exists but cannot be read (${firstLine(error)}), so whether it holds a case was NOT measured — a directory nobody could look inside is not an empty one`);
      }
    }
    if (directoryInfo !== null && !directoryInfo?.isDirectory?.()) {
      add("case", "scenarios", FAIL, `${PAIR_SCENARIOS_DIRECTORY}/`, `${noCase} — ${caseDirectory} is not a directory`);
      directoryInfo = null;
    }
    if (directoryInfo !== null) {
      let listing = null;
      try {
        listing = io.readdir(caseDirectory);
      } catch (error) {
        add("case", "scenarios", NOT_MEASURED, `${PAIR_SCENARIOS_DIRECTORY}/`, `${caseDirectory} cannot be listed (${firstLine(error)}), so whether it holds a case was NOT measured — a directory nobody could list is not an empty one`);
      }
      if (listing !== null) {
        caseFiles = listing
          .filter((entry) => entry.isFile() && entry.name.endsWith(CASE_SUFFIX))
          .map((entry) => entry.name)
          .sort();
        if (caseFiles.length === 0) {
          add("case", "scenarios", FAIL, `${PAIR_SCENARIOS_DIRECTORY}/`, `${noCase} — ${caseDirectory} holds none`);
        } else {
          add("case", "scenarios", PASS, `${PAIR_SCENARIOS_DIRECTORY}/`, `${caseDirectory} holds ${caseFiles.length} case file(s): ${caseFiles.join(", ")}`);
        }
      }
    }
  }

  if (caseFiles.length > 0) {
    let everyCaseArrives = true;
    const arrived = [];
    for (const name of caseFiles) {
      const absolute = path.join(caseDirectory, name);
      let text;
      try {
        text = io.readFile(absolute);
      } catch (error) {
        everyCaseArrives = false;
        add("case", "lane", NOT_MEASURED, name, `the case file ${name} cannot be read (${firstLine(error)}), so whether it reaches the lane through TESTENV_LANE was NOT measured`);
        continue;
      }
      if (!String(text).includes("process.env.TESTENV_LANE")) {
        everyCaseArrives = false;
        add("case", "lane", FAIL, name, `the case file ${name} never reads process.env.TESTENV_LANE, so it cannot reach the lane the way this pair's AGENTS.md says a case does`);
        continue;
      }
      arrived.push(name);
    }
    if (everyCaseArrives) {
      add("case", "lane", PASS, "every case", `every case reaches the lane through TESTENV_LANE: ${arrived.join(", ")}`);
    }
  }

  // ---------------------------------------------------------------------------------
  // RUNTIME — only if it can be measured (the probe itself was asked above, before COMPONENTS)
  // ---------------------------------------------------------------------------------
  add("runtime", "docker", dockerVerdict, "docker", dockerDetail);

  if (dockerWhy !== null) {
    add("runtime", "render", NOT_MEASURED, "render", `the resolved model was not rendered: the docker probe that gates it could not be measured (${dockerWhy})`);
  } else if (pack === null) {
    add("runtime", "render", NOT_MEASURED, "render", "the resolved model was not rendered: the pair descriptor could not be selected, so the compose door has no pair to render");
  } else {
    const door = path.join(root, "scripts", "compose.sh");
    // READ-ONLY BY CONSTRUCTION: the mode is in the child environment on EVERY render, never a
    // condition and never retried without it — without it the door creates `workdir/<run>/sources`
    // and `misses`, and this verb writes nothing.
    const rendered = io.run(door, ["config", "-q"], { cwd: root, env: { ...env, [RENDER_ONLY_ENV]: "1" } });
    if (rendered?.error) {
      add("runtime", "render", NOT_MEASURED, "render", `the compose door ${door} could not be run (${firstLine(rendered.error.message)}), so the model was NOT rendered`);
    } else if ((rendered?.status ?? 1) !== 0) {
      const stderrLines = String(rendered?.stderr ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
      const quoted = stderrLines.slice(0, RENDER_STDERR_LINES);
      // THE WHOLE stderr is searched, not only the quoted head: a docker warning before the refusal must
      // not hide the derivation's own sentence.
      const notMeasuredLine = stderrLines.find((line) => line.startsWith(COMPOSE_NOT_MEASURED_PREFIX));
      if (notMeasuredLine !== undefined) {
        // THE DOOR'S OWN NOT MEASURED REFUSAL: a container port nobody could derive is not a broken
        // pair, so this check reports the derivation's sentence instead of a FAIL.
        add(
          "runtime",
          "render",
          NOT_MEASURED,
          "render",
          `docker compose config -q through ${door} with ${RENDER_ONLY_ENV}=1 refused as NOT MEASURED: ${notMeasuredLine.slice(COMPOSE_NOT_MEASURED_PREFIX.length)}`,
        );
      } else {
        add(
          "runtime",
          "render",
          FAIL,
          "render",
          `docker compose config -q exited ${rendered?.status} through ${door} with ${RENDER_ONLY_ENV}=1: ${quoted.length === 0 ? "no stderr" : quoted.join(" | ")}`,
        );
      }
    } else {
      add("runtime", "render", PASS, "render", `docker compose config -q rendered the resolved model through ${door} with ${RENDER_ONLY_ENV}=1, and that mode creates no host state`);
    }
  }

  // ---------------------------------------------------------------------------------
  // RUNTIME, continued — WHAT `up` WILL ACTUALLY DO (S5)
  //
  // The `render` check above proves the model RENDERS. These two judge the model itself, and neither
  // reimplements a rule: `addressable` hands the pair's declared `lane`/`collector` and ONE rendered
  // model to `scripts/lane-services.mjs`'s own derivation — the exact code `up` runs — and
  // `model-profile` hands the SAME model to `scripts/run-profile.mjs`'s own `profile`/`verifyModel`.
  //
  // ONE read of `config --format json`, shared by both, through the same door and with the render-only
  // mode in the child environment on EVERY invocation, never conditional: a render starts nothing and
  // writes nothing, and the sentence each check prints names the command that was actually run.
  // ---------------------------------------------------------------------------------
  const composeDoor = path.join(root, "scripts", "compose.sh");
  let renderedModel = null;
  let renderUnmeasured = null;
  if (dockerWhy !== null) {
    renderUnmeasured = `the resolved model was not rendered: the docker probe that gates it could not be measured (${dockerWhy})`;
  } else if (pack === null) {
    renderUnmeasured = "the resolved model was not rendered: the pair descriptor could not be selected, so the compose door has no pair to render";
  } else {
    const asked = io.run(composeDoor, ["config", "--format", "json"], { cwd: root, env: { ...env, [RENDER_ONLY_ENV]: "1" } });
    if (asked?.error) {
      renderUnmeasured = `docker compose config --format json could not be run through ${composeDoor} with ${RENDER_ONLY_ENV}=1 (${firstLine(asked.error.message)})`;
    } else if ((asked?.status ?? 1) !== 0) {
      const quoted = String(asked?.stderr ?? "")
        .split("\n")
        .filter((line) => line.trim() !== "")
        .slice(0, RENDER_STDERR_LINES);
      renderUnmeasured = `docker compose config --format json exited ${asked?.status} through ${composeDoor} with ${RENDER_ONLY_ENV}=1: ${quoted.length === 0 ? "no stderr" : quoted.join(" | ")}`;
    } else {
      let parseError = null;
      let parsed = null;
      try {
        parsed = JSON.parse(String(asked?.stdout ?? ""));
      } catch (error) {
        parseError = firstLine(error);
      }
      if (parseError !== null) {
        renderUnmeasured = `docker compose config --format json printed no parsable JSON through ${composeDoor} with ${RENDER_ONLY_ENV}=1 (${parseError})`;
      } else if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        renderUnmeasured = `docker compose config --format json printed JSON that is not a compose model through ${composeDoor} with ${RENDER_ONLY_ENV}=1 (it answered ${shapeOf(parsed)})`;
      } else {
        renderedModel = parsed;
      }
    }
  }

  const addressableSubject = "whether up can address every service the pair's manifest declares";
  if (manifest === null) {
    add(
      "runtime",
      "addressable",
      NOT_MEASURED,
      addressableSubject,
      `the pair's lane was NOT judged against docker compose config --format json through ${composeDoor}: the manifest could not be read, so which services up must address was NOT measured`,
    );
  } else if (renderedModel === null) {
    add(
      "runtime",
      "addressable",
      NOT_MEASURED,
      addressableSubject,
      `${renderUnmeasured}, so whether up can address every service the pair's manifest declares was NOT measured`,
    );
  } else if (!Array.isArray(manifest.lane) || manifest.lane.length === 0) {
    add(
      "runtime",
      "addressable",
      NOT_MEASURED,
      addressableSubject,
      `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1, but the pair's manifest declares no lane, so no service was named for up to address and whether it can address them was NOT measured`,
    );
  } else {
    try {
      const plan = deriveUpPlan({ lane: manifest.lane, collector: manifest.collector, model: renderedModel });
      const laneNames = plan.lane.map((entry) => `'${entry.service}'`).join(", ");
      const noHealth = plan.lane.filter((entry) => !entry.healthcheck).map((entry) => `'${entry.service}'`);
      const notStarted = plan.unaddressed.map((service) => `'${service}'`);
      add(
        "runtime",
        "addressable",
        PASS,
        addressableSubject,
        `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1 and it declares every service the pair's lane names (${laneNames}), so up can address them all; ` +
          (noHealth.length === 0
            ? "every lane service declares a healthcheck, so each one can be waited on"
            : `lane services the render says declare NO healthcheck (named here, never waited on): ${noHealth.join(", ")}`) +
          "; " +
          (notStarted.length === 0
            ? "the render declares no service outside the lane"
            : `rendered services NOT in the pair's lane (named here, up does not start them): ${notStarted.join(", ")}`),
      );
    } catch (error) {
      // THE REFUSAL IS THE DERIVATION'S OWN: `deriveUpPlan` names the lane entry as the manifest spelled
      // it and the rendered service set, so the FAIL quotes it rather than re-wording a second copy.
      const sentence = String(error?.message ?? error).replace(/^lane-services:\s*/, "");
      const renderedServices = Object.keys(renderedModel?.services ?? {});
      if (renderedServices.length === 0) {
        const declaredLane = manifest.lane.map((service) => `'${service}'`).join(", ");
        add(
          "runtime",
          "addressable",
          FAIL,
          addressableSubject,
          `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1 and it declares NO service at all, so up cannot address the pair's lane entries ${declaredLane}: ${sentence}`,
        );
      } else {
        add(
          "runtime",
          "addressable",
          FAIL,
          addressableSubject,
          `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1, and up cannot address the pair's declared lane: ${sentence}`,
        );
      }
    }
  }

  const profileSubject = "whether the rendered model is the derivation for this run id";
  if (renderedModel === null) {
    add(
      "runtime",
      "model-profile",
      NOT_MEASURED,
      profileSubject,
      `${renderUnmeasured}, so the model was NOT compared against scripts/run-profile.mjs's derivation for RUN_ID=${String(env.RUN_ID ?? "default")}`,
    );
  } else if (manifest === null) {
    add(
      "runtime",
      "model-profile",
      NOT_MEASURED,
      profileSubject,
      `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1, but the manifest could not be read, so the derivation the model is compared against is unreadable and whether the model IS RUN_ID=${String(env.RUN_ID ?? "default")} was NOT measured`,
    );
  } else {
    let view = null;
    let derived = null;
    try {
      view = pairView(manifest);
      derived = profile(env.RUN_ID, view);
    } catch (error) {
      add(
        "runtime",
        "model-profile",
        NOT_MEASURED,
        profileSubject,
        `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1, but the run-profile derivation for RUN_ID=${String(env.RUN_ID ?? "default")} could not be read (${firstLine(error)}), so whether the model IS that derivation was NOT measured`,
      );
    }
    if (derived !== null) {
      const { problems, notMeasured } = verifyModel(renderedModel, derived, view);
      if (problems.length > 0) {
        add(
          "runtime",
          "model-profile",
          FAIL,
          profileSubject,
          `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1 and it does NOT come from the derivation for RUN_ID=${derived.RUN_ID}: ${problems.length} failing subject(s) — ${problems.join("; ")}`,
        );
      } else if (notMeasured.length > 0) {
        add(
          "runtime",
          "model-profile",
          NOT_MEASURED,
          profileSubject,
          `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1, but the container port could not be derived from it, so the port-dependent subjects were NOT measured: ${notMeasured.join("; ")}`,
        );
      } else {
        add(
          "runtime",
          "model-profile",
          PASS,
          profileSubject,
          `docker compose config --format json rendered the model through ${composeDoor} with ${RENDER_ONLY_ENV}=1 and it IS the derivation for RUN_ID=${derived.RUN_ID} (project ${derived.RUN_PROJECT}, subnet ${derived.RUN_SUBNET}, ports ${derived.RUN_BACKEND_PORT}/${derived.RUN_WEB_PORT}, databases ${derived.RUN_BACKEND_DB}/${derived.RUN_FRONTEND_DB}/${derived.RUN_SUITE_DB}), verified through scripts/run-profile.mjs's own verifyModel`,
        );
      }
    }
  }

  const counts = { passed: 0, failed: 0, notMeasured: 0, notes: 0 };
  for (const check of checks) {
    if (check.verdict === PASS) counts.passed += 1;
    else if (check.verdict === FAIL) counts.failed += 1;
    else if (check.verdict === NOT_MEASURED) counts.notMeasured += 1;
    else if (check.verdict === NOTE) counts.notes += 1;
  }
  // THE REDUCTION, once: one FAILED gives NOT APT; else one unmeasured gives NOT MEASURED; else APT.
  const verdict = counts.failed > 0 ? NOT_APT : counts.notMeasured > 0 ? UNMEASURED : APT;

  const pair =
    pack === null
      ? { root, selection: null, descriptor: null }
      : {
          root,
          selection: { value: pack.descriptor.pairRoot, source: pack.descriptor.pairSource },
          descriptor: {
            located: pack.descriptor.located,
            classes: pack.descriptor.classCount,
            declaredPaths: entries.length,
            problems: pack.problems.length,
          },
        };

  return { verdict, pair, counts, checks, lines };
}

// ---------------------------------------------------------------------------------------
// The two renderings — FORMAT ONLY, never a second reading
// ---------------------------------------------------------------------------------------

/**
 * The report a human reads: the groups, then the verdict block, in the human's own three words.
 *
 * A failure block NAMES each subject, because `NOT APT — 2 checks failed:` with nothing under it would
 * be the count-without-a-subject defect this repository has paid for: the reader must be able to see
 * WHICH declaration did not resolve without scrolling back through the groups.
 *
 * @param {{verdict: string, checks: object[], lines: string[]}} result from {@link diagnose}
 * @returns {string}
 */
export function renderText(result) {
  const lines = [...result.lines];
  lines.push("");
  if (result.verdict === APT) {
    lines.push(`${APT} — every check passed.`);
  } else {
    const label = result.verdict === NOT_APT ? FAIL : NOT_MEASURED;
    const failures = result.checks.filter((check) => check.verdict === label);
    const reason = result.verdict === NOT_APT ? "failed" : "could not be looked at";
    lines.push(`${result.verdict} — ${failures.length} check(s) ${reason}:`);
    for (const check of failures) lines.push(`  - ${check.subject}: ${check.detail}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * The same checks, machine-readably: one JSON document on stdout and nothing else, carrying the same
 * verdict word the text rendering prints.
 *
 * @param {{verdict: string, pair: object, counts: object, checks: object[]}} result from {@link diagnose}
 * @returns {string}
 */
export function renderJson(result) {
  return `${JSON.stringify({ verdict: result.verdict, pair: result.pair, counts: result.counts, checks: result.checks }, null, 2)}\n`;
}

// ---------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------

/**
 * The entry point: a diagnosis on stdout, or misuse on stderr with NOTHING measured.
 *
 * @param {string[]} argv `[--json]`, and nothing else
 * @param {{out?: object, err?: object, env?: object, root?: string, run?: Function, readFile?: Function,
 *          stat?: Function, accessRead?: Function, readdir?: Function}} [io] every reader is injectable,
 *   which is what lets the cases prove the checks without a daemon, a compose file or a component checkout
 * @returns {number} 0 APT, 1 NOT APT or NOT MEASURED, 2 misuse with nothing measured
 */
export function main(argv = [], io = {}) {
  const out = io.out ?? process.stdout;
  const err = io.err ?? process.stderr;
  const env = io.env ?? process.env;

  let json = false;
  for (const argument of argv) {
    if (argument === "--json") {
      json = true;
      continue;
    }
    // MISUSE: one line, and NOTHING was measured — no block, no probe, no child process.
    err.write(`doctor: '${argument}' is not an argument — doctor takes --json and nothing else, so NOTHING was measured\n`);
    return 2;
  }
  // The flag wins; the environment is how the CLI hands the same decision down without rewriting argv.
  if (!json) json = env[JSON_ENV] === "1";

  const lines = [];
  const result = diagnose({ root: io.root ?? ROOT, env }, readers(io), lines);
  out.write(json ? renderJson(result) : renderText(result));
  return result.verdict === APT ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main(process.argv.slice(2));
}
