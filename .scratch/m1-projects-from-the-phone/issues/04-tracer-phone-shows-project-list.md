# 04: Tracer: the phone app shows the project list

**What to build:** the thinnest path through both halves. The user opens the phone app away from home and sees the names of their projects, read from the PC app over Tailscale; any other device calling the PC app is refused. For now the projects and the allowed phone are typed into the settings file by hand (later tickets add screens for them). Parent spec: [spec.md](../spec.md).

This ticket lays down the shapes the rest build on: Iris core (owns settings and the full state, publishes changes), the Windows port interface (only the Tailscale parts are real here: the PC's Tailscale address and who owns a caller's address), the PC app's server (Node `http` + `ws`), the contract's example files and protocol version, the phone app's PC link (Ktor client on OkHttp, kotlinx.serialization, WebSocket) and its projects screen state holder.

**Blocked by:** 01 (The PC app's scaffold and checks), 02 (The phone app's scaffold and checks).

**Status:** done

- [x] The PC app listens only on the PC's Tailscale IPv4 address, on the port held in settings.
- [x] Every HTTP request and WebSocket upgrade is refused (403, nothing else) unless Tailscale says it comes from the allowed phone's stable device id.
- [x] `GET` the full state returns the protocol version and the projects (id, name, folder, command, order); the WebSocket sends the full state when it opens and again whenever it changes (e.g. after the settings file is edited and the PC app re-reads it, or restarts).
- [x] The contract folder holds example files for the full state and the refused error; the PC app's and the phone app's tests both parse them.
- [x] Server tests (seam 1): real server on localhost, fake Windows port, temp data folder; they cover the full state, the WebSocket's first message, and refusal of an unknown device and of a known device that isn't the phone, for HTTP and WebSocket.
- [x] The phone app has a Settings screen for the PC's Tailscale name, kept in the phone app's own storage; plain HTTP is allowed only for the PC's Tailscale names.
- [x] The phone app's projects screen lists the projects by name, in order; its state holder has JUnit tests driven by a fake PC link playing back the contract's examples (seam 3).
- [x] Tried for real: the phone, on mobile data with Tailscale on, shows the list from this PC.

## Comments

**2026-12-02, done.** Tried for real: phone app 0.2.0 on the S24+, on 5G with Tailscale on, listed three projects from a PC app run on a scratch data folder (address `hyte.<tailnet>.ts.net`). No Windows Firewall rule or prompt was needed for the PC app's development Electron to be reached over Tailscale. A request from the PC itself got the 403.

- The routes: `GET /state` and the `/live` WebSocket, port 4870 (contract/README.md). The PC app's tests check its answers equal the contract's examples; the phone app's tests parse them.
- Plain HTTP on the phone is allowed for `*.ts.net` and the short name `hyte`.
- A settings file caught half-written while the PC app runs is left alone and the last good settings kept (found in review: it used to be set aside, which reset the allowed phone and refused the phone).
- Left for later: an open WebSocket is checked only when it opens, so changing the allowed phone doesn't close the old one's connection (ticket 11, which adds picking the phone). Every refused request still runs `tailscale whois` (about 30 ms, uncached); only the user's tailnet can reach the port, so it's left as is.
