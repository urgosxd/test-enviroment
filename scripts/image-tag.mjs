/**
 * @file scripts/image-tag.mjs
 * @description THE IMAGE TAG IS A COMPONENT'S TREE IDENTITY — the grammar, in one place.
 *
 * ## Why this file exists at all
 *
 * Every image this environment builds carries two facts about the tree it came from: the `image:`
 * ref the pair's compose interpolates, and the `testenv.stamp.*` labels the include writes onto the
 * image. Those two used to be computed in two places, and they disagreed: the reference said
 * `:local` (one tag for every build of a component) while the labels said which commit and which
 * diff produced the bytes. So every build OVERWROTE the previous one, and a record that named the
 * old image named an id Docker had already dropped.
 *
 * The tag is therefore DERIVED FROM THE SAME STAMP as the labels, and this module is the one place
 * that derivation lives: `scripts/image-freshness.mjs` calls {@link tagOf} once per component and
 * exports the answer as `STAMP_<COMPONENT>_TAG` beside `_HEAD`/`_DIFF`/`_MODE`/`_ROOT`, so a tag
 * and the label beside it cannot say different things. It is a SEPARATE module and not a function
 * in either of those two files because `scripts/repositories.mjs` must be able to read what a tag
 * is (to refuse a build service whose tag the render never exported) while
 * `scripts/image-freshness.mjs` imports `scripts/repositories.mjs`: keeping the grammar here is
 * what lets both read it without an import cycle, and there is exactly ONE tag computation in the
 * tree.
 *
 * ## The grammar, and what it is NOT
 *
 *   `<head12>-<diff16>-<untracked12>`
 *
 * `head12` is the first 12 hex characters of the component's stamp `head`, `diff16` is the 16 hex
 * characters of its stamp `diff`, and `untracked12` is the first 12 hex characters of its stamp
 * `untrackedDigest`; the `sha256:` prefix is STRIPPED from the two digests. The result is docker-tag
 * legal (`[A-Za-z0-9_.-]`, well under 128 characters) and it names the BYTES, nothing else.
 *
 * ## Why the THIRD segment exists — the two-agent case, in the record's own numbers
 *
 * The first version of this tag carried `head` and `diff` only, and `diff` is the TRACKED diff
 * (`git diff HEAD`). An untracked file moves NEITHER: it is not in `HEAD` and it is not in the diff
 * against `HEAD`, so the hash is byte-identical while the bytes are not. The pair's own evidence
 * measured it — `evidence/two-agents` (frontend `untracked: 1`, `untrackedDigest: sha256:79e86531…`)
 * and `evidence/two-agents-clean` (`untracked: 0`, the clean digest) BOTH named
 * `testenv/agentdoc-server:eb5a430c5dcd-e3b0c44298fc1c14`, with DIFFERENT image ids: two different dirty
 * states shared one tag, so the second build re-pointed the first build's tag and Docker removed the
 * image the first record named. Two agents working on one day is exactly that state — their work is
 * not committed. So the third segment is the UNTRACKED digest (`scripts/repositories.mjs`'s digest of
 * the untracked paths AND their contents), the same field the record carries, and any change to any
 * of the three moves the tag.
 *
 * What is still NOT in the tag, and why:
 *
 *   * the MODE is not in it. `working-tree` and `clone` builds of identical bytes are identical
 *     images, so they share one tag, and the mode stays a LABEL (`testenv.stamp.mode`) — two runs
 *     of the same bytes sharing one image is the point, not a collision.
 *   * the component is not in it, because the component is in the REPOSITORY name
 *     (`testenv/llmwiki`, `testenv/agentdoc-web`): two services that share one image share one tag
 *     variable, and two images of one component keep their own repository names.
 *   * the compose render's own `RUN_ID` is not in it: a tag that moved with a run would make the same
 *     bytes two images again.
 *
 * A stamp with ANY of the three parts unusable (`unknown`, empty, or not lowercase hex — what
 * `scripts/image-freshness.mjs` exports for a component whose tree cannot be read) answers
 * {@link UNIDENTIFIED_TREE_TAG}: `unknown-unknown-unknown`, one `unknown` per segment, so a reader of
 * a rendered image name can see which part of the identity is missing. That is not a fallback to a
 * shared `local`: it is the honest statement that these bytes have no identity, it is visible in the
 * rendered image name, and `certify` refuses to call such an image proof of anything.
 */

/** The tag grammar, spelled once: `head12`, `diff16`, `untracked12`, all lowercase hex. */
export const TAG_GRAMMAR = /^[0-9a-f]{12}-[0-9a-f]{16}-[0-9a-f]{12}$/;

/** The tag of a tree nobody could identify — honest, not a plausible hash, one `unknown` per part. */
export const UNIDENTIFIED_TREE_TAG = "unknown-unknown-unknown";

