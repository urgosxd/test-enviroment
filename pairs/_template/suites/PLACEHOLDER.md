PLACEHOLDER — not content, and not this pair's file.

A new pair supplies the following in `suites/`:

- the known failures, one entry per failure classified by mechanism, verdict and removability with a review date
- the environment divergences, one knob at a time, with the reason each divergence was chosen

This file exists only so the class location is legible before the pair is written, and it is
deleted the moment the real file exists. Until then `./bin/testenv doctor-pack` reports the
declared path as UNRESOLVED, which is the to-do list and not a defect. What each file must
CONTAIN is stated class by class in `pairs/_template/README.md`.
