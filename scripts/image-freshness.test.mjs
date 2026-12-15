/**
 * @file scripts/image-freshness.test.mjs
 * @description S1 — THE IMAGE TAG IS THE COMPONENT'S TREE IDENTITY, computed once and bound to its
 * service.
 *
 * TWENTY cases, in four groups — GRAMMAR (10), READING OF A TAG (1), WIRING (8), ONE OWNER (1) —
 * and each group pins something the other three cannot:
 *
 * THE GRAMMAR (10): the tag is `<head12>-<diff16>-<untracked12>`, never `sha256:`, never `local`;
 * `tagOf` is ALL-OR-NOTHING, so a stamp missing any of the three parts — or carrying the untracked
 * part in anything but lowercase hex — answers the honest `unknown-unknown-unknown` instead of a
 * plausible hash; and the consequences that make a tag an IDENTITY — identical bytes reuse one
 * image, one changed byte rebuilds one component, two dirty states keep BOTH images (the overwrite
 * the retired `:local` suffix caused), a clean tree and one untracked file are two identities,
 * EDITING A FILE THAT IS ALREADY UNTRACKED moves the tag (the two-agent case, which a tracked diff
 * cannot see at all), and a SUBTREE's stamp answers the untracked digest of THAT subtree alone.
 * AND the function is PINNED to a hard-coded literal taken from the pair's own record: a derived
 * expectation mirrors whatever `tagOf` does, so it cannot catch a regression in segment ORDER or in
 * a segment's WIDTH, and the literal can.
 *
 * THE READING OF A TAG (1): `tagOfImage` answers the tag after the LAST slash, so a registry's port
 * is never read as a tag, and a reference with no tag answers `undefined` — the value Compose turns
 * into `latest`.
 *
 * THE ONE OWNER (1): `stampOf` does not compute "what git says" a second time — a component's stamp
 * answers `treeIdentity`'s own `head`/`diffHash`/`untracked`/`untrackedDigest`, and the untracked
 * digest a subtree asks for comes from the same primitive `treeIdentity` itself uses, so the two
 * readers cannot disagree about one tree.
 *
 * THE WIRING (8), because a tag nobody spells is a tag that proves nothing: the exported surface
 * carries `STAMP_<COMPONENT>_TAG` for every row of the stamp table (the provider stub included) AND
 * `STAMP_SERVICE_<SERVICE>_TAG` for every service of every row, both equal to `tagOf` of that row's
 * own stamp; `verifyModel` refuses a build service whose image tag is not ITS OWN exported tag —
 * `:local`, an unexported tag and ANOTHER COMPONENT'S tag above all; refuses a build service whose
 * own tag variable was never exported; reads its default expectation from the environment the render
 * itself set, which is the only reason that check can run outside a test; resolves a HYPHENATED
 * service name through `serviceKeyOf` in both directions (the exported `MIGRATE_LLMWIKI` variable is
 * the model's `migrate-llmwiki` service); and still refuses a build context pointing at another tree.
 *
 * Read-only against the live trees: every fixture is a scratch `git` repository under the system
 * temp directory, removed in `t.after`. NO case touches the Docker daemon or builds anything.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { asExport, stampOf, stampTable } from "./image-freshness.mjs";
import { TAG_GRAMMAR, UNIDENTIFIED_TREE_TAG, tagOf, tagOfImage } from "./image-tag.mjs";
import { CLEAN_DIFF_HASH, CLEAN_UNTRACKED_DIGEST, treeIdentity, untrackedDigestUnder, verifyModel } from "./repositories.mjs";

/**
 * A known stamp: the backend's pinned head, a `sha256:`-prefixed diff hash, and the untracked digest
 * a CLEAN tree answers. Three parts, in the identity's own field names — the count is `untracked`,
 * the digest is `untrackedDigest` — because that is the shape `stampOf` itself answers.
 */
const KNOWN = {
  component: "backend",
  head: "d5173379e8be41eb2ea8055755f735b78e8e915b",
  diff: "sha256:3624519a527cb2579df0c1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6",
  untracked: 0,
  untrackedDigest: CLEAN_UNTRACKED_DIGEST,
};
/** `<head12>-<diff16>-<untracked12>`: the empty set's digest starts `e3b0c44298fc`. */
const KNOWN_TAG = "d5173379e8be-3624519a527cb257-e3b0c44298fc";

/**
 * Two OTHER trees' tags, in the grammar the tool emits. THREE segments, always.
 *
 * WHY THEY ARE NOT TWO-PART ANY MORE: these fixtures used to spell `eb5a430c5dcd-0123456789abcdef`,
 * which passed because `verifyModel` compares strings and never checks `TAG_GRAMMAR` — so the case
 * asserted an image name no run of the changed tool can produce. Adding grammar validation to
 * `verifyModel` would be a behaviour change outside this unit; spelling the literals in the grammar
 * is the fix that stays inside it.
 */
