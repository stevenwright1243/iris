# 14: A connection that copes on the phone

**What to build:** the phone app keeps working as the network changes: it reconnects by itself when Wi-Fi turns to mobile data or Tailscale reconnects, re-reads the full state each time, and says plainly when it can't reach the PC (and since when), when the PC app refused it, or when the two halves' versions don't match. It connects only while it's on screen. Parent spec: [spec.md](../spec.md) (PC link).

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** ready-for-agent

- [ ] The PC link pings the WebSocket every 20 seconds or so, notices a dead connection, and reconnects with backoff, re-reading the full state on every reconnect.
- [ ] The PC link's state stream covers connecting, connected, refused, version mismatch, and unreachable since a time.
- [ ] The phone app connects when it comes to the front and closes the connection when it goes to the background.
- [ ] The projects screen shows a banner for unreachable (with since when) and keeps the last known list greyed; refused and version mismatch each get their own plain message.
- [ ] Contract examples exist for a version mismatch; the PC app reports its protocol version and both sides parse the examples.
- [ ] State holder tests with the fake PC link cover a drop and reconnect with a changed state, refused, version mismatch, and unreachable.
- [ ] Tried for real: switch the phone from Wi-Fi to mobile data with the app open and watch it reconnect; turn Tailscale off on the phone and see the banner.
