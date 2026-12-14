#!/usr/bin/env node
/**
 * @file scripts/yaml-lite.mjs
 * @description The YAML SUBSET the two committed manifests use, and nothing else.
 *
 * `suites/expected-failures.yaml` and `suites/env-divergences.yaml` are records a reviewer
 * reads and a checker parses, so the parser has to be as narrow as the documents are:
 *
 *   * comments (`#` at line start, or after whitespace, outside quotes);
 *   * `key: value` at the top level, where the value is a scalar (`1`, `no`, `"a > b"`);
 *   * `key:` followed by a block list of `- key: value` items, each continued by lines at a
 *     deeper indent;
 *   * one level of nested `key:` / scalar map inside those items (`rationales:`).
 *
 * Anything outside that subset is REFUSED with its line number rather than guessed at. A
 * manifest is a record of facts; a parser that silently reinterprets a construct is how a
 * record starts saying something nobody wrote.
 *
 * ## Why a second reader next to `scripts/repositories.mjs`
 *
 * `repositories.mjs` parses its own manifest with a hand-rolled reader shaped around
 * `components:` (its scalar rules, its key whitelist, its refusal messages). Reusing that
 * reader here would mean either widening it — touching a file whose rule is protected by
 * `make test-repositories` — or bending these documents into its shape. Neither is worth it:
 * this file is 100 lines of syntax, `repositories.mjs` is a semantic validator, and the two
 * new manifests share THIS one reader, so there is exactly one reader for them.
 */

/**
 * Split one line into content and content-only-comment, respecting quotes.
 * A `#` inside `"…"`/`'…'` is data; a `#` preceded by whitespace is a comment.
 */
function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

/** A scalar, by the rules this subset declares. Anything else stays a string, verbatim. */
function scalar(raw) {
  const value = raw.trim();
  if (value === "") return "";
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  if (value === "true" || value === "yes") return true;
  if (value === "false" || value === "no") return false;
  if (/^-?\d+$/.test(value)) return Number(value);
  return value;
}

/** `key: value` / `key:` — the only line shape a map may carry. */
function splitEntry(content, where) {
  const match = /^([A-Za-z_][A-Za-z0-9_.-]*):(?:\s+(.*))?$/.exec(content);
  if (!match) {
    throw new Error(`${where}: expected "key: value" or "key:", got "${content}"`);
  }
  return { key: match[1], rest: (match[2] ?? "").trim() };
}

/** Tokenise into `{ indent, content, line }`, dropping blanks and whole-line comments. */
function tokenize(text, source) {
  const tokens = [];
  text.split("\n").forEach((raw, index) => {
    const withoutComment = stripComment(raw);
    if (withoutComment.trim() === "") return;
    const indent = withoutComment.length - withoutComment.trimStart().length;
    if (indent === withoutComment.length) return;
    tokens.push({ indent, content: withoutComment.trim(), line: index + 1, source });
  });
  return tokens;
}

/** Parse a block (map or list) whose lines are all indented at least `indent`. */
function parseBlock(tokens, index, indent) {
  if (index >= tokens.length) return [{}, index];
  if (tokens[index].content.startsWith("-")) return parseList(tokens, index, indent);
  return parseMap(tokens, index, indent);
}

/** Parse `key: value` lines at exactly `indent`. */
function parseMap(tokens, index, indent) {
  const result = {};
  let cursor = index;
  while (cursor < tokens.length) {
    const token = tokens[cursor];
    if (token.indent < indent) break;
    if (token.indent > indent) {
      throw new Error(`${token.source}:${token.line}: unexpected indentation`);
    }
    if (token.content.startsWith("-")) break;
    const where = `${token.source}:${token.line}`;
    const { key, rest } = splitEntry(token.content, where);
    if (Object.hasOwn(result, key)) {
      throw new Error(`${where}: duplicate key "${key}"`);
    }
    if (rest !== "") {
      result[key] = scalar(rest);
      cursor += 1;
      continue;
    }
    // A bare `key:` introduces a nested block: a list, or a one-level map of scalars.
    const next = tokens[cursor + 1];
    if (!next || next.indent <= indent) {
      result[key] = "";
      cursor += 1;
      continue;
    }
    const [value, nextIndex] = parseBlock(tokens, cursor + 1, next.indent);
    result[key] = value;
    cursor = nextIndex;
  }
  return [result, cursor];
}

/** Parse `- key: value` items at exactly `indent`, continued by deeper lines. */
function parseList(tokens, index, indent) {
  const items = [];
  let cursor = index;
  while (cursor < tokens.length) {
    const token = tokens[cursor];
    if (token.indent < indent) break;
    if (token.indent > indent) {
      throw new Error(`${token.source}:${token.line}: unexpected indentation inside a list item`);
    }
    if (!token.content.startsWith("-")) break;
    const where = `${token.source}:${token.line}`;
    const first = token.content.slice(1).trim();
    if (first === "") {
      throw new Error(`${where}: a list item must start with "key: value"`);
    }
    const { key, rest } = splitEntry(first, where);
    const item = {};
    if (rest !== "") {
      item[key] = scalar(rest);
      cursor += 1;
    } else {
      const next = tokens[cursor + 1];
      if (!next || next.indent <= indent) {
        item[key] = "";
        cursor += 1;
      } else {
        const [value, nextIndex] = parseBlock(tokens, cursor + 1, next.indent);
        item[key] = value;
        cursor = nextIndex;
      }
    }
    // The rest of the item: every line indented deeper than the dash.
    const next = tokens[cursor];
    if (next && next.indent > indent) {
      const [restOfItem, nextIndex] = parseMap(tokens, cursor, next.indent);
      for (const [name, value] of Object.entries(restOfItem)) {
        if (Object.hasOwn(item, name)) {
          throw new Error(`${where}: duplicate key "${name}" in the same list item`);
        }
        item[name] = value;
      }
      cursor = nextIndex;
    }
    items.push(item);
  }
  return [items, cursor];
}

/**
 * Parse a document of the supported subset.
 *
 * @param {string} text the document
 * @param {string} source the name used in refusal messages
 * @returns {Record<string, unknown>} top-level keys in document order
 */
export function parseYamlLite(text, source = "<yaml>") {
  const tokens = tokenize(text, source);
  if (tokens.length === 0) return {};
  const [document, cursor] = parseBlock(tokens, 0, tokens[0].indent);
  if (cursor !== tokens.length) {
    const leftover = tokens[cursor];
    throw new Error(`${leftover.source}:${leftover.line}: could not parse "${leftover.content}"`);
  }
  if (Array.isArray(document)) {
    throw new Error(`${source}: the document must start with a "key:" line, not a list item`);
  }
  return document;
}
