# Phone app toolchain: research findings

Researched 2026-12-01 (searcher run for step 2.6 and 2.7 of `getting-started.md`). Evidence, not verdicts: each claim has its source and date. Version numbers were read from the primary pages and GitHub release APIs on 2026-12-01.

**Summary**

1. Current stable set (2026-12-01): Android Studio **Rabbit 2 (2026.2.2 Patch 3)**, AGP **9.5.x** (9.5.3; needs Gradle ≥ 9.6.0 and **JDK 17**), Gradle **9.9.3**, Kotlin **2.4.21** (2.5.0-RC2 in testing), Compose BOM **2026.11.01** (Material 3 1.5.0, needs `compileSdk 37.1`). The installed Java 17 meets AGP's minimum.
2. Google now ships an official **Android CLI** (`android.exe`) and a **Claude Code plugin** for it: SDK setup, project scaffolding, build/install/run, live layout tree as JSON, annotated screenshots, headless Compose preview rendering. It directly addresses "the agent can't see the UI".
3. Networking: **Ktor client 3.6.2** (with the OkHttp engine) or **OkHttp 5.5.1** (± Retrofit 3.0.0) both do HTTP, WebSockets and SSE; Ktor's plain Android engine does **not** do WebSockets. OkHttp/Retrofit moved from Square to `lysine-dev` in mid-2026 (Maven coordinates unchanged so far).
4. The Galaxy S24+ got **One UI 9 / Android 17** from October 2026 (check the phone); ADB Wi-Fi 2.0 needs Android 17 + platform-tools 37.x. A critical wireless-ADB auth bypass (CVE-2026-0073) was patched in May 2026: don't leave wireless debugging on.
5. Contracts: no single tool covers TS + Kotlin + WebSocket messages well. OpenAPI (HTTP) and JSON Schema / quicktype (messages) are healthy but weak on Kotlin sealed classes; protobuf (protobuf-es + Wire) is strongest on unions but adds a binary/codegen layer; hand-written types checked against shared JSON fixtures is the lowest-tooling option.

---

## 1. Setting up Android development on Windows 11

### Evidence

