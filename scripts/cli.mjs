#!/usr/bin/env node
/**
 * @file scripts/cli.mjs
 * @description THE VERBS: bring the stack up, run the one scenario, certify what it tested, cite the record, take it down.
 *
 * ## What this file is
 *
 * The validated front-end a human types as `./bin/testenv`. It owns the command list below — `doctor`,
 * `up`, `scenario`, `certify`, `citation`, `down` — and each of them dispatches to the make target of the
 * same name, with the same environment, propagating its stdout, stderr and exit code. The RECIPES
 * live in the `Makefile` (one place, one compose entry point); this file validates the input BEFORE a
 * child process exists, so a typo is exit 2 with nothing started rather than a half-built stack.
 *
 * The COUNT is deliberately not written here: a sentence that says how many verbs there are is a
 * sentence that goes stale the day one is added, and it goes stale in the one place a reader trusts.
 * The list is the list.
 *
 * ## What this file deliberately is NOT
 *
 * No ladder, no gate, no feature validation and no policy: this repository does ONE thing — bring the
 * stack up, run one multi-repository scenario, WRITE DOWN what those two proved together, DECIDE
 * whether that record may still be cited, and take it down. `certify` records a measurement; it
 * decides nothing about whether a change may merge, and `citation` decides only whether a record may
 * be cited TODAY — neither of them judges the change, and each one's page says so in words a reader
 * cannot mistake. A verb that is not in the list is not "not yet implemented", it is refused,
 * because a surface that keeps a stray verb alive is a surface a reader has to check against the
 * recipe list to learn what is real.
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
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { profile } from "./run-profile.mjs";
// The feature-name PATTERN is ONE definition, owned by the program that consumes it
// (`scripts/certify.mjs`), and this CLI borrows it rather than keeping a second copy: two patterns
// for one name are two answers to one question, and they drift on the day one of them is widened.
import { FEATURE_PATTERN } from "./certify.mjs";
// THE LANE'S OWN VERDICT, read back from the record it wrote. `scenario`'s exit code is not make's
// any more, and the record's path and schema are decided in ONE place — `scenarios/lib/lane.mjs`
// writes it, `scripts/scenario-status.mjs` reads it with that module's own resolver, so the reader
// cannot answer about a directory the writer never used. The VARIABLE's name comes from the same
// module, so the value this file hands its child and the value the writer records cannot be spelled
// two different ways.
import { readScenarioStatus, scenarioStatusDirectory, SCENARIO_INVOCATION_VARIABLE } from "./scenario-status.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The `--run-id` flag, spelled once in {@link FLAGS}: every verb derives its run identity from it. */
/**
 * Every flag any verb takes, spelled ONCE, with the KIND of value it accepts.
 *
 * A `value` flag takes exactly one value (`--run-id r1`, or `--run-id=r1`). A `boolean` flag takes
 * NONE: it exists because a MODE is claimed by the flag's PRESENCE — "this tree is dirty and I know
 * it" and "you may displace that record" are decisions, and the fact that the flag was typed is the
 * whole of the decision. A value would invite a second spelling of one decision
 * (`--working-tree=false`), and the second spelling is where a `false` eventually means `true`.
 * Giving a boolean flag a value, or giving any flag twice, is misuse with nothing started.
 *
 * It is EXPORTED because the refusal that answers an unknown flag ENUMERATES it, and
 * `scripts/certify.test.mjs` asserts that the enumeration equals this table: the sentence and the table
 * are one fact, so the test reads the table instead of keeping a second copy of it.
 */
export const FLAGS = Object.freeze({
  "run-id": { kind: "value", metavar: "<id>", summary: "run an ISOLATED lane: its own project, network, ports, databases and artifacts" },
  scenario: { kind: "value", metavar: "<name>", summary: "run ONE case by name (default: every case the PAIR's `scenarios/` holds)" },
  feature: { kind: "value", metavar: "<name>", summary: "the feature this certificate is about — the name of its directory under the pair's evidence/" },
  "working-tree": { kind: "boolean", summary: "certify the UNCOMMITTED bytes as they are: LOCAL-ONLY, publishable: false (required when either tree is dirty)" },
  replace: { kind: "boolean", summary: "may displace an existing evidence/<feature>/certificate.json — both sha256 values are printed first" },
  certificate: { kind: "value", metavar: "<path>", summary: "the record to cite: its certificate.json, or the certificate.txt beside it" },
  sha256: { kind: "value", metavar: "<hash>", summary: "the sha256 of the bytes you are citing — accepted with or without the `sha256:` prefix, and refused when it is not what the named file hashes to" },
  "local-only": { kind: "boolean", summary: "claim a LOCAL-ONLY record in this same act — the claim is the human's, and the tool never adds it" },
  // A RENDERING, not a decision: the same checks and the same verdict, formatted for a machine. Both
  // halves are required — this table and the `parse()` line below — because a flag declared here and
  // never read is silently dropped, and `scripts/certify.test.mjs` compares this table's keys to the
  // sentence the help page prints, so the two cannot drift.
  json: { kind: "boolean", summary: "emit the same checks and the same verdict as JSON, machine-readably — one computation, two renderings" },
});

/**
 * THE VERBS, and nothing else.
 *
 * `target` is the make target of the same name: one owner of the recipe, two ways to reach it.
 */
