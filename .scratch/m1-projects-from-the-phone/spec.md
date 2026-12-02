# Milestone 1: Projects from the phone

Status: ready-for-agent

Words follow [GLOSSARY.md](../../GLOSSARY.md); the planning doc is [getting-started.md](../../getting-started.md), and the phone app's shape is set by [ADR 0001](../../docs/adr/0001-native-android-phone-app.md). Evidence for the technical choices is in [research/](../../research/).

## Problem Statement

The user is often away from home with only their Galaxy S24+, and wants to start and stop their own projects on their Windows PC (hyte): a dev server they want to try from the phone, an Electron app they want to open before streaming the screen, something left running they want to stop. Today the only way is Hermit Purple through Artemis: the controls are drawn into the video stream, so the phone's keyboard can't open for them, they can't reflow in split screen or a pop-up window, and starting a project means driving the PC's desktop by touch (opening a terminal, typing `npm start`). There's no quick way to see whether a project is already running, and nothing tells the user when a project they started has stopped.

## Solution

Iris, in two halves that talk over Tailscale.

- **The phone app** (native Android) lists the user's projects, each with its live state (running, stopped, starting, stopping), and a Start or Stop button. The state changes on screen as it changes on the PC, whoever started or stopped the project. An **Open Artemis** button hands over to Artemis, straight into the PC's desktop session, for when the user wants to see the screen. Projects can be added from those Iris finds in the project folders, or with a typed command.
- **The PC app** starts at Windows sign-in, hidden, with a tray icon. It finds projects in the project folders, runs them hidden (no console windows), notices projects started by hand too, and stops them gently first (asking their windows to close) and by force only if they don't. Its settings window edits the same settings as the phone app.
- **Only the user's phone gets in.** The PC app listens only on the PC's Tailscale address and asks Tailscale which device is calling; every other device is refused. There is no pairing screen, and Iris changes nothing in Tailscale.

The milestone assumes the PC is awake and someone is signed in to Windows; waking is Milestone 2.

## User Stories

### Seeing projects

1. As the user, I want the phone app to show my projects in a list as soon as it opens, so that I can see at a glance what I can start.
2. As the user, I want each project to show whether it's running, stopped, starting or stopping, so that I know what pressing its button will do.
3. As the user, I want the state to update on its own while I watch, so that I don't have to pull to refresh.
4. As the user, I want a project I started by hand on the PC (in a terminal, from an IDE) to show as running, so that the phone app tells the truth whoever started it.
5. As the user, I want a project that crashes or that I close on the PC to show as stopped within a few seconds, so that I'm not misled.
6. As the user, I want each project shown by a name I chose, so that the list reads the way I think of them (e.g. "mobile novels").
7. As the user, I want the list in the order I set, so that the projects I use most are at the top.
8. As the user, I want the phone app to show when it can't reach the PC (and since when), so that I know the list may be out of date.
9. As the user, I want the phone app to reconnect by itself when the network comes back (Wi-Fi to mobile data, Tailscale reconnecting), so that I don't have to restart it.
10. As the user, I want the phone app to show the full, fresh state after every reconnect, so that nothing that changed while I was disconnected is missed.
11. As the user, I want the phone app to tell me if the PC app refused it (wrong device), in plain words, so that I know it's a setup problem and not a network one.
12. As the user, I want the phone app to tell me if it and the PC app are too different in version to talk, so that I know to update one of them.

### Starting and stopping

13. As the user, I want to start a project with one tap, so that it's quick from my phone.
14. As the user, I want a started project to run hidden on the PC, with no console window popping up, so that the PC's screen stays clean when I stream it.
15. As the user, I want the project to show as starting until it's detected as running, so that I know my tap was received.
16. As the user, I want to be told if a project fails to start (its command exits straight away, or the folder or command is wrong), with the reason, so that I can fix it.
17. As the user, I want Start disabled while a project is already running, starting or stopping, so that I don't start two copies by mistake.
18. As the user, I want to stop a project with one tap, so that I can free the PC or restart something stuck.
19. As the user, I want Stop to ask the project's windows to close first, so that apps get the chance to save and shut down cleanly.
20. As the user, I want Stop to force the project's whole process tree closed if it's still running after a few seconds, so that a hung project or a windowless dev server still stops.
21. As the user, I want Stop to work on projects I started by hand too, so that I can stop anything Iris shows as running.
22. As the user, I want Stop never to kill a program that isn't part of the project (for example a reused process id), so that I don't lose work in something else.
23. As the user, I want the project to show as stopping until it's gone, and as stopped after, so that I know when it's safe to start it again.
24. As the user, I want projects I started from Iris to keep running if the PC app quits or restarts, so that updating or restarting Iris doesn't take my projects down.
25. As the user, I want the PC app, when it starts again, to recognise projects already running, so that the phone app shows them correctly after a restart of Iris.