**Android Studio.** Stable is Rabbit 2: "the latest version in the stable channel, Android Studio Rabbit 2", download "Android Studio Rabbit 2 | 2026.2.2 Patch 3" (file `android-studio-rabbit2-patch3-windows.zip`, build 2026.2.2.11). [developer.android.com/studio/releases](https://developer.android.com/studio/releases), read 2026-12-01. Rabbit 2 announced stable 2026-10-28 with "Bring Your Own Agent" (connect agents over the Agent Client Protocol). [Android Developers Blog, 28 Oct 2026](https://developer.android.com/blog/posts/ai-agents-android-studio-integration).

**AGP 9.5 compatibility table** (AGP 9.5.0, "October 2026"; patches up to 9.5.3 listed): "The maximum API level that Android Gradle plugin 9.5 supports is API level 37." Gradle min 9.6.0 / default 9.6.0; SDK Build Tools 36.0.0; **JDK min 17 / default 17**. [AGP release notes](https://developer.android.com/build/releases/gradle-plugin), read 2026-12-01.

**AGP 9 has built-in Kotlin**: "Android Gradle plugin 9.0 introduces built-in Kotlin support and enables it by default", so the `org.jetbrains.kotlin.android` plugin is no longer applied; AGP "now has a runtime dependency on Kotlin Gradle plugin (KGP) 2.2.10. That means you no longer have to declare a KGP version". [AGP 9.0 release notes](https://developer.android.com/build/releases/agp-9-0-0-release-notes), January 2026.

**Gradle**: latest v9.9.3 (2026-11-27). [GitHub gradle/gradle releases](https://github.com/gradle/gradle/releases).

**Kotlin**: v2.4.21 stable (2026-10-08); 2.4.20 (2026-09-07); 2.4.0 (June 2026); 2.5.0-RC2 (2026-11-25). [JetBrains/kotlin releases](https://github.com/JetBrains/kotlin/releases); [Kotlin 2.4.0 blog](https://blog.jetbrains.com/kotlin/2026/06/kotlin-2-4-0-released/).

**JDK.** Studio runs on its bundled JetBrains Runtime: "We recommend that you use the JBR to run Android Studio… don't set the STUDIO_JDK environment variable." For Gradle, Studio's "Gradle JDK" setting writes `.gradle/config.properties`, "which defaults to the JetBrains Runtime". Command-line builds use `JAVA_HOME` (or Gradle's Daemon JVM criteria / Java toolchains). [Java versions in Android builds](https://developer.android.com/build/jdks), read 2026-12-01. One AGP 9.5 alpha issue mentions "Warning in generateReleaseRFile task when using JDK 25" (fixed in 9.5.0-alpha08): newer JDKs are used, but 17 is the floor.

**compileSdk / targetSdk.** Android 17 = API 37, released 2026-06-16 ([Android 17 is here](https://developer.android.com/blog/posts/android-17-is-here)). The Compose BOM 2026.11.01 "requires Kotlin 2.2 (or newer) and `compileSdk 37.1`" ([Compose November '26 release, 18 Nov 2026](https://developer.android.com/blog/posts/jetpack-compose-november-2026-release)). Play's floor (irrelevant for sideloading, but a sign of "current"): from August 31 2026 new apps "must target Android 16 (API level 36) or higher" ([target-sdk](https://developer.android.com/google/play/requirements/target-sdk)). Under API 37, the platform ignores orientation/aspect-ratio restrictions on large screens (per the Android 17 post).

**The phone's OS.** S24 series got One UI 8.5 (Android 16 QPR2) in May 2026 ([SamMobile, 18 May 2026](https://www.sammobile.com/news/galaxy-s24s-stable-one-ui-8-5-update-goes-global/)); stable **One UI 9 (Android 17)** started rolling out to S24/S24+/S24 Ultra around 2026-10-06 (Korea), India by 2026-10-13; "Samsung hasn't confirmed an exact schedule" ([9to5Google, 12 Oct 2026](https://9to5google.com/2026/10/12/one-ui-9-update-available-galaxy-s24-z-fold-6-flip-6/); [SamMobile, 13 Oct 2026](https://www.sammobile.com/news/galaxy-s24-stable-one-ui-9-0-update-rollout-begins/)).

**Command-line only.** The Studio download page still offers "Android Command Line Tools for Windows: `commandlinetools-win-15859902_latest.zip`" (sdkmanager). Platform-tools (adb) latest **37.0.3 (November 2026)** ([platform-tools release notes](https://developer.android.com/tools/releases/platform-tools)).

**New: Android CLI (Google, official).** "Android CLI is a command-line interface that lets you build for Android more efficiently using any tool of your choice. It standardizes core development competencies for agent-first workflows." It can "Automate environment and Android SDK setup", "Scaffold new projects from templates", build/install/run, manage emulators, "inspect and interact with" devices, "Render Jetpack Compose previews to images on your machine, with no device or Android Studio required", and run "Journeys" (agent-driven UI tests). Windows: `android.exe` direct download or `curl.exe -fsSL https://dl.google.com/android/cli/latest/windows_x86_64/install.cmd …`. [Android CLI overview](https://developer.android.com/tools/agents/android-cli), [download](https://developer.android.com/tools/agents/android-cli/download), read 2026-12-01.

- Relevant commands: `android sdk install platforms/android-37 build-tools/…` ([sdk](https://developer.android.com/tools/agents/android-cli/commands/sdk)); `android create` ("By default… the default empty Compose activity template is used") ([create](https://developer.android.com/tools/agents/android-cli/commands/create)); `android run` (build + deploy + launch) ([run](https://developer.android.com/tools/agents/android-cli/commands/run)); `android layout` "captures the live UI hierarchy… outputs it in JSON… visible text, resource IDs, accessibility descriptions… element bounds" ([layout](https://developer.android.com/tools/agents/android-cli/commands/layout)); `android screen capture --annotate` "Detects and labels UI elements on the screenshot with numbered bounding boxes", then `android screen resolve` turns `#N` into coordinates ([screen capture](https://developer.android.com/tools/agents/android-cli/commands/screen_capture)); `android preview render` renders `@Preview`s "headlessly on the host machine" ([preview](https://developer.android.com/tools/agents/android-cli/commands/preview)).
- Claude Code plugin: `claude plugin marketplace add android/android-cli-plugin` then `claude plugin install android-cli@android-cli-plugin`; "Each plugin adds the `android-cli` skill" ([agent plugins](https://developer.android.com/tools/agents/android-cli/agent-plugins)). The GitHub repo `android/android-cli-plugin` had 9 stars, last push 2026-11-15 (young).
- Google's agent guidance: put exact commands in AGENTS.md, e.g. "Build: `./gradlew assembleDebug`", "Use the versions in `gradle/libs.versions.toml`. Ask before adding a dependency." Warns: "Agents sometimes make a check pass without fixing the code, for example by deleting a failing test or loosening a screenshot comparison. A hook can block edits to test files." ([Build Android apps with AI agents](https://developer.android.com/tools/agents)).

**Disk / hardware** (Studio install page, read 2026-12-01): RAM "Studio: 8 GB; Studio & Emulator: 16GB"; disk "Studio: 8 GB of free space. Studio & Emulator: 16GB", recommended SSD 32 GB+; "up to 6GB of additional storage for each additional AVD"; emulator needs VT-x/AMD-V. [developer.android.com/studio/install](https://developer.android.com/studio/install).

**Community: agents and Android.**

- Common pattern without the CLI: `adb exec-out screencap -p` for screenshots + `adb shell uiautomator dump` for the tree, act, wait 1–2 s, re-dump to verify; one vendor claims ~500 ms–1 s per uiautomator dump (unverified). Third-party skills/MCPs: claude-in-mobile, "Android ADB Skill" ([r/androiddev, 2026-11-24](https://www.reddit.com/r/androiddev/comments/1y4az68/): "I started with one [MCP] and found that the useful part was the command design, not the server"), Tailshell (adb over Tailscale as MCP, [r/Tailscale, 2026-11-17](https://www.reddit.com/r/Tailscale/comments/1xyfzya/); mostly negative/sceptical comments about giving an AI the main phone: "I would never use it on my main phone").
- One report of the "no JVM/Gradle" failure mode: "It could write an entire app and couldn't turn it into an APK" ([r/androiddev, 2026-11-20](https://www.reddit.com/r/androiddev/comments/1y0tpn4/)).
- Gradle daemon on Windows: locks on intermediates/`.jar` files and cache-lock timeouts when two Gradle clients overlap (IDE sync + terminal build); "`./gradlew --stop` often does nothing here because it only stops daemons of its own Gradle version" ([startdebugging.net, Oct 2026](https://startdebugging.net/2026/10/fix-timeout-waiting-to-lock-journal-cache-in-a-flutter-android-build/); [Gradle forum](https://discuss.gradle.org/t/gradle-daemon-keeps-locking-intermediate-files-preventing-builds/38004)). `--no-daemon` is a diagnostic, not a fix ([Gradle Daemon docs](https://docs.gradle.org/userguide/gradle_daemon.html)).

### Options

| Option                                                                                 | What it costs                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. Android CLI + its Claude Code plugin (SDK via `android sdk install`), no Studio     | Small install; agent gets layout JSON, screenshots, preview renders. CLI is new (2026), plugin repo young; the CLI's `android update` cadence means behaviour shifts. No IDE for the user to poke around in. |
| B. Android Studio (bundled JBR, SDK Manager, Device Manager) + agent from the terminal | ~8–16 GB; gives the user a GUI, Layout Inspector, Wi-Fi pairing QR. Risk of Studio sync + agent build fighting over the Gradle daemon.                                                                       |
| C. Classic `commandlinetools-win` + `sdkmanager` + `adb` scripts                       | Smallest, most documented; agent must build its own screenshot/uiautomator loop.                                                                                                                             |

A and B are not exclusive (CLI can attach to a running Studio: "Connect to running Android Studio instances").

### Pitfalls

- Java 17 is the minimum; Kotlin/detekt tables list JDK max 25. Pin the JDK via Gradle's daemon JVM criteria or `JAVA_HOME` so Studio and terminal builds use the same one.
- `compileSdk 37.1` is a minor-SDK string; the new BOM requires it, so install platform 37.1.
- Two Gradle clients at once on Windows → lock errors. One builder at a time.

### Could not find

- Measured install time for Studio or the CLI SDK setup on Windows.
- Independent community reviews of the Android CLI or its Claude Code plugin (it's recent; I found Google's docs only).
- Whether `android layout` works on Samsung One UI without extra permissions (docs don't mention OEM limits).

---

## 2. Project template for a single-module Compose app

### Evidence

- **Version catalog + Compose compiler plugin**: "Set up the Compose Compiler Gradle plugin… `compose-compiler = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }`… `alias(libs.plugins.compose.compiler)`"; "only available from Kotlin 2.0+". [Compose compiler](https://developer.android.com/develop/ui/compose/compiler). With AGP 9 built-in Kotlin, the `kotlin-android` plugin line disappears (see §1).
- **Template**: `android create` uses "the default empty Compose activity template" by default; `--list` shows others. Studio's New Project wizard is the other source.
- **Compose BOM 2026.11.01** (18 Nov 2026): "Compose Material 3 version 1.5.0 is now stable… New expressive components including `ToggleButtons`, `WavyProgressIndicators`, and `TimePickers`… we cut experimental annotations by 52 percent… We've also graduated almost every new expressive component to stable… the Compose Material 2 library is deprecated". Also: value-based `TextField` overloads "are not deprecated yet in 1.5.0, but we recommend migrating to the state-based `TextField`". [Compose Nov '26](https://developer.android.com/blog/posts/jetpack-compose-november-2026-release). → **Material 3 Expressive is now mostly stable API in M3 1.5.0.**
- **Adaptive**: `androidx.compose.material3.adaptive` stable **1.3.0**, alpha 1.4.0-alpha03 (latest update 2026-10-07); artifacts `adaptive`, `adaptive-layout`, `adaptive-navigation`, `adaptive-navigation3`. [Release page](https://developer.android.com/jetpack/androidx/releases/compose-material3-adaptive). (Localized snapshots of the same page showed older versions; English page is newest.)
- **Window size classes**: compact width < 600dp ("99.96% of phones in portrait"), medium 600–840, expanded 840–1200, large, extra-large; compact height < 480dp ("99.78% of phones in landscape"). "Most apps can build an adaptive UI by considering only the width window size class. However, also consider the height window size class for… phones… in landscape." [Use window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes).
- **Multi-window**: "Android 12 (API level 31) makes multi-window mode standard behavior"; split screen, PiP, desktop windowing. [Support multi-window mode](https://developer.android.com/develop/ui/compose/layouts/adaptive/support-multi-window-mode). Android 17/API 37 ignores orientation/aspect-ratio locks on large screens.
- **Official samples** (GitHub API 2026-12-01): `android/nowinandroid` (22k★, pushed 2026-12-02), `android/compose-samples` (23.6k★; Reply = adaptive sample), `android/architecture-templates` (3.2k★, pushed 2026-11-27). NiA's catalog lags: AGP 9.3.2, Kotlin 2.3.0, Compose BOM 2025.09.01, adaptive 1.1.0-rc01, Retrofit 2.11 / OkHttp 4.12, Robolectric 4.16 + Roborazzi. NiA is multi-module with convention plugins: heavy for a one-module app.

### Options

- Start from `android create` (or Studio's Empty Activity) and add Material 3 adaptive 1.3.0 + window size classes. Cheapest.
- Copy structure from `architecture-templates` (single feature, Hilt, Room) — more than Iris needs.
- Borrow only patterns (theming, adaptive scaffold) from Reply in compose-samples.

### Pitfalls

- Sample repos' version catalogs are behind today's stable; don't copy versions from them.
- Compose BOM 2026.11.01 forces compileSdk 37.1 and Kotlin ≥ 2.2.

### Could not find

- Samsung-specific notes on pop-up (freeform) windows on One UI 9 for Compose apps beyond Android's generic multi-window docs.
- The exact contents of the current `android create` template's `libs.versions.toml` (would need the CLI installed).

---

## 3. Networking: HTTP plus a live connection

### Evidence

- **Ktor client**: latest **3.6.2 (2026-11-25)**; 3.6.0 2026-09-18 ([ktorio/ktor releases](https://github.com/ktorio/ktor/releases)). Engine table: "WebSockets: … CIO ✅ · **Android ✖️** · OkHttp ✅" ([Client engines, Ktor 3.6.2 docs](https://ktor.io/docs/client-engines.html)). WebSockets plugin with `pingIntervalMillis = 20_000` ([client-websockets](https://ktor.io/docs/client-websockets.html)). SSE plugin has built-in reconnect: "set `maxReconnectionAttempts` to a value greater than 0… the client will wait for the specified `reconnectionTime` before attempting to reconnect" plus typed deserialization (`ClientSSESessionWithDeserialization`) ([client-server-sent-events](https://ktor.io/docs/client-server-sent-events.html)). Known bug: CIO SSE client sends a spurious `Content-Length: 0` on body-less GET, failing "on every 3.4.x / 3.5.x" (Ktor 3.5 changelog, Aug 2026) — matters only behind strict proxies.
- **OkHttp**: **5.5.1 (2026-10-22)**, 5.5.0 (2026-08-16); 5.0.0 was "the first stable release of OkHttp since 2023" (2025-07-02). `okhttp-sse` is on the same 5.x line. [OkHttp CHANGELOG](https://github.com/lysine-dev/okhttp/blob/master/CHANGELOG.md). WebSocket support is built in (`newWebSocket`); no automatic reconnect for either WS or SSE (you write the loop).
- **Retrofit**: **3.0.0 (2025-05-15)**, "Upgrade to OkHttp 4.12"; "3.x versions of Retrofit maintain forward binary-compatibility with the 2.x versions"; `converter-kotlinx-serialization` is first-party since 2.10.0. No release since. [Retrofit CHANGELOG](https://github.com/square/retrofit/blob/trunk/CHANGELOG.md).
- **Stewardship change**: Square's OkHttp/Retrofit/Okio/SQLDelight moved to a new org after Square layoffs: "They laid off 70% of engineering and all of the open source office. They don't get to keep these projects. It was transfer or hard fork" (quoted in thread); Jake Wharton: "They no longer own the projects. Binding legal documents have been signed." [r/androiddev, 2026-06-18](https://www.reddit.com/r/androiddev/comments/1u8xvx8/) linking [jakewharton.com/the-lysine-contingency](https://jakewharton.com/the-lysine-contingency/). `api.github.com/repos/square/okhttp` now resolves to `lysine-dev/okhttp`; README still says `com.squareup.okhttp3:okhttp:5.5.1`. A commenter worried "New maven artifacts will be PITA to migrate to" if coordinates change later.
- **kotlinx.serialization**: v1.13.0 (2026-11-11) ([releases](https://github.com/Kotlin/kotlinx.serialization/releases)).
- **Community**: "Retrofit and okhttp / ktor are in different categories. Retrofit uses okhttp… Lately i've been enjoying ktor over okhttp"; "Ktor uses an engine depending on platform, typically okhttp on android" ([r/androiddev, 2025-08-19](https://www.reddit.com/r/androiddev/comments/1murtdc/)). Google's own NiA uses Retrofit + OkHttp + kotlinx.serialization.

### Options

| Option                                                                                   | Cost                                                                                                                                              |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ktor client 3.6 + OkHttp engine + ContentNegotiation(kotlinx) + WebSockets or SSE plugin | One coroutine-first API for HTTP, WS and SSE; SSE reconnect built in; must pick the OkHttp (or CIO) engine, not Android. Extra layer over OkHttp. |
| OkHttp 5.5 directly (+ okhttp-sse), kotlinx.serialization by hand                        | Fewest layers; callback APIs, reconnect/backoff hand-written.                                                                                     |
| Retrofit 3 + OkHttp 5 for HTTP, OkHttp WebSocket/SSE for live                            | Most common in Android codebases historically; two styles in one app.                                                                             |

WebSocket vs SSE: SSE is one-way server→client over plain HTTP with a standard `Last-Event-ID`/retry model; WebSocket is two-way. Both are supported by Ktor (OkHttp/CIO engines) and OkHttp.

### Pitfalls

- Ktor's `ktor-client-android` engine lacks WebSockets (per the engine table).
- Reconnection after Wi-Fi ↔ mobile switch / Tailscale reconnect is app code in OkHttp; Ktor only auto-reconnects SSE. Use ping intervals on WebSockets to detect dead connections.
- Watch for a Maven group change of OkHttp/Retrofit after the lysine-dev move.

### Could not find

- An official Google or JetBrains statement recommending Ktor vs OkHttp for Android-only apps in 2026.
- Usage share numbers (e.g. a 2026 survey) for Ktor client vs Retrofit on Android.

---

## 4. Getting builds onto the phone

### Evidence

- **Wireless debugging (official)**: "Android 11 and higher supports deploying and debugging your app wirelessly… You only need to pair your device to your workstation once. The device will remain paired… until you explicitly forget it or revoke adb debugging authorizations." [Run apps on a hardware device](https://developer.android.com/studio/run/device). Pairing port ≠ connect port (common confusion; [Samsung dev forum](https://forum.developer.samsung.com/t/why-does-wireless-debugging-connection-run-on-device-always-fail/40271/1)).
- **ADB Wi-Fi 2.0** (09 Sep 2026): new mDNS stack; "the daemon automatically turns off ADB Wi-Fi when it detects an untrusted network and re-enables itself once running on a user-allowed network"; requires "Android 17, Android SDK Platform-Tools 37.0.0, and Android Studio Quail 3 or later" and "same Wi-Fi network". [Blog](https://developer.android.com/blog/posts/introducing-fast-and-reliable-wireless-debugging-with-android-debug-bridge-adb-wi-fi-2-0).
- **Over Tailscale**: third-party guides pair/connect using the phone's 100.x address (`adb pair 100.x.y.z:<pairport>`, then `adb connect 100.x.y.z:<port>`), or the older `adb tcpip 5555` (must be redone after each reboot over USB); "both PC and Android device must have active internet connections"; slow for large transfers. ([gist](https://gist.github.com/shehbajdhillon/2ddcd702ed41fc1fa45bfc0075918c12); [Medium](https://medium.com/@ogretenahmetcan/remote-wireless-debugging-ce1ce1769a4f)). Tailshell does adb over Tailscale ([r/Tailscale 2026-11-17](https://www.reddit.com/r/Tailscale/comments/1xyfzya/)).
- **Security**: CVE-2026-0073, "a possible bypass of wireless ADB mutual authentication due to a logic error", shell as uid 2000, needs network reach to the ADB TCP port, no user interaction; Android 14–16; fixed in the 2026-05-01 patch; workaround "disable the Wireless debugging feature". [NVD](https://nvd.nist.gov/vuln/detail/CVE-2026-0073); [r/tasker 2026-07-12](https://www.reddit.com/r/tasker/comments/1uuruft/).
- **Samsung quirks**: reports of the wireless-debugging prompt/notification persisting, pairing working but device not found, Shizuku stuck on One UI 8.5 beta ([Samsung Community](https://us.community.samsung.com/t5/Discussions/Wireless-debugging-keeps-popping-up/td-p/3673337); [Samsung dev forum "Why must Samsung break things via updates"](https://forum.developer.samsung.com/t/wireless-debugging-or-why-must-samsung-break-things-via-updates/28200)). "Wireless debugging so inconsistent… Sometimes it connects on the first try, but sometimes it just won't" ([r/androiddev 2025-11-23](https://www.reddit.com/r/androiddev/comments/1p4in12/), 144 points).
- **Install**: `./gradlew installDebug` or Android CLI `android run` (default `--use-delta-install`).
- **Signing**: debug keystore auto-created in `$HOME/.android/debug.keystore`, cert valid 30 years. "the signing key never changes during the lifetime of your app"; "if you lose your app's signing key, you lose the ability to update your app"; key validity "at least 25 years". Recommended pattern: a `keystore.properties` file in the project root, loaded in `build.gradle`, kept out of version control. [Sign your app](https://developer.android.com/studio/publish/app-signing).

### Options

| Option                                                                                                                                                 | Cost                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Debug build signed with the per-PC debug keystore                                                                                                      | Zero setup; a different PC (or a lost `~/.android`) makes a different key → Android refuses the update, so uninstall → **app data lost**. |
| Commit-free shared debug keystore (copy `debug.keystore` to a backed-up place, point `signingConfigs.debug` at it)                                     | Small; survives PC changes.                                                                                                               |
| Own release keystore (`keytool`, ≥25-year validity) outside the repo + `keystore.properties` (gitignored), passwords in env/Windows Credential Manager | A bit more setup; needed if a release (R8-minified) build is ever installed; must be backed up.                                           |

### Pitfalls

- Debug and release builds with different keys can't update each other.
- Leaving wireless debugging on is an attack surface (CVE-2026-0073); Wi-Fi 2.0's "untrusted network" auto-off may also switch it off on networks it doesn't trust.
- Tailscale + adb away from home is reported to work but is slow and community-documented only.

### Could not find

- Whether ADB Wi-Fi 2.0 treats a Tailscale (VPN) interface as a "user-allowed network" or turns adb off.
- Samsung-specific notes for wireless debugging on One UI 9.
- Official Google guidance on adb over a VPN/mesh network.

---

## 5. Checks for `phone/`

### Evidence (versions from GitHub release APIs, 2026-12-01)

- **Android lint**: built into AGP (`lint`, `lintDebug`). NiA CI runs `./gradlew :app:lintProdRelease …`.
- **ktlint**: stable **1.8.0 (2025-11-14)**; 2.0.0-ALPHA-5 (2026-11-23) "is using a release candidate of the Kotlin compiler 2.5.0-RC2. Be careful…". [ktlint CHANGELOG](https://github.com/pinterest/ktlint/blob/master/CHANGELOG.md). ktlint-gradle plugin v14.2.0 (2026-03-12).
- **detekt**: last stable **v1.23.8 (2025-02-21)**; 2.0 still alpha: `2.0.0-alpha.7` (2026-11-29) tested with "Gradle 9.9.3, Kotlin 2.4.21, AGP 9.5.3, Java target 17, JDK max 25"; plugin id changed to `dev.detekt`. [detekt README](https://github.com/detekt/detekt).
- **Spotless**: gradle/8.12.0 (2026-11-21), actively released ([diffplug/spotless](https://github.com/diffplug/spotless)). NiA runs `./gradlew spotlessCheck`.
- **JUnit**: JUnit 4.13.2 is still what Android templates/NiA use; JUnit Jupiter 5.14.5 (2026-11-27) and 6.1.3 stable, 6.2.0-M1. JUnit 5/6 on Android needs `mannodermaus/android-junit5` plugin (2.0.2, 2026-10-15), whose wiki says "JUnit 6 requires Java 17". AGP has a preview "test suites" DSL that "isolate[s] JUnit 5, JUnit 4, or Robolectric tests per variant" ([unit test suites, preview docs](https://developer.android.com/studio/preview/unit-test-suites)).
- **Robolectric**: 4.18.1 (2026-11-18); 4.19-beta-1. Compose UI tests on the JVM: `RobolectricTestRunner` + `createComposeRule()`; the old junit4 `createComposeRule` "is deprecated in favor of `androidx.compose.ui.test.junit4.v2.createComposeRule`" ([v2 testing APIs](https://developer.android.com/develop/ui/compose/testing/migrate-v2)).
- **Screenshot testing**: Roborazzi 1.80.0 (2026-11-30; used by NiA: `verifyRoborazziDemoDebug`); Paparazzi still 2.0.0-alpha05.1 (2026-09-28); Google's Compose Preview Screenshot Testing still alpha (0.0.1-alpha16) and "starting with AGP 9.5.0-alpha03… integrated with AGP's native test suites framework… replaces the standalone screenshot plugin" ([docs](https://developer.android.com/studio/preview/compose-screenshot-testing)). Android CLI `android preview render` renders previews to PNG without a device.
- **GitHub Actions**: `actions/setup-java` v6.3.0 (2026-11-14); `gradle/actions/setup-gradle` v6.4.1 (2026-10-28). Gradle: "New projects should use gradle/actions/setup-gradle@v6" ([Gradle docs](https://docs.gradle.org/current/userguide/github-actions.html)). **v6 licensing**: caching moved to a closed-source component (24 Mar 2026); v6.1 added `cache-provider: basic` (MIT, wraps actions/cache). "Private Repositories: Basic Caching is free forever. Enhanced Caching is currently in a Free Preview" ([Gradle blog, 3 Apr 2026](https://blog.gradle.org/choice-clarity-future-caching-gradle-actions)). Iris's repo is private.
- NiA's workflow: `ubuntu-latest`, `actions/setup-java@v5` (zulu, Java 21), `setup-gradle@v4`, then `spotlessCheck`, `verifyRoborazzi…`, `testDemoDebug`, `assemble`, lint ([Build.yaml](https://github.com/android/nowinandroid/blob/main/.github/workflows/Build.yaml)).
- **Exact tasks** (single module `:app`): `./gradlew assembleDebug`, `testDebugUnitTest`, `lintDebug`, `spotlessCheck` / `ktlintCheck` / `detekt`, `installDebug`.

### Options

| Formatter/linter         | Cost                                                                            |
| ------------------------ | ------------------------------------------------------------------------------- |
| ktlint 1.8 via Spotless  | Stable, used by NiA; 1.8 predates Kotlin 2.4 syntax (may warn on new features). |
| ktlint via ktlint-gradle | Same engine, one fewer abstraction.                                             |
| detekt 2.0 alpha         | Deeper static analysis; alpha only (1.23.8 doesn't support Kotlin 2.4).         |

### Pitfalls

- Private repo + setup-gradle v6 default "Enhanced" caching is a free preview with future limits; `cache-provider: basic` avoids the proprietary part.
- Gradle asks not to combine setup-gradle with a plain `actions/cache` of Gradle User Home.

### Could not find

- Typical GitHub Actions run time for a small single-module Compose app (only anecdotes: "~35 minutes to ~2.5 minutes" after caching, one author; DuckDuckGo's large app 11m30s → 6m58s). Measure.
- Whether ktlint 1.8.0 parses all Kotlin 2.4 syntax cleanly.

---

## 6. One written definition of the messages

### Evidence (GitHub API, 2026-12-01)

- **OpenAPI Generator** v7.28.0 (2026-11-26, 26.9k★). Kotlin generator: `serializationLibrary` "'moshi' (default), or 'gson' or 'jackson' or 'kotlinx_serialization'"; libraries `jvm-okhttp4` [default], `jvm-ktor`, `jvm-retrofit2`, `multiplatform` (Ktor + kotlinx) — docs still describe them as "Ktor 1.6.7", "OkHttp 4.2.0", "Kotlinx Serialization 1.2.1" ([kotlin generator docs](https://github.com/OpenAPITools/openapi-generator/blob/master/docs/generators/kotlin.md)). Enum quirk: "kotlinx_serialization skips non-string enums" for unknown values. Fabrikt (Kotlin-only OpenAPI generator) 29.3.0 (2026-11-30). TS side: `openapi-typescript` 7.13.0 (2026-02-11, 8.4k★, repo active). **OpenAPI doesn't describe WebSocket messages**; AsyncAPI does, with weaker tooling (Modelina 6.0.0-next.18, pre-release; Scalar's AsyncAPI SDK support "experimental") ([Fern AsyncAPI guide, Jul 2026](https://buildwithfern.com/post/asyncapi-documentation-generator)).
- **JSON Schema + quicktype**: quicktype v26.0.0 (2026-07-20, 13.9k★; "modernizes the default generated code"; Kotlin "kotlinx-serialization fixture coverage") ([release](https://newreleases.io/project/github/glideapps/quicktype/release/v26.0.0)). Community: "have you managed to generate a sealed class? I tried different mixes of `oneOf` and `discriminator` to no avail, I typically get a sealed class with all the subclasses' fields merged together" ([r/Kotlin 2026-03-18](https://www.reddit.com/r/Kotlin/comments/1rwzigf/)); the reply suggests writing it by hand. Zod v4.6.7 can emit JSON Schema from TS (`z.toJSONSchema`), so the schema could be authored in TS. JetBrains `kotlinx-schema` 0.6.0 (Kotlin → JSON Schema direction, 140★).
- **Protocol Buffers**: `protobuf-es` v2.17.0 (2026-11-05; Buf), Square **Wire** 7.2.x / 8.0.0-alpha01 (changelog entries 2026-11-24; repo active; Kotlin codegen, no TS). Buf blog: "Protobuf in Python and TypeScript is actually good now" ([r/bufbuild 2026-10-26](https://www.reddit.com/r/bufbuild/comments/1xg8iip/)). `oneof` maps to TS discriminated unions (protobuf-es) and Kotlin `OneOf` (Wire). Works over WebSocket as binary frames or as proto3 JSON. Note: Wire is a Square project; one commenter hoped it "will also be migrated" with OkHttp.
- **TypeSpec**: 1.0 GA 2025-05-06; "production-ready emitters (`@typespec/openapi3`, `@typespec/json-schema`)"; client codegen "for .NET, JavaScript, Java, and Python is available in preview"; **no Kotlin emitter**; latest typespec-stable@1.18.0 (2026-11-11) ([TypeSpec 1.0 GA](https://typespec.io/blog/typespec-1-0-GA-release/)). It would feed OpenAPI/JSON Schema → the generators above.
- **Hand-written types + shared JSON fixtures**: no tooling; both sides parse the same `contract/examples/*.json` in their tests (TS with Zod/types, Kotlin with kotlinx.serialization). No 2026 write-ups found; it's a pattern, not a product.

### Options

| Option                                                                                             | How it fits TS + Kotlin                  | WebSocket/stream messages                                                       | Cost                                                                                     |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| OpenAPI (hand-written YAML or TypeSpec) → openapi-typescript + openapi-generator/fabrikt (kotlinx) | Mature, big projects                     | Not covered; needs AsyncAPI or a "message" schema in `components` used manually | Two generators, config to force kotlinx; generated Kotlin can be clunky                  |
| JSON Schema → quicktype (both languages)                                                           | One tool, two outputs                    | Schema can define the message union                                             | Sealed-class (`oneOf`) output reported broken; fallback is hand-written unions           |
| Protobuf → protobuf-es + Wire                                                                      | Strong typed unions (`oneof`) both sides | Natural fit (binary or JSON frames)                                             | New IDL + `buf`/Wire Gradle plugin; less readable on the wire; harder to debug with curl |
| TypeSpec → OpenAPI/JSON Schema → generators                                                        | Nicer authoring                          | Via JSON Schema models                                                          | Extra step; no Kotlin emitter                                                            |
| Hand-written types both sides + shared JSON example files tested on both sides                     | No codegen                               | Same treatment as HTTP                                                          | Drift caught only where examples exist; cheapest to start                                |

### Pitfalls

- Discriminated unions (the shape of most WebSocket/SSE events) are the weak spot of JSON Schema → Kotlin generators.
- openapi-generator Kotlin docs show very old embedded library versions; generated code may need dependency pins.

### Could not find

- Any 2026 report of a small TS-server + Kotlin-Android project comparing these approaches.
- A maintained AsyncAPI generator with stable Kotlin + TypeScript output.
- quicktype's current handling of `oneOf` + `const` discriminators in TS output (only the Kotlin complaint was found).

---

## Sources searched

Primary: developer.android.com (release notes, Android CLI docs fetched as Markdown, blog), GitHub release APIs (Kotlin, Ktor, OkHttp, Retrofit, kotlinx.serialization, ktlint, detekt, Spotless, Robolectric, Roborazzi, Paparazzi, gradle/actions, setup-java, JUnit, openapi-generator, openapi-typescript, quicktype, protobuf-es, Wire, TypeSpec, Zod), ktor.io docs, blog.gradle.org, NVD.
Reddit (via `reddit.mjs`): r/androiddev (Claude Code, Android CLI, Ktor/OkHttp), all-Reddit searches for adb over Tailscale and TS/Kotlin shared types (hits in r/Tailscale, r/Kotlin, r/tasker, r/bufbuild). Not searched for lack of time: r/Kotlin on ktlint vs detekt, r/ClaudeCode on Android workflows.
