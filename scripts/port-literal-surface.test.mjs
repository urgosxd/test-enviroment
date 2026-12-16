/**
 * @file scripts/port-literal-surface.test.mjs
 * @description S1/S2 PIN: no CORE file may spell a container port — not as a `*_CONTAINER_PORT`
 * constant and not as a `host:port` literal in a URL or a mapping.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILES = ["scripts/run-profile.mjs", "scripts/run-profile.sh", "scripts/compose.sh", "scripts/doctor.mjs", "scenarios/lib/lane.mjs"];
const CONSTANT = /(?:BACKEND|WEB|FRONTEND)_CONTAINER_PORT/;
const PORT_LITERAL = /(?:http:\/\/[^"'\s]*:\d+|127\.0\.0\.1:\$\{[A-Z_]+\}:\d+)/;

test("S1: no core file spells a *_CONTAINER_PORT constant", () => {
  for (const file of FILES) {
    const text = readFileSync(path.join(ROOT, file), "utf8");
    const hit = text.split("\n").find((line) => CONSTANT.test(line));
    assert.equal(hit, undefined, `${file} spells a retired container-port constant: ${JSON.stringify(hit)}`);
  }
});

test("S1: no core file spells a host:port literal in a URL or a mapping", () => {
  for (const file of FILES) {
    const text = readFileSync(path.join(ROOT, file), "utf8");
    for (const [index, line] of text.split("\n").entries()) {
      assert.equal(PORT_LITERAL.test(line), false,
        `${file}:${index + 1} spells a container port the pair should have declared: ${JSON.stringify(line.trim())}`);
    }
  }
});
