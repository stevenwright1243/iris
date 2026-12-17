# Iris

A hub for managing the user's Windows PC from their Android phone, mostly while away from home: starting and stopping the user's projects, PC-level controls, and (taking over from Hermit Purple) seeing and driving the PC's screen.

## The two halves

**PC app**:
The half of Iris on the Windows PC: a tray icon, a settings window, and what the phone app talks to.
_Avoid_: server, desktop app, backend

**Phone app**:
The half of Iris on the Android phone, a native app.
_Avoid_: client, companion, remote, mobile app

**Host**:
The streaming program Iris once relied on (Apollo, sending the PC's picture to Artemis on the phone). Not part of Iris; uninstalled on 2026-12-13, since the PC app sends the **Picture** itself. Only history uses the word now.
_Avoid_: server, streamer

## Projects

**Project**:
One of the user's own programs that Iris can start and stop: a folder and the command that starts it (e.g. mobile novels and its `npm start`).
_Avoid_: app (on its own), repo, job, task

**Guest page**:
A project whose web page the phone app shows inside Iris, on a row of its own on the main screen, rather than opening it in the browser (`guestPage: true` in its settings; mobile novels' phone page, [ADR 0005](docs/adr/0005-mobile-novels-is-a-guest-page.md)). Iris only hosts it: the page is the other app's, and works the same in Chrome. How a PC program gets there: [docs/pc-program-to-phone.md](docs/pc-program-to-phone.md).
_Avoid_: plugin, embedded app

**Project folder**:
A folder the PC app looks in (one level down) for projects to add, e.g. `C:\AI`. Removing one only stops it looking there.
_Avoid_: workspace, root, search path

**Candidate**:
A folder the project finder offers as a project to add: any folder just inside a project folder, with the commands found there to choose from (a package.json's scripts, then launcher files such as `start-comfyui.bat`), or none, when the user types one. Iris keeps one project per folder.
_Avoid_: suggestion, match

**Folder browser**:
The phone app's picker for a folder on the PC: it taps from the drives through the folders (listed by the PC app, never files) to the one wanted, instead of typing its path. Add project uses it for a project's folder, Settings for a project folder.
_Avoid_: file picker, explorer

## Shortcuts

**Shortcut**:
One button in the phone app's shortcut grid: one tap does one thing on the PC. A **switch** turns something on and off (Autopilot, the RGB lights), an **app** shortcut opens and closes a program, found running however it was started (Basalt, T3 Code), and an **action** runs one command, or does something built into the PC app (Stop AI). The grid shows only what the PC app's settings list, written by hand: each entry is a whole shortcut, or the name of an engine or app in the stack file, which then says the rest. Not a project: an app shortcut's open command may end at once.
_Avoid_: button (on its own), macro, quick action, tile

## The AI stack

**Stack file**:
`C:\AI\ai-stack\stack.json`, in a repo of its own: every engine and front end of the user's AI, listed once, with how to start, stop and ask each. Iris only reads it; an engine, or a front end that is an app, becomes an app shortcut when the settings' shortcut list names it, and not otherwise.
_Avoid_: config, registry

**Engine**:
A program that runs models (Basalt, llama.cpp CPU, ComfyUI), with a fixed port. What Stop AI stops.
_Avoid_: backend, server (on its own), model

**Front end**:
What the user talks to the models through: an app with its own window (SillyTavern), a page (ComfyUI's), or an agent in a T3 Code thread (OpenCode, Claude Code). Stop AI never stops one.
_Avoid_: client, UI

**Stop AI**:
The built-in action that stops every running engine and says how much GPU memory and RAM came back; gracefully, the threads using the engines are first asked to pause, then each engine is stopped once it's idle. Was Dump VRAM.
_Avoid_: dump, reset

## Threads

**Thread**:
One conversation with a coding agent in T3 Code on the PC. Not part of Iris: Iris reads how each one stands, and never starts or answers one. It changes one in two ways only: Settle, on the user's tap, and a request to pause, written into a working thread that's using the AI engines when the user stops them gracefully (Stop AI).
_Avoid_: chat, session, task, job

**Thread watch**:
The PC app reading T3 Code's threads every few seconds, while its switch in the phone app's Settings is on, so the phone app can notify the user; the phone app's main screen then says how the threads stand, in T3 Code's row at the top of its list, which opens into the threads. Off, Iris asks T3 Code nothing by itself (a graceful Stop AI still reads the threads once, to ask those using the engines to pause).
_Avoid_: monitor, service, poller, listener

**Thread news**:
A thread that has finished or failed since the thread watch was turned on, or is waiting on the user (a question to answer, including one it ended its turn on in plain words; something to approve, including for a helper thread it started). At most one piece per thread, gone when the thread works again; the phone app tells each once, as a notification. A thread the user stopped is never news, and a helper thread is only told of through the thread that started it.
_Avoid_: event, alert, update

## The picture

**Picture**:
The PC's screen (the LG, or part of it) and the PC's sound, as the phone app shows and plays them: sent by the PC app itself by WebRTC over Tailscale (ADR 0002), taking over from Apollo and Artemis.
_Avoid_: stream (on its own), video, cast

**Hermit Purple (the page)**:
The phone app's page that shows the picture and drives the PC, opened from its row on the main screen (the user's name for it since 2026-12-04; called the Picture page before, and `ui/picture` in the code). A part of Iris, not a plugin, and the one Hermit Purple now: it replaced the older separate app, which is retired (ADR 0004). Hermit Purple on its own means this page; the other is "the old Hermit Purple app".
_Avoid_: Picture page (in what the user sees)

**View**:
The part of the LG the picture shows, always the LG's own shape: the whole LG, one of its quarters (Q1 top left to Q4 bottom right), or any part between 1× and 8× in, as Hermit Purple's zoom pad, slides and pinches set it. The PC app sends the whole LG and the phone app cuts its view from it, so moving the view never waits on the network.
_Avoid_: region, crop

**Zoom pad**:
Hermit Purple's two 3×3 grids of buttons under the picture: on the right a D-pad moving the view by half of what's shown, with the zoom level in the middle (a tap shows the whole LG); on the left zoom in and out and the buttons that act on the PC.
_Avoid_: controls (on their own), toolbar

**App menu**:
The menu Hermit Purple's app button opens for the app in focus on the PC: Chrome's (web addresses, its graphics switch), File Explorer's (folders), VLC's (its panel, the library, what was watched), Discord's (its call, people and streams) and qBittorrent's. On each half it is one module per app, which reads that app's messages and acts on them: in the PC app `pc/src/apps/<app>/`, in the phone app `ui/picture/apps/<app>/` (its state, what it asks the PC, and its composables); an app with no menu shows its icon greyed out.
_Avoid_: panel (on its own; the VLC panel is VLC's app menu), plugin

**Viewer**:
The one phone app showing the picture now. A newer one takes over, and the older stays off.
_Avoid_: client, peer, watcher

**Active monitor**:
The monitor Hermit Purple works on: the LG, or the HP (the PC's other monitor). The picture shows it, taps land on it, and the window buttons (the quadrant buttons, Place all, Fill) place windows on it. While the HP is active it's turned to landscape and the LG is kept at 5K2K; switching moves no window. Kept across a dropped phone or a PC app restart. In the code, names from before it (`lgBounds` aside) such as `focusLgFront` and `placeApp`'s "quadrant of the LG" mean the active monitor.
_Avoid_: HP view, second screen, monitor mode

**Monitor switch**:
The quadrant row's button that makes the other monitor the active one. Its icon is the two monitors side by side, the active one filled in; it's never lit. The home page's shortcut grid has it too, as the "Monitor" switch (a built-in switch shortcut): on while the HP is active, its icon the same two monitors.
_Avoid_: HP button, HP view button

**Picture sender**:
The part of the PC app that captures the LG and sends the picture, in a hidden window, only while there's a viewer.
_Avoid_: streamer, host, encoder (on its own)

## Dictation

**Dictation**:
The user speaking instead of typing: on the phone (the **dictation button**, floating by the keyboard in any app) or on the PC (holding Ctrl+Win, with the **dictation bar** showing it), the speech turned into text on the PC and put into the text field in use. One dictation is one such piece of speech.
_Avoid_: voice typing, transcription; Voice (the shortcut that makes the phone the PC's mic)

**Words to get right**:
The user's own list of names and jargon for dictation, each as they write it, some with what the speech engine writes in their place ("mellow", for "Melo"). The user's word for it is the dictionary; the **dictionary card**, which the dictation button opens when held 3 seconds, adds a word to it.
_Avoid_: vocabulary, hotwords, replacements

**Speech engine**:
The part of the PC app that turns speech into text, on the processor alone. Not one of the AI stack's engines: Stop AI leaves it be.
_Avoid_: engine (on its own), transcriber, model

## Inside the PC app

**Iris core**:
The part of the PC app that owns the settings, the project list and the full state, and tells the rest whenever the full state changes. Everything else in the PC app only calls it.
_Avoid_: engine, manager, service

**AI stack (in Iris core)**:
The part of Iris core that knows the user's AI: it reads the stack file, tells which engines run and what they hold, and stops them (Stop AI). The rest of Iris core asks it rather than the stack file or an engine.
_Avoid_: AI manager, engine service

**Process list**:
The part of Iris core that knows what's running on the PC, read from Windows every couple of seconds, and the one way Iris closes processes. Projects, shortcuts and the AI stack tell what's running from it.
_Avoid_: task list, process manager, poller

**Windows port**:
The one interface between Iris core and what's outside it on the PC: Windows (processes, windows), Tailscale (who owns an address) and T3 Code (its threads). Tests swap in a fake one.
_Avoid_: adapter, OS layer, driver

**PC app's server**:
The part of the PC app the phone app connects to, on the PC's Tailscale address. "Server" names only this part, never the PC app as a whole.
_Avoid_: backend, API

**Allowed phone**:
The one tailnet device the PC app lets in, known by its Tailscale stable device id. Every other device is refused.
_Avoid_: paired device, trusted device, client

## Between the halves

**Contract**:
What the two halves exchange: the messages, shown by the example files in `contract/` that both halves' tests read. Its protocol version is the number that changes when the halves can no longer understand each other.
_Avoid_: API, schema

**Full state**:
Everything the phone app shows, sent whole by the PC app each time anything in it changes, never as differences.
_Avoid_: snapshot, update, diff

**PC link**:
The phone app's connection to the PC app, and the one interface its screens reach it through.
_Avoid_: client, repository, API client
