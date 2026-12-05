# 04: A smaller PC link, and one fake

**What to build:** the phone app's `PcLink` (`data/PcLink.kt`) has 15 members; 11 of the real one's are a single line, `send(SomeCommand(...))`, and three test files each carry their own `FakePcLink` with all 15 (36 of the 45 are `error("not used here")`). A new command is written in up to six places though it's already a data type in the contract. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05), not on the phone yet (the APK comes after ticket 06)

**Blocked by:** none (built after 03)

- [x] `PcLink`: the state, `send` (a command, answered with the full state or why not), and the three calls with their own answers (`scan`, `listFolder`, `shortcutIcon`).
- [x] The twelve named calls (`start`, `stop`, `shortcut`, `settleThread`...) are one-line extension functions on `PcLink`, so the state holders read as before; each imports the ones it uses.
- [x] One `FakePcLink` in the tests' shared code (`app/src/test/.../data/FakePcLink.kt`): it records what was sent (`sent`, with views such as `started`, `tapped`, `hidings`), and holds each command until the test answers it. `ProjectsViewModelTest`, `AddProjectViewModelTest`, `SettingsViewModelTest` and `PageShortcutTest` use it; no assertion changed.
- [x] The phone app's checks pass (lint, ktlint, 200 unit tests).
- [x] No APK yet: one after ticket 06 (the user's choice).

A new command now needs its type in `Contract.kt` and, if wanted, a one-line helper: two places, not six.