const FRONTEND_TAG = "eb5a430c5dcd-0123456789abcdef-e3b0c44298fc";
const STUB_TAG = "001122334455-3624519a527cb257-e3b0c44298fc";

/**
 * The injected per-service expectation: every build service's OWN tag, keyed by the SERVICE name.
 *
 * This is the shape the render exports (`STAMP_SERVICE_<SERVICE>_TAG`, one per service of every stamp
 * table row), and it is what makes a swapped tag impossible: the rule is equality with the tag the
 * service itself was given, never membership in a bag of tags.
 */
function serviceTags(tags) {
  return {
    "provider-stub": tags.stub,
    "migrate-llmwiki": tags.backend,
    llmwiki: tags.backend,
    server: tags.frontend,
    web: tags.frontend,
  };
}

/** The view `stampOf` reads a component's mode from; a scratch repo answers the rest from git. */
const VIEW = { mode: "working-tree" };

/** The stamp of one scratch checkout, read exactly as `scripts/image-freshness.mjs` reads a component. */
function stampOfRepo(directory, component = "backend") {
  return stampOf({ component, tree: () => ({ dir: directory, kind: "repo" }) }, VIEW);
}

/** The TAG of one scratch checkout's stamp: the value the render would spell in `image:`. */
function stampNowTag(directory, component = "backend") {
  const stamp = stampOfRepo(directory, component);
  assert.equal(stamp.status, "ok", stamp.reason);
  return tagOf(stamp);
}