### Opening Artemis

26. As the user, I want an Open Artemis button in the phone app, so that I can go from starting a project to seeing it in one tap.
27. As the user, I want Open Artemis to take me straight into the PC's desktop session (not Artemis's list of PCs), so that it's as quick as possible.
28. As the user, I want Open Artemis to resume a session that's already running rather than restart it, so that I don't lose what's on screen. (To be checked early; see Further Notes.)
29. As the user, I want a clear message if Artemis isn't installed or the PC isn't paired in it, so that I know what to fix.

### Adding and changing projects

30. As the user, I want Iris to look in my project folders (e.g. `C:\AI`, the Desktop) and offer what it finds, so that adding a project is a tap, not typing.
31. As the user, I want each found project offered with its package.json scripts (e.g. `start`, `dev`) as the command choices, so that I pick the right one.
32. As the user, I want to type a custom command for a project when no script fits, so that anything I can run in a terminal can be a project.
33. As the user, I want to name a project when I add it (defaulting to its folder's name), so that the list reads well.
34. As the user, I want to rename a project, change its command, reorder the list, or remove a project from Iris, so that the list stays tidy.
35. As the user, I want removing a project from Iris never to touch its folder or files, so that tidying the list is safe.
36. As the user, I want to add and remove project folders (where Iris looks), so that new places are searched.
37. As the user, I want to do all of the above from the phone app or from the PC app's settings window, the same either way, so that I can use whichever is in front of me.
38. As the user, I want a change made in one place to show in the other straight away, so that the two never disagree.
39. As the user, I want typing in the phone app to use the phone's keyboard normally, so that entering a command or name is easy (Hermit Purple's pain).
40. As the user, I want the phone app's screens to reflow in split screen, a pop-up window and landscape, so that I can use it beside Artemis (Hermit Purple's other pain).

### The PC app

41. As the user, I want the PC app to start by itself when I sign in to Windows, hidden in the tray, so that the phone app works without me doing anything at the PC.
42. As the user, I want a tray icon whose tooltip says whether Iris is listening, waiting for Tailscale, or has the phone connected, so that I can tell at a glance it's working.
43. As the user, I want the tray menu to open the settings window, open the data folder, and quit, so that the usual actions are one click away.
44. As the user, I want to turn starting at sign-in on and off in the settings window, so that I control it.
45. As the user, I want opening Iris a second time to bring up the settings window instead of a second copy, so that two copies never fight over the port.
46. As the user, I want the PC app to wait for Tailscale if it isn't up yet at sign-in and start listening once it is, so that a slow Tailscale start doesn't leave Iris unreachable.
47. As the user, I want to choose which device is my phone from a list of my tailnet's devices in the settings window, so that setup is a pick, not a pasted id.
48. As the user, I want only the PC's settings window to be able to change which device is allowed, so that a phone can never let another device in.
49. As the user, I want every request from any other device refused, even one on my own tailnet, so that only my phone can start or stop things on my PC.
50. As the user, I want Iris never to change a Tailscale setting or my tailnet's access rules, so that my way into the PC (and T3 Code) can't be broken by Iris.

### My data

51. As the user, I want Iris's settings and project list kept in `Documents\Apps\Iris`, with an ABOUT.md saying what the files are, so that I can find, back up and understand them.
52. As the user, I want settings saved safely (never half-written), and a broken settings file set aside rather than overwritten, so that a crash can't lose my project list.
53. As the user, I want settings written by a newer or older Iris to still load, keeping fields this version doesn't know, so that moving between builds never loses anything.
54. As the user, I want automated tests never to touch my real Iris data, so that working on Iris while I'm using it is safe.
55. As the user, I want the phone app's own settings (the PC's address) to survive app updates, so that I don't set it up again after each install.

## Implementation Decisions

### Shape

