# 08: Open Artemis

**What to build:** an Open Artemis button in the phone app that opens Artemis straight into the PC's desktop session, so starting a project and seeing it is two taps. It's also the risk test of the hand-off: does it resume a running session or restart it? Parent spec: [spec.md](../spec.md) (Artemis hand-off details); evidence in the host-and-Artemis research.

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** ready-for-agent (the last criterion needs the user and the phone)

- [x] The PC app reads the host's UUID (only the `uniqueid` field of the host's state file, which otherwise holds secrets) and the UUID of the host's Desktop entry from its apps file, in the host's config folder (a setting, defaulting to Apollo's install's config folder, which Vibepollo keeps), and puts both in the full state; if either can't be read, the state says why.
- [x] Server tests cover reading both from sample files in a temp folder, a missing folder, and a state file whose other fields never appear in the full state.
- [x] Contract examples cover the hand-off details present and missing; both sides parse them.
- [ ] The phone app's button fires the `art://launch` link with both UUIDs, aimed at Artemis's package; if Artemis is missing, or the details are missing, the phone app says so in plain words. State holder tests cover both cases. (The button and its messages are built; the state holder tests weren't written, as the thread ran with light testing.)
- [ ] Artemis's package name is checked on the phone (expected `com.limelight.noir`).
- [ ] The user tries it on the phone: from no session, and with a session already running. Whether it resumes or restarts is written into the planning doc; if it restarts, the spec's story about resuming is revisited with the user.

## Built (2026-12-02)

- PC app: `artemis-hand-off.ts` reads `root.uniqueid` from `sunshine_state.json` and the `uuid` of the entry named Desktop (any case) in `apps.json`. Iris core reads them each time it works out the full state (at most every couple of seconds), so installing or setting up the host shows without restarting Iris. The full state's `artemis` is `{hostUuid, desktopUuid}` or `{problem}`. No error from the state file carries its text (a JSON parse error quotes it).
- On this PC, `apps.json` has two entries, Desktop and Steam Big Picture, each with a 36-character `uuid`. `sunshine_state.json` keeps `uniqueid` under `root` (beside `named_devices`), and the secrets at the top (`username`, `salt`, `password`). Only key names were printed.
- Phone app: an Open Artemis button (an extended floating button, shown while the list is) calls `ProjectsViewModel.openArtemis()`, which fires the link through `ArtemisLauncher` (`data/ArtemisLauncher.kt`; the real one catches `ActivityNotFoundException`). Its messages: the PC app's `problem`, "update the PC app" when the state has no `artemis`, or "Artemis isn't installed". A PC not paired in Artemis gets Artemis's own "not paired" message (research 2.4).
- The server-test harness gives each test made-up host files in its temp data folder, and points the settings at them, so no test reads this PC's real host files.