/** A scratch `git` checkout with one committed file. Removed by the case that made it. */
function scratchRepo(t, name = "component") {
  const directory = mkdtempSync(path.join(os.tmpdir(), "image-freshness-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q");
  git("config", "user.email", "case@example.com");
  git("config", "user.name", "case");
  writeFileSync(path.join(directory, "file.txt"), `${name}: the bytes\n`);
  git("add", "file.txt");
  git("commit", "-q", "-m", `the ${name} bytes`);
  return { directory, git };
}

/**
 * The rendered compose model, with the tags passed in. Five services DECLARE a build (the pair's two
 * backend builds, the stub, and the frontend's two images), and one carries an image without a build
 * (the database) so the check's SCOPE is pinned too: a build is what makes a tag compulsory.
 */
function model({ backend, frontend, stub }, dirs) {
  return {
    services: {
      "provider-stub": { build: { context: "../stubs/provider" }, image: `testenv/provider-stub:${stub}` },
      "migrate-llmwiki": { build: { context: dirs.backend }, image: `testenv/llmwiki:${backend}` },
      llmwiki: { build: { context: dirs.backend }, image: `testenv/llmwiki:${backend}` },
      "db-llmwiki": { image: "pgvector/pgvector:pg16" },
      server: {
        build: { context: `${dirs.frontend}/server` },
        image: `testenv/agentdoc-server:${frontend}`,
        volumes: [
          { target: "/data/workspace/.pi/skills", source: `${dirs.frontend}/skills` },
          { target: "/home/node/.agents/agents", source: `${dirs.frontend}/agents` },
        ],
      },
      web: { build: { context: `${dirs.frontend}/web` }, image: `testenv/agentdoc-web:${frontend}` },
    },
  };
}

/** The pair's manifest as `pairView` reads it: two components, one building two services. */
const MANIFEST = {
  components: {
    backend: {
      service: "llmwiki",
      database: "llmwiki",
      data_volume: "llmwiki-data",
      volume_key: "RUN_VOLUME_LLMWIKI",
      builds: ["llmwiki", "migrate-llmwiki"],
    },
    frontend: {
      service: "server",
      web_service: "web",
      database: "frontend",
      data_volume: "agentdoc-pgdata",
      volume_key: "RUN_VOLUME_AGENTDOC",
      packages: ["server", "web"],
    },
  },
};

/** A resolved view over two scratch directories, so `verifyModel` reads its own injections. */
function view(t) {
  const backend = scratchRepo(t, "backend").directory;
  const frontend = scratchRepo(t, "frontend").directory;
  mkdirSync(path.join(frontend, "server"));
  mkdirSync(path.join(frontend, "web"));
  return { mode: "working-tree", dirs: { backend, frontend }, manifest: MANIFEST, runRoot: path.join(backend, "runs") };
}

/** Every image tag the rendered model carries, by service. */
function tagsOf(model, services) {
  return Object.fromEntries(
    services.map((service) => {
      const image = String(model.services[service].image);
      return [service, image.slice(image.lastIndexOf(":") + 1)];
    }),
  );
}

test("S1: a tag is the tree identity — `<head12>-<diff16>-<untracked12>`, no `sha256:` and no `local`", () => {
  const tag = tagOf(KNOWN);
  assert.equal(tag, KNOWN_TAG);
  assert.match(tag, TAG_GRAMMAR);
  assert.equal(tag.includes("sha256:"), false, `the tag still carries the hash's prefix: ${tag}`);
  assert.equal(/local|latest/.test(tag), false, `the tag still describes a mode: ${tag}`);
  // A docker tag is `[A-Za-z0-9_.-]`: no colon, no slash, and far under 128 characters.
  assert.match(tag, /^[A-Za-z0-9_.-]+$/);
  assert.ok(tag.length < 128);
});

/**
 * THE PAIR'S OWN RECORD, SPELLED OUT — the one case that is a LITERAL on purpose.
 *
 * The input is a real record's identity (`head`, `diffHash`, `untrackedDigest` as a certificate
 * carries them) and the expected tag is written by hand: `d5173379e8be` is the head's first 12
 * characters, `c8904b38955ce542` the diff's 16, `79e86531efe4` the untracked digest's 12. A human can
 * check all three against the record without running anything, and that is the point: a fixture that
 * CALLS `tagOf` to build its own expectation mirrors whatever `tagOf` does, so a regression in the
 * segment ORDER or in a segment's WIDTH would be reproduced by the expectation and pass. This case
 * therefore pins the ORDER and each segment's WIDTH against the record's own values.
 *
 * It does NOT replace the derived expectations elsewhere — with this literal present the derivation
 * is a consistency check between two tags that must agree, not the only evidence of the grammar.
 */
test("S1: `tagOf` is PINNED to the pair's record — a literal, not a computation of its own answer", () => {
  const record = {
    head: "d5173379e8be41eb2ea8055755f735b78e8e915b",
    diff: "sha256:c8904b38955ce542",
    untrackedDigest: "sha256:79e86531efe459b5cbefec9cedaf0840a26db3ac1d68d9cba9dc9ebf217653e3",
  };
  // ONE literal, in the exact order and widths the grammar declares: head, then diff, then untracked.
  assert.equal(tagOf(record), "d5173379e8be-c8904b38955ce542-79e86531efe4");
  assert.match(tagOf(record), TAG_GRAMMAR);
  // The three segments are the record's OWN prefixes, in that order — spelled separately so a move of
  // one segment into another's place cannot hide inside one string comparison.
  const [head, diff, untracked] = tagOf(record).split("-");
  assert.equal(head, record.head.slice(0, 12));
  assert.equal(diff, record.diff.replace(/^sha256:/, "").slice(0, 16));
  assert.equal(untracked, record.untrackedDigest.replace(/^sha256:/, "").slice(0, 12));
  // THE WIDTH is part of the pin, not a coincidence of the values: 12, 16, 12.
  assert.deepEqual([head.length, diff.length, untracked.length], [12, 16, 12]);
});

test("S1: a stamp that identifies no tree answers the honest tag, not a plausible one", () => {
  const undeterminable = { component: "backend", head: "unknown", diff: "unknown" };
  assert.equal(tagOf(undeterminable), UNIDENTIFIED_TREE_TAG);
  assert.equal(tagOf({ head: "", diff: "" }), UNIDENTIFIED_TREE_TAG);
  assert.doesNotMatch(UNIDENTIFIED_TREE_TAG, /local|latest/);
  // THE INPUT CHARSET IS THE GRAMMAR'S CHARSET. `TAG_GRAMMAR` accepts lowercase hex only, so an
  // uppercase identity — which git never prints, but a hand-written label could carry — must NOT
  // slip through as a tag that then fails the grammar. Two outcomes, and no third: a grammar-
  // matching tag, or the honest `unknown-unknown-unknown`.
  assert.equal(tagOf({ ...KNOWN, head: KNOWN.head.toUpperCase(), diff: KNOWN.diff.toUpperCase() }), UNIDENTIFIED_TREE_TAG);
  assert.equal(tagOf({ ...KNOWN, head: "D5173379E8BE41EB2EA8055755F735B78E8E915B", diff: `sha256:${"A".repeat(64)}` }), UNIDENTIFIED_TREE_TAG);
});

test("S1: `tagOf` is ALL-OR-NOTHING — a stamp without the untracked part answers the honest tag", () => {
  // THE SENTINEL ITSELF, spelled: three `unknown` segments, one per part of the grammar, so a reader
  // of a rendered image name can see WHICH identity is missing rather than a plausible hash.
  assert.equal(UNIDENTIFIED_TREE_TAG, "unknown-unknown-unknown");
  assert.doesNotMatch(UNIDENTIFIED_TREE_TAG, TAG_GRAMMAR);

  // A stamp from BEFORE the untracked part existed carries two parts and MUST NOT answer a tag: the
  // bytes it describes are exactly the bytes whose untracked content nobody measured.
  assert.equal(tagOf({ head: KNOWN.head, diff: KNOWN.diff }), UNIDENTIFIED_TREE_TAG);
  assert.equal(tagOf({ head: KNOWN.head, diff: KNOWN.diff, untracked: "" }), UNIDENTIFIED_TREE_TAG);
  assert.equal(tagOf({ head: KNOWN.head, diff: KNOWN.diff, untrackedDigest: "" }), UNIDENTIFIED_TREE_TAG);
  // ANY of the three unusable is the same answer, never a tag with one `unknown` segment in it.
  assert.equal(tagOf({ ...KNOWN, head: "unknown" }), UNIDENTIFIED_TREE_TAG);
  assert.equal(tagOf({ ...KNOWN, diff: "unknown" }), UNIDENTIFIED_TREE_TAG);
  assert.equal(tagOf({ ...KNOWN, untrackedDigest: "unknown" }), UNIDENTIFIED_TREE_TAG);
  // And the untracked part keeps the same lowercase-hex rule as the other two.
  assert.equal(tagOf({ ...KNOWN, untrackedDigest: CLEAN_UNTRACKED_DIGEST.toUpperCase() }), UNIDENTIFIED_TREE_TAG);
  // The one shape that IS a tag: all three parts, the digest under the identity's own field name.
  assert.equal(tagOf(KNOWN), KNOWN_TAG);
});

test("S1: `tagOfImage` reads the tag after the LAST slash, never a registry port", () => {
  assert.equal(tagOfImage("registry.example:5000/repo:tag"), "tag");
  assert.equal(tagOfImage("registry.example:5000/repo"), undefined);
  assert.equal(tagOfImage("testenv/llmwiki"), undefined);
  assert.equal(tagOfImage("testenv/llmwiki:"), undefined);
  // The shapes this environment actually renders, for the two cases that must NOT be `undefined`.
  assert.equal(tagOfImage(`testenv/llmwiki:${KNOWN_TAG}`), KNOWN_TAG);
  assert.equal(tagOfImage("pgvector/pgvector:pg16"), "pg16");
});

test("S1: IDENTICAL BYTES REUSE ONE IMAGE — the same tree answers the same tag twice", (t) => {
  const { directory } = scratchRepo(t);
  const first = stampOfRepo(directory);
  const second = stampOfRepo(directory);
  assert.equal(first.status, "ok", first.reason);
  assert.equal(tagOf(first), tagOf(second));
  assert.match(tagOf(first), TAG_GRAMMAR);
});

test("S1: ONE CHANGED BYTE REBUILDS ONE COMPONENT — only the edited tree's tag moves", (t) => {
  const backend = scratchRepo(t, "backend");
  const frontend = scratchRepo(t, "frontend");
  const before = {
    backend: tagOf(stampOfRepo(backend.directory, "backend")),
    frontend: tagOf(stampOfRepo(frontend.directory, "frontend")),
  };
  writeFileSync(path.join(frontend.directory, "file.txt"), "frontend: one changed byte\n");
  const after = {
    backend: tagOf(stampOfRepo(backend.directory, "backend")),
    frontend: tagOf(stampOfRepo(frontend.directory, "frontend")),
  };
  assert.equal(after.backend, before.backend, "the backend did not change, so its tag may not either");
  assert.notEqual(after.frontend, before.frontend, "the frontend changed, so its tag must move");
  assert.match(after.frontend, TAG_GRAMMAR);
});

test("S1: TWO DIRTY STATES KEEP BOTH IMAGES — two diffs answer two tags", (t) => {
  const { directory } = scratchRepo(t);
  const clean = tagOf(stampOfRepo(directory));
  const states = [];
  for (const bytes of ["first dirty state\n", "second dirty state\n"]) {
    writeFileSync(path.join(directory, "file.txt"), bytes);
    states.push(tagOf(stampOfRepo(directory)));
  }
  assert.notEqual(states[0], states[1], "two dirty states answered ONE tag — the second build overwrites the first");
  assert.notEqual(states[0], clean);
  assert.notEqual(states[1], clean);
  for (const tag of states) assert.match(tag, TAG_GRAMMAR);
});

test("S1: THE CASE THAT MATTERED — editing a file that is ALREADY untracked moves the tag", (t) => {
  const { directory } = scratchRepo(t);
  const untracked = path.join(directory, "notes.md");
  const stampNow = () => stampOfRepo(directory);

  // ONE untracked path: exactly the state two agents work in, because their work is not committed.
  writeFileSync(untracked, "first draft\n");
  const first = stampNow();
  assert.equal(first.status, "ok", first.reason);
  const tagA = tagOf(first);

  // EDIT THAT SAME FILE. It stays untracked, so the path list and the count are unmoved and
  // `git diff HEAD` is byte-identical — which is precisely why the tracked diff alone could not see
  // this edit and answered the SAME tag for two different dirty states.
  writeFileSync(untracked, "second draft, different bytes\n");
  const second = stampNow();
  const tagB = tagOf(second);

  assert.notEqual(tagB, tagA, "two different dirty states answered ONE tag — the second build reuses the first image, and the record that names it names bytes nobody built");
  assert.match(tagA, TAG_GRAMMAR);
  assert.match(tagB, TAG_GRAMMAR);
  // WHY the tag moved while nothing else did: the identity's 
  // tracked half is byte-identical and its COUNT is unchanged, so the third part — the untracked
  // DIGEST — is the only field that can carry this edit.
  assert.equal(second.head, first.head, "the head did not move");
  assert.equal(second.diff, first.diff, "the tracked diff is byte-identical — it cannot see an untracked edit");
  assert.equal(first.untracked, 1);
  assert.equal(second.untracked, first.untracked, "the count is the same — it cannot see the edit either");
  assert.notEqual(second.untrackedDigest, first.untrackedDigest, "the untracked DIGEST moved, and it is the part the tag reads");
});

test("S1: a CLEAN tree and one with a single untracked file answer DIFFERENT tags", (t) => {
  const { directory } = scratchRepo(t);
  const clean = stampNowTag(directory);
  writeFileSync(path.join(directory, "untracked.txt"), "bytes no commit carries\n");
  const withUntracked = stampNowTag(directory);
  assert.notEqual(withUntracked, clean, "an untracked file is part of the identity, so it must move the tag");
  for (const tag of [clean, withUntracked]) assert.match(tag, TAG_GRAMMAR);
  // ... and removing the file returns to the clean tag: the value is the BYTES, not a counter.
  rmSync(path.join(directory, "untracked.txt"));
  assert.equal(stampNowTag(directory), clean);
});

test("S1: a SUBTREE's stamp carries the untracked digest of THAT subtree — the provider stub's honest value", (t) => {
  const { directory, git } = scratchRepo(t, "core");
  const stub = path.join(directory, "stubs", "provider");
  mkdirSync(stub, { recursive: true });
  writeFileSync(path.join(stub, "stub.txt"), "the stub's tracked bytes\n");
  git("add", "stubs/provider/stub.txt");
  git("commit", "-q", "-m", "the stub");
  const stampOfStub = () => stampOf({ component: "provider-stub", mode: "working-tree", tree: () => ({ dir: stub, kind: "path" }) }, VIEW);

  const clean = stampOfStub();
  assert.equal(clean.status, "ok", clean.reason);
  assert.equal(clean.untrackedDigest, CLEAN_UNTRACKED_DIGEST, "a subtree with nothing untracked answers the clean constant");
  assert.equal(clean.diff, CLEAN_DIFF_HASH);

  // AN UNTRACKED FILE ELSEWHERE IN THE REPOSITORY is not the stub's bytes: a whole-tree listing would
  // move here, and the stub's image would be rebuilt for code it does not contain.
  writeFileSync(path.join(directory, "elsewhere.txt"), "not the stub\n");
  const outside = stampOfStub();
  assert.equal(outside.untrackedDigest, clean.untrackedDigest, "an untracked path outside the subtree is not part of its identity");
  assert.equal(tagOf(outside), tagOf(clean));

  // A file INSIDE the subtree is, and it moves both the digest and the tag — including an edit to a
  // file that is already untracked, which no other field can see.
  writeFileSync(path.join(stub, "new.txt"), "the stub's untracked bytes\n");
  const inside = stampOfStub();
  assert.notEqual(inside.untrackedDigest, clean.untrackedDigest);
  writeFileSync(path.join(stub, "new.txt"), "the stub's untracked bytes, edited\n");
  const edited = stampOfStub();
  assert.notEqual(edited.untrackedDigest, inside.untrackedDigest, "the subtree's own untracked edit must move its digest");
  assert.notEqual(tagOf(edited), tagOf(inside), "and therefore its tag");
  for (const tag of [tagOf(clean), tagOf(inside), tagOf(edited)]) assert.match(tag, TAG_GRAMMAR);
});

test("S1: TWO SERVICES, ONE TAG — four built image lines answer exactly two tags, and `:local` is refused", (t) => {
  const resolved = view(t);
  const tags = { backend: KNOWN_TAG, frontend: FRONTEND_TAG, stub: STUB_TAG };
  const rendered = model(tags, resolved.dirs);

  const built = tagsOf(rendered, ["migrate-llmwiki", "llmwiki", "server", "web"]);
  const distinct = new Set(Object.values(built));
  assert.deepEqual([...distinct].sort(), [tags.backend, tags.frontend].sort(), `four image lines answered ${[...distinct].join(", ")}`);
  // The two backend services and the two frontend images keep their OWN repository names.
  assert.equal(rendered.services.llmwiki.image, `testenv/llmwiki:${tags.backend}`);
  assert.equal(rendered.services["migrate-llmwiki"].image, rendered.services.llmwiki.image);
  assert.equal(rendered.services.server.image, `testenv/agentdoc-server:${tags.frontend}`);
  assert.equal(rendered.services.web.image, `testenv/agentdoc-web:${tags.frontend}`);

  const expected = serviceTags(tags);
  assert.deepEqual(verifyModel(rendered, resolved, expected), [], "the render's own tags must be accepted");

  // THE DEFECT: a `:local` tag is not a tree identity, and the refusal names the service AND the tag.
  rendered.services.web.image = "testenv/agentdoc-web:local";
  const problems = verifyModel(rendered, resolved, expected);
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], /^web: /);
  assert.ok(problems[0].includes("testenv/agentdoc-web:local"), problems[0]);
  assert.ok(problems[0].includes("'local'"), problems[0]);

  // A tag nobody attached to a tree is the same refusal, because it names bytes no stamp describes.
  const unexportedTag = "deadbeefcafe-0123456789abcdef-e3b0c44298fc";
  rendered.services.web.image = `testenv/agentdoc-web:${unexportedTag}`;
  const unexported = verifyModel(rendered, resolved, expected);
  assert.equal(unexported.length, 1, unexported.join("\n"));
  assert.match(unexported[0], /^web: /);
  assert.ok(unexported[0].includes(unexportedTag), unexported[0]);
});

