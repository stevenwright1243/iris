# Bringing a PC program to the phone: how mobile novels did it

Mobile novels is a program on the PC: it shows a visual novel in a tall, phone-shaped window (the portrait) and reads the game's text off the screen. This note is the story of how it moved onto the phone, written down (the user's ask, 2026-12-12) as the way to do it again for another program. **Read it before making another PC program a guest page** (a window of its own inside Iris): everything that went wrong the first time is here, with how it was found. The decisions themselves are in [ADR 0005](adr/0005-mobile-novels-is-a-guest-page.md) and in mobile novels' own `getting-started.md` (Status) and `docs/phone.md`.

## The big picture

The program keeps running on the PC, where the game is. What moves to the phone is its **page**: the same web page its portrait window shows, now opened on the phone too. Only the game's picture is video; everything else (the text, the buttons, the themes) is the page itself, drawn by the phone.

```mermaid
flowchart LR
  subgraph PC
    game[The game]
    app[Mobile novels<br/>Electron app]
    server[Its page server<br/>port 4880]
    game -- "picture, text read off the screen" --> app
    app --> server
  end
  subgraph Phone
    iris[Iris: a row, and a<br/>full-screen WebView]
    chrome[Or the phone's Chrome]
  end
  server -- "the page, and window.vn<br/>messages (WebSocket)" --> iris
  server -- "the same" --> chrome
  app -- "the game's picture<br/>(WebRTC)" --> iris
  iris -- "Start / Stop<br/>(npm run start:phone)" --> app
```

All of it travels over Tailscale, so it works away from home (5G) as well as on the Wi-Fi.

## The road there

1. **First, streaming a window (Apollo and Artemis).** The portrait was moved onto a virtual display the phone's size and streamed to the phone as video. It worked, but a video can't reflow, and the user's must-have was Android split screen. It also needed a pile of fixes on the PC: parking the mouse cursor, hiding a taskbar a swipe could summon, keeping other windows off that display.
2. **Then, the page itself on the phone (decided 2026-12-04).** Instead of a video of the window, the window's own page opens on the phone. An LLM council and research backed this over rebuilding the screens in Kotlin: the page and its themes are reused as they are, and a change is a page reload rather than a new APK.
3. **One app, two hosts (2026-12-12).** Rather than copying mobile novels into Iris (as Hermit Purple was), it stays its own app and knows nothing about Iris. Its page opens either in the phone's Chrome (the portable version, for sharing with a friend) or inside Iris. Iris only hosts it.

## The pieces

