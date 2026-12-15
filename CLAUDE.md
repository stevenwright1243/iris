# Iris

The planning doc is [getting-started.md](getting-started.md). Read its Status section first.

**Hermit Purple is built here**, as the phone app's page (`phone/.../ui/picture/`, the PC app's `pc/src/picture*.ts`, `quadrant-apps.ts` and each app menu's folder in `pc/src/apps/`): the old app, `C:\AI\hermit-purple`, is retired ([ADR 0004](docs/adr/0004-hermit-purple-lives-inside-iris.md)).

## The PC app: `pc/`

Electron Forge + Vite + TypeScript, set up like Hermit Purple's (`C:\AI\hermit-purple`). Run these in `pc/`:

- `npm start`: run the PC app in development. For a run made by an agent, set `IRIS_DATA_DIR` to a new empty folder in the scratchpad first, and delete it after.
- Checks: `npm run typecheck` (`tsc --noEmit`), `npm run lint` (oxlint, then an oxfmt format check of `pc/` and of the repo's Markdown; `npm run lint:fix` fixes both), `npm test` (Vitest, once).

`tools/`'s PowerShell is checked too: `Invoke-ScriptAnalyzer -Path tools -Recurse -Settings tools/PSScriptAnalyzerSettings.psd1` (no findings), from the repo root; `npm test` also checks `tools/shortcuts/shortcuts.json`.

Data: `Documents\Apps\Iris` (`pc/src/app-data.ts`, the `app-data-safety` way). `IRIS_DATA_DIR` points a run elsewhere; every test gets a fresh temporary folder through it (`pc/src/test-data-folder.ts`). **The user's everyday PC app runs from this checkout on `Documents\Apps\Iris`** (`tools/iris-app.ps1`, which also starts it at sign-in): `iris-app.ps1 restart`, under the watchdog, brings a change to the PC app's code to it. Editing `pc/src` in this checkout is not safe while it runs: its Vite rebuilds the main process on each save, and on 2026-12-12 five quick edits left it down (no Electron, picture and dictation gone) until a restart. So make PC-app changes in a worktree, or restart it (with the user's go-ahead) once the edits are done; `status` says how it stands. It holds port 4870, so a phone trial on a scratch folder needs it stopped first, with the user's go-ahead.

Dictation ([spec](.scratch/dictation/spec.md)): its speech model is fetched by `tools/get-speech-model.ps1` into `%LOCALAPPDATA%\Iris\models`. A run with `IRIS_DATA_DIR` set never watches the Ctrl+Win keys (the user's everyday app does). Its bars move only for speech, which both halves tell from the user's loud rooms with the [voice sense](voice-sense/README.md).

`tools/rgb/`: the Python behind the RGB and LG monitor buttons (and the RGB and LG desktop shortcuts, and Startup's "RGB On"), moved from `C:\AI\Personal\rgb-toggle`; `rgb.pyw`'s docstring has its commands. Its data (`state.json`, and old backups) is in `Documents\Apps\RGB Toggle`. No checks of its own yet beyond `python -m py_compile`.

VLC's and qBittorrent's own update prompts are off; `tools/app-updates.ps1` (a daily scheduled task, "Iris app updates") updates them with winget instead (`status` says how it stands).

## The picture helper: `picture-helper/`

Rust: captures the LG and encodes it on the graphics card (AV1, H.264 the fallback), with the PC's sound, and sends them by WebRTC (`iris-picture serve`, which the PC app starts for each viewer when `target/release/iris-picture.exe` exists, else Chromium sends the picture; `iris-picture measure` only measures). To measure what a viewer gets (fps, loss, the sound and whether it's stereo) without the phone: `picture-helper/viewer/main.js`, which says how to run it; save its output to a file. While the phone views, the PC app runs the exe, so `cargo build` fails with "Access is denied": rename the running `iris-picture.exe` (Windows allows that), build, and delete the old one once it has stopped. To try it on a bad connection with that viewer: `IRIS_PICTURE_SLOW_LINK=50,20,5,50` (Mbps, 15 s each, the last for good), and `IRIS_PICTURE_BITRATE=40` for a steady rate, to compare. `vendor/nvenc` and `vendor/str0m` are those crates with a few changes marked `Iris:`. Run these in `picture-helper/`: `cargo build --release`; checks `cargo fmt --check`, `cargo clippy --release -- -D warnings`.

## The contract: `contract/`

What the two halves exchange, as example JSON files that both halves' tests read (its README has the routes and the protocol version). A change to a message changes the example, `pc/src/contract.ts` and the phone app's `data/Contract.kt` together.

## The phone app: `phone/`

Kotlin + Jetpack Compose (Material 3), one module (`:app`), made with Google's Android CLI (`android`, in `%USERPROFILE%\AppData\AndroidCLI`; its `android-cli` skill says how to drive it). Versions are in `phone/gradle/libs.versions.toml`. Run these in `phone/` (`.\gradlew.bat` in PowerShell); one Gradle build at a time, since two fight over its locks on Windows:

- `./gradlew assembleDebug`: build the app (`app/build/outputs/apk/debug/iris-<version>-debug.apk`).
- **A change to the phone app means a new APK on the user's phone, every time:** after its commit, build it (`./gradlew assembleDebug`) and send it by Taildrop (`tailscale file cp app/build/outputs/apk/debug/iris-<version>-debug.apk stevens-s24:`), then say it's sent.
  - **The phone's copy can arrive broken** while the PC's is fine: a generic ".APK" icon, and "Can't install app: There's a problem with the app file". Seen with 1.0.0 (2026-12-12) and 1.1.0 (2026-12-15), both builds where only the version changed.
  - **The file isn't the cause; the copy on the phone is.** Both times the PC's APK passed `apksigner verify` and `aapt2 dump badging`. A clean rebuild of 1.1.0 came out the same size to the byte, and that build (as 1.1.1) installed on the Android 17 emulator (`medium_phone`).
  - **Resending under the same name didn't help.** Two Taildrop sends of `iris-1.1.0-debug.apk` failed the same way.
  - **What worked for 1.0.0 was a new version number** (as 1.0.1), so a new file name. The phone may keep the first, broken copy of a name. 1.1.0 was resent as 1.1.1 the same way; whether that installed isn't known yet.
  - **When you send:** tell the user the APK's size in MB, so they can check the file on the phone before tapping it. If it's broken, bump the version (`versionCode` and `versionName`), build, and send that, rather than resending the same name.
- Trying a build on the phone, away from home (Taildrop, the PC app on a scratch data folder, what to tell the user): follow [docs/agents/phone-trial.md](docs/agents/phone-trial.md). On the same Wi-Fi, `android run` in `phone/` should build, install and open it over wireless debugging (not tried yet); wireless debugging goes on only for the install and off after (CVE-2026-0073).
- Checks: `./gradlew lintDebug` (Android lint), `./gradlew ktlintCheck` (ktlint), `./gradlew testDebugUnitTest` (JUnit). `./gradlew ktlintFormat` fixes ktlint's findings; run it as its own Gradle run, then the checks (in one run, the check can come first and fail).
- **Guest pages** (a PC program's own page shown inside Iris, like mobile novels: [ADR 0005](docs/adr/0005-mobile-novels-is-a-guest-page.md)): before adding another or fixing one, read [docs/pc-program-to-phone.md](docs/pc-program-to-phone.md). It has the steps, and the problems the first one hit, with their symptoms: the Windows Firewall rule, the PC's full Tailscale name, the WebView's height, and Android 17's Nearby devices permission. `GuestPageScreenTest` runs on the emulator (`connectedDebugAndroidTest`, not in the checks).

Signing: the app's own key is `Documents\Keys\Iris\iris-phone.jks`, with its passwords in `keystore.properties` beside it (both outside the repo; not backed up, by the user's choice, since losing them only means reinstalling the phone app). Without that file (GitHub's runners) builds use the standard debug key, which can't update the app on the phone.

## Pie, dictation on the phone alone: `pie/`

A separate phone app (its own APK, `io.github.stevenwright1243.pie`): Iris's dictation, cloned, with the speech heard on the phone by transcribe.cpp (a submodule, `pie/native/transcribe.cpp`; `git submodule update --init` in a fresh checkout or worktree), built by the NDK. Its [README](pie/README.md) says how it's put together. Run in `pie/`, as for `phone/`: `./gradlew assembleDebug`; checks `./gradlew lintDebug`, `./gradlew ktlintCheck`, `./gradlew testDebugUnitTest` (`ktlintFormat` on its own first). A change to it means a new APK on the user's phone by Taildrop, as for Iris (`app/build/outputs/apk/debug/pie-<version>-debug.apk`).

## Git workflow

Follows the user's git workflow in ~/.claude/CLAUDE.md. A worktree (e.g. a trial branch's) needs `pc\node_modules` as a junction to the main checkout's and a copy of `phone\local.properties`; through the junction it runs the same `electron.exe`, firewall rules and all. The checks are the PC app's three (and the `tools/` lint), the picture helper's two, the phone app's three and Pie's three above; four Check workflows run them on GitHub, each only when its own folders change: `.github/workflows/check-pc.yml` (on Windows; `pc/`, `contract/`, `tools/`), `check-helper.yml` (on Windows; `picture-helper/`), `check-phone.yml` and `check-pie.yml` (on Linux). Nobody waits on them: before each commit, look at the latest run of each (`gh run list -L 5`) and fix a red one first.

## Reviews

Reviewing a change (code review, a ticket's review step): the rules are [CODING_STANDARDS.md](CODING_STANDARDS.md); give it to every reviewer.

## Agent skills

### Issue tracker

Issues are local markdown files under `.scratch/<feature>/` in this repo. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default role names (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix), recorded on a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
