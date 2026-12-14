PLACEHOLDER — not content, and not this pair's file.

A new pair supplies the following in `scenarios/ui/`:

- the spec the browser lane drives, beside the scenario cases that live outside the pair
- the config that names the directory the lane runs

This file exists only so the class location is legible before the pair is written, and it is
deleted the moment the real file exists. Until then `./bin/testenv doctor-pack` reports the
declared path as UNRESOLVED, which is the to-do list and not a defect. What each file must
CONTAIN is stated class by class in `pairs/_template/README.md`.
