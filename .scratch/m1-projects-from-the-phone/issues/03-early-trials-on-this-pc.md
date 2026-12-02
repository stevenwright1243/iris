# 03: Early trials on this PC

**What to build:** answers to two questions the research couldn't settle, tried on this PC before Start and the phone-only check are built on them. Parent spec: [spec.md](../spec.md) (Further Notes).

1. A project started from the PC app with `cmd.exe /d /s /c <command>`, hidden and **not** detached: does it keep running, with no console window, after the PC app quits? (libuv's source says the grandchildren break away from its job.)
2. Does Tailscale's device lookup (`whois`) work from Electron's main process through the local API's named pipe, without elevation? If not, does the `tailscale whois --json` command work from there as the fallback?

**Blocked by:** 01 (The PC app's scaffold and checks).

**Status:** ready-for-agent

- [ ] A throwaway trial (not kept in the PC app) starts a small project that opens a window and one windowless one, quits the PC app, and records what keeps running and whether any console window showed.
- [ ] The named-pipe lookup is tried from the main process against the phone's Tailscale address, and the device's stable id and name come back (or the failure is recorded, with the command fallback tried).
- [ ] The findings, with what was tried, are written into the planning doc's "to try early" section, and the spec is updated if either answer changes a decision.
- [ ] Nothing in Tailscale's settings is changed.