/**
 * The tags this environment RETIRED. Neither is a tree identity, so neither may be rendered again:
 * `local` was the suffix the retired per-mode tag returned for every working-tree build (the
 * overwrite this grammar removes), and `latest` is what compose derives for an image reference with
 * no tag at all.
 * `scripts/repositories.mjs` refuses both BY NAME on a service that declares a build.
 */
export const RETIRED_TAGS = ["local", "latest"];

const HEAD_CHARS = 12;
const DIFF_CHARS = 16;
const UNTRACKED_CHARS = 12;

/** A stamp part is usable only when it carries at least the hex characters the tag keeps. */
function usable(value, count) {
  // LOWERCASE HEX ONLY, which is exactly {@link TAG_GRAMMAR}'s charset: with a case-insensitive test
  // an uppercase identity would produce an UPPERCASE tag that fails the grammar, i.e. a value in
  // neither of the two states that exist. Git prints lowercase hex, so nothing legitimate is lost.
  return typeof value === "string" && new RegExp(`^[0-9a-f]{${count},}$`).test(value.trim());
}

/** One grammar segment: the digest without its `sha256:` prefix, sliced to the characters kept. */
function segment(value, count) {
  const text = String(value ?? "").trim().replace(/^sha256:/, "");
  return usable(text, count) ? text.slice(0, count) : undefined;
}

/**
 * HOW A SERVICE NAME BECOMES PART OF A VARIABLE NAME: uppercased, every non-alphanumeric character
 * replaced by `_` — `migrate-llmwiki` → `MIGRATE_LLMWIKI`.
 *
 * Spelled HERE, beside the tag grammar, because it is the other half of the same contract: the
 * render exports `STAMP_SERVICE_<SERVICE>_TAG` under this rule and the reader looks it up under this
 * rule, so a service name can be spelled with a hyphen in one place and be found in the other. Two
 * spellings of this transformation would be two ways to name one service — the defect the tag itself
 * removed.
 *
 * @param {string} service a compose service key
 * @returns {string}
 */
export function serviceKeyOf(service) {
  return String(service).toUpperCase().replace(/[^A-Z0-9]/g, "_");
}

/**
 * THE ONE TAG COMPUTATION: a stamp in, its tag out. Pure — no shell, no git, no environment.
 *
 * THREE PARTS, ALL-OR-NOTHING. The identity the record carries is `head`, `diffHash` and
 * `untrackedDigest`, so the tag keeps one segment of each — and a stamp missing any of them answers
 * {@link UNIDENTIFIED_TREE_TAG} rather than a tag with an invented segment.
 *
 * WHICH FIELD CARRIES THE UNTRACKED PART. It is the untracked DIGEST, and it is read from
 * `untrackedDigest` when the stamp carries a whole identity (`scripts/image-freshness.mjs`'s stamp is
 * a `treeIdentity` mapped field for field, where `untracked` is the COUNT) and from `untracked`
 * otherwise, which is how a caller projects an identity's three parts and nothing else (that is what
 * `scripts/certify.mjs`'s stamp comparison passes). ONE derivation, and a stamp that carries neither
 * — or a COUNT under `untracked` and no digest at all — answers the honest sentinel, never a tag
 * built from a number of paths.
 *
 * @param {{head?: string, diff?: string, untracked?: string, untrackedDigest?: string}} stamp
 *   a component's stamp, as `stampOf` answers it, or an identity projected to its three parts
 * @returns {string} `<head12>-<diff16>-<untracked12>`, or {@link UNIDENTIFIED_TREE_TAG}
 */
export function tagOf(stamp) {
  const untrackedSource = stamp?.untrackedDigest ?? stamp?.untracked;
  const head = segment(stamp?.head, HEAD_CHARS);
  const diff = segment(stamp?.diff, DIFF_CHARS);
  const untracked = segment(untrackedSource, UNTRACKED_CHARS);
  if (head === undefined || diff === undefined || untracked === undefined) return UNIDENTIFIED_TREE_TAG;
  return `${head}-${diff}-${untracked}`;
}

/**
 * The TAG of an image reference, or `undefined` when it carries none.
 *
 * A tag is what follows the LAST colon, and only when that colon comes after the last slash: in
 * `registry.example:5000/repo:tag` the first colon is the port and the second is the tag, so the
 * slash test is what keeps a registry's port from being read as a tag. `undefined` is the answer
 * compose turns into `latest`, which is why a caller must treat it as a refusal and not a default.
 *
 * @param {unknown} image the rendered `services.<name>.image`
 * @returns {string|undefined}
 */
export function tagOfImage(image) {
  const text = String(image ?? "").trim();
  if (text === "") return undefined;
  const colon = text.lastIndexOf(":");
  if (colon === -1 || colon < text.lastIndexOf("/")) return undefined;
  const tag = text.slice(colon + 1);
  return tag === "" ? undefined : tag;
}
