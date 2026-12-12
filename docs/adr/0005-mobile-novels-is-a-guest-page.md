# Mobile novels is a guest page in Iris, not part of it

Mobile novels (`C:\AI\projects\mobile novels`, its own repo) turns a PC visual novel into a phone-shaped reading page. It is leaving Apollo and Artemis: its own web page (the phone page) opens on the phone, talking to its PC app through its `window.vn` messages over a WebSocket, first in the phone's Chrome and then inside Iris. The user also wants a portable version a friend can run without Iris. On 2026-12-12 the user settled the shape: one app, two hosts.

Mobile novels stays its own app and repo, and knows nothing about Iris. Iris hosts its page: a screen in the phone app that shows the page in a WebView, behind Iris's Tailscale and allowed-phone check, with the Start/Stop that Iris's projects already have. This is the "second page" ADR 0004 left open, but it is not shaped like Hermit Purple: it uses almost nothing of Iris, so the seam between them is narrow and real (mobile novels' `window.vn` messages), with two hosts on the other side of it (Chrome and Iris).

## Considered options

- **Port mobile novels into Iris, as Hermit Purple was** (ADR 0004), and keep a standalone copy for sharing: rejected. Every fix to the reader, the profiles or the themes would be made twice, and the copies would drift.
- **Rebuild its screens natively in Kotlin inside Iris**: rejected in mobile novels' own planning (2026-12-04) for the web page, which reuses the page and its themes as they are and changes without a new APK.

## Consequences

- Novel features are built in mobile novels. Iris's part is the host screen and its link to the PC app's page, nothing about novels.
- Mobile novels writes its `window.vn` messages down as a contract before Iris shows the page, so a change there can't silently break the Iris screen.
- The picture may later come from Iris's Rust picture helper when shown in Iris (taught to capture one window); the portable version keeps sending its own from Electron.
- The portable version (the PC alone, or its page over Wi-Fi or Tailscale) is mobile novels' own work, later; it doesn't involve Iris.