test("S1: A SWAPPED TAG IS REFUSED — the backend's own tag on the frontend's `web` image", (t) => {
  const resolved = view(t);
  const tags = { backend: KNOWN_TAG, frontend: FRONTEND_TAG, stub: STUB_TAG };
  const rendered = model(tags, resolved.dirs);
  const expected = serviceTags(tags);
  assert.deepEqual(verifyModel(rendered, resolved, expected), [], "the correct model is accepted");

  // THE HOLE THIS CASE CLOSES: a flat set of exported tags accepted this, because the backend's tag IS
  // an exported tag. `certify` compares the image's LABELS, which a swapped interpolation does not
  // change, so nothing downstream caught it: the frontend's bytes would have named the backend's
  // identity. The rule is equality with the SERVICE's own tag, so the swap is refused by name.
  rendered.services.web.image = `testenv/agentdoc-web:${tags.backend}`;
  const swapped = verifyModel(rendered, resolved, expected);
  assert.equal(swapped.length, 1, swapped.join("\n"));
  assert.match(swapped[0], /^web: /);
  assert.ok(swapped[0].includes(tags.backend), swapped[0]);
  assert.ok(swapped[0].includes(tags.frontend), swapped[0]);
  assert.ok(swapped[0].includes("STAMP_SERVICE_WEB_TAG"), swapped[0]);

  // The same swap the other way: the frontend's tag on a backend service.
  rendered.services.web.image = `testenv/agentdoc-web:${tags.frontend}`;
  rendered.services.llmwiki.image = `testenv/llmwiki:${tags.frontend}`;
  const reversed = verifyModel(rendered, resolved, expected);
  assert.equal(reversed.length, 1, reversed.join("\n"));
  assert.match(reversed[0], /^llmwiki: /);
  assert.ok(reversed[0].includes("STAMP_SERVICE_LLMWIKI_TAG"), reversed[0]);
});

