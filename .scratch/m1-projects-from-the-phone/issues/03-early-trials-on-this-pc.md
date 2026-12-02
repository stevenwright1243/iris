# 03: Early trials on this PC

**What to build:** answers to two questions the research couldn't settle, tried on this PC before Start and the phone-only check are built on them. Parent spec: [spec.md](../spec.md) (Further Notes).

1. A project started from the PC app with `cmd.exe /d /s /c <command>`, hidden and **not** detached: does it keep running, with no console window, after the PC app quits? (libuv's source says the grandchildren break away from its job.)
2. Does Tailscale's device lookup (`whois`) work from Electron's main process through the local API's named pipe, without elevation? If not, does the `tailscale whois --json` command work from there as the fallback?

**Blocked by:** 01 (The PC app's scaffold and checks).

**Status:** done

- [x] A throwaway trial (not kept in the PC app) starts a small project that opens a window and one windowless one, quits the PC app, and records what keeps running and whether any console window showed.
- [x] The named-pipe lookup is tried from the main process against the phone's Tailscale address, and the device's stable id and name come back (or the failure is recorded, with the command fallback tried).
- [x] The findings, with what was tried, are written into the planning doc's "to try early" section, and the spec is updated if either answer changes a decision.
- [x] Nothing in Tailscale's settings is changed.

## Comments

**2026-12-02, done.** The full findings are in the planning doc's "to try early" section. In short:

1. **Yes.** Without `detached`, quitting the PC app ends only the root `cmd.exe`; npm's `node`, a windowless server and a windowed Electron app kept running, and no console window showed (watched every 200 ms). The trees lose their root, so the spec now says a relative-command project shows as running only until the PC app restarts.
2. **The command works; the pipe doesn't.** `tailscale whois --json` answered in about 30 ms from Electron 45's main process, without elevation, with the phone's stable id and name. The pipe answers 401 "Unable to impersonate using a named pipe until data has been read from that pipe" to Node, through `http.request` and through a raw socket alike. The spec and the planning doc's trust decision now use the command.

Also seen: `taskkill /T` without `/F` doesn't close a windowed Electron app (it only reaches its windowless helpers); closing the app's own window does, as the spec's stop sequence already plans.

The trial (an Electron main script, two test projects and a window watcher) lived in the session's scratchpad and isn't kept. Tailscale was only read from (`whois`, `status`, `ping`); no setting changed.
