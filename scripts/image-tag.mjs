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
 *   `<head12>-<diff16>`
 *
 * `head12` is the first 12 hex characters of the component's stamp `head` and `diff16` is the 16
 * hex characters of its stamp `diff` with the `sha256:` prefix STRIPPED. The result is docker-tag
 * legal (`[A-Za-z0-9_.-]`, well under 128 characters) and it names the BYTES, nothing else:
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
 * A stamp that identifies NO tree (`head`/`diff` = `unknown`, which is what
 * `scripts/image-freshness.mjs` exports for a component whose tree cannot be read) answers
 * {@link UNIDENTIFIED_TREE_TAG}. That is not a fallback to a shared `local`: it is the honest
 * statement that these bytes have no identity, it is visible in the rendered image name, and
 * `certify` refuses to call such an image proof of anything.
 */

/** The tag grammar, spelled once. `head12` hex, a hyphen, `diff16` hex. */
export const TAG_GRAMMAR = /^[0-9a-f]{12}-[0-9a-f]{16}$/;

/** The tag of a tree nobody could identify — honest, not a plausible hash. */
export const UNIDENTIFIED_TREE_TAG = "unknown-unknown";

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

/** A stamp part is usable only when it carries at least the hex characters the tag keeps. */
function usable(value, count) {
  // LOWERCASE HEX ONLY, which is exactly {@link TAG_GRAMMAR}'s charset: with a case-insensitive test
  // an uppercase identity would produce an UPPERCASE tag that fails the grammar, i.e. a value in
  // neither of the two states that exist. Git prints lowercase hex, so nothing legitimate is lost.
  return typeof value === "string" && new RegExp(`^[0-9a-f]{${count},}$`).test(value.trim());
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
 * @param {{head?: string, diff?: string}} stamp a component's stamp, as `stampOf` answers it
 * @returns {string} `<head12>-<diff16>`, or {@link UNIDENTIFIED_TREE_TAG}
 */
export function tagOf(stamp) {
  const head = String(stamp?.head ?? "").trim();
  const diff = String(stamp?.diff ?? "").trim().replace(/^sha256:/, "");
  if (!usable(head, HEAD_CHARS) || !usable(diff, DIFF_CHARS)) return UNIDENTIFIED_TREE_TAG;
  return `${head.slice(0, HEAD_CHARS)}-${diff.slice(0, DIFF_CHARS)}`;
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
