# 04: Tracer: the phone app shows the project list

**What to build:** the thinnest path through both halves. The user opens the phone app away from home and sees the names of their projects, read from the PC app over Tailscale; any other device calling the PC app is refused. For now the projects and the allowed phone are typed into the settings file by hand (later tickets add screens for them). Parent spec: [spec.md](../spec.md).

This ticket lays down the shapes the rest build on: Iris core (owns settings and the full state, publishes changes), the Windows port interface (only the Tailscale parts are real here: the PC's Tailscale address and who owns a caller's address), the PC app's server (Node `http` + `ws`), the contract's example files and protocol version, the phone app's PC link (Ktor client on OkHttp, kotlinx.serialization, WebSocket) and its projects screen state holder.

**Blocked by:** 01 (The PC app's scaffold and checks), 02 (The phone app's scaffold and checks).

**Status:** ready-for-agent

- [ ] The PC app listens only on the PC's Tailscale IPv4 address, on the port held in settings.
- [ ] Every HTTP request and WebSocket upgrade is refused (403, nothing else) unless Tailscale says it comes from the allowed phone's stable device id.
- [ ] `GET` the full state returns the protocol version and the projects (id, name, folder, command, order); the WebSocket sends the full state when it opens and again whenever it changes (e.g. after the settings file is edited and the PC app re-reads it, or restarts).
- [ ] The contract folder holds example files for the full state and the refused error; the PC app's and the phone app's tests both parse them.
- [ ] Server tests (seam 1): real server on localhost, fake Windows port, temp data folder; they cover the full state, the WebSocket's first message, and refusal of an unknown device and of a known device that isn't the phone, for HTTP and WebSocket.
- [ ] The phone app has a Settings screen for the PC's Tailscale name, kept in the phone app's own storage; plain HTTP is allowed only for the PC's Tailscale names.
- [ ] The phone app's projects screen lists the projects by name, in order; its state holder has JUnit tests driven by a fake PC link playing back the contract's examples (seam 3).
- [ ] Tried for real: the phone, on mobile data with Tailscale on, shows the list from this PC.
