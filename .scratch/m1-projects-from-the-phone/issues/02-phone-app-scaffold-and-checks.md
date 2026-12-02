# 02: The phone app's scaffold and checks

**What to build:** an empty phone app (Kotlin + Jetpack Compose, Material 3, single module) made with Google's Android CLI, which builds, installs on the user's Galaxy S24+ and passes its checks, so every later phone ticket starts from green. Parent spec: [spec.md](../spec.md).

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] The Android CLI (and its Claude Code plugin, if the user agrees to the plugin install) and the SDK are set up; the versions follow the research's current stable set, checked again at the time.
- [ ] The phone app lives in its own folder in the repo and builds from the command line.
- [ ] Checks exist and pass: Android lint, ktlint, and JUnit with at least one real test.
- [ ] The phone app is signed with a keystore of its own, kept outside the repo and backed up, with its passwords out of git; the user is told where it is.
- [ ] The Check workflow gains a phone job (`setup-gradle` with `cache-provider: basic`).
- [ ] The project's CLAUDE.md names the phone app's check commands.
- [ ] The app installs and opens on the phone (wireless debugging turned on only for the install, and off after).
