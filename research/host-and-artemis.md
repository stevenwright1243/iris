# The host (Apollo → Vibepollo) and opening Artemis from the phone app

> **History.** Apollo was uninstalled on 2026-12-13 and Iris no longer uses a host or Artemis: the PC app sends the picture itself ([ADR 0002](../docs/adr/0002-the-pc-app-sends-the-picture.md)). Nothing below is a current instruction.

Researched 2026-12-01 by an Opus research searcher. Sources: the GitHub repos (releases, source at named tags, advisories, issues) through `gh`, Reddit r/MoonlightStreaming through the `reddit-research` tool, and read-only checks on this PC. Evidence, not verdicts: the parent session decides.

## Summary

1. **Vibepollo (Nonary/Vibepollo) carries the CVE-2026-32253 fix in every release checked** (2.0.6, 2.18.9, 2.24.0). Apollo has **no release since 0.4.6 (2025-07-13)**; the fix sits only on its `master` (PR #1496, 2026-05-21). Apollo 0.4.6 also predates six Sunshine advisories published 2026-09-07 (pairing PIN, revocation bypass, packet validation). Vibepollo's coverage of those six is only partly verified.
2. **Vibepollo keeps what Iris relies on:** a per-client virtual display (now its own driver by default, SudoVDA kept as a fallback), Artemis's OTP pairing, clipboard, Server Commands, per-client permissions, Windows touch injection, and even the `ApolloService` service name and `%ProgramFiles%\Apollo` install folder. Two Reddit users say clients and logins carried over. The installer's own wording disagrees (see 1.5).
3. **Artemis can be opened straight into the PC's session** with a deep link, `art://launch?host_uuid=…&app_uuid=…` (in releases since v12.1.250605, so in v20.2.6), or with an explicit intent to the exported `com.limelight.ShortcutTrampoline`. No `<queries>` entry is needed just to start it. If the requested app is the one already running, Artemis resumes it. If a different one is running, Artemis asks before quitting it.
4. **Resizing the Artemis window never renegotiates the stream.** The resolution is fixed when the stream starts. Split screen and pop-up windows scale the picture to fit (letterboxed), and the menu's "rotate" only turns the image. A true portrait/landscape change needs quitting and reconnecting (owner: "requires protocol change").
5. **Both hosts have a local web API on port 47990** (list clients with a `connected` flag, disconnect a client, launch or close an app). Apollo 0.4.6 accepts only a login cookie. Vibepollo adds Basic auth and scoped API tokens, plus `/api/session/status`. On this PC: Apollo 0.4.6 in `C:\Program Files\Apollo`, `ApolloService` running (Automatic), one paired client (`SM-S926U1`), SudoVDA present.

---

## 1. Vibepollo

### 1.1 Repo, maintainer, releases, users

- Repo: https://github.com/Nonary/Vibepollo, a GitHub fork of ClassicOldSong/Apollo (GitHub API `parent`). Maintainer **Nonary**, who also maintains Vibeshine (the same features on a Sunshine base). 1,733 stars, 164 forks, 160 open issues, last push 2026-11-29 (GitHub API, 2026-12-01).
- Latest **stable 2.18.9, 2026-11-19**. Latest **pre-release ("nightly") 2.24.0, 2026-11-29**. Earlier stables: 2.0.3 and 2.0.4 (2026-11-01) and 2.0.6 (2026-11-03). Pre-releases come out almost daily: 2.14.1, 2.14.5, 2.14.11, 2.17.3, 2.17.6, 2.18.19, 2.19.0, 2.20.0, 2.20.1, 2.23.1, 2.23.4, 2.23.6 and 2.24.0, all between 11-12 and 11-29.
- The 2.18.9 notes say: _"Already on prerelease? We recommend staying on that channel. This stable build brings a tested selection of prerelease fixes to stable users."_ (https://github.com/Nonary/Vibepollo/releases/tag/2.18.9). Nightly Windows installers are _"unsigned … may cause false-positive antivirus alerts"_ (2.24.0 notes).
- Usage indicators: `VibepolloSetup-v2.18.9.exe` downloaded 6,243 times in 12 days. By comparison `Apollo-0.4.6.exe` has 581,161 downloads (GitHub API). One Reddit post titled "If you're not using Vibepollo, I don't know what you're doing" scored 209 with 214 comments (https://www.reddit.com/r/MoonlightStreaming/comments/1x5cmd3/, 2026-10-13).
- From the README (2.24.0): _"approximately **99% of Vibepollo's code is AI‑generated**"_. Weigh this as you see fit: it explains the very fast release pace.
- **New since Hermit Purple's research:** Reddit in late November 2026 talks about a new host/client pair, **Rubylight/Nightjar**, and **DELOS**, an Artemis-based client. Reports go both ways. For example: _"Switched over from Vibepollo tonight and from Artemis to Nightjar. And wow. Big difference in stream stability."_ (u/copperseedz, 2026-11-24, https://www.reddit.com/r/MoonlightStreaming/comments/1y4k5f9/). On the other side: _"Rubylight has been disappointing for me with stutters … Vibepollo is alot better in comparison"_ (2026-12-02, https://www.reddit.com/r/MoonlightStreaming/comments/1yannlt/). **Not researched further.** Whether Rubylight keeps Apollo's Artemis features (OTP pairing, virtual display per client, server commands, touch) is unknown.

### 1.2 The CVE

- Advisory **GHSA-ph75-mgxh-mv57 / CVE-2026-32253**, critical, published 2026-05-21, patched in Sunshine `v2026.516.143833` (https://github.com/LizardByte/Sunshine/security/advisories/GHSA-ph75-mgxh-mv57). The problem: _"the custom verify callback treats `X509_V_ERR_UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, `X509_V_ERR_CERT_NOT_YET_VALID`, and `X509_V_ERR_CERT_HAS_EXPIRED` as success. This can allow an untrusted certificate to pass authentication"_. The impact: _"unauthorized session launch/control and remote input into the streamed session; in full-desktop deployments, it can become practical host takeover."_
  - **Correction to the brief:** this is not a pairing flaw. A self-made client certificate is treated as an already-paired client on the HTTPS endpoints (port 47984), with no pairing at all.
- **The fix:** remove the `case X509_V_ERR_UNABLE_TO_GET_ISSUER_CERT_LOCALLY:` line from `openssl_verify_cb` in `src/crypto.cpp`.
  - Apollo: PR #1496 "Backport client certificate validation fix", merged 2026-05-21 (https://github.com/ClassicOldSong/Apollo/pull/1496).
  - Vibepollo: came in with commit `fe1c1f07e8` "Merge upstream Sunshine changes into Apollo" (2026-05-22). Its `crypto.cpp` diff removes exactly that line.
- **Checked in Vibepollo's released source:** `src/crypto.cpp` at tags **2.0.6, 2.18.9 and 2.24.0** lists only `X509_V_ERR_CERT_NOT_YET_VALID` and `X509_V_ERR_CERT_HAS_EXPIRED`. The vulnerable case is gone.
- **Apollo today:** the releases are still **v0.4.6 (2025-07-13, latest stable)** and v0.4.7-alpha.1 (2025-08-12). The last commit on `master` is `adc5c5a0bd`, 2026-05-21, the PR #1496 merge. No Apollo release contains the fix; you would have to build it yourself.
- **Later Sunshine advisories that Apollo 0.4.6 also lacks** (all published 2026-09-07 and patched in `v2026.906.222525`, https://github.com/LizardByte/Sunshine/security/advisories):
  - GHSA-36ff-frg7-492f, high: _"Pairing PIN can be applied to an unintended client session"_
  - GHSA-6jvv-jqr7-m6m3 / CVE-2026-111044, high: _"Disabled Sunshine clients can bypass revocation with a derived client certificate"_
  - GHSA-26q2-58j6-qmvv, high: _"Improper input packet validation causes an out-of-bounds heap write"_
  - GHSA-6w33-pjh7-p77c, high: Unicode input packets
  - GHSA-c428-87f8-rrv5, medium: unauthenticated denial of service via a short ENet control packet
  - The earlier CSRF one, CVE-2025-53095 (2025-06-30, critical), is older than Apollo 0.4.6's release; **not checked** whether 0.4.6 includes it.
- **Does Vibepollo have the September fixes? Only partly verified.**
  - The short ENet packet is guarded by Vibepollo's own code: `decode_control_packet` → _"Ignoring runt control packet"_ in `src/stream.cpp`, present since May 2026.
  - Sunshine's own identifiers for the other fixes (`validate_fixed_input_packet`, `get_pending_pairings`, `UNPAIRED_CERTIFICATE_ERROR`) are **not** in Vibepollo 2.24.0. Vibepollo copies upstream code piecemeal rather than merging it, so absent names don't prove the fixes are missing, but nothing proves they're present either.
  - Vibepollo itself publishes no security advisories (its advisories API returns empty). One issue reads "Private contact for a security report" (#671, 2026-10-24, closed).
  - **Open question for the parent:** ask Nonary, or test, whether the four September high-severity fixes are in.

### 1.3 What Vibepollo changes from Apollo (README at 2.24.0, unless noted)

- **Virtual display:** _"Vibepollo uses its bundled virtual display driver by default and keeps SudoVDA installed as a rollback option … Up to eight clients can each have their own virtual screen (`virtual_display_max_clients`, default four), and the dashboard detects and recovers orphaned virtual screens."_
  - In the source, `dd_use_sunshine_virtual_display_driver` defaults to `true` (`src/config.cpp:967`), and `src/platform/windows/virtual_display.cpp` switches between `VDISPLAY_SUNSHINE` and `VDISPLAY_SUDOVDA`.
  - A web UI option named _"Virtual Display (Per Client) — Recommended"_ with _"Exclusive (default)"_ layout appears in issue #740 (2026-11-14). That's the per-connection, client-sized display.
  - `requested_resolution_only` is a per-client field (`src/nvhttp.cpp`, `get_all_clients`).
- **Display Setting Automation:** _"just pick the display you want to stream"_. It restores the layout after crashes.
- **Capture:** Windows Graphics Capture (WGC) in service mode, _"auto‑switches capture methods on demand, so the login screen and UAC prompts are still captured."_
- **Remote Monitor / Remote Input:** _"Remote Input attaches a client for control without video."_
- **Web UI:** a new interface (an "Everyday" page), sign-in sessions with "remember me", **scoped API tokens**, update notifications (pre-release notifications on by default).
- **Kept from Apollo, checked in the 2.24.0 source:**
  - Server Commands: `server_cmd` is parsed (`src/config.cpp:1653, 2156`) and sent to clients with the `server_cmd` permission (`src/nvhttp.cpp:4598`).
  - Clipboard: `/actions/clipboard` GET and POST (`src/nvhttp.cpp:7974-7975`).
  - OTP pairing: `otpauth` in `nvhttp.cpp:4347`, `GET /api/otp` in `confighttp.cpp:5046`.
  - Per-client permissions: `perm`, `allow_client_commands`, `always_use_virtual_display`.
  - Windows touch: `InjectSyntheticPointerInput` appears 11 times in `src/platform/windows/input.cpp`.
  - A Reddit edit (u/7yphoid, 2026-10-13): _"Vibepollo just has a few Apollo-specific features like per-client commands and Artemis client support."_
- **Extras Iris won't use:** game library sync (Playnite/Steam), RTSS, PyroWave, a virtual gamepad driver, Lossless Scaling, VRR capture.
- **Removed or changed:** none of the features Iris needs were found removed. One behaviour change was found: `POST /api/clients/disconnect` lost Apollo's graceful end (_"graceful route from Apollo was dropped in 9d87e0a3"_, #510, 2026-09-18). Fixed in a nightly 2026-10-17 and closed 2026-11-01.
- **Two-way remote control?** Artemis does not use Vibepollo's newer telemetry (it sends capture timing to "Moonlight" clients that opt in). Not relevant to Iris.

### 1.4 Stock Artemis with Vibepollo

- Supporting evidence:
  - The source keeps every Apollo-only endpoint Artemis uses (above).
  - Many Reddit users run "Vibepollo + Artemis", e.g. _"on windows, vibepollo and Artemis are the smoothest combo"_ (u/Error0102, 2026-11-29, https://www.reddit.com/r/MoonlightStreaming/comments/1y7tw7h/).
  - Nonary traced an Artemis warning in issue #740 and says Artemis's virtual-display warning _"always says 'SudoVDA' when the host reports that virtual display isn't ready"_. So Artemis shows a SudoVDA message even when Vibepollo's own driver is the one involved (2026-11-14).
- **Not found:** a first-hand report specifically about Multi touch arriving as real Windows touch, clipboard, or Server Commands from Artemis to Vibepollo. The code paths are present; nobody reports testing them.
- **Matching client forks:**
  - **Artemide** (derflacco/moonlight-android): 298 stars, latest `Artemide_Experimental_Async_0.5.2` 2026-11-26. It's about decoder latency (MTK, NVIDIA), FSR upscaling, and settings export/import. The repo carries a _"⚠️ FORCE PUSH WARNING"_. Nothing that matters to Iris. One user: _"I tried using Artemide also but it was worse"_ (2026-11-25).
  - **DELOS** is Artemis-based: _"PyroWave support with Vibepollo"_, and it _"installs next to Artemis"_ (its developer, 2026-11-29, https://www.reddit.com/r/MoonlightStreaming/comments/1y7ty1k/). One user says DELOS doesn't follow the host's default virtual display unless "Use Virtual Display" is on (2026-11-24).
  - Nonary's own client fork is Moonlight-qt (desktop) only.
  - **None is needed for Iris.**

### 1.5 Switching from Apollo 0.4.6

- **What the installer does** (`packaging/windows/bootstrapper/VibeshineInstaller.cs`, 2.24.0):
  - It detects Apollo. For an NSIS-registered Apollo (this PC's case: uninstall key `Apollo`, `Uninstall.exe`), it shows _"Legacy Apollo … was detected on this PC. Vibepollo replaces legacy Apollo and will automatically uninstall it first, then install Vibepollo. **No settings will be carried over.**"_ (line 1490 onward).
  - It runs Apollo's uninstaller with `/S` (silent).
  - The default install folder is `%ProgramFiles%\Apollo` (line 2464). The service is still named `ApolloService` (`packaging/windows/wix/custom_actions.wxs:111-113`).
- **Conflict: will settings and paired clients survive?**
  - The installer's message says no settings carry over.
  - But Apollo 0.4.6's NSIS uninstaller (`cmake/packaging/windows_nsis.cmake`) only asks _"Do you want to remove $INSTDIR (this includes the configuration…)?"_ with `/SD IDNO`, so a **silent uninstall keeps the folder**. Its SudoVDA removal question also defaults to "no".
  - Vibepollo then installs into the same folder and runs `migrate-config.bat`, which keeps any existing `config\` files.
  - An older WiX script in the same repo says outright _"uninstalled silently (keeping your configuration)"_ (`ask_uninstall_apollo.vbs`).
  - Two users report it carried over: _"It keeps the clients and authorisations, even login credentials of the web UI"_ (u/little_goliath84, 2026-08-18) and _"Config auto migrate from Apollo"_ (u/Winter_Worker_6237, 2026-08-18, https://www.reddit.com/r/MoonlightStreaming/comments/1vre7wl/).
  - **Inference:** the paired phone most likely survives. Copy `C:\Program Files\Apollo\config` somewhere safe first anyway (it holds secrets; don't put it in the repo).
- **Virtual display drivers:**
  - Vibepollo installs its own driver and keeps SudoVDA as a fallback. They coexist by design.
  - Hermit Purple's rule "don't install another virtual display driver" was about Parsec's; this pair is managed by Vibepollo itself.
  - Pitfall: in issue #740 (open, 2026-11-14) the Vibepollo driver _"broke/disappeared again"_ after an update, and streams to Artemis failed until the user re-ran the installer. Several other issues are about display recovery.
- **Other problems people hit:**
  - Installer failure 1612 after an earlier Vibepollo upgrade (#650, fixed in 2.18.9).
  - Slower connection in older builds, _"now it takes 20-30 seconds"_ (2026-07-27, https://www.reddit.com/r/MoonlightStreaming/comments/1v81j8p/; fixed in a later stable per the replies).
  - A maintainer-side reply in that thread: _"most of the features of Vibepollo only work on Windows 11"_ (fine here).
  - Antivirus false positives (README link to vibeshine #59).
  - Older report: _"couldn't get controller buttons to display correctly in Vibepollo… Too buggy for me"_ (2026-05-10, from Hermit Purple's research).

### 1.6 Runner-up hosts

- **Stay on Apollo 0.4.6, locked down.**
  - Cost: the CVE and the September 2026 advisories stay unpatched.
  - Mitigation, as the advisory says: _"restrict network access"_. Today Apollo is reached only over Tailscale with no router port forwarding (Hermit Purple's `phone-setup.md`), so exposure is limited to tailnet devices. A Tailscale ACL limiting ports 47984-48010 to the phone would narrow it further. **Not researched:** the exact ACL.
  - Or build Apollo `master` yourself to get the CVE-2026-32253 fix only.
- **Upstream Sunshine:** latest stable `v2026.914.233613` (2026-09-15), pre-releases 2026-12-01 and 12-02. **No Windows virtual display:** Sunshine `master` has no virtual-display source files (only `virtualhid` input), and no commit since 2025-06 mentions one. No OTP pairing, clipboard or Server Commands for Artemis either (the Artemis v20.2.6 notes: _"Virtual Display, OTP/DeepLink pairing, Server Commands and Clipboard Sync can only function with Apollo."_).
- **Vibeshine** (Nonary): the same features on Sunshine. Per Reddit it lacks _"Apollo-specific features like per-client commands and Artemis client support"_. One DELOS user prefers its stability (2026-11-24).
- **Rubylight:** see 1.1; not researched.

### Could not find (Q1)

- Proof that Vibepollo includes Sunshine's 2026-09-07 fixes for pairing PIN, revocation, input packets and Unicode input.
- A first-hand test of Artemis touch, clipboard and Server Commands on Vibepollo.
- Official Vibepollo docs for migrating from Apollo (no wiki; the README only says _"preserve your configuration and pairing data during the transition"_, in the Linux section).

---

## 2. Opening Artemis from another app

Sources: `ClassicOldSong/moonlight-android`, default branch **`moonlight-noir`** (last commit 2026-09-09). The latest release is still **v20.2.6 (2025-08-08)**, with pre-release v20.3.0-experimental.9 (2025-08-30).

### 2.1 Package names

`app/build.gradle`: flavours `root` (`com.limelight.root`) and `nonRoot_game` (`com.limelight`), with the release suffix `.noir`.

- The release asset is `artemis-nonRoot_game-release.apk`, so the **package is `com.limelight.noir`**. The build file's Obtainium link also uses `"id":"com.limelight.noir"`.
- Debug builds are `.noirdebug`.
- **Verify on the phone** with `adb shell pm list packages | grep limelight`.

### 2.2 Exported entry points (`app/src/main/AndroidManifest.xml`)

| Activity                           | Exported     | Filter                                    | Use                                                                      |
| ---------------------------------- | ------------ | ----------------------------------------- | ------------------------------------------------------------------------ |
| `.PcView`                          | yes          | MAIN/LAUNCHER                             | Normal app start                                                         |
| `.ShortcutTrampoline`              | yes          | VIEW `content:`/`file:` `*.art`           | Launcher shortcuts, `.art` files, explicit intents                       |
| `.preferences.AddComputerManually` | yes          | VIEW, `scheme="art"` (DEFAULT, BROWSABLE) | `art://` links: pairing **and `art://launch`**                           |
| `.Game`                            | not exported | none                                      | The stream itself (`singleTask`, `noHistory`, `resizeableActivity`, PiP) |

### 2.3 The `art://launch` deep link

`AddComputerManually.java` (lines 287-312):

```java
if (Objects.equals(urlAction, "launch")) {
    String hostUUID = data.getQueryParameter("host_uuid");
    String hostName = data.getQueryParameter("host_name");
    String appUUID = data.getQueryParameter("app_uuid");
    String appName = data.getQueryParameter("app_name");
    String appID = data.getQueryParameter("app_id");
    Intent intent = new Intent(AddComputerManually.this, ShortcutTrampoline.class);
    intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK | Intent.FLAG_ACTIVITY_NEW_TASK);
    ...
```

- Added in commit `b9543019` "Allow launch apps from deeplink", 2025-06-05. The first tag with it is `v12.1.250605`, so **it's in v20.2.6**. It isn't documented in the Artemis or Apollo wikis (both wikis cloned 2026-12-01 and searched).
- Without a port, the URL's host part is the action. With a port, it's the pairing link Apollo shows.

### 2.4 What `ShortcutTrampoline` does (`ShortcutTrampoline.java`)

- **Host:** `UUID` (or `host_uuid` from a link or `.art` file), else `Name`, which it matches against the saved PCs. The PC must already be added and paired, or it shows _"not paired"_ / _"PC not found"_.
- **App:** `AppUUID`, else `AppId` (a string), else `AppName`. A name is matched against Artemis's **cached app list** (`applist` cache), which fails if the cache is empty (lines 447-500).
- It wakes the PC with Wake-on-LAN up to a retry limit if it's offline and has a MAC address (lines 109-122). Over Tailscale that's unlikely to reach the PC; Iris wakes it through the router.
- **When the host is online and paired** (lines 141-205):
  - **App given, and nothing running or this same app running:** it starts `Game` directly (a resume when it's the same app).
  - **A different app is running:** _"displayQuitConfirmationDialog"_ (the user must confirm quitting it).
  - **No app given:** it opens the app list, and _"If a game is running, we'll make the stream the top level activity"_. So a **host-only intent also resumes a running session.**
- Whether to use a virtual display comes from Artemis's own setting `prefConfig.useVirtualDisplay`. It can't be passed in the intent. On the host, the client's "Always use virtual display" is `True` on this PC.

### 2.5 The intent a Kotlin app would fire

Constants: `AppView.UUID_EXTRA = "UUID"`, `AppView.NAME_EXTRA = "Name"`, `Game.EXTRA_APP_UUID = "AppUUID"`, `Game.EXTRA_APP_ID = "AppId"`, `Game.EXTRA_APP_NAME = "AppName"`. This mirrors `ServerHelper.createAppShortcutIntent` (`ServerHelper.java:53-63`).

```kotlin
// Option A: the deep link (simplest; public, survives class renames)
val uri = Uri.parse("art://launch").buildUpon()
    .appendQueryParameter("host_uuid", hostUuid)   // PC's UUID as Artemis knows it
    .appendQueryParameter("app_uuid", appUuid)     // e.g. Apollo's "Desktop" entry UUID
    .build()
val intent = Intent(Intent.ACTION_VIEW, uri).setPackage("com.limelight.noir")
try { startActivity(intent) } catch (e: ActivityNotFoundException) { /* Artemis missing */ }

// Option B: explicit, the same as a pinned launcher shortcut
val intent = Intent(Intent.ACTION_VIEW).apply {
    component = ComponentName("com.limelight.noir", "com.limelight.ShortcutTrampoline")
    putExtra("UUID", hostUuid)        // or putExtra("Name", "<PC name>")
    putExtra("AppUUID", appUuid)      // or "AppId" (String) / "AppName"
    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}
startActivity(intent)
```

**Where the UUIDs come from:**

- **The host UUID:** Artemis can export a `.art` file (menu "Create shortcut / export", `ShortcutHelper.java:243-266`). It contains `[host_uuid]`, `[host_name]`, `[app_uuid]` and `[app_name]`. A sample from Artemis issue #258 (2025-06-24):

  ```
  [host_uuid] XXXXXXXX-…
  [host_name] Prometheus
  [app_uuid] 858F0EF8-8D51-922E-9315-850510D808CF
  [app_name] Playnite
  ```

  The host UUID is also the host's `uniqueid` in `sunshine_state.json`. That file holds secrets, so read only that field.

- **The app UUID:** the host's web API `/api/apps` (section 4) or the `.art` file.

**Package visibility (Android 11+):** _"Because the startActivity() method doesn't require package visibility to start another application's activity, you don't need to add a `<queries>` element … This is true for both implicit and explicit intents"_ (https://developer.android.com/training/package-visibility/use-cases, read 2026-12-01).

- `<queries>` is only needed to _check beforehand_ whether Artemis is installed (e.g. greying out the button): `<queries><package android:name="com.limelight.noir"/></queries>`.
- Otherwise catch `ActivityNotFoundException`.

**Supporting evidence:**

- Artemis's owner tested `.art` launches _"with Beacon launcher with Tasker workaround/Pegasus/opening the file directly and they're all fine"_ (#258, 2025-06-24).
- Upstream Moonlight's maintainer confirmed `am start -n com.limelight/com.limelight.ShortcutTrampoline` with extras works (moonlight-android #668, 2019-02-22).
- ApolloLauncherExport generates `.art` files for front ends (ES-DE).

### 2.6 Pitfalls

- **Resume can turn into a restart.** In #258 two users saw that re-opening a `.art` shortcut while the app was paused made Apollo _quit_ and relaunch the app, while resuming from inside Artemis didn't. The owner couldn't reproduce it, and the users' workaround was an Apollo app setting ("Input Only"). It's unclear what applies to a plain Desktop entry. **Test this with Iris's "Open Artemis" button.**
- **Leaving Artemis ends the client connection.** `Game.onStop()` calls `stopConnection()` (`Game.java:1761-1782`). The host keeps the app paused. So switching from Artemis to Iris and back always reconnects (a few seconds), even in split screen once Artemis is no longer visible.
- A launch by `AppName` needs Artemis's app-list cache. Prefer the UUID.
- **Artemide:** a different package (not checked). DELOS installs side by side (a different package); not checked.

### Could not find (Q2)

- Documentation of `art://launch` anywhere (only the source).
- Whether Artemis's `Game` handles a second launch intent while a stream is in front. It's `singleTask` and `noHistory`, and no `onNewIntent` was found in `Game.java`; behaviour not tested.

---

## 3. Resizing the Artemis window (split screen, pop-up, rotation)

- **The resolution is fixed when the stream starts.** `Game.onCreate` computes `displayWidth/Height` from the settings and, with Auto orientation, from the phone's orientation at that moment (`Game.java:419-432`). Then it **locks the activity to that orientation** (`setPreferredOrientationForActivity`, `Game.java:1145-1185`).
- **On resize:** `onConfigurationChanged` only re-lays out the on-screen controls (`Game.java:1188-1205`). `surfaceChanged` only updates pan/zoom and PiP (`Game.java:3794-3808`). `onMultiWindowModeChanged` only toggles fullscreen flags (`Game.java:1681-1699`). The picture keeps its aspect ratio unless "stretch" is on (`streamContainer.setDesiredAspectRatio`, `Game.java:1600-1623`), so in split screen or a pop-up window it's **letterboxed**. There's no renegotiation and no restart.
- **Rotation:** the menu's rotate (`rotateScreen()`, `Game.java:4021-4029`) only changes the requested orientation.
  - Issue #578 (2026-07-02, open): _"The in-game 'rotate' option … only rotates the displayed image — the Windows virtual display keeps its original orientation and resolution … To get a true orientation change today, I have to manually quit the stream, physically rotate my phone … reconnect"_.
  - The owner on #211 (2025-05-13): _"It would require reconnect anyways if you want the rotated view to stream at the correct size, and it requires protocol change that leads to incompatibility with Sunshine."_
- **The host's virtual display** stays at the size made at connect. Neither Apollo nor Vibepollo was found to resize it mid-session; Vibepollo makes it from the client's request at launch.
- **Split screen:** the Game activity is `resizeableActivity="true"`. Input coordinates are mapped to the letterboxed picture. On Windows hosts the owner says touch mapping is right (#596: _"It's a Linux issue. Artemis reports the coordinates correctly and never had issues on Windows."_, 2026-09-01). **Not tested** on the S24+.
- PiP: _"viewed (but not controlled)"_ (Hermit Purple's research).

### Could not find (Q3)

- Any first-hand report of Artemis in Samsung split screen or a pop-up window with Apollo or Vibepollo.
- Whether Vibepollo's "requested resolution only" option changes anything for a letterboxed client.

---

## 4. The host's local web API

Both serve the web UI's JSON API at `https://localhost:47990` (self-signed certificate).

| Need                   | Apollo 0.4.6 (`src/confighttp.cpp`, tag v0.4.6)                                                                                                           | Vibepollo 2.24.0 (`src/confighttp.cpp:6481-6573`)                                                                                                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List paired clients    | `GET /api/clients/list`; each entry has `"connected"` (`nvhttp.cpp:1017-1060`)                                                                            | the same, plus `enabled`, `last_seen` and `"connected"` (`nvhttp.cpp:4773-4835`)                                                                                                                                                          |
| Is anyone streaming?   | via `connected` above                                                                                                                                     | also `GET /api/session/status` → `activeSessions`, `appRunning`, `appName`, `paused`                                                                                                                                                      |
| End a client's session | `POST /api/clients/disconnect {"uuid"}`                                                                                                                   | the same (the graceful end was restored 2026-10-17, #510)                                                                                                                                                                                 |
| Apps                   | `GET/POST /api/apps`, `POST /api/apps/launch`, `POST /api/apps/close`                                                                                     | the same, plus `/api/history/sessions`                                                                                                                                                                                                    |
| Other                  | `/api/otp`, `/api/pin`, `/api/quit`, `/api/restart`                                                                                                       | `/api/otp`, `/api/pin`, `/api/token(s)`, `/api/auth/*`                                                                                                                                                                                    |
| Auth                   | **Cookie only**: `POST /api/login`, then the `auth` cookie (`authenticate()`, lines 178-211). Also an IP check, `origin_web_ui_allowed` (LAN by default). | Basic auth (username/password), session cookie, or a **scoped API token**: _"Access tokens can be tightly scoped—down to specific methods"_; `Authorization: Bearer <token>` (`docs/api.md`). CSRF tokens only for cross-origin requests. |

- **Option for Iris:** on Vibepollo, create one token limited to `GET /api/clients/list` and `GET /api/session/status` (and maybe `POST /api/clients/disconnect`), and keep it in Electron `safeStorage`.
- On Apollo 0.4.6 Iris would need the admin password to get a cookie.
- Mobile novels planned the same approach (Hermit Purple's `from-mobile-novels.md`: "Not tried").

---

## 5. This PC (read-only, 2026-12-01)

- **Programs list:** `Apollo` 0.4.6, publisher SudoMaker, uninstall key `HKLM\…\Uninstall\Apollo`, `"C:\Program Files\Apollo\Uninstall.exe"` (NSIS; no quiet-uninstall string). Also Tailscale 1.104.5.
- **Service:** `ApolloService` ("Apollo Service"), **Running, Automatic**, `C:\Program Files\Apollo\tools\sunshinesvc.exe`.
- **Device:** "SudoMaker Virtual Display Adapter", status OK. No Parsec or other virtual display driver.
- **Config folder** `C:\Program Files\Apollo\config`: `credentials\`, `apps.json`, `sunshine.conf`, `sunshine.log`, `sunshine.log.backup`, `sunshine_state.json`.
- **Setting names only:**
  - `sunshine.conf`: `keep_sink_default` (= `disabled`) and `server_cmd` (a 70-character list; contents not printed).
  - `sunshine_state.json`: `root` → `salt`, `password`, `username`, `named_devices`, `uniqueid`.
- **The paired client:** 1 device, `name: SM-S926U1` (the Galaxy S24+), `always_use_virtual_display: True`, `allow_client_commands: True`, `enable_legacy_ordering: True`, `display_mode` empty, `perm 119480064`.
- **Not printed:** passwords, salt, the certificate, credentials, `uniqueid`.

---

## Open questions (for the parent session)

1. Does Vibepollo include Sunshine's 2026-09-07 pairing, revocation and input-validation fixes? Ask on its tracker, or wait for evidence.
2. Stable (2.18.9) or the pre-release channel the maintainer recommends?
3. Back up `C:\Program Files\Apollo\config` before switching; plan a rollback (reinstall `Apollo-0.4.6.exe` over the kept config).
4. Test after switching: whether the phone stays paired without re-pairing, Multi touch, clipboard, Server Commands, the per-client virtual display at the phone's size, and Hermit Purple's phone view.
5. Iris's "Open Artemis": which app does it launch (the Desktop entry's UUID), and does re-opening it resume or restart (#258)?
6. Is Rubylight/Nightjar worth a later look? Not researched.
