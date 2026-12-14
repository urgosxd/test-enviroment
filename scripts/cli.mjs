#!/usr/bin/env node
/**
 * @file scripts/cli.mjs
 * @description THE THREE VERBS: bring the stack up, run the one scenario, take it down.
 *
 * ## What this file is
 *
 * The validated front-end a human types as `./bin/testenv`. It owns exactly three commands —
 * `up`, `scenario`, `down` — and each of them dispatches to the make target of the same name, with
 * the same environment, propagating its stdout, stderr and exit code. The RECIPES live in the
 * `Makefile` (one place, one compose entry point); this file validates the input BEFORE a child
 * process exists, so a typo is exit 2 with nothing started rather than a half-built stack.
 *
 * ## What this file deliberately is NOT
 *
 * There is no ladder here, no gate, no certificate and no feature validation: this repository does
 * ONE thing — up, one multi-repository scenario, down. A verb that is not one of those three is not
 * "not yet implemented", it is refused, because a surface that keeps a fourth verb alive is a
 * surface a reader has to check against the recipe list to learn what is real.
 *
 * ## RUN_ID
 *
 * `RUN_ID` is the only input the derivation takes: unset (or `default`) is the documented single-run
 * lane, any other id derives its own project, network, subnet, ports, databases, volumes and
 * artifact directory (`scripts/run-profile.mjs` is the derivation and the only one). `--run-id`
 * turns it into a validated flag, and the value is checked by that module's own `profile()`, never
 * by a copy of its rules.
 *
 * ## Exit codes
 *
 *   0  the command's child exited 0
 *   1  the child failed (its own exit code is printed on stderr first)
 *   2  misuse: unknown command, unknown flag, missing or invalid value — nothing was started
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { profile } from "./run-profile.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The `--run-id` flag, spelled once: every verb derives its run identity from it. */
const FLAGS = Object.freeze({
  "run-id": { metavar: "<id>", summary: "run an ISOLATED lane: its own project, network, ports, databases and artifacts" },
  scenario: { metavar: "<name>", summary: "run ONE case by name (default: every case the PAIR's `scenarios/` holds)" },
});

/**
 * THE THREE VERBS, and nothing else.
 *
 * `target` is the make target of the same name: one owner of the recipe, two ways to reach it.
 */