test("S1: a build service whose OWN tag was never exported is REFUSED, naming the variable", (t) => {
  const resolved = view(t);
  const tags = { backend: KNOWN_TAG, frontend: FRONTEND_TAG, stub: STUB_TAG };
  const rendered = model(tags, resolved.dirs);
  const expected = serviceTags(tags);
  delete expected.web;
  const problems = verifyModel(rendered, resolved, expected);
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], /^web: /);
  assert.ok(problems[0].includes("STAMP_SERVICE_WEB_TAG"), problems[0]);
  assert.match(problems[0], /no STAMP_SERVICE_WEB_TAG was exported/);
});

test("S1: the DEFAULT expectation is read from the environment the render exported", (t) => {
  const resolved = view(t);
  const tags = { backend: KNOWN_TAG, frontend: FRONTEND_TAG, stub: STUB_TAG };
  const rendered = model(tags, resolved.dirs);

  // The render's own environment: save it, clear every STAMP_ key, then set exactly the per-service
  // keys `scripts/image-freshness.mjs --export` emits. Restored in `t.after`, whatever happens.
  const saved = Object.entries(process.env).filter(([key]) => key.startsWith("STAMP_"));
  t.after(() => {
    for (const key of Object.keys(process.env)) if (key.startsWith("STAMP_")) delete process.env[key];
    for (const [key, value] of saved) process.env[key] = value;
  });
  for (const key of Object.keys(process.env)) if (key.startsWith("STAMP_")) delete process.env[key];
  process.env.STAMP_SERVICE_LLMWIKI_TAG = tags.backend;
  process.env.STAMP_SERVICE_MIGRATE_LLMWIKI_TAG = tags.backend;
  process.env.STAMP_SERVICE_PROVIDER_STUB_TAG = tags.stub;
  process.env.STAMP_SERVICE_SERVER_TAG = tags.frontend;
  process.env.STAMP_SERVICE_WEB_TAG = tags.frontend;

  assert.deepEqual(verifyModel(rendered, resolved), [], "the environment's own tags must be accepted");

  delete process.env.STAMP_SERVICE_WEB_TAG;
  const missing = verifyModel(rendered, resolved);
  assert.equal(missing.length, 1, missing.join("\n"));
  assert.match(missing[0], /^web: /);
  assert.ok(missing[0].includes("STAMP_SERVICE_WEB_TAG"), missing[0]);
});

