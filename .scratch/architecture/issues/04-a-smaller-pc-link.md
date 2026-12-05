# 04: A smaller PC link, and one fake

**What to build:** the phone app's `PcLink` (`data/PcLink.kt`) has 15 members; 11 of the real one's are a single line, `send(SomeCommand(...))`, and three test files each carry their own `FakePcLink` with all 15 (36 of the 45 are `error("not used here")`). A new command is written in up to six places though it's already a data type in the contract. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** none (built after 03)

- [ ] `PcLink`: the state, sending a command, and the three calls with their own answers (scan, list a folder, a shortcut's icon).
- [ ] The named calls (`start`, `stop`, `shortcut`...) stay as one-line helpers on `PcLink`, so the state holders read as before.
- [ ] One `FakePcLink` in the tests' shared code, recording what was sent, used by `ProjectsViewModelTest`, `AddProjectViewModelTest`, `SettingsViewModelTest` (and `PageShortcutTest` if it has its own).
- [ ] The phone app's checks pass with the tests' expectations unchanged.
- [ ] No APK yet: one after ticket 06 (the user's choice).