export const COMMANDS = Object.freeze([
  {
    name: "up",
    target: "up",
    flags: ["run-id"],
    summary: "Bring the stack up: build what is stale, start it, wait on Docker's health, seed the Stack",
    guarantees: [
      "the boot lane starts in dependency order — `db-llmwiki`, `provider-stub`, `migrate-llmwiki`, `llmwiki`, then the frontend's `postgres-agentdoc`, `server` and `web` — and each service is waited on separately, on Docker's own health status",
      "the images are built FROM the current trees on every `up` (`docker compose up --build`), so the process that starts is the code in the checkout and not a stale layer: there is no freshness gate to read, the build IS the freshness",
      "the Stack row is provisioned and its id is written to the run's artifact directory (`stack-id.txt`), because a fresh volume answers `GET /stacks` with nothing and the frontend then refuses an ingest",
      "the provider stub's mode lives in a mounted FILE and the container is RECREATED on every `up`, so a previous run's mode cannot survive into this one",
    ],
    doesNot: [
      "it does not assert that the stack WORKS: `up` proves the containers are healthy and the Stack exists, and `./bin/testenv scenario` is what proves the two products agree",
      "it does not remove anything, and two runs with different `--run-id` values share no container, network, port, database or volume",
    ],
  },
  {
    name: "scenario",
    target: "scenario",
    flags: ["run-id", "scenario"],
    // The lane refuses an unknown case name, an unknown argument or an endpoint it cannot derive with
    // exit 2 and NOTHING read from the lane. GNU make reports any failed recipe as 2, so without this
    // the CLI would fold a refusal into "a gate failed (exit 1)" — a false sentence about an
    // invocation that never ran. Declared here, printed as the refusal it is.
    refusalIsMisuse: true,
    summary: "Run the ONE multi-repository scenario against this run's live lane",
    guarantees: [
      "the cases are DISCOVERED IN THE PAIR: `scenarios/lib/lane.mjs` resolves the pair's own `scenarios/` directory through the pair selector (the same selection `up` reads), lists the case files there and runs `node --test` over them, propagating the runner's exit code",
      "it derives every endpoint from `RUN_ID` and the pair's manifest, and hands the child the lane's ABSOLUTE path as `TESTENV_LANE`, so a case in another repository imports the machinery without guessing a relative path",
      "it prints the resolved case directory and the population it read, absolutely, so a run states WHERE it looked",
      "the runner's own JUnit report is written into the run's artifact directory, red runs included",
      "`--scenario <name>` runs one case and refuses an unknown name (exit 2), naming the directory it looked in, with nothing read from the lane",
    ],
    doesNot: [
      "it does not report an empty green: a pair whose `scenarios/` does not exist, is empty, or cannot be read is REFUSED with exit 2 and a sentence per state — no child ran, so nothing was measured",
      "it does not start the stack: with the lane down the case fails, and that failure is the evidence",
      "it does not decide whether the products are correct beyond the one fact the case asserts — the case header states what it proves and what it does not",
    ],
  },
  {
    name: "down",
    target: "down",
    flags: ["run-id"],
    summary: "Stop and remove this run's containers and network — the volumes are KEPT",
    guarantees: [
      "`docker compose down --remove-orphans` scoped to this run's project, so it cannot reach another project's containers",
      "the volumes are kept, and the closing line names them: a stray `down` must never be able to destroy a schema that took a migration to build",
    ],
    doesNot: [
      "it does not remove images, volumes, the work directory or the artifacts: nothing here is destructive",
      "it does not refuse to run with the stack already down — compose reports that, and it is not an error",
    ],
  },
]);

const BY_NAME = new Map(COMMANDS.map((command) => [command.name, command]));

/** A human's mistake: exit 2, and no child process was ever created. */
class UsageError extends Error {}

function pad(text, width) {
  return text.length >= width ? text : text + " ".repeat(width - text.length);
}

function usageLine(command) {
  return `testenv ${command.name}${command.flags
    .map((name) => ` [--${name} ${FLAGS[name].metavar}]`)
    .join("")}`;
}

/** The index: three verbs, what each one takes, and the two exit codes that are not success. */
export function helpText() {
  const lines = [];
  lines.push("testenv — bring the stack up, run ONE multi-repository scenario, take it down");
  lines.push("");
  lines.push("  usage:  testenv <command> [flags]");
  lines.push("          testenv help [<command>]      this index, or one command's page");
  lines.push("          testenv <command> --help      the same page");
  lines.push("");
  lines.push("  Three verbs, and that is the whole surface. Each one dispatches to the make target of the");
  lines.push("  same name (one owner of the recipe, one compose entry point) and propagates its exit code.");
  lines.push("");
  lines.push("  THE RUN");
  lines.push("    ./bin/testenv up          bring the stack up and seed its Stack");
  lines.push("    ./bin/testenv scenario    run the one multi-repository case against it");
  lines.push("    ./bin/testenv down        stop and remove the containers and the network, keeping volumes");
  lines.push("");
  lines.push("  RUN_ID=<id> isolates a lane: its own project, network, subnet, published ports, databases,");
  lines.push("  volumes, corpus and artifact directory. Unset (or `default`) is the documented single lane.");
  lines.push("  `--run-id <id>` is the same decision, validated before anything starts.");
  lines.push("");
  for (const command of COMMANDS) {
    lines.push(`    ${usageLine(command)}`);
    lines.push(`        ${command.summary}`);
  }
  lines.push("");
  lines.push("  flags are validated: --run-id <id>, --scenario <name>. Anything else is refused.");
  lines.push("");
  lines.push("  EXIT CODES");
  lines.push("    0  the command's child exited 0");
  lines.push("    1  something it ran failed (the child's own exit code is printed on stderr first)");
  lines.push("    2  misuse: unknown command or flag, missing or invalid value — nothing is started");
  return `${lines.join("\n")}\n`;
}

