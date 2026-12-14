PLACEHOLDER — not content, and not this pair's file.

A new pair supplies the following in `playwright/`:

- the spec that drives the flow the certificate's scope IS
- the fixture that flow uploads or reads
- the runner image and the config that says where its tests live

This file exists only so the class location is legible before the pair is written, and it is
deleted the moment the real file exists. Until then `./bin/testenv doctor-pack` reports the
declared path as UNRESOLVED, which is the to-do list and not a defect. What each file must
CONTAIN is stated class by class in `pairs/_template/README.md`.
