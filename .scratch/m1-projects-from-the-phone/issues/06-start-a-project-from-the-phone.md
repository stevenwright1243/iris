# 06: Start a project from the phone

**What to build:** the user taps Start on a stopped project; it starts hidden on the PC (no console window), shows as starting, then as running. If it can't start, the phone app says why. A project started this way keeps running if the PC app quits, and is recognised again when the PC app comes back. Parent spec: [spec.md](../spec.md).

**Blocked by:** 03 (Early trials on this PC), 05 (Live running state).

**Status:** done

- [x] The real Windows port starts a command with `cmd.exe /d /s /c <command>` in the project's folder, hidden and not detached (unless trial 03 found otherwise), and returns the process id.
- [x] The project's output goes to a latest-run log file per project in the data folder.
- [x] Iris core counts the process trees it started as part of that project (the third running rule), shows _starting_ from the command until detected, and _failed_ with the reason when the command exits straight away (with its exit code) or is never seen running before a timeout.
- [x] Start on a project that's running, starting or stopping is refused with `alreadyRunning`; an unknown project id with `unknownProject`.
- [x] Contract examples exist for the start command, a starting project, a failed project and each error; both sides parse them.
- [x] Server tests with the fake port cover starting, detection through the started tree, each failure, and the refusals; a real-Windows test starts a dummy project through the real port and sees it running.
- [x] The phone app's Start button is enabled only for stopped or failed projects, shows a pending marker until the state confirms, and shows failures as a message; state holder tests cover these.
- [x] Tried for real: start mobile novels from the phone, see no console window on the PC, quit the PC app, and the project keeps running.
- [x] The opening step (agreed 2026-12-02, see Comments): a command changes Iris core directly and answers with the new full state, which has gone to every connection by then; whether a state is new ("no change, no push") is decided in one place in Iris core.

## Comments

**2026-12-02, from the architecture review after ticket 04 (Iris core's write path).** Today a change reaches Iris core only through the file watch on `settings.json`, about 100 ms after a save, so a command couldn't answer with the new full state. Start is the first command, so this ticket opens by giving Iris core its commands' path: apply the change, publish, answer. Saving settings isn't part of it (starting changes a project's state, not the settings); that half is ticket 09's opening step. The file watch stays, for edits made by hand.

**2026-12-02, done.** Tried for real with phone app 0.4.0 on the S24+, against a PC app run on a scratch data folder:

- Start on mobile novels: Running on the phone; its own window opened on the PC and no console window did (the `conhost` processes started meanwhile had no window).
- Start on a project running `npm strat` in an empty folder: Failed, with "It stopped straight away (exit code 1)…".
- The PC app quit by closing its window: all 9 of mobile novels' processes kept running, its window open. Started again, the PC app showed it as Running (its Electron runs from its folder).
- Found: two projects in **one folder** can't be told apart. The trial first had the broken project in mobile novels' folder, and it showed Running (Start greyed) while mobile novels ran, because the running rules go by folder. Noted in ticket 09, where adding a second command for a folder would arise.

**2026-12-02, built.**

- `POST /commands` with `{"type": "start", "projectId": ...}` (contract/README.md). Iris core marks the project starting and publishes before asking the Windows port, so a second Start meanwhile is refused; it answers after.
- The starts are tracked in `pc/src/launches.ts`. Each start remembers the processes of its tree it has seen (by id and creation time), so a process whose parent has ended still counts, and a process id Windows reuses later doesn't. The root `cmd.exe` is never forgotten.
- A choice beyond the spec's words: the started `cmd.exe` counts at once, so _starting_ is brief. To still catch a command that fails (`npm strat`), a start is _failed_ when its `cmd.exe` ends within 15 s with an exit code other than 0, or before anything of it was seen running, or when nothing of it is seen within 15 s. A project that ran past 15 s and then ended shows as stopped, whatever its exit code. The failure says where the output went (`logs\<id>.log` in the data folder, now named in ABOUT.md).
- The real port runs `cmd.exe /d /s /c "<command>"` with `windowsVerbatimArguments`, so quotes inside a command reach the program as typed (a real-Windows test runs `node -e "process.exit(3)"` and sees exit code 3). A missing folder is reported before anything runs.
- `badRequest` (400) is new: the answer to a body that isn't a command this version knows.
- The phone app: a Start button per project (enabled only for stopped or failed), a spinner in its place from the tap until the new state shows, the failure's reason under a failed project, and a refusal or a network failure as a snackbar.
- Known limits: a process whose parent lived and ended between two looks (under 2 s) is never seen, so its children aren't found through the tree (rules a and b may still find them). `stopping` doesn't exist yet (ticket 07).
