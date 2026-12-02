# 05: Live running state

**What to build:** each project in the phone app shows whether it's running or stopped, and changes within a few seconds when a project starts or stops on the PC, however it was started (in a terminal, from an IDE). Parent spec: [spec.md](../spec.md) (running rules).

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** done

- [x] The real Windows port lists processes (process id, parent id, program path when readable, command line, creation time) through one long-lived hidden PowerShell reading `Win32_Process`, polled every 2 seconds or so, and restarts that PowerShell if it dies.
- [x] Iris core applies the running rules: a process whose program path, or one of whose command-line arguments, is a path under the project's folder; paths compared case-insensitively with doubled backslashes and quotes normalised.
- [x] A change in any project's state pushes a new full state to the phone app; no change, no push.
- [x] The contract's full-state example has projects both running and stopped.
- [x] Server tests with the fake process list cover each rule, the path quirks, a process outside every project folder, and pushes only on change.
- [x] A real-Windows test (seam 2) starts a dummy project by hand in a temp folder and sees it detected as running, then as stopped after it's killed.
- [x] The phone app shows running and stopped clearly (not by colour alone); state holder tests cover a project changing state.
- [x] Tried for real: start mobile novels in a terminal on the PC and watch it turn to running on the phone, then stopped after closing it.

## Comments

**2026-12-02, done.** Tried for real: phone app 0.3.0 on the S24+, against a PC app run on a scratch data folder. mobile novels (`C:\AI\projects\mobile novels`, a folder with a space) started by hand with `npm start` turned to Running on the phone, and back to Stopped once its processes were gone. Its Electron processes run from `<folder>\node_modules\electron\dist`, so the program-path rule caught it.

- On GitHub's fresh Windows runner, the PowerShell's first answer took over 10 s; a new PowerShell now gets 60 s for its first answer (10 s after).
- Closing it with `taskkill /T` left 4 processes behind (noted in ticket 07).

**2026-12-02, built.**

- The running rules are in `pc/src/running-rules.ts`; Iris core looks at the process list every 2 seconds (`pollMs`), never two looks at once, and decides in one place (`publish`) whether the full state is new. A process list that can't be read keeps the last state and is logged once.
- The real port's PowerShell answers in about 60 ms a look on this PC (180 ms for the first). A PowerShell that dies mid-question is asked once more in a fresh one; one that doesn't answer in 10 s is killed and replaced.
- Choices made here, beyond the spec's words: a path must be *inside* the folder, not the folder itself (so an editor opened on the folder, `Code.exe C:\AI\mobile-novels`, doesn't count); an argument written `--name=value` counts its value too; forward slashes and `..` are folded like the other quirks. The phone app reads a state it doesn't know (from a newer PC app) or a missing one (an older PC app) as "Unknown".
- Each project's `state` is `running` or `stopped` in the full state; the protocol version stays 1 (an older phone app skips the new field).
- Known gaps: until the first look (about 200 ms after the PC app starts) every project shows stopped. A program that only names a file in the folder also counts (a language server from the project's `node_modules`, a test runner in watch mode, an editor opened on one of its files), as the spec's rule says; the real trial will show whether that misleads.