test("S1: a service that declares a build and carries NO tag renders `latest`, and is refused", (t) => {
  const resolved = view(t);
  const rendered = model({ backend: KNOWN_TAG, frontend: KNOWN_TAG, stub: KNOWN_TAG }, resolved.dirs);
  rendered.services.llmwiki.image = "testenv/llmwiki";
  const problems = verifyModel(rendered, resolved, serviceTags({ backend: KNOWN_TAG, frontend: KNOWN_TAG, stub: KNOWN_TAG }));
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], /^llmwiki: /);
  assert.match(problems[0], /latest/);
  // The database carries an image WITHOUT a build: it is not this check's subject.
  assert.equal(problems.some((one) => one.startsWith("db-llmwiki: ")), false);
});

test("S1: the exported surface carries STAMP_<COMPONENT>_TAG for every row of the stamp table", (t) => {
  const resolved = view(t);
  const table = stampTable(resolved);
  const names = table.map((definition) => definition.component);
  // The stub is a row of the table, so it gets a tag like every other row — it is `kind: "path"`, and
  // its head is the subtree's blob sha inside HEAD, which the grammar does not care about.
  assert.deepEqual(names, ["backend", "frontend", "provider-stub"]);

  const stamps = {};
  for (const definition of table) {
    stamps[definition.component] = {
      component: definition.component,
      head: "a".repeat(12) + "b".repeat(28),
      diff: `sha256:${"c".repeat(16)}${"d".repeat(48)}`,
      untracked: 0,
      untrackedDigest: `sha256:${"e".repeat(12)}${"f".repeat(52)}`,
      mode: "working-tree",
      root: "somewhere",
    };
  }
  const exported = asExport(stamps, table);
  for (const definition of table) {
    const prefix = definition.component.toUpperCase().replace(/-/g, "_");
    const tag = tagOf(stamps[definition.component]);
    // ONE computation: the exported tag is the pure function applied to THAT row's own stamp, so a
    // tag and the label beside it cannot disagree.
    assert.ok(exported.includes(`export STAMP_${prefix}_TAG='${tag}'`), `no STAMP_${prefix}_TAG in:\n${exported}`);
    assert.match(tag, TAG_GRAMMAR);
    // AND EVERY SERVICE OF THAT ROW gets its own variable, carrying the SAME tag — the one value the
    // component's build produced. `verifyModel` compares against these, so a service and its tag are
    // bound by the table and not by a name a compose file could swap.
    for (const service of definition.services) {
      const key = `STAMP_SERVICE_${service.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_TAG`;
      assert.ok(exported.includes(`export ${key}='${tag}'`), `no ${key} in:\n${exported}`);
    }
  }
  assert.ok(exported.includes("export STAMP_SERVICE_MIGRATE_LLMWIKI_TAG="), "the hyphen's service key is not the normalized shape");
  assert.equal(/export \w*_SUFFIX=/.test(exported), false, "an image suffix is still exported");
  // AND NOTHING NEW: the untracked part of the identity lives in the TAG, so no image label was added
  // for it — the pair's compose includes declare the labels and are outside this change's surface.
  assert.equal(/export \w*_UNTRACKED\w*=/.test(exported), false, "an untracked variable was added to the exported surface");
});

