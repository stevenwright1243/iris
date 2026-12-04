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

1. Milestone 1's tickets, in [.scratch/m1-projects-from-the-phone/issues/](.scratch/m1-projects-from-the-phone/issues/), each naming what blocks it. 11 (tray, settings window, picking the phone), 12 (projects in the settings window) and 14 (a connection that copes) are built and wait on the user's trials with the phone (phone app 0.9.0); 13 follows 11. Detail: [status-history](research/status-history.md#item-1-milestone-1s-tickets).
2. Shortcuts ([spec](.scratch/shortcuts/spec.md)): a grid of one-tap buttons on the phone, the first PC-level controls. Tickets 01-03 are built; 04 (the user's eight, `tools/shortcuts/`) waits on the user's trial with phone app 0.10.0. They are written into the PC app's `settings.json` by hand for now; an Add/Edit shortcut screen comes later. Detail: [status-history](research/status-history.md#item-2-shortcuts).
3. Voice: a switch on the Picture page's zoom pad, under the LG's resolution button (moved there from the shortcut grid by the user's choice, phone app 0.23.0, not yet tried; the shortcut's `onPicturePage` setting puts it there) (`tools/voice/`) that makes AudioRelay's Virtual Mic the PC's default mic while the phone is connected, and gives the Arctis back on disconnect. Built and tried by the user from the phone (phone app 0.12.0): it works, with a warning notification if AudioRelay stays disconnected for 30 s. It's in the shortcuts trial's settings, not the real ones. Later: opening AudioRelay's app from the phone app, and moving the watcher into the PC app. Detail: [status-history](research/status-history.md#item-3-voice).
4. Hermit Purple's port (the user's ask): its remote control moves out of Artemis into a Picture page in the phone app, with a theater mode (picture-in-picture). Hermit Purple keeps running until the page is at least as good. Detail: [status-history](research/status-history.md#item-4-hermit-purples-port).
   - **Decided:** the PC app sends the picture itself by WebRTC, so no host is needed ([ADR 0002](docs/adr/0002-the-pc-app-sends-the-picture.md), [research/own-picture-pipeline.md](research/own-picture-pipeline.md)). A Rust helper captures and encodes it on the graphics card ([research/gpu-capture.md](research/gpu-capture.md); kept by the user): 60 fps at 4K and at 5K2K, "feels great". The phone page uses LiveKit's native libwebrtc.
   - **Built (phone app 0.22.0):** taps, the zoom pad, scroll, full screen, drag mode, the 4K/5K2K button and picture-in-picture, which the user tried and found working. The PC sends the whole LG and the phone cuts its view, since a zoom sent from the PC lagged.
   - **The LG goes to 4K while a viewer is on** (tried; the user chose to keep it, 2026-12-03). Next: the remaining controls, the helper's bitrate following the network for mobile data, then the mic last (AudioRelay until then).
   - **The remaining controls** (the user's ask, 2026-12-03, from three screenshots of Hermit Purple; straight onto master in five parts): 1) the quadrant row and Quadrants' apps panel, **built (phone app 0.24.0), not tried**; 2) the keys bar (Copy, Paste, sticky Shift and Ctrl, the extended keys, F keys and shortcuts menus), **built (phone app 0.25.0), not tried**; 3) web addresses, Proton VPN and the watch history in the panel, **built (phone app 0.26.0), not tried**; 4) theater, as Hermit Purple's (controls hidden, the picture upright on a blurred backdrop; the user's choice over full screen sideways), **built (phone app 0.27.0), not tried**; 5) the VLC panel and video library, **built (phone app 0.28.0), not tried**. Then (the user's ask, 2026-12-03), **built (phone app 0.29.0), not tried**: picture-in-picture only while theater is on, and Back from theater keeps the picture playing in a small floating player over the rest of Iris (tap: back to theater; ✕: ends it). Hermit Purple's quadrants' apps, web addresses and watch history are copied once (the user's choice). Detail: [status-history](research/status-history.md#item-4-hermit-purples-port).
   - **The app button** (the user's ask, 2026-12-04), **built (phone app 0.43.0), not tried:** the keys bar's VLC button follows the app in focus on the PC, live, showing its icon, and opens that app's menu: Chrome's web addresses (moved from the panel), File Explorer's folder shortcuts (the Desktop, `D:\Torrents` and `C:\AI` to start, plus the folders of the 5 videos last watched; opened in the File Explorer window in focus; and, phone app 0.44.0, Play the selected videos in VLC: the files selected there, in File Explorer's order, the first playing and the rest queued), VLC's panel; any other app's icon greyed out. **Then (phone app 0.45.0), not tried:** Discord's menu (Mute, Deafen, the status, Go Live with Chrome or VLC), Discord's own buttons pressed by name through UI Automation (the user's choice; mute, deafen and the status tried on this PC, Go Live not, since it needs a voice channel joined); and Chrome's graphics acceleration switch in Chrome's menu (Chrome quits as its Exit does, the setting changes in its Local State, Chrome starts again with its tabs; the user's choice; the quitting not yet tried).
5. The switch to Vibepollo: **tried and rolled back (2026-12-03); Apollo 0.4.6 is the host again.** Vibepollo couldn't make the phone's tall display with SudoVDA, so Artemis lost the phone view. **Still unpatched:** Apollo 0.4.6's CVE-2026-32253 and the September advisories (see Key decisions); exposure stays limited to the tailnet. `C:\Program Files\Apollo\Uninstall.exe` is missing since; the old configs and both installers are in `Documents\Keys\Apollo`. Detail: [status-history](research/status-history.md#item-5-the-switch-to-vibepollo).
6. Thread watch (the user's ask): a phone notification when a T3 Code thread finishes, fails or waits on the user, with a switch and a Silent option in Settings, and the threads' counts on the main screen. Built (phone app 0.14.0); waits on the user's trial from the phone. It reads T3 Code through a request that isn't a documented interface, so a T3 Code update may break it; that shows in the switch's row. Detail: [status-history](research/status-history.md#item-6-thread-watch).

**To try early in Milestone 1 (not answered by research):**

- After the Vibepollo switch: the phone still paired, touch, the phone-sized display.

**Answered by trial** (the detail is in [ticket 03](.scratch/m1-projects-from-the-phone/issues/03-early-trials-on-this-pc.md)):

- A project started hidden and not `detached` keeps running, with no console window, after the PC app quits. Its process tree loses its root, so the PC app can't find it again by parentage.
- Tailscale's device lookup works from the main process through the `tailscale whois --json` command (about 30 ms); the local API's named pipe refuses Node's connections.
- "Open Artemis" (the `art://launch` link to the Desktop entry) **resumes** a running session, with Apollo 0.4.6 and Artemis on the S24+ (ticket 08, 2026-12-02): Apollo's log said "Session resuming for app [Desktop]" on every tap, never a quit or relaunch. Artemis still reconnects each time (about 5 s of "Establishing Connection"), since leaving Artemis ends its connection. A fresh start (Desktop not running on the host) wasn't truly tried: quitting in Artemis didn't end Desktop on the host.

**Key decisions, and why:**

- **The phone app is native Kotlin with Jetpack Compose, separate from the stream** ([ADR 0001](docs/adr/0001-native-android-phone-app.md)): it fixes Hermit Purple's two pains (the keyboard, and controls that couldn't reflow inside a video). The council preferred a web app; the user chose native.
- **The live picture moves to the PC app** ([ADR 0002](docs/adr/0002-the-pc-app-sends-the-picture.md), 2026-12-03, replacing "the picture stays with the host and stock Artemis"): its own WebRTC sender, tried at about 65 ms on 5G. Until the phone app's page covers Hermit Purple, the host stays **Apollo 0.4.6**: Vibepollo, picked for its fix of CVE-2026-32253 (a self-made certificate passing as an already-paired device), couldn't make the phone's tall display and was rolled back (step 5). Apollo stays reachable only over the tailnet; it goes once nothing needs it. [research/host-and-artemis.md](research/host-and-artemis.md)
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

**Out of scope for now:** project logs, git and CI status; Claude Code / T3 Code threads beyond the thread watch's notifications (starting, reading or answering them stays with T3 Code); the Play Store and other users (sideloaded, one PC, one phone); iPhone, Mac and Linux.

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
