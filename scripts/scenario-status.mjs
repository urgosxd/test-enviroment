/**
 * @file scripts/scenario-status.mjs
 * @description THE READER of the run's status record — the half `scripts/cli.mjs` needs in order to
 * stop typing "misuse" over a RED lane.
 *
 * ## Why a module of its own
 *
 * GNU make reports EVERY failed recipe as exit 2, so a `scenario` that exited 2 from make cannot say
 * whether the CASE failed or the invocation was wrong. That distinction lives in a file instead:
 * `scenarios/lib/lane.mjs` writes the run's status record into the run's UN-STAMPED artifact
 * directory, and this module READS it back. The reading lives in this file rather than beside the
 * writing because the writer's file is owned by another work unit; the two are kept from drifting by
 * the two facts below, and NOT by a comment:
 *
 *   - the DIRECTORY is not composed here. {@link scenarioStatusDirectory} answers the ONE resolver's
 *     own value (`runArtifactsDirectory`, imported from the writer's module) and nothing else, so a
 *     change to where the record lands moves the reader with it;
 *   - the NAME is not declared here either: {@link SCENARIO_STATUS_FILE} is IMPORTED from the module
 *     that writes it, so there is exactly one string in the repository that says what the record is
 *     called, and no grep can find a second one;
 *   - the SCHEMA is proven against the writer itself — `scripts/lane-status-record.
 *     recipe.test.mjs` writes a record through `writeScenarioStatus` and reads it back through
 *     {@link readScenarioStatus}, for every verdict the writer accepts, so a rename or a schema
 *     change on that side is a red suite here instead of a silent "could not determine".
 *
 * ## The one override, and why it is narrow
 *
 * `RUN_ARTIFACTS_PATH` is the variable make derives and exports to its recipes, and it is always
 * REPOSITORY-RELATIVE (`artifacts`, `artifacts/<project>`). A relative value that arrives in the
 * environment is therefore the one this repository already computed, and it is answered by the
 * resolver — re-derived from `RUN_ID` — rather than trusted: a stale exported value must never be
 * able to point the read somewhere the recipe did not write. An ABSOLUTE value cannot come from that
 * derivation at all, so it is taken as an explicit placement, which is what lets a hermetic test
 * point a record at a scratch directory instead of into the checkout.
 *
 * Read-only: nothing here writes, starts or removes anything.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { runArtifactsDirectory, SCENARIO_INVOCATION_VARIABLE, SCENARIO_STATUS_FILE } from "../scenarios/lib/lane.mjs";

// RE-EXPORTED, not redeclared: the record's NAME has ONE owner — the module that writes it — and a
// second literal here would be the very drift this reader exists to prevent (the reader would name a
// file the writer never writes, and only a round-trip test would notice, on the day one of the two
// strings changed). Consumers of this module keep importing the name from here; only the string moved.
export { SCENARIO_INVOCATION_VARIABLE, SCENARIO_STATUS_FILE };

/** The verdicts a record may carry — CLOSED, because the caller's 1-versus-2 decision reads it. */
export const SCENARIO_VERDICTS = ["green", "red", "refused"];

/**
 * The record's schema, CLOSED: every one of these keys is always present, `null` included, in every
 * record the writer produces.
 *
 * `invocation` is deliberately NOT in this list, and that is not a hole in the closed schema: it is
 * the one key whose ABSENCE is meaningful. A record written by the writer always carries it (possibly
 * `null`), while a record from before the tie existed carries nothing there — and both must be READ
 * rather than refused, because both are honest records whose invocation simply does not match this
 * process's. The caller answers them with the same could-not-determine branch, so refusing them here
 * would only change the sentence, not the outcome. The value is NORMALISED by
 * {@link readScenarioStatus} instead: a string is taken as-is, and anything else — absent, `null`, a
 * number, an empty string — reads as `null`, which no invocation can equal.
 */
const SCENARIO_STATUS_KEYS = ["verdict", "code", "label", "report", "reason", "finished"];