/** One command's page: what it promises, what it does not, and the exit codes. */
export function commandHelp(command) {
  const lines = [];
  lines.push(`testenv ${command.name} — ${command.summary}`);
  lines.push("");
  lines.push(`  make target: ${command.target}`);
  lines.push(`  usage: ${usageLine(command)}`);
  lines.push("");
  if (command.flags.length === 0) {
    lines.push("  flags: none. Anything else is refused with exit 2.");
  } else {
    lines.push("  flags");
    const width = command.flags.reduce((widest, name) => Math.max(widest, `--${name} ${FLAGS[name].metavar}`.length + 2), 24);
    for (const name of command.flags) {
      lines.push(`    ${pad(`--${name} ${FLAGS[name].metavar}`, width)}${FLAGS[name].summary}`);
    }
  }
  lines.push("");
  lines.push("  guarantees");
  for (const line of command.guarantees) lines.push(`    - ${line}`);
  lines.push("");
  lines.push("  does NOT guarantee");
  for (const line of command.doesNot) lines.push(`    - ${line}`);
  lines.push("");
  lines.push("  exit codes");
  lines.push("    0  the recipe is green");
  lines.push("    1  the recipe failed (its own exit code is printed on stderr first)");
  lines.push(
    command.refusalIsMisuse === true
      ? "    2  misuse, OR this command's own declared refusal where NOTHING was measured — nothing is started"
      : "    2  misuse: bad flag, bad value, unknown command — nothing is started",
  );
  return `${lines.join("\n")}\n`;
}

/** `testenv: 'upx' is not a command` — with the closest verb named, because a typo is measurable. */
function refusal(name) {
  const suggestions = COMMANDS.filter((command) => {
    const a = name.toLowerCase();
    const b = command.name;
    return b.startsWith(a.slice(0, 2)) || a.startsWith(b.slice(0, 2));
  }).map((command) => command.name);
  const hint = suggestions.length === 0 ? "" : `\n  did you mean: ${suggestions.join(", ")}?`;
  return `testenv: '${name}' is not a command.${hint}\n  the three verbs are: ${COMMANDS.map((command) => command.name).join(", ")} — run 'testenv help'`;
}

/**
 * Turn argv into a dispatch plan, or throw {@link UsageError}.
 *
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} [baseEnv]
 * @returns {{kind: "help"} | {kind: "help-command", command: object} | {kind: "dispatch", command: object, env: object}}
 */
