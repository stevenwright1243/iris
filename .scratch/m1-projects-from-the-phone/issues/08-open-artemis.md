# 08: Open Artemis

**What to build:** an Open Artemis button in the phone app that opens Artemis straight into the PC's desktop session, so starting a project and seeing it is two taps. It's also the risk test of the hand-off: does it resume a running session or restart it? Parent spec: [spec.md](../spec.md) (Artemis hand-off details); evidence in the host-and-Artemis research.

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** ready-for-agent (the last criterion needs the user and the phone)

- [ ] The PC app reads the host's UUID (only the `uniqueid` field of the host's state file, which otherwise holds secrets) and the UUID of the host's Desktop entry from its apps file, in the host's config folder (a setting, defaulting to Apollo's install's config folder, which Vibepollo keeps), and puts both in the full state; if either can't be read, the state says why.
- [ ] Server tests cover reading both from sample files in a temp folder, a missing folder, and a state file whose other fields never appear in the full state.
- [ ] Contract examples cover the hand-off details present and missing; both sides parse them.
- [ ] The phone app's button fires the `art://launch` link with both UUIDs, aimed at Artemis's package; if Artemis is missing, or the details are missing, the phone app says so in plain words. State holder tests cover both cases.
- [ ] Artemis's package name is checked on the phone (expected `com.limelight.noir`).
- [ ] The user tries it on the phone: from no session, and with a session already running. Whether it resumes or restarts is written into the planning doc; if it restarts, the spec's story about resuming is revisited with the user.
