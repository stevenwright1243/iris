# 11: Tray, settings window, and picking the phone

**What to build:** the PC app shows a tray icon that says whether it's listening, waiting for Tailscale, or has the phone connected, with a menu to open the settings window, open the data folder, and quit. In the settings window the user picks which device is their phone from the tailnet's devices, replacing the hand-edited setting. Only the PC can change that. If Tailscale isn't up when the PC app starts, it waits and starts listening once it is. Parent spec: [spec.md](../spec.md) (tray and settings window).

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** built (2026-12-02); waiting on the user's trial with the phone

- [x] The tray icon is drawn from pixels as in Hermit Purple; its tooltip shows listening / waiting for Tailscale / phone connected, and changes as that does.
- [x] The tray menu opens the settings window, opens the data folder, and quits.
- [x] The settings window reaches Iris core only through a preload bridge that exposes the same commands and change events as the API (no logic of its own in the window).
- [x] The real Windows port lists the tailnet's devices; the settings window shows them and saves the chosen phone's stable device id and name.
- [x] Any attempt to change the allowed phone through the PC app's server is refused; a server test covers it.
- [x] When the allowed phone changes, WebSockets already open from any other device are closed (today each is checked only when it opens; found in ticket 04's review); a server test covers it.
- [x] If Tailscale isn't up at start, the PC app retries binding until it can, and the tray says so; a test with the fake port covers the retry.
- [ ] Tried for real: pick the phone in the settings window, and the phone app connects; quit Tailscale and the tray says waiting, start it and the phone app reconnects.

## Built (2026-12-02)

- **The server owns its listening** (`server.ts`, as decided below): `startServer` takes Iris core and the Windows port and returns at once. Every 5 s it asks for the PC's Tailscale address (`tailscale ip -4`); it listens there once there is one, and if the address goes away or changes it stops listening and starts afresh (so quitting Tailscale shows as waiting). Its status, `waitingForTailscale`, `cantListen` (port taken; the reason shown), `listening` or `phoneConnected` (the phone's WebSocket open), goes to the tray and the window.
- **Only the PC picks the phone:** the server has no command for it (one sent is a 400; an `allowedPhone` slipped into another command is ignored). The settings window's `setPhone` takes a device id and accepts only a device `tailscale status --json` lists now (its `ID` is the same stable id `whois` gives; the name saved is the MagicDNS short name, as whois gives). Iris core saves it through `saveOneChange` like every other change and tells `onPhoneChange` listeners, also when the file is edited by hand.
- **Open WebSockets of a device that's no longer the phone** are closed (code 1008), also one opened while the phone was being changed; it stops counting at once, and is cut off after a second if it doesn't answer.
- **The commands** are read and answered in `commands.ts`, shared by the server and the settings window's `send` call (`settings-window-calls.ts`). The bridge (`bridge.ts`, `preload.ts`) exposes those calls and three events (`onState`, `onStatus`, `onPhone`) as `window.iris`.
- **Tray** (`tray.ts`): a disc drawn from pixels, blue-violet while reachable and grey otherwise; tooltip "Iris" and the status; a click opens the settings window; menu Settings, Open data folder, Quit Iris. Closing the window leaves Iris in the tray. The window still opens at every start until ticket 13's `--hidden`.
- **Settings window** (`index.html`, `settings-window.ts`): the status, the phone, and the tailnet's devices (name, short name, OS, online) each with "This is my phone"; Refresh, and a fresh list when Tailscale comes up.
- Found while trying it: main asked for `preload.js`, but Forge's Vite plugin builds `preload.cjs`, so no preload had ever loaded (the placeholder exposed nothing, so nobody noticed).
- Tried on this PC with a scratch data folder: it listened on the Tailscale address, listed the real tailnet, and picking the S24+ saved it and updated the window. Not tried: with the phone app, quitting Tailscale, the tray menu.
- Not done (light testing): a test that it listens only on the Tailscale address (the decision below mentions one), a test of a bind failing then succeeding, and a smoke test of the real port's device list.

## Comments

**2026-12-02, open question from the architecture review after ticket 04 (not decided: put it to the user before starting).** The retry this ticket must test lives in `pc/src/main.ts`, which imports Electron, so no test can load it; and `startServer` is handed a host and a port its caller works out from the same Iris core and Windows port it also passes. The candidate: the PC app's server owns its listening (finding the Tailscale address, binding, retrying, and the status the tray shows), taking only Iris core and the Windows port. That makes the retry testable with the fake port, and gives "listens only on the Tailscale address" a test.

**Decided by the user (2026-12-02): yes, the server owns its listening** (finding the Tailscale address, binding, retrying, and the status the tray shows), taking only Iris core and the Windows port; the retry and the address rule are tested with the fake port.
