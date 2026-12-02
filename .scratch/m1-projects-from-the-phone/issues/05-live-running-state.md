# 05: Live running state

**What to build:** each project in the phone app shows whether it's running or stopped, and changes within a few seconds when a project starts or stops on the PC, however it was started (in a terminal, from an IDE). Parent spec: [spec.md](../spec.md) (running rules).

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** ready-for-agent

- [ ] The real Windows port lists processes (process id, parent id, program path when readable, command line, creation time) through one long-lived hidden PowerShell reading `Win32_Process`, polled every 2 seconds or so, and restarts that PowerShell if it dies.
- [ ] Iris core applies the running rules: a process whose program path, or one of whose command-line arguments, is a path under the project's folder; paths compared case-insensitively with doubled backslashes and quotes normalised.
- [ ] A change in any project's state pushes a new full state to the phone app; no change, no push.
- [ ] The contract's full-state example has projects both running and stopped.
- [ ] Server tests with the fake process list cover each rule, the path quirks, a process outside every project folder, and pushes only on change.
- [ ] A real-Windows test (seam 2) starts a dummy project by hand in a temp folder and sees it detected as running, then as stopped after it's killed.
- [ ] The phone app shows running and stopped clearly (not by colour alone); state holder tests cover a project changing state.
- [ ] Tried for real: start mobile novels in a terminal on the PC and watch it turn to running on the phone, then stopped after closing it.
