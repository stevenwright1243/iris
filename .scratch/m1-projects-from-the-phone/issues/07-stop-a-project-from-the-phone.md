# 07: Stop a project from the phone

**What to build:** the user taps Stop on a running project; its windows are asked to close, and if it's still running after a few seconds, its whole process tree is forced closed. It shows as stopping, then stopped. It works whoever started the project, and never kills an unrelated program. Parent spec: [spec.md](../spec.md) (stop sequence).

**Blocked by:** 05 (Live running state).

**Status:** ready-for-agent

- [ ] The real Windows port lists the top-level windows of given processes and asks them to close (Hermit Purple's koffi helpers, copied over), and force-kills processes and their trees (`taskkill /T /F`).
- [ ] Iris core's stop sequence: snapshot the project's process trees first, ask their windows to close, wait about 5 seconds, snapshot again, force-kill the roots first and then any survivors by process id. Windowless projects go straight to the force step.
- [ ] Before killing a process id from an earlier snapshot, its creation time is checked; a mismatch (a reused id) is never killed.
- [ ] The project shows *stopping* until it's gone, then *stopped*. Stop on a project that isn't running is refused with `notRunning`.
- [ ] Contract examples exist for the stop command, a stopping project and `notRunning`; both sides parse them.
- [ ] Server tests with the fake port cover: a project that closes when asked (no force), one that doesn't (force after the wait), a windowless one (force at once), a reused process id (not killed), and the refusal.
- [ ] A real-Windows test stops a windowless dummy project and a dummy project with a window through the real port.
- [ ] The phone app's Stop button is enabled only for running projects, with a pending marker until the state confirms; state holder tests cover it.
- [ ] Tried for real: stop mobile novels (a window) and a dev server (no window) from the phone, including one started by hand in a terminal.

## Comments

**2026-12-02, seen in ticket 05's trial.** mobile novels started by hand (`npm start` through `cmd.exe`) was closed with `taskkill /PID <the cmd.exe> /T /F`: 4 of its processes (Electron's) survived, because their parent had already exited, so `/T` couldn't find them. Killed by process id after, they went. This confirms why the stop sequence snapshots the trees first and kills survivors by id; the running rules then saw it as stopped once they were gone.

**2026-12-02, seen in ticket 06's trial.** mobile novels (started from the phone, `npm start` = `electron-forge start`) was closed by asking its window to close (`taskkill /PID <its Electron>` without `/F`): the window went, but 8 of its processes (npm, electron-forge's dev tooling) were still there 8 s later and had to be killed. So for an Electron project in development, closing the window isn't the whole stop: the force step after the wait is what ends the rest.
