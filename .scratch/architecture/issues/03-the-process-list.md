# 03: The process list as its own module

**What to build:** Iris core (1,120 lines) owns the process list, its 2-second poll and closing, and hands each module that needs them a bundle of forwarding closures (`processes`, `lookNow`, `closeProcesses`, `processesOf`, `isRunning`); "is it running?" is worked out in three places (projects in `launches.ts`, shortcuts, engines). One module owns the list, the poll, "what runs under this folder" and closing. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** 02

- [ ] The process list module: reads Windows' list on its timer (one read at a time, a failure logged once), "look now", what runs under a folder (the running rules), and closing (windows first, then by id and creation time, checked at the moment it acts: CODING_STANDARDS.md's Processes rules).
- [ ] Shortcuts, projects (`launches.ts`) and the AI stack use it directly; the forwarding closures in Iris core go.
- [ ] Projects' "stopping" state stays in Iris core.
- [ ] The existing server tests pass unchanged (`server-start`, `server-projects`, `server-shortcuts`, `server-stop-ai`...), and `real-windows-port.test.ts`.
- [ ] GLOSSARY.md: the module's name under "Inside the PC app".
- [ ] The everyday PC app restarted; a project and an app shortcut started and stopped from the phone.
