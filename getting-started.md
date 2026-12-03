# Iris: planning doc

A hub for managing the user's Windows PC (hyte) from their Android phone (Galaxy S24+), mostly while away from home, over Tailscale: starting and stopping their projects, PC-level controls, and, taking over from Hermit Purple (`C:\AI\hermit-purple`), seeing and driving the PC's screen. The words used here are defined in [GLOSSARY.md](GLOSSARY.md).

## Status (as of 2026-12-03)

**Read this first when picking the project up in a new chat or tool.**

**Done:** the goal, the shape and Milestone 1 agreed with the user (2026-12-01); the private GitHub repo `stevenwright1243/iris`; the research ([research/](research/)) and the tool choices below (2026-12-02); [the Milestone 1 spec](.scratch/m1-projects-from-the-phone/spec.md) and its 14 tickets. Each done ticket's file holds what was built and found:

- 01 (2026-12-02): the PC app's scaffold, checks and data store.
- 02 (2026-12-02): the phone app's scaffold, checks and signing key.
- 03 (2026-12-02): the two early trials (answers below).
- 04 (2026-12-02): the tracer. The phone app lists the projects read from the PC app over Tailscale; any other device is refused. The projects and the allowed phone are typed into `settings.json` by hand for now.
- 05 (2026-12-02): live running state. Each project shows Running or Stopped on the phone within about 2 seconds, however it was started.
- 06 (2026-12-02): Start from the phone. The project runs hidden, keeps running if the PC app quits, and shows Failed with the reason if its command dies at once.
- 07 (2026-12-02): Stop from the phone. Windows asked to close first, the rest ended by force after about 5 s (at once with no window); a reused process id, and the PC app itself, are never ended.
- 08 (2026-12-02): Open Artemis. The PC app reads the host's id and its Desktop entry's from the host's config folder; the phone's button opens Artemis straight into the PC's desktop, resuming a running session (answer below).
- 09 (2026-12-02): add projects from the phone. The phone's Add project screen offers what the PC app finds in the project folders (one level down, with each package.json's scripts as commands), or a typed command; project folders are added and removed in the phone's Settings. Iris core saves one change at a time onto `settings.json` as it is on disk, one project per folder.
- 10 (2026-12-02): edit projects from the phone. Tapping a project opens its Edit screen: rename, change the command, Move up / Move down, and Remove from Iris (which never stops it or touches its files, and says so when it's running).

**Next steps:**

1. Milestone 1's tickets, in [.scratch/m1-projects-from-the-phone/issues/](.scratch/m1-projects-from-the-phone/issues/), each naming what blocks it. 11 (tray, settings window, picking the phone) and 14 (a connection that copes: reconnecting with backoff, unreachable since, refused and version mismatch messages) are built and wait on the user's trials with the phone (phone app 0.9.0); 12 and 13 follow 11.
2. Shortcuts (2026-12-03, the first PC-level controls, [spec](.scratch/shortcuts/spec.md)): a grid of one-tap buttons on the phone (Autopilot, Quick RGB, the LG monitor, Basalt, T3 Code, Claude, ComfyUI, Dump VRAM). Tickets 01-03 are built; 04 (the user's eight, `tools/shortcuts/`) waits on the user's trial with phone app 0.10.0. Written into the PC app's `settings.json` by hand for now; an Add/Edit shortcut screen on the phone comes later.
3. Voice (2026-12-03, asked for by the user): a "Voice" switch in the shortcut grid (`tools/voice/`) for talking in Discord on the PC through the phone's mic over AudioRelay. While the phone is connected to AudioRelay and its mic audio arrives, Windows' default mic is AudioRelay's Virtual Mic; on disconnect the Arctis comes back. The grid is now five to a row (phone app 0.11.0). Tried by the user from the phone (2026-12-03): on, disconnect, reconnect and off all switched the mic as they should; it's in the shortcuts trial's settings, not yet the real ones. Found: the phone's AudioRelay stopped sending the mic while it wasn't on screen (e.g. Artemis full screen); fixed by the phone's settings (2026-12-03): AudioRelay's Battery set to Unrestricted, "Pause app activity if unused" off, and AudioRelay among Never sleeping apps. (Artemis never uses the mic: its manifest has no RECORD_AUDIO.) AudioRelay 1.0 reconnects by itself (about 8 s after airplane-mode drops of up to ~40 s, 2026-12-03), and the mic switching follows. As a safety net, the phone app warns in a notification (a Settings switch, off by default) when AudioRelay has stayed disconnected for 30 s while Voice is on: the watcher writes `tools/voice/voice-warning.txt`, the PC app passes it on as the switch's `warning`, and a background service on the phone (only while Voice is on) notifies, opening AudioRelay when tapped (phone app 0.12.0; tried by the user from the phone 2026-12-03, works). Later: the phone side (opening AudioRelay's Android app) and moving the watcher into the PC app.
4. Hermit Purple's port (the user, 2026-12-03): all of Hermit Purple's remote control moves out of Artemis into a page inside the Iris phone app, which then handles the PC's sound itself (and may take over the mic from AudioRelay). The user wants a **theater mode** there: minimize the app and keep the stream as a floating video, like YouTube (Android's picture-in-picture). A picture-in-picture window counts as on screen, so the app keeps its audio and mic going, which the AudioRelay finding above shows matters. The background watch (`phone/.../watch/`) is general, so the stream's own service can sit beside it.
   - **How, so far** (an LLM council, then research, 2026-12-03; [research/own-picture-pipeline.md](research/own-picture-pipeline.md)): in stages, with Hermit Purple running until the page is at least as good. Not a fork of Artemis and not Moonlight's core embedded (the council, all five advisors; ADR 0001's reasons still hold). The picture reaches an Iris page by WebRTC (the technology behind video calls in browsers), the controls become native Compose a few at a time, and taps and keys go over the WebSocket to Hermit Purple's Win32 code in the PC app.
   - **Who sends the picture is decided by trial, Vibepollo's stream first** (the user, 2026-12-03). Vibepollo has its own WebRTC streamer (in stable 2.18.9: the graphics card's encoder with no second encode, stereo sound, a virtual display per client, signalling over its web API; a browser client only). With it, Hermit Purple's phone view can stay on the virtual display unchanged at first. The first trial needs no code: after step 5, open Vibepollo's stream in the phone's Chrome over Tailscale with Hermit Purple running, on Wi-Fi and on mobile data, and compare with Artemis. Against it: the picture depends on Vibepollo, people report trouble connecting from outside the home network, and nobody has published its lag.
   - **The fallback is the PC app's own sender** (Chromium's screen capture and WebRTC inside Electron, cropping to the view on the PC so zoom stays sharp). The research lists what to work around: capture defaults to 30 fps at a reduced size, part of a monitor can't be captured (cropping copies the whole frame on the processor), Chromium skips NVIDIA's encoder for WebRTC's default H.264 profile, video is capped at 2.5 Mbps unless raised, and the sender's low-delay mark has no setting an app can reach.
   - **For either:** a WebView on the phone can't turn on Android's low-delay decoding, a native WebRTC library can (LiveKit's `io.github.webrtc-sdk:android` is the maintained one); on mobile data, check that Tailscale's link is direct, since its relays carry about 5 to 10 Mbps; nobody has measured the delay from screen to phone, so each trial measures it.
   - **Then, in order:** taps and the real keyboard, sound, theater with picture-in-picture (Android gives that window no touches: it floats and plays, and a tap expands it), the remaining controls, the mic last (AudioRelay until then). ADR 0001 gets a successor once a trial settles who sends the picture.
5. The switch to Vibepollo, as its own step with the user present (it replaces the host they connect through): back up `C:\Program Files\Apollo\config` outside the repo, install stable 2.18.9, try it with Hermit Purple, keep `Apollo-0.4.6.exe` for going back. Step 4's first trial follows it.

**To try early in Milestone 1 (not answered by research):**

- After the Vibepollo switch: the phone still paired, touch, the phone-sized display.

**Answered by trial** (the detail is in [ticket 03](.scratch/m1-projects-from-the-phone/issues/03-early-trials-on-this-pc.md)):

- A project started hidden and not `detached` keeps running, with no console window, after the PC app quits. Its process tree loses its root, so the PC app can't find it again by parentage.
- Tailscale's device lookup works from the main process through the `tailscale whois --json` command (about 30 ms); the local API's named pipe refuses Node's connections.
- "Open Artemis" (the `art://launch` link to the Desktop entry) **resumes** a running session, with Apollo 0.4.6 and Artemis on the S24+ (ticket 08, 2026-12-02): Apollo's log said "Session resuming for app [Desktop]" on every tap, never a quit or relaunch. Artemis still reconnects each time (about 5 s of "Establishing Connection"), since leaving Artemis ends its connection. A fresh start (Desktop not running on the host) wasn't truly tried: quitting in Artemis didn't end Desktop on the host.

**Key decisions, and why:**

- **The phone app is native Kotlin with Jetpack Compose, separate from the stream** ([ADR 0001](docs/adr/0001-native-android-phone-app.md)): it fixes Hermit Purple's two pains (the keyboard, and controls that couldn't reflow inside a video). The council preferred a web app; the user chose native.
- **The live picture stays with the host and stock Artemis.** The host moves from Apollo 0.4.6 to **Vibepollo stable** (not its near-daily pre-releases): Apollo has no release with the fix for CVE-2026-32253, which lets a self-made certificate pass as an already-paired device. Vibepollo is rough (its README says about 99% of its code is AI-generated; its display driver has broken after updates), so the switch is its own step with a way back. Runner-up: Apollo with its firewall rule limited to Tailscale addresses. [research/host-and-artemis.md](research/host-and-artemis.md)
- **Trust: Tailscale's device check.** The PC app listens only on its Tailscale address and asks Tailscale which device is calling (`whois`); only the user's phone is let in. No pairing screen. It asks through the documented `tailscale whois --json` command (about 30 ms); the local API's named pipe, the first choice, refuses Node's connections (ticket 03). Runner-up: the same plus a pairing token. Tailscale's HTTPS (Serve) was passed over: it names the user, not the device, and publishes the PC's name in certificate logs. [research/tailscale-trust-and-wake.md](research/tailscale-trust-and-wake.md)
- **The PC app is Electron + TypeScript**, so Hermit Purple's Win32 code (koffi) carries over. It starts at Windows sign-in, with a tray icon and a settings window that edits the same settings as the phone app (unlike Hermit Purple's ADR 0002: the phone app can now type, and both places are wanted).
- **One repo**, `pc/` and `phone/`, so what the two halves exchange is defined in one place.
- **Projects are found, then picked:** Iris looks in the project folders (e.g. `C:\AI`, the Desktop) for package.json scripts and the like; a custom command can be typed. A project runs hidden, managed by Iris; it's detected as running whoever started it; Stop closes its windows first and kills the process tree only if it's still running after a few seconds.
- **Waking is Milestone 2, not 1** (changed 2026-12-02 after research): the PC's Ethernet card (Realtek RTL8126) runs Microsoft's 2015 driver with no wake settings, so it can't be woken yet, and one owner of the same router never got waking to work. The router is a GL.iNet Flint 2 (GL-MT6000, firmware 4.6.2), which can join the tailnet. Milestone 1 assumes the PC is awake.
- **Hermit Purple is replaced by Iris** over time and retired once Iris covers it; until then it keeps doing remote control.
- **Tailscale stays exactly as it is** (the user, 2026-12-02): it's how the user reaches the PC to drive T3 Code, so Iris only uses it and never changes it. The PC app listens on the PC's Tailscale address and reads who is calling; it changes no Tailscale setting on the PC or the phone and never edits the tailnet's access rules. Anything that would (unattended mode, the router joining the tailnet or routing the home network in Milestone 2, access rules) is put to the user first, with what it could affect.

