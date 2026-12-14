PLACEHOLDER — not content, and not this pair's file.

A new pair supplies the following in `stubs/`:

- a server that answers the pair's provider protocol offline and deterministically
- the recorded answers that server replays, as one file per recorded exchange
- the key function those recordings are addressed by, and their identity file
- the image that runs it, and its own test

This file exists only so the class location is legible before the pair is written, and it is
deleted the moment the real file exists. Until then `./bin/testenv doctor-pack` reports the
declared path as UNRESOLVED, which is the to-do list and not a defect. What each file must
CONTAIN is stated class by class in `pairs/_template/README.md`.