export const COMMANDS = Object.freeze([
  {
    name: "up",
    target: "up",
    flags: ["run-id"],
    summary: "Bring the stack up: run the pair's one-shots to completion, build what is stale, start the lane, recreate a container whose image moved, wait on Docker's health",
    guarantees: [
      "WHAT `up` starts and IN WHAT ORDER comes from the PAIR, never from a literal: the manifest's `lane` is the boot order, `collector` is the lane plus the one-shot set, and the one-shot set — `collector` minus `lane` — runs to completion BEFORE the lane, with compose's own `depends_on` conditions (`service_healthy`, `service_completed_successfully`) ordering the one-shot's prerequisites",
      "WHICH services exist, WHICH declare a `healthcheck` and WHICH a `build:` comes from ONE render through the compose door (`docker compose config --format json`), read inside the recipe by `scripts/lane-services.mjs` — a lane entry the render does not declare is a FAILURE naming both the manifest entry and the rendered service set, and a rendered service absent from `lane` is NAMED and not started",
      "per lane service, in lane order: BUILD -> RECREATE -> WAIT. The images are built FROM the current trees (`docker compose up --build`), and the process that STARTS is the code in the checkout: a rebuilt image does NOT by itself replace a running container, so a lane service the render says declares a `build:` is started with `--force-recreate` and then `scripts/recreate-stale.mjs` RECREATES its container when the running image id differs from the id the rendered compose model resolves, prints one line per service, and FAILS naming both ids when a recreated container still answers the old one",
      "a lane service that declares no `healthcheck` is NAMED and not waited on, and that is never a failure, and a lane service that declares no `build:` is started without `--force-recreate` and is never guarded by that guard — its image does not move with the tree",
      "the one-shots a pair declares in its collector — `collector` minus `lane` — run to completion before the lane, each one's combined output is captured in `workdir/<run>/one-shot.log` for the operator, and a non-zero exit fails `up` with that one-shot's OWN exit code: that is the agnostic way a pair seeds itself, and the core seeds nothing, writes no identity file and never interprets a one-shot's result",
      "every lane service is started with `--no-deps`, so a lane start cannot bring up, recreate or re-run a dependency the one-shot loop or the lane order already started — and every build-declaring lane service is force-recreated on every `up`, so a service that reads a mounted configuration file once at startup cannot run on a previous run's configuration",
    ],
    doesNot: [
      "it does not assert that the stack WORKS: `up` proves the containers are healthy, and it seeds nothing and interprets no one-shot result — `./bin/testenv scenario` is what proves the two products agree",
      "it does not remove a volume, an image or an artifact, and two runs with different `--run-id` values share no container, network, port, database or volume — the stale-container guard REPLACES one container whose image id moved, which is compose's own remove-and-create of that container and of nothing else",
    ],
  },
  {
    name: "scenario",
    target: "scenario",
    flags: ["run-id", "scenario"],
    // NO `refusalIsMisuse`, for the measured reason `certify` and `citation` state: GNU make reports
    // EVERY failed recipe as exit 2 and cannot tell a RED case from a typo, so make's status is not
    // consulted for this verb at all. The LANE records its own verdict in the run's artifact
    // directory and this file READS it: 1 when the runner ran and failed, 2 when the pair's
    // `scenarios/` refused before anything was measured, and 1 — never 2 — when the record itself
    // cannot be read, because «I could not look» is never «you typed it wrong».
    //
    // THE RECORD IS ALSO TIED TO THE INVOCATION THAT MUST PRODUCE IT. A record on disk is not
    // automatically this run's: the recipe clears it and then runs the lane, and the CLEAR can fail
    // (an artifact directory nobody may write into) — `make` stops at that line and the lane never
    // runs. So `main()` generates a fresh opaque value per `scenario` invocation, hands it to the
    // child as `TESTENV_SCENARIO_INVOCATION`, and {@link laneExit} answers with the
    // could-not-determine branch for any record carrying a different value. Otherwise a stale GREEN
    // would answer 0 for a run that measured nothing — the same lie this feature removes, inverted.
    summary: "Run the ONE multi-repository scenario against this run's live lane",
    // This verb's codes are no longer the generic recipe pair: a RED run is exit 1 carrying the
    // RUNNER's own number, and the only 2 that is not a typo is the named refusal. So the page states
    // them itself, exactly as `certify`, `citation` and `doctor` do.
    exitCodes: [
      "0  green — the runner exited 0; its report is in the run's artifact directory",
      "1  the lane RAN and failed: the run's status record carries `lane: RED — the runner exited N`, naming the RUNNER's own code with the report path — never 2, because the invocation was valid. A record that cannot be read answers 1 as well, saying it could not determine the lane's status, because «I could not look» is never «you typed it wrong» — and so does a record left by a DIFFERENT invocation, which is not this run's outcome at all",
      "2  misuse: an unknown flag or a bad value — or this command's own named refusal, where the pair's `scenarios/` is absent, empty or unlistable and NOTHING was measured",
    ],
    guarantees: [
      "the cases are DISCOVERED IN THE PAIR: `scenarios/lib/lane.mjs` resolves the pair's own `scenarios/` directory through the pair selector (the same selection `up` reads), lists the case files there and runs `node --test` over them, propagating the runner's exit code",
      "it derives every endpoint from `RUN_ID` and the pair's manifest, and hands the child the lane's ABSOLUTE path as `TESTENV_LANE`, so a case in another repository imports the machinery without guessing a relative path",
      "it prints the resolved case directory and the population it read, absolutely, so a run states WHERE it looked",
      "the run's status record is tied to THIS invocation: the CLI hands the child a fresh opaque value in `TESTENV_SCENARIO_INVOCATION` and the lane writes it into the record, so a record left behind by a different invocation — a run whose artifact directory could not be cleared, or a previous run — is not read as this run's outcome",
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
    name: "certify",
    target: "certify",
    flags: ["run-id", "feature", "working-tree", "replace"],
    // A certificate IS its feature: `evidence/<feature>/` is where the record lands and what names it,
    // so an invocation without one has no subject to certify. It is refused HERE, before a child
    // process exists, exactly as `citation`'s `--certificate` is — which is also what
    // `scripts/certify.mjs`'s own `checkFeature()` answers (exit 2), so the CLI and the phase it calls
    // cannot disagree about whether anything was started.
    required: ["feature"],
    // NO `refusalIsMisuse`. GNU make reports EVERY failed recipe as exit 2 and cannot tell a refusal
    // from a failure, so the CLI cannot honestly claim that a `certify` recipe which exited 2 was a
    // refusal: the invocation may have been perfectly well formed and the SUBJECT uncertifiable. A
    // `certify` that ran and refused, or that ends NOT CERTIFIED, is therefore reported as exit 1
    // with the accurate sentence — the invocations that ARE misuse are refused by this file before a
    // child process exists (`--feature bad/name` and friends), and those are the exit 2s.
    summary: "Certify what the lane tested: both tree identities, the image stamps, and a record of the scenario's verdict",
    // A certify that RAN and refused its subject is a VERDICT, not a failed recipe, so the page states
    // its own codes: the generic "the recipe failed" sentence would describe a well-formed invocation
    // whose SUBJECT could not be certified as if the human had typed something wrong.
    exitCodes: [
      "0  CERTIFIED — every image carries the stamp of the tree it was built from, and the scenario's own runner exited 0",
      "1  NOT CERTIFIED, or a REFUSAL about the SUBJECT: a dirty tree without --working-tree, an image that cannot prove it came from these bytes, no scenario report this run, an existing record without --replace — the sentence names which, and the record is still written for a red scenario",
      "2  misuse: --feature absent or unusable, an unknown flag, a bad value — nothing was built and nothing was started",
    ],
    guarantees: [
      "the SUBJECT is THREE trees — `backend`, `frontend` and the `pair` — each recorded as `path`, `head`, `headTreeHash` (the CONTENT of that HEAD), `branch` (or `detached`), `dirty`, `changed`, `diffHash`, `untracked` (the count) and `untrackedDigest`, where `diffHash` is a stable 16-hex prefix of the sha256 of the tracked diff against HEAD written `sha256:<16 hex>` (the same string the image carries as its `testenv.stamp.diff` label, so the record and the stamp say one thing) and `untrackedDigest` is a sha256 over the untracked paths AND their contents — so two DIFFERENT uncommitted states are distinguishable, including an edit to a file that is already untracked — which is the two-agent case",
      "the `pair` is a TREE like the other two, resolved through the pair selector, because the case lives in the pair and the case is what the record ASSERTS — and the pair's own `evidence/` directory is EXCLUDED from its identity, because this verb writes this very record there: if those bytes counted, writing record #2 would invalidate record #1",
      "the pair is recorded with `headTreeHash` — the CONTENT of its HEAD — beside the head a human reads, because this verb publishes its record INTO the pair: committing one moves the pair's head, so the record is compared on its content and `pair.head` is INFORMATIONAL, never compared — a record must survive its own publication, and dropping the head instead would let a COMMITTED rewrite of the case file pass silently, since it leaves a clean tree, an empty tracked diff and an empty untracked set",
      "the images this run built must carry the `(head, diffHash)` stamp of the tree each was built from, and `certify` READS those labels and REFUSES (exit 1, naming the component and both hashes) when one does not match: `cannot prove this image came from these bytes`",
      "a stamp is a fact about an IMAGE and an image is not a PROCESS, so it also compares each build service's RUNNING container with the image this run stamped — through `scripts/recreate-stale.mjs`'s own readers and its `stale()` decision, never with a docker command of its own, so this verb is not a second container reader: one line per service (`current` with the id it runs, `absent` for a service with no container, `recreated` with both ids, `not measured <service>` for a build service whose rendered ref is not an image this run stamped), a stale container RECREATED through that module and RE-READ in `stamps`, which runs before the scenario, and a REFUSAL (exit 1, naming the component, the container id and the stamped tag and id) when it still runs other bytes",
      "`record` runs AFTER the scenario, so it re-checks the containers and NEVER recreates: a recreation there would make the record describe a container the scenario never touched, so a stale container at that point is a refusal and NO record is written",
      "TWO MODES, and the record says which: clean trees give `mode: committed`, `publishable: true`; `--working-tree` gives `mode: working-tree`, `publishable: false`, `LOCAL-ONLY`, with the reason stated in the record — it describes bytes nobody else can reproduce, because they are not committed",
      "a DIRTY tree without `--working-tree` is a VERDICT, not misuse: the verb stops (exit 1) and names the dirty component, its head, its diff hash and the flag that would describe those bytes honestly — naming an uncommitted tree as if it were a commit is the failure this verb exists to prevent, so it refuses to label it rather than labelling it wrong; an untracked path counts as uncommitted too, and the flag is what makes it describable",
      "the record lands in the PAIR at `evidence/<feature>/certificate.json` and `certificate.txt` — the pair owns its records — carrying schema `testenv/certificate/v3`, the two component identities, the pair identity, this core's own `tool.commit`, the scenario's exit code with its artifact path and sha256, the verdict, and a `notCovered` list with stable ids that says the subject is three trees",
      "an existing record is never overwritten as a side effect: without `--replace` the refusal prints BOTH sha256 values (the file's and the one this run would write), because a displaced record has to be an act somebody can point at",
      "before it writes its record it PRUNES the images of THIS PAIR'S OWN BUILD REPOSITORIES that NO record under the pair's `evidence/` names — the repositories come from the rendered compose model (every service that declares a `build`, and the repository its `image:` renders), and a record NAMES an image by its `images[].image`, the TAG, across EVERY feature and not only this one: the `images[].id` is INFORMATIONAL and names nothing, because a rebuild of identical bytes gives them a new id, so only a record that carries no tag at all is read by its id — a fallback that can PROTECT an image and never choose one for removal",
      "the prune is ALL-OR-NOTHING: if ANY record under `evidence/` cannot be read — invalid JSON, an `images` that is not an array — or that directory cannot be listed, it removes NOTHING at all, not even the images it could have proven safe, and prints ONE line naming that record, because a record nobody can read might name any image; the certification itself is unaffected, and the verdict and the exit code do not move",
      "the images THIS RUN just verified are EXEMPT from the prune, because the record names them only once it exists: the prune runs after the stamps are proven and before the record is written",
      "every removal is PRINTED with the image's `repository:tag` and its id, and a closing line states how many were removed — including the run that removed none because every image is spoken for, so no deletion here is silent",
      "it NEVER removes a volume, a container, a network, a record, an image any record names (a retired tag included), or an image outside the pair's own build repositories — a pulled image such as a database is never a candidate, and there is NO general garbage collection here: the RECORDS decide what survives",
      "every image it lists, inspects or removes goes through ONE door — `scripts/image-door.sh`, beside `scripts/compose.sh` — and that door refuses anything that is not an image, by name: a container, a volume and a network never reach an act",
    ],
    doesNot: [
      "it does NOT prove the components' own test suites, their contracts (the MCP tool set, the env contract), a browser flow, or anything about a real vendor — `notCovered` names each of those in the record, plus the consequence that this certificate describes THREE trees and says nothing about what the products' own suites would have said, so a green cannot be read as more than it is",
      "it does not decide whether a change may merge or whether the pair is done: it records that THESE bytes brought the stack up and that the one scenario exited with this code, and `NOT CERTIFIED` is written for a red run instead of hiding it",
      "it does not compare a service that has NO container running: a one-shot service such as `migrate-llmwiki` runs its work and EXITS, so `absent` is printed and is not a refusal — what is therefore NOT covered is which bytes such a service ran while it ran",
      "it does not tag, rebuild or re-stamp any image: the labels are written at build time and this verb only READS them — it may REMOVE an image no record names, and it never rebuilds, re-tags or re-stamps one",
      "it does not touch the network or a product checkout: it reads the local clones' git state and the local Docker daemon, and writes only into the pair's `evidence/` — the ONE thing it can delete anywhere is an image, through `scripts/image-door.sh`, and of that it deletes only the kind an image is: no volume, no container, no network and no record",
    ],
  },
  {
    name: "citation",
    target: "citation",
    flags: ["certificate", "sha256", "local-only"],
    // A citation without a record to cite is not a half answer, it is an unanswered question, so the
    // path is REQUIRED and is refused by `parse()` before a child process exists — exactly as an
    // unusable `--feature` is. That refusal is exit 2 for the same reason `--run-id`'s is: nothing
    // was measured and nothing started.
    required: ["certificate"],
    // NO `refusalIsMisuse`, for the same measured reason `certify` above states: GNU make folds EVERY
    // failed recipe into exit 2 and cannot tell a REFUSED verdict from a failed check. A citation that
    // READ a record and refused to cite it is a verdict, so it is reported as exit 1 with the accurate
    // sentence. The invocations that ARE misuse are refused by this file before a child exists (no
    // `--certificate`, an unknown flag, a boolean flag given a value), and those are the exit 2s.
    summary: "Decide whether a certificate record may be cited TODAY — seven checks, in order, one line each, then the verdict",
    // A citation ANSWERS: its exit code 1 is a measured REFUSED verdict, printed as a block on stdout
    // and repeated as one paste-ready line — not a recipe that failed. So the page states its own
    // codes instead of the generic "the recipe failed" sentence, which would describe it falsely.
    exitCodes: [
      "0  CITABLE — every check passed: the pair's drift check in EITHER mode, both components' drift check as well when the record is LOCAL-ONLY, and every image a LOCAL-ONLY record names being here BY TAG, carrying the STAMP that record asserts",
      "1  REFUSED — one of the seven checks found its subject wanting: the block names which, and the verdict line repeats the reason",
      "2  misuse: --certificate absent, an unknown flag, a boolean flag given a value — nothing was measured and nothing was started",
    ],
    guarantees: [
      "SEVEN CHECKS IN THIS ORDER, each printing a PASS line when it passes and a REFUSED line when it refuses: the record is readable and carries schema `testenv/certificate/v3` (a record of ANY other schema is refused in ONE sentence naming the schema found, the schema written and the fact that the subject's identity changed, so the remedy is to re-certify — never one clause per old version); `--sha256` (when given) matches the bytes of the file you NAMED, with the `sha256:` prefix optional and normalised first; the verdict is `CERTIFIED`; the record's `tool.commit` EQUALS this HEAD; a LOCAL-ONLY record has your `--local-only` in this same act; every image a LOCAL-ONLY record NAMES is still on this host BY TAG, carrying the STAMP the record asserts — the tag asked through `scripts/image-door.sh list`, one call per DISTINCT repository, and a tag the host does not list is a refusal naming the tag and the repository, because uncommitted bytes cannot be rebuilt by anyone, ever, so a record naming an absent tag verifies nothing — while a DIFFERENT image id under the record's own tag with the record's stamp is CITABLE, since a rebuild of identical bytes is one identity; and the recorded tree identities still match — the PAIR in BOTH modes, compared on `headTreeHash`, `diffHash`, the untracked count and `untrackedDigest`, and both components' `head`, `diffHash`, the untracked count and `untrackedDigest` as well when the record is LOCAL-ONLY",
      "the image check is SIX and the tree comparison is SEVEN, deliberately: the existence of the image a LOCAL-ONLY record names — its TAG, with the stamp that tag must carry — is a stronger and earlier finding than a comparison of trees, so a record whose tag is gone is refused for that absence whatever its trees say. The docker image id is never read, by this or by any other check",
      "the local daemon is asked ONLY about a LOCAL-ONLY record: for a PUBLISHABLE one NOTHING is asked — not one image — because its claim is the two commit SHAs and anyone can rebuild those bytes, which is why a publishable record cites on a host that carries no image at all, and why a publishable record with NO `images` array is not a refusal",
      "a LOCAL-ONLY record that names NO image is REFUSED rather than passed as having nothing to check — no `images` array, an empty one, or entries carrying no image ref are the same condition — and so is a ref with no tag, because a record that names an image without a tag cannot be checked by tag; the refusal names the record and says it names no image, because a record naming nothing verifies nothing about bytes nobody else can reproduce",
      "a refusal KEEPS the PASS lines of every check that already ran, above the REFUSED line, so the block says how far the checks got: `PASS 1..4` above a `REFUSED 5.` is a record that was readable, matched its hash, was green and was made by this same machinery — and a LOCAL-ONLY claim that was not made. A record that could not be read at all has no PASS lines, because none ran",
      "naming a record's `certificate.txt` reads ITS bytes for the `--sha256` check and takes the FACTS from the `certificate.json` beside it; a `.txt` with no sibling is refused, because a record is a pair and citing half of one is not citing a record",
      "a LOCAL-ONLY record is citable ONLY when the human passes `--local-only` in the same act: the flag is the human's to give, this program never adds it, and the claim is theirs while the record that it was made is the tool's",
      "a publishable (clean-mode) record is NOT invalidated by where the working trees went: it names two commit SHAs, and those bytes still exist wherever the trees are now — so the component drift check does not apply to it. The PAIR is different, and is compared in BOTH modes: a component's commits are immutable, but the pair is where the ASSERTION lives, so a citation has to know the case has not moved",
      "the pair is compared by its CONTENT, not by its head: this tool publishes records INTO the pair, so committing one moves that head, and a record must survive its own publication. `headTreeHash` is the content of the pair's HEAD, so it ignores the record's own `evidence/` and still sees a COMMITTED rewrite of the case file — which `diffHash` and the untracked pair cannot, because such a rewrite leaves the tree clean. `pair.head` is printed for a human and never compared",
      "a record whose `tool.commit` is NOT this HEAD is refused: under an equality rule the record was written by THIS machinery at that sha and the machinery here is now a DIFFERENT sha, so a record cannot outlive the code that produced it — an ancestry rule would let a later commit that rewrites what the machinery does leave every earlier record citable",
      "the last line is the verdict alone, meant to be pasted into a report: `citation: CITABLE` or `citation: REFUSED - <reason>`",
      "it writes NOTHING — not the record, not a log, not a marker: citing a record is a READ, and every case of its suite asserts the record's bytes and the pair directory are unchanged. The one act that is not a read of a FILE is check 6's question to `scripts/image-door.sh`, which only INSPECTS an image: no compose act, no build, no network act and no removal",
    ],
    doesNot: [
      "it does not re-run the scenario, and it does not read the artifact the record names: it decides whether the RECORD may be cited, not whether the run behind it would pass again",
      "it re-reads NEITHER the stamps NOR the bytes: the labels a record carries were compared with the trees at certify time and are not re-proven here — what it does ask the image door is whether each image a LOCAL-ONLY record names is still on this host under its TAG carrying the recorded stamp, one `list` per repository and never by image id, and a publishable record makes it ask nothing at all",
      "it does not decide whether the change is good — only whether this record may be cited TODAY",
      "it does not compare a publishable record's COMPONENTS against the current trees (their commits are immutable), and it does not read a record of a schema it was never promised: a record carrying any other schema is refused with the ONE sentence that names the schema found, the schema written and the identity change, and that the remedy is to re-certify",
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
  {
    name: "doctor",
    target: "doctor",
    flags: ["json"],
    // NO `refusalIsMisuse`, for the measured reason `certify` and `citation` state: GNU make folds EVERY
    // failed recipe into exit 2 and cannot tell a NOT APT verdict from misuse. A doctor that measured the
    // pair and answered NOT APT has ANSWERED (exit 1); the exit 2s are the invocations this file refuses
    // before a child process exists.
    summary: "Answer ONE question, read-only: is this pair apt to be run — and say what could not be looked at",
    exitCodes: [
      "0  APT — every check passed",
      "1  NOT APT or NOT MEASURED — the block names the declaration that did not resolve, or the check that could not be looked at",
      "2  misuse: an unknown flag, or a value given to a boolean — nothing was measured and nothing was started",
    ],
    guarantees: [
      "the pair is DECLARED and resolvable: every path and role its `pack.yaml` declares resolves to a tracked path of the pair, and every `include:` of its declared compose file — each `path:` and each `env_file:` — resolves against the directory of the file that declares it, which is what compose does with an included file",
      "each component the pair's manifest declares is measured on four facts: its clone exists, its declared ref EXISTS in that clone, the checkout is AT that ref (a detached HEAD is normal here and never a failure), and whether the tree carries tracked modifications — and a dirty tree is REPORTED with the words LOCAL-ONLY, because a record made over it would describe bytes nobody can check out",
      "the pair's `scenarios/` holds at least one case file, the files found are NAMED, and every case reaches the lane through `TESTENV_LANE`, which is the contract the pair's own AGENTS.md states",
      "when docker can be measured: `docker info --format '{{.ServerVersion}}'` answers (the one docker call that is not a compose call) and `docker compose config -q` renders the pair's model through `scripts/compose.sh` in render-only mode, the mode that creates no host state",
      "it is READ-ONLY: nothing is started, nothing is written and no host directory is created, ever — the render runs with `TESTENV_COMPOSE_RENDER_ONLY=1` on EVERY invocation rather than as a condition of this one",
      "the verdict is one of three words and the reduction is declared: any FAILED check gives NOT APT, otherwise one check that could not be looked at gives NOT MEASURED, and only a pair that was measured throughout is APT",
      "one computation, two renderings: `--json` prints the same checks, the same counts and the same verdict as JSON, and no check is re-read for it",
    ],
    doesNot: [
      "it does not prove the stack works — `up` and `scenario` decide that, and this verb promises nothing about either",
      "it does not build, pull, start or stop anything, and it never touches a volume",
      "it does not run the components' own suites, prove their contracts, drive a browser flow or say anything about a real vendor integration",
      "it does not judge a certificate or a record: whether a record may be cited TODAY is `citation`, and nothing here speaks to it",
      "it does not repair anything: a declaration it refuses is a human edit to the pair's descriptor, to its compose file or to the manifest",
    ],
  },
]);

/**
 * The table indexed by verb, derived from {@link COMMANDS} and never written out a second time.
 *
 * Exported because the surface checks — `commandHelp` for one verb, and the byte comparison of every
 * `--help` page — read the same table this file dispatches on: a reader that looked verbs up its own
 * way would answer about a surface the program does not have.
 */
export const BY_NAME = new Map(COMMANDS.map((command) => [command.name, command]));

/** A human's mistake: exit 2, and no child process was ever created. */
class UsageError extends Error {}

function pad(text, width) {
  return text.length >= width ? text : text + " ".repeat(width - text.length);
}

/** How one flag is written in a usage line: a value flag shows its metavar, a boolean shows nothing. */
function flagLabel(name) {
  return FLAGS[name].kind === "boolean" ? `--${name}` : `--${name} ${FLAGS[name].metavar}`;
}

/**
 * The usage line of one verb. A REQUIRED flag is written bare and the optional ones in brackets, so the
 * line says which flags a human may omit — a bracket around a flag the command refuses to run without
 * would be the page contradicting `parse()`.
 */
function usageLine(command) {
  const required = command.required ?? [];
  const flags = command.flags.map((name) => (required.includes(name) ? ` ${flagLabel(name)}` : ` [${flagLabel(name)}]`));
  return `testenv ${command.name}${flags.join("")}`;
}

/** The index: every verb, what each one takes, and the two exit codes that are not success. */
export function helpText() {
  const lines = [];
  lines.push("testenv — check whether the pair is apt, bring the stack up, run ONE multi-repository scenario, certify what it tested, cite the record, and take it down");
  lines.push("");
  lines.push("  usage:  testenv <command> [flags]");
  lines.push("          testenv help [<command>]      this index, or one command's page");
  lines.push("          testenv <command> --help      the same page");
  lines.push("");
  lines.push("  The verbs below are the whole surface. Each one dispatches to the make target of the same");
  lines.push("  name (one owner of the recipe, one compose entry point) and propagates its exit code.");
  lines.push("");
  lines.push("  THE RUN");
  lines.push("    ./bin/testenv doctor      answer ONE question, read-only: is this pair apt to be run");
  lines.push("    ./bin/testenv up          bring the stack up and run its one-shots");
  lines.push("    ./bin/testenv scenario    run the one multi-repository case against it");
  lines.push("    ./bin/testenv certify     write down what those two proved together, and what they did not");
  lines.push("    ./bin/testenv citation    decide whether that record may be cited today, and why not if it may not");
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
  lines.push(
    `  flags are validated: ${Object.keys(FLAGS)
      .map((name) => flagLabel(name))
      .join(", ")}. Anything else is refused.`,
  );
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
    const width = command.flags.reduce((widest, name) => Math.max(widest, flagLabel(name).length + 2), 24);
    for (const name of command.flags) {
      lines.push(`    ${pad(flagLabel(name), width)}${FLAGS[name].summary}`);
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
  // A verb that ANSWERS rather than runs states its own codes: `citation`'s 1 is a REFUSED verdict on
  // stdout, not a recipe that failed, and the generic sentence would describe it falsely.
  const generic = [
    "0  the recipe is green",
    "1  the recipe failed (its own exit code is printed on stderr first)",
    "2  misuse: bad flag, bad value, unknown command — nothing is started",
  ];
  for (const line of command.exitCodes ?? generic) lines.push(`    ${line}`);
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
  return `testenv: '${name}' is not a command.${hint}\n  the verbs are: ${COMMANDS.map((command) => command.name).join(", ")} — run 'testenv help'`;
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
      throw new UsageError(`testenv: '${name}' is not a flag.\n  the flags are: ${Object.keys(FLAGS).map((flag) => `--${flag}`).join(", ")}`);
    }
    if (!command.flags.includes(name)) {
      throw new UsageError(`testenv: '${command.name}' does not take '--${name}'.\n  ${command.name} takes: ${command.flags.map((flag) => `--${flag}`).join(", ")}`);
    }
    if (provided.has(name)) throw new UsageError(`testenv: '--${name}' was given twice; say it once`);
    if (spec.kind === "boolean") {
      // A mode is claimed by the flag BEING THERE. A value would be a second spelling of the same
      // decision, so one is refused rather than read as "off".
      if (inline !== undefined) {
        throw new UsageError(`testenv: '--${name}' takes no value — it claims a mode by being present, and a value would be a second way to spell the same decision`);
      }
      provided.set(name, true);
      continue;
    }
    const value = inline ?? rest[(index += 1)];
    if (value === undefined || value === "") {
      throw new UsageError(`testenv: '--${name}' needs a value: --${name} ${spec.metavar}`);
    }
    provided.set(name, value);
  }

  // A command may declare a flag it cannot run without. `citation` without a record to cite measures
  // nothing and answers nothing, so it is refused HERE — before a child process exists — with the same
  // exit code 2 as an unusable `--run-id`. Declared per command (`required`), so the sentence is
  // generated from one table instead of being hard-coded beside the flag definitions.
  const absent = (command.required ?? []).filter((name) => !provided.has(name));
  if (absent.length > 0) {
    // One sentence per flag, from ONE table, because these are the two verbs whose subject a human
    // names on the command line. A flag with no entry keeps the generic sentence rather than a lie.
    const WHY = {
      certificate: "a citation is about ONE record, and its path is how you name it",
      feature: "a certificate is identified by the feature it certifies, and evidence/<feature>/ is where the pair keeps it",
    };
    const why = absent.map((name) => WHY[name]).filter((line) => line !== undefined).join("; ") || "without it the command has nothing to work on";
    throw new UsageError(`testenv: ${command.name} needs ${absent.map((name) => flagLabel(name)).join(" and ")} — ${why}\n  nothing was started`);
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
  // CERTIFY'S INPUTS travel as the environment the recipe already reads, exactly as `RUN_ID` and
  // `SCENARIO` do. `--feature` is validated HERE, in the same shape as those two, and with the
  // pattern borrowed from the program that consumes it: a name that could carry `/` or `..` would let
  // one certificate be written over another or outside the pair's `evidence/`, so it is refused
  // BEFORE a child process exists. That is what makes it exit 2, like `--run-id`, instead of a
  // refusal somewhere inside a recipe.
  const feature = provided.get("feature");
  if (feature !== undefined) {
    if (!FEATURE_PATTERN.test(feature)) {
      throw new UsageError(
        `testenv: --feature '${feature}' is not a usable feature name — a feature is letters, digits, '.', '-' and '_' starting with a letter or digit, so it can never escape the pair's evidence/\n  nothing was started`,
      );
    }
    env.CERTIFY_FEATURE = feature;
  }
  if (provided.get("working-tree") === true) env.CERTIFY_WORKING_TREE = "1";
  if (provided.get("replace") === true) env.CERTIFY_REPLACE = "1";
  // CITATION'S INPUTS travel the same way. Nothing is validated beyond the flag's SHAPE: a path that
  // cannot be read is `citation`'s check 1 and a hash that is not the file's is its check 2, and both
  // of those are VERDICTS about the record (exit 1) rather than a typo to fix here (exit 2).
  const certificate = provided.get("certificate");
  if (certificate !== undefined) env.CITATION_CERTIFICATE = certificate;
  const sha256 = provided.get("sha256");
  if (sha256 !== undefined) env.CITATION_SHA256 = sha256;
  if (provided.get("local-only") === true) env.CITATION_LOCAL_ONLY = "1";
  // THE RENDERING travels the same way: a boolean is a mode claimed by its PRESENCE, and the child reads
  // the environment it already reads (`DOCTOR_JSON`), exactly as `certify`, `citation` and `scenario` hand
  // their inputs down. `--json` wins over the variable when both are present, because the human typed it.
  if (provided.get("json") === true) env.DOCTOR_JSON = "1";

  return { kind: "dispatch", command, env };
}

/** The make binary: this is a harness detail, so it is configurable and never guessed from PATH. */
function makeBin() {
  const configured = (process.env.TESTENV_MAKE ?? process.env.MAKE ?? "").trim();
  return configured === "" ? "make" : configured;
}

/**
 * “This command cannot answer.” Exit 1, the sentence that says so, and — when there is one — the
 * record it read. ONE shape, because the three ways to reach it are one fact: the record that should
 * have described THIS invocation's lane is not there, not readable, or not this invocation's.
 *
 * It never says `misuse`: «I could not look» is not «you typed it wrong», and the invocation may have
 * been perfectly well formed on all three paths.
 *
 * @param {object} err - the stream the sentence is written to
 * @param {string} reason - one clause, read after "could NOT determine the lane's status —"
 * @param {string|null} [recordPath] - the record this attempt read, when a path could be named
 * @returns {number} always 1
 */
function couldNotDetermine(err, reason, recordPath = null) {
  err.write(
    `\ntestenv: scenario could NOT determine the lane's status — ${reason}.\n` +
      (recordPath === null ? "" : `  the record it read is ${recordPath}\n`) +
      "  exit 1: nothing about the lane's outcome is claimed here, and nothing about your invocation either\n",
  );
  return 1;
}

/**
 * `scenario`'s exit code, decided by the record the LANE wrote and never by make's status.
 *
 * The three verdicts are the record's whole point (S5): a run that MEASURED something and failed is a
 * result (1), a run whose pair refused before measuring anything is an invocation-level stop (2, kept
 * because the documented refusals are frozen), and a green run is 0. The fourth case is the one this
 * feature exists for as much as the RED one — a record that cannot be read is «I could not look», so
 * it answers 1 with a sentence that says exactly that and never borrows the word `misuse`.
 *
 * AND THE RECORD MUST BE THIS INVOCATION'S. {@link main} generates `invocation` per `scenario` run
 * and hands it to the child; a record carrying any other value — including `null`, which is what a
 * process handed nothing writes — belongs to some OTHER run, and a verdict from another run is not a
 * result here. The recipe clears the record before running the lane precisely so that this cannot
 * happen, but that clear is a shell command that can FAIL, and `make` then stops before the lane
 * starts: without this comparison the CLI would answer for the previous run's record — 0 for a stale
 * GREEN, or `misuse` for a refusal this run never made.
 *
 * @param {object} env - the dispatch environment, whose `RUN_ID` (and an absolute
 *   `RUN_ARTIFACTS_PATH`) is what the resolver reads
 * @param {object} err - the stream a refusal is written to
 * @param {string|null} invocation - the value this invocation handed its child; the only value a
 *   record may carry to be read as this run's outcome
 * @returns {number} 0, 1 or 2
 */
function laneExit(env, err, invocation) {
  let read;
  try {
    read = readScenarioStatus(scenarioStatusDirectory(env));
  } catch (error) {
    // The record's DIRECTORY could not even be named — still "I could not look", and still not the
    // human's typing, so it answers the same 1 with the same shape of sentence.
    return couldNotDetermine(err, `the run's artifact directory could not be derived (${error.message})`);
  }

  if (!read.ok) {
    return couldNotDetermine(err, read.reason, read.path);
  }

  // NOT THIS RUN'S RECORD, so not this run's outcome — whatever verdict it carries. A record with no
  // invocation at all reads as `null` (see `readScenarioStatus`), and `null` never equals the value
  // this invocation generated: that is the STALE case, and it is the reason the tie exists.
  if (typeof invocation !== "string" || invocation === "" || read.record.invocation !== invocation) {
    return couldNotDetermine(
      err,
      "this invocation's record never reached the run's artifact directory, and the one that was found there was written by a DIFFERENT invocation — so it is not this run's outcome",
      read.path,
    );
  }

  const { verdict, code, report } = read.record;

  // The child already printed `lane: GREEN`; a green record adds nothing and exits 0.
  if (verdict === "green") return 0;

  if (verdict === "refused") {
    // BYTE FOR BYTE the sentence this verb printed when every failed recipe was read as a refusal.
    // The documented refusals (the pair's `scenarios/` absent, empty or unlistable) are
    // invocation-level stops, and S5 freezes them: their status and their wording do not move.
    err.write(
      "\ntestenv: scenario REFUSED (exit 2) — the recipe refused before it measured anything, so this is misuse, not a failed check.\n",
    );
    return 2;
  }

  // RED: the runner RAN and failed, and the code printed is the record's own — never normalised,
  // never guessed from make's 2.
  const where = report === null ? "and it wrote no report on this Node" : `and the report of what it saw is ${report}`;
  err.write(`\ntestenv: scenario — lane: RED — the runner exited ${code}; ${where}.\n`);
  return 1;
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

  // THE INVOCATION IS GENERATED HERE, once per `main()` call, and for `scenario` ONLY: it is the
  // value the record must carry to be this run's outcome (see {@link laneExit}), and `certify`'s
  // sub-make runs the same scenario recipe WITHOUT one — its record then carries `null`, which is a
  // readable record that describes a run no `scenario` invocation claims. A FRESH env object is
  // built for the child rather than mutating `plan.env`, so no other verb, and no caller holding that
  // object, ever sees this value.
  const invocation = plan.command.name === "scenario" ? randomUUID() : null;
  const childEnv = invocation === null ? plan.env : { ...plan.env, [SCENARIO_INVOCATION_VARIABLE]: invocation };

  let result;
  try {
    result = await run({ bin: makeBin(), args: ["--no-print-directory", plan.command.target], env: childEnv });
  } catch (error) {
    err.write(`testenv: ${plan.command.name} could not run: ${error.message}\n`);
    return 1;
  }

  if (result.status === 0) return 0;

  // A SCENARIO'S STATUS IS NOT MAKE'S. GNU make folds every failed recipe into 2 and cannot tell a
  // red case from a typo, so this verb — and only this verb — reads the verdict the lane wrote. Every
  // other command keeps the sentence it has always printed, because none of them declares
  // `refusalIsMisuse` and none of them records its outcome anywhere.
  if (plan.command.name === "scenario") return laneExit(childEnv, err, invocation);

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