test("S1 PRESERVE: verifyModel still refuses a service whose build context is another tree", (t) => {
  const resolved = view(t);
  const rendered = model({ backend: KNOWN_TAG, frontend: KNOWN_TAG, stub: KNOWN_TAG }, resolved.dirs);
  rendered.services.llmwiki.build.context = resolved.dirs.frontend;
  const problems = verifyModel(rendered, resolved, serviceTags({ backend: KNOWN_TAG, frontend: KNOWN_TAG, stub: KNOWN_TAG }));
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], /^llmwiki: build context is /);
});

test("S1: the reader resolves a HYPHENATED service through serviceKeyOf", (t) => {
  const resolved = view(t);
  const tags = { backend: KNOWN_TAG, frontend: FRONTEND_TAG, stub: STUB_TAG };
  const rendered = model(tags, resolved.dirs);
  // THE TWO SPELLINGS OF ONE SERVICE. The render exports `STAMP_SERVICE_MIGRATE_LLMWIKI_TAG` — the
  // hyphen became `_` — while the compose model calls the service `migrate-llmwiki`. A reader that
  // looked the service up by its raw compose key would never find the variable; a reader that
  // normalized only one side would report a missing tag for a service that has one. So the map is
  // injected under the UNDERSCORE spelling and the model keeps the hyphen, which is the pair the
  // reader has to join.
  const expected = serviceTags(tags);
  delete expected["migrate-llmwiki"];
  expected.migrate_llmwiki = tags.backend;
  assert.deepEqual(verifyModel(rendered, resolved, expected), [], "the hyphenated service's own tag was not found");

  // And with that variable absent, the refusal names the COMPOSE service and the EXPORTED variable.
  delete expected.migrate_llmwiki;
  const problems = verifyModel(rendered, resolved, expected);
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], /^migrate-llmwiki: /);
  assert.ok(problems[0].includes("STAMP_SERVICE_MIGRATE_LLMWIKI_TAG"), problems[0]);
});

