# 07: Stop a project from the phone

**What to build:** the user taps Stop on a running project; its windows are asked to close, and if it's still running after a few seconds, its whole process tree is forced closed. It shows as stopping, then stopped. It works whoever started the project, and never kills an unrelated program. Parent spec: [spec.md](../spec.md) (stop sequence).

**Blocked by:** 05 (Live running state).

**Status:** done

- [x] The real Windows port lists the top-level windows of given processes and asks them to close (Hermit Purple's koffi helpers, copied over), and force-kills processes and their trees (`taskkill /T /F`). _Changed in review: it ends each process by handle instead of `taskkill /T /F`; see Comments._
- [x] Iris core's stop sequence: snapshot the project's process trees first, ask their windows to close, wait about 5 seconds, snapshot again, force-kill the roots first and then any survivors by process id. Windowless projects go straight to the force step.
- [x] Before killing a process id from an earlier snapshot, its creation time is checked; a mismatch (a reused id) is never killed.
- [x] The project shows _stopping_ until it's gone, then _stopped_. Stop on a project that isn't running is refused with `notRunning`.
- [x] Contract examples exist for the stop command, a stopping project and `notRunning`; both sides parse them.
- [x] Server tests with the fake port cover: a project that closes when asked (no force), one that doesn't (force after the wait), a windowless one (force at once), a reused process id (not killed), and the refusal.
- [x] A real-Windows test stops a windowless dummy project and a dummy project with a window through the real port.
- [x] The phone app's Stop button is enabled only for running projects, with a pending marker until the state confirms; state holder tests cover it.
- [x] Tried for real: stop mobile novels (a window) and a dev server (no window) from the phone, including one started by hand in a terminal.

## Comments

**2026-12-02, seen in ticket 05's trial.** mobile novels started by hand (`npm start` through `cmd.exe`) was closed with `taskkill /PID <the cmd.exe> /T /F`: 4 of its processes (Electron's) survived, because their parent had already exited, so `/T` couldn't find them. Killed by process id after, they went. This confirms why the stop sequence snapshots the trees first and kills survivors by id; the running rules then saw it as stopped once they were gone.

**2026-12-02, seen in ticket 06's trial.** mobile novels (started from the phone, `npm start` = `electron-forge start`) was closed by asking its window to close (`taskkill /PID <its Electron>` without `/F`): the window went, but 8 of its processes (npm, electron-forge's dev tooling) were still there 8 s later and had to be killed. So for an Electron project in development, closing the window isn't the whole stop: the force step after the wait is what ends the rest.

**2026-12-02, done.** Tried for real with phone app 0.5.0 on the S24+ (on 5G), against a PC app run on a scratch data folder: vid-edit's Vite dev server (`npm run dev`, no window), started by hand in a hidden terminal, and mobile novels (a window), started from the phone, both stopped from the phone and showed Stopped; afterwards nothing of either was left running, and the PC app logged no stop errors. GitHub's Check ran the real-Windows stop tests (koffi, a PowerShell form's window) on its Windows runner and passed.

**2026-12-02, built.**

- `POST /commands` with `{"type": "stop", ...}`. Iris core marks the project stopping and answers at once; the sequence (`runStop` in `pc/src/iris-core.ts`) runs after. A project's processes are those the running rules match, the tree Iris started, and everything below them (`processesOf` in `pc/src/launches.ts`). A stop that couldn't end everything (an elevated program) shows running again; only the PC app's log says why.
- **Changed from the spec in review:** the force step doesn't use `taskkill /T /F`. The port ends each process itself (koffi: `OpenProcess`, its creation time checked through `GetProcessTimes` on the open handle, then `TerminateProcess`), so a reused id can't be ended even between the check and the kill; `/T` followed parent ids with no such check. The second pass ends whatever the first left below the tops. The spec and the planning doc's tool table say so now.
- Stop never closes or ends the PC app itself or the processes above it (found in review: "Iris (this PC app)" was a project in ticket 05's trial, and Stop would have ended it).
- The stop sequence and the regular look both read the process list; an older list never replaces a newer one. The sequence ends early if Iris core closes.
- koffi 3.3.8 (the version Hermit Purple runs; 3.4.0 was two days old) is a dependency now. npm 12 held back its install script; it isn't needed, since the package ships built binaries.
- Stop is refused for a project that's starting (only running projects can be stopped): starting lasts a moment, as its `cmd.exe` counts at once.
- **Decided by the user (2026-12-02): keep it.** The running rules count a program that only names a path inside the folder (a test runner in watch mode, an editor's language server from the project's `node_modules`, an editor opened on one of its files), and Stop closes and ends those too. Such helpers usually restart by themselves; revisit only if it bites in real use. Passed over: asking on the phone before ending them, or never ending them.