**Tool choices** (each with the runner-up; evidence in [research/](research/)):

| Choice | Pick | Why | Runner-up |
| --- | --- | --- | --- |
| Building the phone app | Google's Android CLI with its Claude Code plugin; no Android Studio for now | Installs the SDK, builds, installs to the phone, and gives the agent the screen's layout and screenshots. New, few reviews. | The classic command-line tools and adb |
| Phone networking | Ktor client on the OkHttp engine, kotlinx.serialization | One coroutine API for requests and the live connection (Ktor's plain Android engine has no WebSockets) | OkHttp directly |
| Live updates | WebSocket; the phone re-reads the full state on every reconnect | Two-way, which the remote control needs later | Server-sent events + plain requests |
| The PC app's server | Node's `http` + `ws` | Least to learn for one client | Hono |
| What the halves exchange | Hand-written types on each side, tested against shared JSON example files | Generators for Kotlin handle message unions badly | Protocol Buffers |
| Is a project running? | Windows' process list (`Win32_Process` through one long-lived PowerShell), matched by program path or command line under the project folder, plus the PC app's own process trees | Has the command line; about 135 ms a query | koffi process snapshot + reading each process's working directory (undocumented, may change) |
| Starting a project | `spawn('cmd.exe', ['/c', …])`, hidden, not detached | Node's recommended form for `.cmd` files; confirmed by ticket 03's trial | `detached: true` (children then open console windows) |
| Stopping | Ask the tree's windows to close, wait, snapshot the tree, then end each process by handle (koffi `TerminateProcess`, its creation time checked first; tops of the trees first, then survivors); windowless programs go straight to that | `taskkill /T` misses children whose parent already exited, and can reach a reused id's children (ticket 07) | Windows job objects |
| Starting at sign-in | The installed (Squirrel) build as a login item with a `--hidden` flag; a single-instance lock | A login item set from `npm start` would start bare Electron | A Task Scheduler entry |
| Phone checks | Android lint, ktlint, JUnit; on GitHub `setup-gradle` with `cache-provider: basic` | detekt supports current Kotlin only in alpha | Spotless + ktlint |
| Signing the phone app | A keystore of its own, outside the repo and backed up | A lost debug key means uninstalling, which loses the app's data | The per-PC debug key |

**Known limits found in research:**

- **Artemis never re-fits the stream when its window is resized**: split screen and pop-up windows letterbox the picture; a real orientation change means reconnecting. This shapes the remote-control milestones.
- **After a reboot nothing is reachable until someone signs in to Windows.** Tailscale's unattended mode would let the user sign in through Artemis, but it's a change to Tailscale, so it's only an option for the user to ask for (see "Tailscale stays exactly as it is").
- **Wireless debugging shouldn't stay on** on the phone (CVE-2026-0073, fixed in the May 2026 patch): turn it on only to install.

**Out of scope for now:** project logs, git and CI status; Claude Code / T3 Code threads; the Play Store and other users (sideloaded, one PC, one phone); iPhone, Mac and Linux.

## Milestones

| #   | Milestone               | What it gives                                                                                                                                                                                                                                     |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | [Projects from the phone](.scratch/m1-projects-from-the-phone/spec.md) | The phone app lists the projects, starts and stops them with live running state, and has an "Open Artemis" button as a risk test of the hand-off. The PC app starts at sign-in, with a tray icon and a settings window. Assumes the PC is awake. |
| 2   | Waking the PC           | By hand first: the Realtek driver and BIOS setting, then a wake from the router's own page; then the phone sending the wake packet through the router, falling back to the phone logging in to the router. Built into the phone app once a route works (automatic when the PC is unreachable, with a Wake button). |

Later milestones (porting Hermit Purple's remote control, PC-level controls) are left to `/mattpocock-skills:wayfinder`. Each milestone gets a spec issue, linked here once it has one.

## Research

- [research/tailscale-trust-and-wake.md](research/tailscale-trust-and-wake.md): trust over Tailscale, Tailscale on the phone, the router and waking, the PC's network card.
- [research/host-and-artemis.md](research/host-and-artemis.md): Vibepollo and the switch from Apollo, opening Artemis by link, resizing, the host's web API.
- [research/phone-app-toolchain.md](research/phone-app-toolchain.md): Android versions and tools, networking, installing to the phone, checks, the shared message definition.
- [research/pc-app.md](research/pc-app.md): finding, starting and stopping projects on Windows, Electron today, the server, and which Hermit Purple files to copy.
- [research/own-picture-pipeline.md](research/own-picture-pipeline.md): sending the PC's picture and sound to the phone app by WebRTC: lag, encoding in Electron, the PC's sound, the phone side and picture-in-picture, ready-made hosts (Vibepollo's WebRTC streamer), Tailscale.