// ---------------------------------------------------------------------------------------
// S7b — ONE OWNER: `stampOf` answers `treeIdentity`, it does not compute it again
// ---------------------------------------------------------------------------------------

test("S7b: a component's stamp IS `treeIdentity`'s own fields — one owner, no second computation", (t) => {
  const { directory } = scratchRepo(t, "backend");

  // THE CLAIM, stated as an assertion rather than as a review note: `stampOf` for a `kind: "repo"`
  // component does not ask git a second time, so the two readers cannot disagree about one tree. A
  // field renamed or dropped on either side breaks here instead of drifting silently.
  const assertSameIdentity = (when) => {
    const identity = treeIdentity("backend", directory);
    const stamp = stampOfRepo(directory);
    assert.equal(stamp.status, "ok", stamp.reason);
    assert.equal(stamp.head, identity.head, `${when}: head`);
    assert.equal(stamp.diff, identity.diffHash, `${when}: diff is treeIdentity's diffHash, never a second hash`);
    assert.equal(stamp.untracked, identity.untracked, `${when}: the count`);
    assert.equal(stamp.untrackedDigest, identity.untrackedDigest, `${when}: the digest that binds WHICH untracked bytes`);
    // THE UNTRACKED PRIMITIVE IS THE SAME ONE `treeIdentity` USES — the whole tree asks for the empty
    // subpath, so the answer a caller gets from `untrackedDigestUnder` and the answer inside the
    // identity are one value, not two computations that happen to agree today.
    assert.equal(untrackedDigestUnder("backend", directory, {}), identity.untrackedDigest, `${when}: untrackedDigestUnder`);
    return identity;
  };

  // A CLEAN tree first — the trivial state, where a second computation would have to be wrong in an
  // obvious way to be caught here.
  const clean = assertSameIdentity("clean");
  assert.equal(clean.untrackedDigest, CLEAN_UNTRACKED_DIGEST);
  assert.equal(clean.diffHash, CLEAN_DIFF_HASH);

  // AND A TREE WITH SOMETHING UNTRACKED, which is where the two readers could actually diverge: the
  // count and the digest both carry content now, so an implementation that listed the paths twice —
  // or normalised them differently — would stop agreeing.
  writeFileSync(path.join(directory, "untracked.txt"), "bytes no commit carries\n");
  const dirty = assertSameIdentity("one untracked file");
  assert.equal(dirty.untracked, 1);
  assert.notEqual(dirty.untrackedDigest, CLEAN_UNTRACKED_DIGEST);
  // The tag therefore names the same three fields on both sides.
  assert.equal(tagOf(stampOfRepo(directory)), tagOf({ head: dirty.head, diff: dirty.diffHash, untracked: dirty.untrackedDigest }));
});
