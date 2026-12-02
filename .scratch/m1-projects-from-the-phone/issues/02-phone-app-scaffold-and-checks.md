# 02: The phone app's scaffold and checks

**What to build:** an empty phone app (Kotlin + Jetpack Compose, Material 3, single module) made with Google's Android CLI, which builds, installs on the user's Galaxy S24+ and passes its checks, so every later phone ticket starts from green. Parent spec: [spec.md](../spec.md).

**Blocked by:** None (can start immediately).

**Status:** done

- [x] The Android CLI (and its Claude Code plugin, if the user agrees to the plugin install) and the SDK are set up; the versions follow the research's current stable set, checked again at the time.
- [x] The phone app lives in its own folder in the repo and builds from the command line.
- [x] Checks exist and pass: Android lint, ktlint, and JUnit with at least one real test.
- [x] The phone app is signed with a keystore of its own, kept outside the repo ~~and backed up~~ (backup skipped by the user's choice, see Comments), with its passwords out of git; the user is told where it is.
- [x] The Check workflow gains a phone job (`setup-gradle` with `cache-provider: basic`).
- [x] The project's CLAUDE.md names the phone app's check commands.
- [x] The app installs and opens on the phone (wireless debugging turned on only for the install, and off after).

## Comments

**2026-12-02, done.** The key isn't backed up, by the user's choice: losing it would only mean uninstalling and reinstalling the phone app and typing the PC's Tailscale name again, since the phone app keeps nothing else (projects and settings live on the PC). Revisit if the phone app ever stores something worth keeping.

- **Tools:** Android CLI 1.1.16919734 in `%USERPROFILE%\AppData\AndroidCLI`, its `android-cli` Claude Code plugin (the user agreed; committed to claude-config), and the SDK through `android sdk install`: platform android-37.1, build-tools 36.0.0, platform-tools 37.0.3. `android init` was skipped (it installs skills of its own; the plugin covers that).
- **Versions** (checked 2026-12-02; the template's were months old): AGP 9.5.3, Gradle 9.9.3, Kotlin 2.4.21, Compose BOM 2026.11.01 (`compileSdk` 37.1), ktlint 1.8.0 through ktlint-gradle 14.2.0, which works with AGP 9's built-in Kotlin. Kotlin 2.5.0 is on Maven Central but not announced (GitHub's newest release is 2.5.0-RC2), so it stays at 2.4.21; lint's two "newer version available" warnings are that.
- **App:** `phone/`, made with `android create empty-activity`, application id `io.github.stevenwright1243.iris` (permanent: changing it makes a different app). The template's demo text and button are replaced by a placeholder line; its test, which checked nothing, is replaced by a real one (`MainScreenViewModelTest`: loading until the repository has data, then each list it gives). Its Navigation 3 and ViewModel structure are kept for ticket 04.
- **Signing:** `Documents\Keys\Iris\iris-phone.jks` (RSA 4096, 100 years, `CN=Iris`) with a random password in `keystore.properties` beside it, never shown in chat. Debug and release builds both use it. Without the file (GitHub's runners) builds fall back to the standard debug key.
- **Install:** the phone was on mobile data, where wireless debugging can't work, so the APK went over Tailscale's Taildrop (`tailscale file cp`, no Tailscale setting changed) and the user installed and opened it. Wireless debugging was switched on but never used. Taildrop stalled until the user chose a folder for received files in the Tailscale app. `android run` over wireless debugging is still untried.
- **Review** (two Sonnet reviewers): fixed CI not building the APK (`assembleDebug` added) and missing notes on unfamiliar Kotlin/Gradle patterns; kept the template's scaffolding.
