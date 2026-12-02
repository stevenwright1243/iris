# 14: A connection that copes on the phone

**What to build:** the phone app keeps working as the network changes: it reconnects by itself when Wi-Fi turns to mobile data or Tailscale reconnects, re-reads the full state each time, and says plainly when it can't reach the PC (and since when), when the PC app refused it, or when the two halves' versions don't match. It connects only while it's on screen. Parent spec: [spec.md](../spec.md) (PC link).

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** built (2026-12-02); waiting on the user's trial on the phone

- [x] The PC link pings the WebSocket every 20 seconds or so, notices a dead connection, and reconnects with backoff, re-reading the full state on every reconnect.
- [x] The PC link's state stream covers connecting, connected, refused, version mismatch, and unreachable since a time.
- [x] The phone app connects when it comes to the front and closes the connection when it goes to the background.
- [x] The projects screen shows a banner for unreachable (with since when) and keeps the last known list greyed; refused and version mismatch each get their own plain message.
- [x] Contract examples exist for a version mismatch; the PC app reports its protocol version and both sides parse the examples.
- [x] State holder tests with the fake PC link cover a drop and reconnect with a changed state, refused, version mismatch, and unreachable.
- [ ] Tried for real: switch the phone from Wi-Fi to mobile data with the app open and watch it reconnect; turn Tailscale off on the phone and see the banner.

## Built (2026-12-02)

- **The seam, as decided below:** `PcTransport` (PcTransport.kt) only moves bytes: `GET /state`, following `/live`, `POST /commands`. The real one, `KtorPcTransport`, is Ktor on OkHttp, with OkHttp pinging the WebSocket every 20 s (an unanswered ping fails it). `pcConnection` (PcConnection.kt) decides: connecting at first; connected with each full state; refused; version mismatch; unreachable since the first failure in a row (the time stays put across retries). It tries again after every failure or drop, waiting 1 s and doubling up to 15 s, back to 1 s only after a connection that lasted 30 s (so a PC app that drops each connection at once still gets the longer waits), and every try re-reads the full state. An error answer other than a refusal counts as out of reach. `RealPcLink` (was `KtorPcLink`) is the address plus those two. The spec's Testing Decisions gain seam 5.
- **The version check** reads only `type` and `protocolVersion` (`protocolVersionOf`, Contract.kt), so a full state too different to read still says "update needed". A PC app updated while connected ends the live connection with the mismatch. New example: `contract/full-state-newer-version.json` (protocol 2); the PC's test checks its own example says `PROTOCOL_VERSION` and the newer one more.
- **The projects screen:** while the PC is out of reach after a list has come, the last list stays, half see-through with nothing to tap, under a banner "Can't reach the PC since 14:32..."; Add and Open Artemis hide. With no list yet, a message with since when and why. Refused keeps the PC app's own words (they say to pick the phone in the PC app's settings); a version mismatch says which half to update (the one with the lower version).
- **Front and background:** already so from ticket 04: the screen collects only while started, and the link stays open 5 s after (so a rotation doesn't reconnect), then closes.
- The last list known is forgotten at every fresh connect (`Connecting`), so after the PC's address changes the old PC's list never shows.
- Tests: 10 for the decisions (seam 5), 4 new state holder tests. Phone app 0.9.0 (versionCode 11).
- Not done: reconnecting at once when Android reports a new network (it waits for the ping to fail, up to about 40 s, then the backoff); the first retry after a drop waits 1 s. "Since" is when the failure was noticed, up to about 40 s after the PC was last heard from on a dead network.
- To check on the phone: that an unanswered ping really ends the connection with an error (Ktor on OkHttp), not a quiet close; either way the phone reconnects, only the reason shown differs.

## Comments

**2026-12-02, open question from the architecture review after ticket 04 (not decided: put it to the user before starting).** The real PC link (`KtorPcLink`) has no test: seam 3's fake replaces all of it, so this ticket's "drop and reconnect" tests would exercise only the fake, while the pings, backoff and version check land in untested code. The candidate: a seam inside the PC link between what it decides (which state when, retry and backoff, the version check, unreachable since) and how the bytes travel, with two adapters (Ktor in the app, a scripted one with a fake clock in tests). It adds a fifth test seam to the spec's four.

**Decided by the user (2026-12-02): yes, split it.** The PC link's decisions (which state when, retry and backoff, the version check, unreachable since) sit behind a seam, tested with a scripted transport and a fake clock; Ktor is the thin adapter in the app. The spec's Testing Decisions gain this fifth seam when the ticket is built.
