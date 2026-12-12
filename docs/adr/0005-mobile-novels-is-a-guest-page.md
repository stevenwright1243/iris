# Mobile novels is a guest page in Iris, not part of it

Mobile novels (`C:\AI\projects\mobile novels`, its own repo) turns a PC visual novel into a phone-shaped reading page. It is leaving Apollo and Artemis: its own web page (the phone page) opens on the phone, talking to its PC app through its `window.vn` messages over a WebSocket, first in the phone's Chrome and then inside Iris. The user also wants a portable version a friend can run without Iris. On 2026-12-12 the user settled the shape: one app, two hosts.

Mobile novels stays its own app and repo, and knows nothing about Iris. Iris hosts its page: a screen in the phone app that shows the page in a WebView, behind Iris's Tailscale and allowed-phone check, with the Start/Stop that Iris's projects already have. This is the "second page" ADR 0004 left open, but it is not shaped like Hermit Purple: it uses almost nothing of Iris, so the seam between them is narrow and real (mobile novels' `window.vn` messages), with two hosts on the other side of it (Chrome and Iris).

## Considered options

- **Port mobile novels into Iris, as Hermit Purple was** (ADR 0004), and keep a standalone copy for sharing: rejected. Every fix to the reader, the profiles or the themes would be made twice, and the copies would drift.
- **Rebuild its screens natively in Kotlin inside Iris**: rejected in mobile novels' own planning (2026-12-04) for the web page, which reuses the page and its themes as they are and changes without a new APK.

## Consequences

- Novel features are built in mobile novels. Iris's part is the host screen and its link to the PC app's page, nothing about novels.
- Mobile novels writes its `window.vn` messages down as a contract before Iris's picture helper ever speaks to the page, so a change there can't silently break Iris. Hosting the page needs none: Iris never speaks `window.vn` (brought forward on 2026-12-12, below, so the user could try the page from the phone alone).
- The picture may later come from Iris's Rust picture helper when shown in Iris (taught to capture one window); the portable version keeps sending its own from Electron.
- The portable version (the PC alone, or its page over Wi-Fi or Tailscale) is mobile novels' own work, later; it doesn't involve Iris.

## How Iris hosts it (2026-12-12)

The host screen was brought forward so the user could try the phone page from the phone alone, before the picture and sound reach it. The user chose a row of its own on the main screen with live state, Start/Stop and Open, Open showing the page inside Iris (not a row opening Chrome, nor a plain project in the list). How it's put together, with mobile novels' portable version in mind:

- **It's a project underneath.** Mobile novels is an ordinary entry in the PC app's `projects` (folder `C:\AI\projects\mobile novels`, command `npm run start:phone`, web address `http://hyte:4880/`), so Start, Stop, the running state and failures are the projects' own, unchanged. One setting, `guestPage: true`, set by hand in `settings.json` (an edit from the phone or the settings window keeps it), makes it a **guest page**: the full state carries it, and the phone app takes it out of the plain list.
- **The row** (`ui/projects/GuestPageBanner.kt`) is a `BannerRow` like T3 Code's and Hermit Purple's, under Hermit Purple's: the project's name, its state, Start or Stop, and a tap opens the page while it's running. Stop asks first, since the PC's mobile novels windows are asked to close and then ended after about 5 s: an unsaved edit waiting on mobile novels' Save dialog is lost. Its look (a web-page icon on teal) says nothing about novels, so another guest page would get the same row.
- **The screen** (`ui/guestpage/GuestPageScreen.kt`) is a WebView on the project's web address, with JavaScript, the page's storage and muted autoplay on, and the screen kept awake while it shows. Until the page answers (Electron Forge still starting) it says so and tries again every 3 s; links to other sites open in the browser. The address names the PC as `hyte`, which both Iris's plain-http rule (`network_security_config.xml`) and mobile novels' own Host check accept.
- **Windows Firewall** must let the phone in: mobile novels runs its own `electron.exe` (in its `node_modules`), not Iris's, so Iris's rules don't cover it. Started hidden by Iris, it never showed Windows' "allow access?" alert, so the phone's connections were dropped silently and the screen sat on "Opening…" (the user's first try, 2026-12-12). The rule added then, with the user's go-ahead: "Mobile novels phone page (Iris)", inbound, that `electron.exe` only, TCP 4880, Private profile (the Tailscale network's). A fresh clone of mobile novels in another folder needs it again. Since then the screen says after 10 s that the PC hasn't answered and the firewall may be why.
- **Iris adds nothing to the page**: no JavaScript bridge, no novel features. Whatever the page needs is built in mobile novels and must work the same in Chrome; if it ever wants something only a host can give, it feature-detects it. So the portable version is unaffected by any of this.
- **Not a plugin system** (ADR 0004's seam-with-one-adapter point): a flag on a project and one generic screen. A second guest page would need nothing new.
