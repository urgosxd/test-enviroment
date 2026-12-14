/**
 * @file scripts/surface-sentences.test.mjs
 * @description S8 + S12: the documents that state the surface state the surface that exists.
 *
 * S12 — no tracked document may still describe this repository as having three verbs.
 * S8  — every sentence that enumerates the verbs enumerates ALL of them, read from `COMMANDS`.
 *
 * Read-only: these cases open the tracked files and the command table, and write nothing.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { COMMANDS } from "./cli.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(path.join(ROOT, relative), "utf8");

/** The sentence that enumerates the surface: up to the first code fence or heading. */
function preamble(text) {
  const end = Math.min(
    ...[text.indexOf("```"), text.indexOf("\n## ")].filter((index) => index !== -1),
  );
  return end === -1 ? text : text.slice(0, end);
}

test("S12: no tracked document still says three verbs", () => {
  for (const relative of ["AGENTS.md", "README.md", "Makefile", "scripts/cli.mjs"]) {
    assert.doesNotMatch(read(relative), /three verbs/i, `${relative} still says three verbs`);
  }
});

test("S8/S12: AGENTS.md and README.md name EVERY verb in the sentence that states the surface", () => {
  for (const relative of ["AGENTS.md", "README.md"]) {
    const sentence = preamble(read(relative));
    for (const command of COMMANDS) {
      assert.match(
        sentence,
        new RegExp(`\\b${command.name}\\b`),
        `${relative}'s surface sentence does not name '${command.name}'`,
      );
    }
  }
});

test("S12: the Makefile header names the same verbs as the CLI table", () => {
  const header = read("Makefile").split("## The invariant")[0];
  for (const command of COMMANDS) {
    assert.match(header, new RegExp(`testenv ${command.name}\\b`), `the Makefile header does not name '${command.name}'`);
  }
});
