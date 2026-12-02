# 11: Tray, settings window, and picking the phone

**What to build:** the PC app shows a tray icon that says whether it's listening, waiting for Tailscale, or has the phone connected, with a menu to open the settings window, open the data folder, and quit. In the settings window the user picks which device is their phone from the tailnet's devices, replacing the hand-edited setting. Only the PC can change that. If Tailscale isn't up when the PC app starts, it waits and starts listening once it is. Parent spec: [spec.md](../spec.md) (tray and settings window).

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** ready-for-agent

- [ ] The tray icon is drawn from pixels as in Hermit Purple; its tooltip shows listening / waiting for Tailscale / phone connected, and changes as that does.
- [ ] The tray menu opens the settings window, opens the data folder, and quits.
- [ ] The settings window reaches Iris core only through a preload bridge that exposes the same commands and change events as the API (no logic of its own in the window).
- [ ] The real Windows port lists the tailnet's devices; the settings window shows them and saves the chosen phone's stable device id and name.
- [ ] Any attempt to change the allowed phone through the PC app's server is refused; a server test covers it.
- [ ] When the allowed phone changes, WebSockets already open from any other device are closed (today each is checked only when it opens; found in ticket 04's review); a server test covers it.
- [ ] If Tailscale isn't up at start, the PC app retries binding until it can, and the tray says so; a test with the fake port covers the retry.
- [ ] Tried for real: pick the phone in the settings window, and the phone app connects; quit Tailscale and the tray says waiting, start it and the phone app reconnects.

## Comments

**2026-12-02, open question from the architecture review after ticket 04 (not decided: put it to the user before starting).** The retry this ticket must test lives in `pc/src/main.ts`, which imports Electron, so no test can load it; and `startServer` is handed a host and a port its caller works out from the same Iris core and Windows port it also passes. The candidate: the PC app's server owns its listening (finding the Tailscale address, binding, retrying, and the status the tray shows), taking only Iris core and the Windows port. That makes the retry testable with the fake port, and gives "listens only on the Tailscale address" a test.

**Decided by the user (2026-12-02): yes, the server owns its listening** (finding the Tailscale address, binding, retrying, and the status the tray shows), taking only Iris core and the Windows port; the retry and the address rule are tested with the fake port.