- Two halves in one repo: the PC app (Electron + TypeScript, built with Electron Forge + Vite, copied in structure from Hermit Purple) and the phone app (Kotlin + Jetpack Compose, Material 3, single module, made with Google's Android CLI). What they exchange is defined in one place in the repo.
- The scaffolds and checks (planning doc, next step 1) come first; this spec assumes they exist.

### The PC app

- **Iris core** (the deep module; everything else is thin around it). It owns the project list, the settings and each project's state. Its commands: get the full state; start a project; stop a project; scan the project folders for candidates; add, edit, reorder and remove projects; add and remove project folders; change settings. It publishes a change whenever the full state changes. It depends only on the Windows port and the data store. Both the PC app's server and the settings window call it; neither holds logic of its own.
- **The Windows port**: the single interface between Iris core and the operating system and Tailscale. It covers: listing processes (process id, parent id, program path when readable, command line, creation time); starting a command hidden in a folder and returning its process id; listing the top-level windows of given processes and asking them to close; force-killing given processes and their trees; asking Tailscale which device owns a tailnet address (stable device id and name, or unknown); listing the tailnet's devices; and the PC's own Tailscale address. The real one:
  - reads processes from Windows' process list (`Win32_Process`) through one long-lived hidden PowerShell, queried every 2 seconds or so;
  - starts with `cmd.exe /d /s /c <command>` in the project's folder, hidden and **not** detached (detached brings console windows back), with output written to a log file in the data folder (latest run per project, for the user's debugging; not shown in the phone app);
  - asks windows to close and finds them with Hermit Purple's koffi Win32 helpers (`topLevelWindows`, `closeWindow`, `exePathOfProcess`), copied over;
  - force-kills each listed process itself (koffi: `OpenProcess`, its creation time checked on the open handle, then `TerminateProcess`), not with `taskkill /T /F`, whose `/T` follows parent ids that may belong to an earlier owner (changed in ticket 07's review);
  - talks to Tailscale through the documented `tailscale whois --json` / `tailscale status --json` commands (about 30 ms each from the main process). The local API's named pipe was the first choice, but it refuses Node's connections (401, "Unable to impersonate using a named pipe until data has been read from that pipe"; ticket 03).
- **Running rules** (in Iris core, pure): a project is running when any process (a) has its program path under the project's folder, or (b) has a command-line argument that is a path under the project's folder, or (c) is in a process tree the PC app started for that project. Paths compare case-insensitively, with doubled backslashes and quotes normalised. A project shows *starting* from the Start command until it's detected or until a timeout (then *failed*, with the reason: exited straight away with its exit code, or never seen running), and *stopping* from Stop until it's gone.
- **Stop sequence**: take a snapshot of the project's process trees first (a parent dying loses the links), ask their top-level windows to close, wait about 5 seconds, take a fresh snapshot, then force-kill the roots first and any survivors by process id. Before killing a process id saved earlier, check its creation time matches (process ids get reused). Windowless projects (dev servers) go straight to the force step.
- **The PC app's server**: Node's `http` plus `ws`, in the main process. It listens only on the PC's Tailscale IPv4 address, on a fixed port held in settings. Before handling any HTTP request or WebSocket upgrade, it asks the Windows port who owns the caller's address and refuses (403, and nothing else) unless it's the allowed phone's stable device id. If Tailscale isn't up when the PC app starts, it retries until it can bind and shows that in the tray.
- **API**:
  - `GET` the full state: the protocol version, every project with its id, name, folder, command, order and state (plus a failure reason when failed), the project folders, the settings the phone app may change, and the Artemis hand-off details (below).
  - `POST` commands: start and stop by project id; scan for candidates; add, edit, reorder and remove projects; add and remove project folders. Each returns the new full state, or an error with a machine-readable code (e.g. `unknownProject`, `alreadyRunning`, `notRunning`, `badCommand`, `refused`, `versionMismatch`) and a human message.
  - A WebSocket that sends the full state when it opens and again on every change. It sends whole states, not differences: the list is small, and it makes reconnecting trivial.
  - Messages are JSON objects tagged with a `type` field.
- **Project identity**: each project gets a generated id when it's added, not its folder path, so renaming a project or changing its command keeps it the same project.
- **Project finder**: looks one level deep in each project folder for `package.json` files and offers each folder with its scripts as command choices (`npm run <script>`, or `npm start`). Folders already added are marked. Other kinds of project are added with a custom command.
- **Settings shape** (stored by the data store): project folders; projects (id, name, folder, command, order); the allowed phone (stable device id and display name); the port; start at sign-in; the host's config folder (defaults to `C:\Program Files\Apollo\config`, which Vibepollo keeps too). The allowed phone is changed only from the settings window; the PC app's server rejects any attempt to change it.
- **Data store**: `Documents\Apps\Iris`, following the `app-data-safety` skill, built from the generic part of Hermit Purple's app-data module (data folder with an `IRIS_DATA_DIR` override, ABOUT.md, safe writes through a temp file and rename, a broken file set aside with a date, field-by-field reading over defaults, unknown fields kept on save), split from Hermit Purple's own settings types.
- **Artemis hand-off details**: the PC app reads the host's UUID (only the `uniqueid` field of the host's state file, which holds secrets otherwise) and the UUID of the host's Desktop entry from the host's apps file, in the host's config folder, and includes both in the state. If either can't be read, the state says why and the phone app's Open Artemis button explains.
- **Tray and settings window**: the tray icon is drawn from pixels as in Hermit Purple, with a status tooltip (listening / waiting for Tailscale / phone connected) and a menu (settings, open data folder, quit). The settings window is a renderer page that reaches Iris core through a preload bridge exposing the same commands and change events as the API, plus picking the allowed phone from the tailnet's devices and the sign-in switch.
- **Starting at sign-in**: the installed (Squirrel) build registers itself as a login item, pointing at Squirrel's stub launcher, with a `--hidden` flag that skips opening the settings window. A single-instance lock makes a second launch open the existing copy's settings window and exit. A development copy (`npm start`) never registers a login item.

