PLACEHOLDER — not content, and not this pair's file.

A new pair supplies the following in `compose/`:

- one include per side: that side's services, images, healthchecks, volumes, published ports and env file
- the images the ladder builds for the pair, and its derived run inputs with no fallback
- the relative references every include carries, resolved from THIS directory (see the README's second rule)
- the composition's hop record, if the scenario tier reads one

This file exists only so the class location is legible before the pair is written, and it is
deleted the moment the real file exists. Until then `./bin/testenv doctor-pack` reports the
declared path as UNRESOLVED, which is the to-do list and not a defect. What each file must
CONTAIN is stated class by class in `pairs/_template/README.md`.
