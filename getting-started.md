# Iris: planning doc

A hub for managing the user's Windows PC (hyte) from their Android phone (Galaxy S24+), mostly while away from home, over Tailscale: starting and stopping their projects, PC-level controls, and, taking over from Hermit Purple (`C:\AI\hermit-purple`), seeing and driving the PC's screen. The words used here are defined in [GLOSSARY.md](GLOSSARY.md).

## Status (as of 2026-12-02)

**Read this first when picking the project up in a new chat or tool.**

**Done:** the goal, the shape and Milestone 1 agreed with the user (2026-12-01, grilling + an LLM council on the phone side); the private GitHub repo `stevenwright1243/iris`; the research (four files in [research/](research/)) and the tool choices below, decided with the user on 2026-12-02. Ticket 01 is done (2026-12-02): the PC app's empty scaffold in `pc/` with its checks, data store and Check workflow. Ticket 02 is done (2026-12-02): the phone app's scaffold in `phone/`, with its checks, its own signing key in `Documents\Keys\Iris` (not backed up, by the user's choice: the phone app keeps almost nothing, so losing the key only means a reinstall), and version 0.1.0 installed on the phone. Ticket 04 is done (2026-12-02): the tracer works end to end. Phone app 0.2.0, on 5G, lists the projects read from the PC app over Tailscale, and any other device is refused. The projects and the allowed phone are typed into `settings.json` by hand for now. What the halves exchange is in [contract/](contract/).

**Next steps:**

1. Milestone 1's tickets, in [.scratch/m1-projects-from-the-phone/issues/](.scratch/m1-projects-from-the-phone/issues/) (14, each naming what blocks it; 01 to 04 are done, and 05 to 14 are now unblocked). The first two are the scaffolds and checks: `pc/` (Electron Forge + Vite + TypeScript, copied from Hermit Purple) and `phone/` (Kotlin + Compose, made with the Android CLI), each with a type check or lint, a formatter and one real test; a Check workflow on GitHub running both; CLAUDE.md naming the checks; the data folder in `Documents\Apps\Iris` (`app-data-safety`).
2. ~~The user runs `/mattpocock-skills:setup-matt-pocock-skills`~~ (done 2026-12-02: local markdown under `.scratch/` as the tracker, see [CLAUDE.md](CLAUDE.md)), ~~then `/mattpocock-skills:to-spec`~~ (done: [the Milestone 1 spec](.scratch/m1-projects-from-the-phone/spec.md)) and ~~`/mattpocock-skills:to-tickets`~~ (done 2026-12-02) for Milestone 1.
3. The switch to Vibepollo, as its own step with the user present (it replaces the host they connect through): back up `C:\Program Files\Apollo\config` outside the repo, install stable 2.18.9, try it with Hermit Purple, keep `Apollo-0.4.6.exe` for going back.

**To try early in Milestone 1 (not answered by research):**

- ~~Does a project started from the PC app without `detached` keep running, with no console window, after the PC app quits?~~ **Yes** (ticket 03, 2026-12-02). A bare Electron 45 main process started two test projects with `spawn('cmd.exe', ['/d', '/s', '/c', 'npm start'], { windowsHide: true, stdio: <log file> })`, then quit after 12 s. Only the two root `cmd.exe` processes died with it; npm's `node`, a windowless `node server.js` (still logging) and a windowed Electron app kept running. A watcher polling every visible window every 200 ms saw no console window at any point, only the windowed app's own. Consequences: after a quit, the projects' trees have lost their root, so the PC app can't find them again by parentage. A windowed project's polite stop works by closing its window (`taskkill /PID <its main process>` without `/T` closed it, and npm's chain ended with it); `taskkill /T` without `/F` doesn't, as it only reaches the windowless helpers and then refuses.
- Does "Open Artemis" (the `art://launch` link) resume a running session or restart it? (Artemis issue #258 saw a restart once.)
- ~~Tailscale's device lookup from the Electron main process~~ **The command works; the named pipe doesn't** (ticket 03, 2026-12-02). Run from the main process, `tailscale whois --json <phone's address>` answered in about 30 ms without elevation, with the phone's stable id, name and OS. The local API's named pipe refuses Node's connections with 401 "authentication failed: Unable to impersonate using a named pipe until data has been read from that pipe", both through `http.request({ socketPath })` and with the request written raw the moment the pipe connects. So the PC app uses the commands, which the spec already named as the fallback.
- After the Vibepollo switch: the phone still paired, touch, the phone-sized display.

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
| Starting a project | `spawn('cmd.exe', ['/c', …])`, hidden, not detached | Node's recommended form for `.cmd` files; see "to try early" | `detached: true` (children then open console windows) |
| Stopping | Ask the tree's windows to close, wait, snapshot the tree, then `taskkill /T /F`; windowless programs are killed directly | `/T` misses children whose parent already exited | Windows job objects |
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