### The phone app

- **PC link**: one interface for the phone app's connection to the PC app. It exposes the connection's state as a stream (connecting, connected with the full state, refused, version mismatch, unreachable since a time) and the commands (start, stop, scan, add/edit/reorder/remove projects, add/remove project folders). The real one uses the Ktor client on the OkHttp engine with kotlinx.serialization: a WebSocket with a ping every 20 seconds or so, a reconnect loop with backoff, and the full state re-read on every reconnect. Its decisions are kept apart from the transport (seam 5). It connects while the app is in front and closes when it goes to the background (no background service in this milestone).
- **Projects screen state holder** (a ViewModel): turns the PC link's state and the user's taps into what the screen shows: the list, each project's state, which buttons are enabled, a pending marker on a project between a tap and the state confirming it, one-off error messages, and a connection banner. All the phone app's behaviour worth testing lives here.
- **Screens**: Projects (the list, Start/Stop per project, Open Artemis, the connection banner); Add project (candidates from the project folders with their script choices, or a custom command, plus a name); Edit project; Settings (the PC's address; project folders). Material 3, adaptive by window width, so split screen, pop-up windows and landscape reflow.
- **The PC's address**: the PC's Tailscale name (MagicDNS), entered once in the phone app's settings and kept in the phone app's own storage. Plain HTTP to the PC app is allowed only for the PC's Tailscale names in the app's network security config; Tailscale's WireGuard already encrypts the traffic.
- **Open Artemis**: fires the `art://launch` link with the host UUID and the Desktop entry's UUID from the state, aimed at Artemis's package (`com.limelight.noir`, to be checked on the phone). If Artemis is missing, the phone app says so. It doesn't check beforehand, so it needs no package-visibility entry.
- **Signing**: a keystore of the phone app's own, outside the repo and backed up (tool choice), so updates never force an uninstall that would lose the phone app's settings.

### The contract

- Hand-written types on each side (TypeScript in the PC app, Kotlin data classes and a sealed hierarchy for the tagged messages in the phone app).
- One folder of example JSON files in the repo, one per message shape and error (a full state with projects in every state, each command body, each error, a version mismatch). Both sides' tests read the same files.
- A protocol version number in the full state; the phone app shows "update needed" when it doesn't match the version it was built for.

## Testing Decisions

- **What a good test is here**: it drives Iris from the outside, the way the phone app or the settings window would, and checks what comes back (the state, the errors, what the fake Windows port was asked to do), never the inner functions or how they're split. A test that breaks when code is moved around without changing behaviour is a bad test.
- **Seam 1, the PC app's server (most tests)**: tests start the real server on localhost with Iris core behind it, a fake Windows port, and a temporary data folder (`IRIS_DATA_DIR`, a fresh temp folder per test, deleted after). The fake port holds a scriptable process list, records start, close and kill requests, and answers "who is calling" as the test chooses. These tests cover the running rules (program path, command-line argument, own trees, case and backslash quirks), starting (including failure to start), the stop sequence (windows first, force after the wait, the creation-time check), the live WebSocket (full state on open and on every change), the phone-only check (an unknown device and a known non-phone device are refused, for HTTP and WebSocket), the allowed phone not being changeable through the server, the project finder (temp folders with package.json files), settings persistence (safe write, broken file set aside, unknown fields kept), and the server's responses matching the contract's example files.
- **Seam 2, the real Windows port (a few tests, Windows only)**: a tiny dummy project in a temp folder (a Node script that keeps running, and one with a window if practical) is started through the real port, found in the real process list, then stopped, windows first and then by force. The tailnet lookups get one smoke test that skips when Tailscale isn't running. The project's GitHub Check runs the PC app's tests on a Windows runner.
- **Seam 3, the phone app's projects screen state holder**: plain JUnit tests (no device, no Robolectric) drive the ViewModel with a fake PC link that plays back the contract's example files: the list loading, a project going starting → running → stopping → stopped, a failure to start, the connection dropping and coming back with a fresh state, refused, and version mismatch.
- **Seam 4, the contract**: every example file is parsed by both sides' tests (the PC app with its types, the phone app with kotlinx.serialization), so a change on one side that the other doesn't follow fails a check.
- **Seam 5, the PC link's decisions** (added by ticket 14, the user's choice): what the PC link decides (which state when, retrying with backoff, the version check, unreachable since when) sits apart from how the bytes travel (a transport: Ktor on OkHttp in the app). Plain JUnit tests drive it with a scripted transport on the coroutine test's virtual clock.
- **By eye, not automated**: the tray icon and menu, the settings window's look, the phone app's screens (Android CLI screenshots), starting at sign-in, no console window appearing for a started project, and Open Artemis. Commits for these say `Not tried in the app.` until they have been.
- **Prior art**: Hermit Purple's vitest tests, especially its app-data tests (a temp folder per test through the data-folder override), and its `--click-test` use of the same override. The phone app has no prior art; it starts from the Android CLI template's JUnit setup.