export function parse(argv, baseEnv = process.env) {
  const [first, ...rest] = argv;

  if (first === undefined || first === "--help" || first === "-h") return { kind: "help" };

  if (first === "help") {
    const topic = rest.join(" ").trim();
    if (topic === "") return { kind: "help" };
    const command = BY_NAME.get(topic);
    if (command === undefined) throw new UsageError(refusal(topic));
    return { kind: "help-command", command };
  }

  const command = BY_NAME.get(first);
  if (command === undefined) throw new UsageError(refusal(first));

  const provided = new Map();
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];
    if (argument === "--help" || argument === "-h") return { kind: "help-command", command };
    if (!argument.startsWith("--")) {
      throw new UsageError(`testenv: unexpected argument '${argument}'.\n  ${command.name} takes flags only; 'testenv help ${command.name}' lists them`);
    }
    const equals = argument.indexOf("=");
    const name = argument.slice(2, equals === -1 ? undefined : equals);
    const inline = equals === -1 ? undefined : argument.slice(equals + 1);
    const spec = FLAGS[name];
    if (spec === undefined) {
      throw new UsageError(`testenv: '${name}' is not a flag.\n  the flags are: --run-id, --scenario`);
    }
    if (!command.flags.includes(name)) {
      throw new UsageError(`testenv: '${command.name}' does not take '--${name}'.\n  ${command.name} takes: ${command.flags.map((flag) => `--${flag}`).join(", ")}`);
    }
    if (provided.has(name)) throw new UsageError(`testenv: '--${name}' was given twice; say it once`);
    const value = inline ?? rest[(index += 1)];
    if (value === undefined || value === "") {
      throw new UsageError(`testenv: '--${name}' needs a value: --${name} ${spec.metavar}`);
    }
    provided.set(name, value);
  }

  const env = { ...baseEnv };
  // The run identity is the derivation's own rule: an id it refuses is refused HERE, before a child
  // exists, and the refusal is the module's sentence rather than a copy of it.
  const requested = provided.get("run-id");
  if (requested !== undefined) {
    // An id is a docker project name's parent, and make reads it as a word: an id with a space in it
    // reaches the recipes as two tokens and stops make before a recipe exists. Refused HERE, as
    // misuse, rather than reported as "your input was valid and the tool ran".
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(requested)) {
      throw new UsageError(`testenv: --run-id '${requested}' is not usable — a run id is letters, digits, '.', '-' and '_' (no spaces)\n  nothing was started`);
    }
    try {
      profile(requested);
    } catch (error) {
      throw new UsageError(`testenv: --run-id '${requested}' is not usable — ${error.message}\n  nothing was started`);
    }
    env.RUN_ID = requested;
  }
  const scenario = provided.get("scenario");
  if (scenario !== undefined) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(scenario)) {
      throw new UsageError(`testenv: --scenario '${scenario}' is not a usable case name (letters, digits, '.', '-', '_')\n  nothing was started`);
    }
    env.SCENARIO = scenario;
  }

  return { kind: "dispatch", command, env };
}

/** The make binary: this is a harness detail, so it is configurable and never guessed from PATH. */
function makeBin() {
  const configured = (process.env.TESTENV_MAKE ?? process.env.MAKE ?? "").trim();
  return configured === "" ? "make" : configured;
}

/**
 * The CLI entry point. Returns 0/1/2 and never throws for a human error.
 *
 * @param {string[]} argv
 * @param {{out?: object, err?: object, run?: Function, env?: object}} [io]
 */
export async function main(argv, io = {}) {
  const out = io.out ?? process.stdout;
  const err = io.err ?? process.stderr;
  const run =
    io.run ??
    ((call) => {
      const result = spawnSync(call.bin, call.args, { cwd: ROOT, env: call.env, stdio: "inherit" });
      if (result.error !== undefined) {
        err.write(`testenv: could not run '${call.bin}': ${result.error.message}\n`);
        return { status: 127 };
      }
      return { status: result.status ?? 1 };
    });

  let plan;
  try {
    plan = parse(argv, io.env ?? process.env);
  } catch (error) {
    if (error instanceof UsageError) {
      err.write(`${error.message}\n`);
      return 2;
    }
    throw error;
  }

  if (plan.kind === "help") {
    out.write(helpText());
    return 0;
  }
  if (plan.kind === "help-command") {
    out.write(commandHelp(plan.command));
    return 0;
  }

  let result;
  try {
    result = await run({ bin: makeBin(), args: ["--no-print-directory", plan.command.target], env: plan.env });
  } catch (error) {
    err.write(`testenv: ${plan.command.name} could not run: ${error.message}\n`);
    return 1;
  }

  if (result.status === 0) return 0;

  if (plan.command.refusalIsMisuse === true && result.status === 2) {
    err.write(`\ntestenv: ${plan.command.name} REFUSED (exit 2) — the recipe refused before it measured anything, so this is misuse, not a failed check.\n`);
    return 2;
  }

  err.write(`\ntestenv: ${plan.command.name} failed — make ${plan.command.target} exited ${result.status}. That is exit 1, not 2: your input was valid and the recipe ran.\n`);
  return 1;
}

if (process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      process.stderr.write(`testenv: ${error.message}\n`);
      process.exitCode = 1;
    });
}