**On the PC, the program serves its own page** (mobile novels' `src/phone-page.ts`). Started with `npm run start:phone`, it runs a small web server on port 4880 that:

- sends the page's files;
- carries the page's calls to the app over a WebSocket. In the PC's windows these go through Electron (`window.vn`); on the phone the same calls travel over the socket instead, so the page's code doesn't change. Only a fixed list of calls is allowed from the phone;
- lets in only this PC and the user's own phones (asked of Tailscale), and only when the request names the PC by its own names.

**The picture is sent by WebRTC**, the browser's own live-video connection, from the PC's portrait window to each phone page (stage 1b). The settings are the ones Iris's picture trial found worked from this PC to this phone (2026-12-03). The game's text isn't video: it's read on the PC and sent as text, so it stays sharp and reflows.

**Iris hosts the page** ([ADR 0005](adr/0005-mobile-novels-is-a-guest-page.md), "How Iris hosts it"). Mobile novels is one of Iris's projects with `guestPage: true`, which gives it:

- a row of its own on the phone's main screen (live state, Start, Stop), so the user can start the program on the PC from the phone;
- a tap that opens the page in a full-screen WebView: status and navigation bars hidden, the screen kept awake, a muted video allowed to play, and "Opening…" with retries until the page answers.

Iris adds nothing to the page: no bridge into it, no novel features. Whatever the page needs is built in mobile novels and must work the same in Chrome.

## What it took on the PC (2026-12-12)

The first tries from the phone sat on "Opening Mobile novels…". Two things were in the way:

- **Windows Firewall.** The program runs its own copy of Electron, not Iris's, and Iris starts it hidden, so Windows never showed its "allow access?" alert and dropped the phone's connections without a word. The fix was a rule for that program's `electron.exe` on its port, from Tailscale's addresses, on both the Private and Public profiles (Private alone still got dropped). Found with Windows' own tools: `pktmon` showed the phone's connections arriving and being dropped, and `netsh wfp show netevents` named the filter dropping them.
- **The PC's name.** The address Iris opens uses the PC's full Tailscale name (`hyte.<tailnet>.ts.net`), the same one the phone uses to reach Iris, rather than the short `hyte`.

## What it took in Iris on the phone (2026-12-12)

Once the page reached the phone, three things went wrong that only happened inside Iris: the page worked in the phone's Chrome all along. Each is fixed in Iris's guest page screen for every guest page, so a new program gets the fixes for free, but they're the first suspects if something like them comes back.

- **No word while it hung** (phone app 1.0.2). A connection the firewall drops gets no answer, and the WebView waits minutes before calling it an error, so the screen just said "Opening…". After 10 s it now says the PC hasn't answered and points at the firewall.
- **The page squashed into a strip** (1.0.5). The WebView was added without saying how big it is, so Android made it "as big as its content", and the page's idea of the screen's height (CSS `100vh`, `100dvh`) came out as 0. Mobile novels' Menus sheet, sized by that height, was a few pixels tall. The WebView now fills its space; `GuestPageScreenTest` (run on the emulator) checks the page sees the WebView's whole height.
- **No picture on Wi-Fi** (1.0.6). Android 17 blocks an app from devices on the phone's own Wi-Fi unless the user allows **Nearby devices** (`ACCESS_LOCAL_NETWORK`), and a WebView has its app's answer. The page's live video (WebRTC) also tries the PC's Wi-Fi address, and with that refused it got no picture at all. It worked on 5G (where the PC isn't on the local network) and in Chrome (which has the permission). Iris now asks for it when a guest page opens; refused, the page says what that costs. The user allows it once per phone. Found by the mobile novels thread over adb: `adb shell appops get io.github.stevenwright1243.iris` showed `ACCESS_LOCAL_NETWORK` rejected moments before.

- **Everything 1.3–2× too big** (1.0.7). Mobile novels' page asks to be laid out 1080 CSS px wide and scaled to fit (`<meta name="viewport" content="width=1080">`), as Apollo's display was, since its sizes were tuned that way. Chrome honours the tag; a WebView ignores it unless `useWideViewPort` and `loadWithOverviewMode` are on, so the page was laid out at the phone's own width (about 400 px) and its minimum sizes took over. Both are on now, as in Chrome; `GuestPageScreenTest` checks a page asking for 1080 gets it.

And two asked for by the user: the phone's status bar and navigation bar are hidden while a guest page shows (1.0.3, 1.0.4; a swipe from the edge brings them back for a moment).

## When something goes wrong: symptoms and causes

The rule that found every one of these: **if it works in the phone's Chrome but not in Iris, the difference is Iris** (the WebView hosting it), not the page. Compare the two before changing the page, which must stay the same in Chrome.

| What the user sees                                               | Likely cause                                                                                   | Where to look                                                                               |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| "Opening…", then "No answer from the PC yet"                     | Windows Firewall dropping the program (no rule, or Private only), or the program isn't running | `pktmon`, `netsh wfp show netevents`; [ADR 0005](adr/0005-mobile-novels-is-a-guest-page.md) |
| "It answered 403"                                                | The program's page server doesn't let in this name or this phone                               | The program's server; the web address must use the PC's full Tailscale name                 |
| The page's layout is wrong only inside Iris (squashed, cut off)  | How the WebView is sized or where the bars and insets are                                      | `GuestPageScreen.kt`, `GuestPageScreenTest` on the emulator                                 |
| Works on mobile data and in Chrome, but not on Wi-Fi inside Iris | Nearby devices not allowed (Android 17's local network permission)                             | Settings › Apps › Iris › Permissions › Nearby devices; `appops get` as above                |
| Works in Chrome, fails inside Iris in any other way              | Something else the WebView doesn't give a page that Chrome does (a permission, a setting)      | Compare the two; Android's docs for WebView                                                 |

Seeing inside the page on the phone: since phone app 1.0.8, with the phone connected by adb (its Wireless debugging on, paired with the PC), the PC's Chrome shows the page at `chrome://inspect`: its console, errors, network, and WebRTC's `getStats` from the console. The Wi-Fi picture hunt took hours partly because none of that could be seen. Turn Wireless debugging off again after.

Trying a fix: run `GuestPageScreenTest` on the emulator (`medium_phone`, Android 17), never on the USB device `cm01_se` (the TRYX screen in the PC case, not a phone), and never by driving the user's real running app. Then a new APK by Taildrop for the user to try.

## Still to come

Mobile novels' stages, each tried on the phone: 1c sound; reading the game's text moved from the portrait window to a hidden window on the PC (stage 2); the `window.vn` calls written down as a contract; then Apollo's parts taken out. Later, the portable version: a zip a friend can run, on the PC alone or with their phone. The picture inside Iris may one day come from Iris's own picture helper instead.

## Doing it again for another program

1. Give the program a page that works in a phone's browser, and a small server for it on a port of its own, letting in only the user's devices.
2. Keep what only the PC can do (capturing a window, reading the screen) on the PC; send text as text and only pictures as video.
3. Add it to Iris as a project with a start command, its web address (the PC's full Tailscale name) and `guestPage: true`: no new Iris code is needed.
4. Add a firewall rule for the program's own executable on its port (Tailscale's addresses, Private and Public), since Iris starts it hidden and Windows won't ask.
5. Try it first in the phone's Chrome, then from Iris's row, on the Wi-Fi and on mobile data: the two take different routes. The first time any guest page opens, Iris asks for Nearby devices; the answer is Allow.
6. If it fails only inside Iris, go through the table above before changing the program's page.
