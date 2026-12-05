# 03: The process list as its own module

**What to build:** Iris core (1,120 lines) owns the process list, its 2-second poll and closing, and hands each module that needs them a bundle of forwarding closures (`processes`, `lookNow`, `closeProcesses`, `processesOf`, `isRunning`); "is it running?" is worked out in three places (projects in `launches.ts`, shortcuts, engines). One module owns the list, the poll, "what runs under this folder" and closing. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05)

**Blocked by:** 02

- [x] The process list module (`pc/src/process-list.ts`, `createProcessList`): reads Windows' list on its timer (one read at a time, a failure logged once), `lookNow`, `under` (what runs under a folder, by the running rules), and `closeProcesses` (windows first, then by id and creation time, checked at the moment it acts: CODING_STANDARDS.md's Processes rules), moved as it was.
- [x] Shortcuts and the AI stack are given the process list itself; the forwarding closures in Iris core are gone (`processes`, `lookNow` twice each, `closeProcesses`). Iris core is 926 lines.
- [x] Projects' "stopping" state stays in Iris core; `launches.ts` is still handed a list on each call (it also works on the fresh lists the stop sequence reads).
- [x] The existing server tests pass unchanged.
- [x] GLOSSARY.md: "Process list" under "Inside the PC app".
- [ ] The everyday PC app restarted; a project and an app shortcut started and stopped from the phone.

Left as it was: "is it running?" still has three wordings (projects: the folder, what's below, and the tree Iris started; shortcuts: the folder and a command line; engines: the folder), all on `running-rules.ts` and now all on the one list.
