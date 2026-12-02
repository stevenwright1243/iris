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
- [ ] The opening step (agreed 2026-12-02, see Comments): a command changes Iris core directly and answers with the new full state, which has gone to every connection by then; whether a state is new ("no change, no push") is decided in one place in Iris core.

## Comments

**2026-12-02, from the architecture review after ticket 04 (Iris core's write path).** Today a change reaches Iris core only through the file watch on `settings.json`, about 100 ms after a save, so a command couldn't answer with the new full state. Start is the first command, so this ticket opens by giving Iris core its commands' path: apply the change, publish, answer. Saving settings isn't part of it (starting changes a project's state, not the settings); that half is ticket 09's opening step. The file watch stays, for edits made by hand.
