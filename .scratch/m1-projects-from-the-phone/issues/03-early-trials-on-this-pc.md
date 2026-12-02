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

**2026-12-02, done.** The full findings (the planning doc keeps one line for each):

1. **Yes.** A bare Electron 45 main process started two test projects with `spawn('cmd.exe', ['/d', '/s', '/c', 'npm start'], { windowsHide: true, stdio: <log file> })`, then quit after 12 s. Only the two root `cmd.exe` processes died with it; npm's `node`, a windowless `node server.js` (still logging) and a windowed Electron app kept running. A watcher polling every visible window every 200 ms saw no console window at any point, only the windowed app's own. The trees lose their root, so the PC app can't find them again by parentage, and the spec now says a relative-command project shows as running only until the PC app restarts.
2. **The command works; the pipe doesn't.** Run from Electron 45's main process, `tailscale whois --json <phone's address>` answered in about 30 ms without elevation, with the phone's stable id, name and OS. The local API's named pipe refuses Node's connections with 401 "authentication failed: Unable to impersonate using a named pipe until data has been read from that pipe", both through `http.request({ socketPath })` and with the request written raw the moment the pipe connects. The spec and the planning doc's trust decision now use the command.

Also seen: a windowed project's polite stop works by closing its window (`taskkill /PID <its main process>` without `/T` closed it, and npm's chain ended with it); `taskkill /T` without `/F` doesn't, as it only reaches the windowless helpers and then refuses. The spec's stop sequence already plans this.

The trial (an Electron main script, two test projects and a window watcher) lived in the session's scratchpad and isn't kept. Tailscale was only read from (`whois`, `status`, `ping`); no setting changed.