/**
 * The run's status record directory, absolutely.
 *
 * When the environment carries an ABSOLUTE `RUN_ARTIFACTS_PATH` it is that path (see the header);
 * otherwise it is the resolver's answer, resolved to an absolute path so a caller never has to
 * assume a working directory. The resolver is imported, never re-implemented: two expressions for
 * one path are two answers to one question, and they drift.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {object} [pair] - the pair's vocabulary, for a caller that already resolved it; absent,
 *   the resolver reads the manifest. It exists for the same reason the resolver takes one: a
 *   hermetic test answers with a fixture instead of a product checkout.
 * @returns {string} absolute path
 */
export function scenarioStatusDirectory(env = process.env, pair = undefined) {
  const declared = (env.RUN_ARTIFACTS_PATH ?? "").trim();
  if (path.isAbsolute(declared)) return path.resolve(declared);
  return path.resolve(runArtifactsDirectory(env, pair));
}

/**
 * Read the run's status record and answer a CLOSED result instead of throwing.
 *
 * The caller is a command whose job is to say honestly that it could not look, so a throw here
 * would be a crash dressed up as a bad invocation — exactly the confusion this whole feature
 * removes. Every unreadable state has its own sentence, and the sentence says WHICH state was found:
 *
 *   {ok: true,  path, record}   — `record.invocation` is the string this record was written under,
 *                                 or `null`; the CALLER decides whether it is this invocation's
 *   {ok: false, path, reason}   absent / unreadable / not JSON / not an object / a missing key /
 *                               an unknown verdict / a verdict with no integer code
 *
 * `reason` is one clause meant to be read after "could not determine the lane's status —", so it
 * names the state and never the caller's typing.
 *
 * WHAT THIS DELIBERATELY DOES NOT DECIDE: whether the record belongs to the invocation asking. That
 * comparison is the caller's, because only the caller holds the value it handed its child; a reader
 * that guessed it would be a second source of truth for one fact.
 *
 * @param {string} directory - the run's UN-STAMPED artifact directory
 * @returns {{ok: boolean, path: string, record?: object, reason?: string}}
 */
export function readScenarioStatus(directory) {
  const target = path.join(directory, SCENARIO_STATUS_FILE);

  let text;
  try {
    text = readFileSync(target, "utf8");
  } catch (error) {
    const absent = error?.code === "ENOENT";
    return {
      ok: false,
      path: target,
      reason: absent
        ? `there is no ${SCENARIO_STATUS_FILE} in ${directory}, so this run recorded no outcome there`
        : `it could not be read (${error.message})`,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, path: target, reason: `it is not JSON (${error.message})` };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, path: target, reason: "it is not a JSON object" };
  }

  const missing = SCENARIO_STATUS_KEYS.filter((key) => !Object.hasOwn(parsed, key));
  if (missing.length > 0) {
    return { ok: false, path: target, reason: `it is missing ${missing.join(", ")}, which every record carries` };
  }

  if (!SCENARIO_VERDICTS.includes(parsed.verdict)) {
    return {
      ok: false,
      path: target,
      reason: `its verdict is '${String(parsed.verdict)}', and the only verdicts this record carries are ${SCENARIO_VERDICTS.join(", ")}`,
    };
  }

  // A refusal measured nothing, so `code` is `null` by definition; every other verdict names a
  // runner status, and a non-integer there is a record nobody can read rather than a 0 to assume.
  if (parsed.verdict !== "refused" && !Number.isInteger(parsed.code)) {
    return {
      ok: false,
      path: target,
      reason: `its verdict is '${parsed.verdict}' and its code is ${JSON.stringify(parsed.code)}, which is not a runner exit status`,
    };
  }

  return { ok: true, path: target, record: { ...parsed, invocation: normaliseInvocation(parsed.invocation) } };
}

/**
 * A record's `invocation`, normalised to the two shapes the caller can act on: an opaque string, or
 * `null` for "this record was written by a process that was handed none".
 *
 * Anything else — a number, an object, an empty string — is `null` too, on purpose: it cannot be the
 * value this invocation generated, so the honest answer is "not this run's outcome" rather than a
 * comparison against a shape nobody promised.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
function normaliseInvocation(value) {
  return typeof value === "string" && value !== "" ? value : null;
}
