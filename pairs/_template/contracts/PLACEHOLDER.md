PLACEHOLDER — not content, and not this pair's file.

A new pair supplies the following in `contracts/`:

- the tool snapshot, produced by the environment's own update command so its diff is the review
- the anchors the extractor reads: one entry per route, router, prefix and regex anchor, naming the file and pattern it anchors on
- the stack API the pair's client calls, transcribed operation by operation

This file exists only so the class location is legible before the pair is written, and it is
deleted the moment the real file exists. Until then `./bin/testenv doctor-pack` reports the
declared path as UNRESOLVED, which is the to-do list and not a defect. What each file must
CONTAIN is stated class by class in `pairs/_template/README.md`.