## Out of Scope

- Waking the PC, and anything when the PC is asleep or no one is signed in (Milestone 2; Tailscale's unattended mode stays a change only the user can ask for).
- Remote control (Hermit Purple's port), PC-level controls, and retiring Hermit Purple.
- The switch from Apollo to Vibepollo (its own step, with the user present). This milestone must work with either host.
- Showing project logs, git or CI status, and Claude Code / T3 Code threads in the phone app.
- Notifications on the phone (e.g. "a project stopped"), and any connection while the phone app is in the background.
- Detecting projects started by hand as `node <relative script>` (they'd need the process's working directory, read through undocumented Windows calls). Such projects show as running only when Iris started them, and only until the PC app restarts: quitting it ends just the `cmd.exe` it started, so the rest of the tree loses its link to the PC app (ticket 03).
- Sending Ctrl+C to windowless dev servers; they're force-stopped.
- Kinds of project other than package.json scripts in the finder (a custom command covers them).
- Any change to Tailscale settings, on the PC or the phone, or to the tailnet's access rules.
- The Play Store, other users, other PCs or phones, iPhone, Mac and Linux.

## Further Notes

- **Try these early, before building on them** (from the planning doc): a project started hidden and not detached keeps running, with no console window, after the PC app quits (**confirmed**, ticket 03); Open Artemis resumes a running session rather than restarting it (Artemis issue #258); the Tailscale lookup works from Electron's main process (**the command does, the named pipe doesn't**, ticket 03); Artemis's package name on the phone.
- **Choices this spec made that the user hasn't explicitly confirmed**: picking the phone from the tailnet's device list in the settings window (instead of approving the first device that calls); the allowed phone being changeable only from the PC; whole-state pushes rather than differences; latest-run log files kept in the data folder; and no background connection on the phone.
- **Elevated programs**: Windows hides the program path of an elevated process from a non-elevated reader, so a project the user runs as administrator may show as stopped unless its command line names the folder.
- **Glossary gaps** for `/mattpocock-skills:domain-modeling`: "project folder" (where Iris looks for projects) and the project states (running, stopped, starting, stopping, failed) are used here but not yet defined.
