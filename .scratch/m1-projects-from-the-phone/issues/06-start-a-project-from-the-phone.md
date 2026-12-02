# 06: Start a project from the phone

**What to build:** the user taps Start on a stopped project; it starts hidden on the PC (no console window), shows as starting, then as running. If it can't start, the phone app says why. A project started this way keeps running if the PC app quits, and is recognised again when the PC app comes back. Parent spec: [spec.md](../spec.md).

**Blocked by:** 03 (Early trials on this PC), 05 (Live running state).

**Status:** ready-for-agent

- [ ] The real Windows port starts a command with `cmd.exe /d /s /c <command>` in the project's folder, hidden and not detached (unless trial 03 found otherwise), and returns the process id.
- [ ] The project's output goes to a latest-run log file per project in the data folder.
- [ ] Iris core counts the process trees it started as part of that project (the third running rule), shows *starting* from the command until detected, and *failed* with the reason when the command exits straight away (with its exit code) or is never seen running before a timeout.
- [ ] Start on a project that's running, starting or stopping is refused with `alreadyRunning`; an unknown project id with `unknownProject`.
- [ ] Contract examples exist for the start command, a starting project, a failed project and each error; both sides parse them.
- [ ] Server tests with the fake port cover starting, detection through the started tree, each failure, and the refusals; a real-Windows test starts a dummy project through the real port and sees it running.
- [ ] The phone app's Start button is enabled only for stopped or failed projects, shows a pending marker until the state confirms, and shows failures as a message; state holder tests cover these.
- [ ] Tried for real: start mobile novels from the phone, see no console window on the PC, quit the PC app, and the project keeps running.
