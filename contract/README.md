# The contract

What the PC app and the phone app exchange, shown by example. Each side has
its own hand-written types (`pc/src/contract.ts`; the phone app's
`data/Contract.kt`), and both sides' tests read these files, so a change one
side makes and the other doesn't follow fails a check.

Every message is a JSON object tagged with a `type` field, except the
routes for programs on this PC (below).

## Agent settings

The allowed phone sends `get-agent-settings.json` to `POST /commands` when
the picker opens. The reply (`agent-settings.json`) contains global roles,
the settings revision and the engine catalog. A missing `local` means no
model is selected. An unreachable engine may list installed models. If
discovery fails, `catalogUnavailable` is true and hosted roles still work.

For a project, send a `projectId` returned by the PC on reads and writes.
The ID binds a local T3 project to its workspace root. Omit it for global
defaults. `overrides` identifies roles set at the selected project. A task
choice takes priority. The picker shows preferences for future runs.

`set-agent.json` supplies a hosted provider, model and effort from `hosted`.
The PC rereads T3 on Apply. Retained, unauthenticated or stale catalogs
(older than 30 minutes) cannot authorize a change. Only Codex has an effort
adapter. Other providers use `default`. `inherit` follows the parent and
`clear` removes one project override. `select-local-ai.json` requires an
online engine and a listed model. `unselect` clears that pair.

The PC previews, applies and verifies a single change using the original
revision through `C:\AI\agent-config\routing.py`. A stale revision or choice
gives 409 `agentConflict`. An unconfirmed change gives 503 `agentUnavailable`.
Refresh after errors. Earlier clients' implicit high and low choices are
rejected. No command here starts a model or changes a running chat.

`get-skills.json` requests a local folder inventory (`agent-skills.json`).
Manual skills require explicit invocation. Parked workflows stay inactive.
Only `set-collection.json` changes a project junction, using the skill
inventory revision. The PC checks the preview and rereads the result.
Disable reverses Enable. Neither operation edits source skills.

## Protocol version

`1`. It's in every full state (`protocolVersion`); raise it when a change
means an older phone app or PC app can no longer understand the other. A
phone app that gets a full state with another version says the two need
updating (which one: the one with the lower version) instead of showing it,
and reads only `type` and `protocolVersion` to tell, so it can say so
whatever else has changed.

## How the phone app reaches the PC app

Plain HTTP and a WebSocket on the PC's Tailscale address, port `4870` by
default (the PC app's `port` setting). Tailscale's WireGuard encrypts the
traffic. Every request and WebSocket upgrade is refused (HTTP 403, with
`refused.json`'s body) unless Tailscale says it comes from the allowed phone.
One with an `Origin` header is refused the same way, whatever device it
comes from: a browser adds that header to what a web page sends, and a page
open on the phone calls from the phone's own address. So the phone app must
never send an `Origin`.

- `GET /state`: the full state (`full-state.json`).
- `GET /shortcuts/<id>/icon`: a shortcut's icon, a PNG 256 pixels square
  (made by the PC app from the `.ico`, `.exe`, `.dll` or `.png` the
  shortcut names), for one whose full state has an `icon`; 404 otherwise.
  The `icon` in the full state is a tag that changes with the icon's file,
  which a phone app adds as `?v=<tag>` so a changed icon is fetched again.
- `/live` (WebSocket): sends the full state as soon as it opens, and again
  every time it changes. Whole states, not differences.
- `POST /commands`: a command as JSON (`shortcut.json`, `set-thread-watch.json`, `settle-thread.json`, `close-app.json`, `one-tab.json`, `start.json`, `stop.json`,
  `add-project.json`, `add-project-folder.json`, `remove-project-folder.json`,
  `edit-project.json`, `reorder-projects.json`, `remove-project.json`,
  `hide-folder.json`, `show-folder.json`, `scan.json`, `list-folder.json`). Answered with the new full state (HTTP 200), which every open
  WebSocket has been sent by then; a scan instead with the candidates
  (`candidates.json`), and listFolder with the folder listing
  (`folder-listing.json`). Or with an error: 400 `badRequest` (not a command,
  or sent without `Content-Type: application/json`, which the phone app
  always sends and a web page's form can't),
  404 `unknownProject` (including a reorder naming one), 409
  `alreadyRunning` (Start on a project running, starting or stopping), 409 `notRunning` (Stop on a project that isn't
  running), 400 `badCommand` (a project or project folder that can't be
  added or removed as asked: no command, a folder that isn't a full path or
  doesn't exist, a folder that's already a project or project folder; a
  folder that can't be listed),
  409 `settingsBusy` (the settings file is mid-edit on the PC), 500
  `saveFailed` (the settings couldn't be saved, or a list in them was
  edited into something else), 404 `unknownShortcut`, 409 `shortcutBusy`
  (a tap on a shortcut still busy with the last one), 409 `settleFailed`
  (T3 Code wouldn't settle the thread, or couldn't be asked; its own words
  when it said why). Stop answers at once
  with the project stopping; it shows stopped once it's gone.
- `POST /phone-log`: the phone app's diagnostics (`phone-log.json`), sent
  only while its Settings' "Send diagnostics to the PC" is on, a second's
  lines at a time; JSON only, as commands are. The PC app adds each line to
  `phone-log.txt` in its data folder and answers 204, or 400 `badRequest`
  for anything else.

## Routes for programs on this PC

For programs on the PC itself, not the phone: Mobile Novels' main process
reads the active monitor and switches it, so a visual novel it launches
opens on the HP. The phone app never calls them, so its `data/Contract.kt`
has none of this; their examples are in `pc/`, which its tests don't read.

- **Loopback only.** The PC app serves them on a listener of their own at
  `http://127.0.0.1:4870` (the same port, its `port` setting), from the
  moment it starts, whether or not Tailscale is up. Call `127.0.0.1`, not
  `localhost`, which may be looked up as `::1` first. If the port is taken,
  the PC app logs it and goes on without this listener. The phone's
  listener doesn't serve them: `/pc/...` there gets a 403 like any other
  address from any device but the allowed phone, and a 404 from it.
- **No `Origin`.** A web page in a browser on the PC can call loopback too,
  so anything with an `Origin` header is refused (403, `refused.json`'s
  body). Call from a main process (Node's `fetch` or `http`), never from a
  page. A POST must say `Content-Type: application/json`, or it's refused
  the same way, since a page's form can post without an `Origin`.
- `GET /pc/active-monitor`: the active monitor, `lg` or `hp`
  (`pc/active-monitor.json`).
- `POST /pc/active-monitor` with `pc/set-active-monitor.json`: makes that
  monitor active through the same switch as the picture's and the home
  grid's, in the clicks' queue: a viewer is told (a notice if it went
  wrong, then `activeMonitor`) and its picture follows, as does the home
  grid's tile. Answered once the switch is done, with the active monitor
  then: `pc/active-monitor-changed.json`, or `changed` false with
  `problem`, the notice the user was shown, when it couldn't switch
  (`pc/active-monitor-failed.json`). Asking for the one active already:
  `changed` false and no `problem`. A body that isn't one of the two
  monitors gets 400 `badRequest`.
- Anything else on this listener gets 404 `notFound`.

## Dictation: `/dictate`

A WebSocket, let in only for the allowed phone like `/live`, for one
dictation: what the user says on the phone, turned into text on the PC.

- The phone app opens it as the user starts to speak and sends their speech
  as it comes, in binary messages of any size: 16-bit little-endian PCM,
  one channel, 16,000 samples a second. Then `dictation-end.json`.
- The PC app answers once and closes it: the text (`dictation-text.json`;
  an empty `text` when it heard no words, `pressEnter` when the user ended
  with "press enter"), or why not (`dictation-failed.json`).
- Closing it before the end drops the dictation. Nothing said is kept on
  the PC.
- The user's own words, for dictation to get right, are the full state's
  `dictationWords` (left out while there are none), set by
  `set-dictation-words.json` on `/commands`. Each is a line: the word as
  the user writes it, alone ("Tailscale") or with what dictation writes in
  its place after an equals sign, commas between ("Melo = mellow, mello"),
  which is swapped for the word wherever it's heard.
  `add-dictation-word.json` adds one word (its `heard` may be left out) and
  keeps the rest: to the word's line if it has one, and `heard` is taken
  from any other word's. Answered with the new full state, or 400
  `badCommand` (no word; an equals sign, comma or line break in either).
- The style it's written in is the full state's `dictationStyle`
  (`casual`, `veryCasual`; left out while it's `formal`), set by
  `set-dictation-style.json`.

## The picture: `/picture`

A WebSocket, let in only for the allowed phone like `/live`, that sets up
the picture: the LG's screen and the PC's sound, which the PC app sends by
WebRTC straight to the phone app (ADR 0002). Only WebRTC's set-up, the LG's
size, and the viewer's clicks and keys travel over the WebSocket.

- **One viewer at a time.** Opening `/picture` makes the phone app the
  viewer, in place of any other, which is closed with code `4000`
  ("replaced"). A phone app closed that way stays off rather than
  reconnecting, or two viewers would take turns forever. The PC app
  captures only while there's a viewer, and stops when it leaves.
- **The set-up.** The PC app opens with an offer (`picture-offer.json`); the
  phone app sets it, answers (`picture-answer.json`), and both send their
  addresses as they find them (`picture-candidate.json`, either way). The
  phone app asks for stereo sound in its own answer, before using it:
  `stereo=1;sprop-stereo=1;maxaveragebitrate=510000` on the Opus line
  (asking only in the PC's copy plays mono). The picture is H.264; the sound
  Opus, in a stream of its own, so the picture isn't held back to keep the
  sound in step.
- **The picture is the whole LG**, at its own size up to 4096 pixels
  across (the widest NVIDIA's H.264 encoder takes; a 5K2K LG goes at 4096 x
  1728), at a steady 60 frames a second (the last frame again while the LG
  is still). The phone app zooms and moves its own view of it, so the view
  never travels; an older phone app's `view` message is ignored. While the
  HP is the active monitor (below) it's the whole HP instead, and "the LG"
  below means the HP: the clicks' fractions are of it, and the window
  buttons place windows on it.
- **Clicks and keys**, from the viewer, done on the PC as the real mouse
  and keyboard would, one at a time in the order sent:
  - `picture-click.json`: a click on the LG, `left` (a tap on the picture)
    or `right` (a long press), at `x` and `y`, fractions (0 to 1) of the
    whole LG from its top left. The phone app works them out from the view
    it shows; the PC app turns them into the LG's real pixels as it is at
    that moment.
  - `picture-hover.json`: hover mode's tap: the cursor moved to `x`, `y`
    on the LG (fractions), with no click, so hover effects show.
    `{"type":"parkCursor"}` (hover mode turned off) moves it, 5 s later
    whatever happens meanwhile, to the middle of the PC's other monitor
    (the biggest that isn't the LG: the HP).
  - `picture-text.json`: text for the program with keyboard focus (any
    language, emoji too).
  - `picture-key.json`: `enter` or `backspace`, or one of
    the keys bar's (`esc`, `tab`, `delete`, the arrows `left`, `up`,
    `right`, `down`, `home`, `end`, `pageUp`, `pageDown`, `insert`,
    `printScreen`, `pause`, `f1` to `f12`, and `volumeUp`, `volumeDown`
    and `volumeMute`: not keys but the app in focus's own level and mute
    in Windows' volume mixer, 5% a press, never the PC's master volume,
    each answered with a notice of its level), pressed `times` times (1 to
    200).
  - `picture-shortcut.json`: a shortcut of the keys bar: `copy`, `cut`,
    `paste`, `undo`, `redo`, `selectAll`, `save`, `find`, `refresh` (F5),
    `fullScreen` (F11), `newTab`, `closeTab`, `reopenTab`, `switchWindow`
    (Alt+Tab), `closeWindow` (Alt+F4), `fileExplorer` (Win+E),
    `playPause` (for the app in focus only: VLC through its remote
    control's `pause`, any other app through its own Windows media
    session, Chrome with none by YouTube's K; otherwise a notice),
    `back5`, `forward5`, `restart` and `nextMedia` (the skip buttons, the
    last two by holding the first two, for the app in focus only: VLC
    through its remote control's 5 s jump hotkeys, `seek 0` and `next`,
    with a notice if it isn't answering; any other app by YouTube's keys,
    Left, Right, Home and Shift+N, but `restart` through its media session
    if it can, and `nextMedia` by Crunchyroll's own Next Episode button or,
    outside a web browser, its media session, with a notice if there's
    nothing next), `skipIntro` (play/pause held, for the app in focus
    only: VLC's next chapter, Crunchyroll's own Skip Intro while it shows;
    otherwise a notice),
    `taskManager` (Ctrl+Shift+Esc), `screenshot` (Win+Shift+S); and two the
    PC app does itself: `showLgDesktop` (the programs' windows on the LG
    minimized; the next time, those brought back) and `closeExplorer`
    (every File Explorer window asked to close, with a notice saying how
    many).
  - `picture-modifier.json`: a tap on a sticky modifier (`shift`, `ctrl`,
    `alt`, `win`): on for the next key, shortcut, click, drag or scroll
    (`once`), then off; a second tap within 400 ms locks it (held down on
    the PC until tapped off); a tap on one that's on turns it off. The PC
    app sends each one's state (`picture-modifiers.json`) whenever one
    changes, and lets go of them all for a new viewer, when the viewer
    leaves, and after 2 minutes on with nothing pressed.
    `{"type":"holdModifier","modifier":"shift","held":true}` (the zoom
    pad's click-mode button: Shift or Ctrl held) holds one down, locked,
    or (`held` false) lets it go, whatever its state was.
  - `picture-scroll.json`: the zoom pad's scroll buttons: the mouse wheel
    turned `notches` notches (1 to 10 either way, positive up) at `x`, `y`
    on the LG (fractions), where the phone app says (the user's last aim if
    in view, else the view's middle).
  - `picture-drag.json`: drag mode: the left button goes down at the
    `start`, the cursor follows each `move` (which skip the queue), and the
    button comes up at the `end`. A drag holds the queue until its end; one
    that hears nothing for a minute, or whose viewer leaves, is let go
    where it is, so the button is never left held.
- **The LG's resolution.** `picture-lg.json` tells the viewer the LG's
  size in real pixels, first when it joins and again after a change, so
  the zoom pad lights the button it's at. `picture-lg-resolution.json`
  (from the viewer, in the clicks' queue) sets the LG to `4k` (3840 x 2160)
  or `5k2k` (5120 x 2160), both at 165 Hz, as Windows' Display settings
  would (saved); nothing happens if it's there already. Once the LG has
  it, the PC app tells the new size and starts the picture afresh, captured
  at that size (a new offer). If Windows won't, the viewer gets
  `picture-lg-failed.json` (code `lgResolutionFailed`) and the picture goes
  on as it was.
- **The active monitor** (the quadrant row's monitor switch): the LG or
  the HP (the PC's other monitor). The picture shows the active monitor,
  clicks, drags and scrolls land on it (their fractions are of it), and
  the LG's apps' window buttons (quadrant buttons, Place all, Fill, the
  whole-LG button, `askLgFullScreen`, `askFocusedWindow`, Show desktop)
  act on it; `parkCursor` parks on the other monitor.
  `picture-set-active-monitor.json` (from the viewer, in the clicks' queue,
  all of it one step) with `monitor` `hp`: the HP turned to landscape if
  it's portrait (its right edge kept against the LG's left), then
  `picture-lg.json` gives the HP's size and the picture starts afresh on it
  (a new offer). `lg`: the HP as it was, and the picture on the LG. No
  window moves either way. Asking for the one that's active already changes
  nothing. Each is answered with `picture-active-monitor.json` (which is
  active), after a notice if Windows wouldn't turn the HP (the active
  monitor then stays as it was). While a viewer views with the HP active,
  the LG stays at (or goes back to) 5K2K rather than 4K (below), and goes
  to 4K again when the LG is active. It's kept in the PC app's settings,
  so it outlasts a dropped phone or a PC app restart: a viewer that joins
  while the HP is active hears `picture-active-monitor.json` after the size
  (a viewer starts with the LG). A phone app reads a monitor it doesn't
  know as the LG.
- **The phone's mic** (the zoom pad's mic button). The picture helper's
  offer has a third stream, audio from the phone (`iris-mic`), which the
  phone answers send-only from the start and sends on only while the mic
  is on (its sender's track set or cleared, no new offer); the helper
  plays it into Steam's virtual mic. `picture-mic.json` (from the viewer)
  with `on` true makes that mic Discord's own mic, and Windows' default
  speakers (what the viewer hears) Discord's speaker, through Discord's
  local API, leaving Windows' defaults alone; `false` puts Discord's
  devices from before back, as do the PC app starting or quitting and the
  viewer leaving (a minute after, unless the mic is turned on again by
  then). If Discord can't be switched, the viewer gets a notice saying why. `senderStats`' `mic` is
  true while the mic is arriving and playing (only the helper says it).
- **The LG's apps** (Hermit Purple's quadrant buttons and Quadrants' apps
  panel), from the viewer, answered with notices (`picture-notice.json`,
  words for the user: "Starting Discord…", or why something couldn't be
  done). They go whether or not the picture shows. Each window move waits
  its turn among the clicks and keys; waiting for a started app's window
  doesn't.
  - `picture-quadrant-app.json`: a quadrant button (`topLeft`, `topRight`,
    `bottomLeft`, `bottomRight`): the quadrant's app brought forward to
    fill its quarter of the LG's work area, in front with keyboard focus;
    started first if it has no window open (up to 20 s for one). One full
    screen on the LG is left so, only brought to the front, and answered
    with `picture-quadrant-full-screen.json`, so the phone app shows the
    whole LG; one full screen elsewhere is taken out of it by F11. A
    quadrant with no app does nothing.
  - `picture-fill.json`: the zoom pad's Fill button, for the program window
    in focus, which keeps focus, a step a tap: Discord on the LG with
    someone's stream being watched, that stream full screen; any other,
    maximized on the LG (moved onto it first, out of full screen
    elsewhere); once it is, its full-screen key (F11, or F in Chrome and
    VLC: their video players' key), with a notice if it didn't go full
    screen; and once it's full screen on the LG, out of it (a Discord
    stream by its own button; else F11, then F in Chrome and VLC).
  - `{"type":"askFocusedWindow"}`: the zoom pad's middle button, in its
    turn: answered with `picture-focused-window.json`, the middle of the
    window in focus as fractions of the LG (null when none, or it isn't on
    the LG), which the phone app centres its view on (a second press, the
    view unchanged, shows the whole LG).
  - `{"type":"askLgFullScreen"}`: as Hermit Purple opens on the phone (or
    comes back into sight): answered with `picture-lg-full-screen.json`,
    whether the front-most program on the LG is full screen there (looked
    for up to 2 s, since the LG's resolution may just have changed); if so,
    the phone app shows the whole LG.
  - `picture-focus-lg-front.json`: the whole-LG button: the front-most
    program window on the LG gets keyboard focus (the phone app shows the
    whole LG itself), so play/pause acts on it.
  - `picture-place-all.json`: every quadrant's app in turn, out of full
    screen too, then a notice saying how many were placed, or what went
    wrong.
  - `picture-ask-quadrant-choices.json`: asks for the panel's contents,
    answered with `picture-quadrant-choices.json`, then
    `picture-web-addresses.json`, `picture-watch-history.json`, and, once
    looked up, `picture-proton-vpn.json`. The choices: each quadrant's app (null: none), its
    `exe` being the open program's own path while it's `open` (so it
    matches one listed), and the `programs` with a window open now, front
    first (not Store apps).
  - `picture-set-quadrant-app.json`: picks a quadrant's app, an open
    program's `exe` or the quadrant's own app (anything else is refused
    with a notice), or null for none; saved in the PC app's
    `quadrantApps` setting, then answered with the choices again (or a
    `settingsBusy` or `saveFailed` error first). The first time they're
    needed with none saved, the PC app copies Hermit Purple's once (and
    likewise its web addresses and watch history).
  - `picture-open-web-address.json`: what was typed, tidied by the PC app
    into a plain http or https address of a site (https:// added if
    there's none; anything else refused with a notice), opened in Chrome
    as a new tab (the Chrome that's a quadrant's app, else the one
    installed); first saved, if `save`, with `name` (blank: the address),
    answered with `picture-web-addresses.json` (each its `id`, `name` and
    `url`). The phone app then brings Chrome's quadrant forward, if it has
    one. `picture-remove-web-address.json` removes one, answered the same.
  - `picture-proton-vpn-do.json`: `start` (its window then moved to the
    middle of the PC's other monitor) or `quit` (as its tray menu's Exit:
    the app ended and its service stopped, disconnecting); answered, once
    done, with `picture-proton-vpn.json` (`installed`, `running`).
  - `picture-play-watched.json`: plays a video from the watch history
    again in VLC (one not in it is ignored; one whose file has gone gets a
    notice). The watch history (`picture-watch-history.json`, at most 20,
    newest first, each its `file`, VLC's `name` for it and `watchedAt`) is
    recorded by the PC app from VLC's window title and rc interface,
    whether or not there's a viewer.
  - The VLC panel, through VLC's rc interface (the user's VLC has it on:
    `127.0.0.1:4212`): `{"type":"askVlc"}` is answered with
    `picture-watch-history.json` (the panel lists it too), then
    `picture-vlc.json` (`state` `noVlc`, `nothingOpen` or `open`, with the
    open `file`'s name, its `audio` and `subtitles` tracks, each VLC's
    `id`, menu `name` and whether `playing`, and the `volume` in percent).
    `picture-vlc-button.json`: `back5`, `forward5`, `previousChapter`,
    `nextChapter` (VLC's own hotkey actions, which work while paused) and
    `playPause` answer nothing; `volumeDown`/`volumeUp` answer
    `picture-vlc-volume.json`; `previousVideo`, `nextVideo` and `close`
    answer the state; `openFile` (Ctrl+O), `openFiles` (Ctrl+Shift+O) and
    `enqueue` (the Open dialog's Alt+E) are keys in VLC's window, brought
    forward first (started if need be), then answered with the state.
    `picture-vlc-track.json` picks a track by id (-1 is Disable), answered
    with the state.
  - The video library (the videos folder, `D:\Torrents`):
    `{"type":"askLibrary"}` is answered with `picture-video-library.json`
    (`found` false without the folder; each title a folder with videos in
    it, or a film, with its tidied name, how many videos and when it was
    added; `upNext` the video after the last one watched, in its folder).
    `{"type":"askTitle","path":…}` with `picture-title-videos.json` (in
    order, each with its subfolder's heading and whether watched).
    `picture-play-from-library.json` plays one with up to 40 after it in
    its folder queued, answered with a notice; only a video inside the
    folder is ever played.
- **The app button** (the keys bar's button that opens the menu of the app
  in focus). `{"type":"watchFocusedApp"}` (sent by the viewer once it's
  connected) is answered with `picture-focused-app.json`, the program with
  keyboard focus on the PC (its `name` without `.exe`, its `exe`, and its
  `icon` as a PNG in base64, null if it has none; all null with no app in
  focus, the taskbar and the desktop counting as none; `"site":
  "crunchyroll"` too while it's Chrome showing Crunchyroll), and again
  whenever that changes, while it's the viewer. After the first, once,
  `picture-app-icons.json`: the logos of the apps with menus (`chrome`,
  `discord`, `explorer`, `vlc`, `qbittorrent`), each its program's icon as a PNG in
  base64 (null if not found), for their menus' buttons. The menus (their messages answered
  with notices, as the LG's apps' are):
  - Chrome's: the web addresses above (`picture-open-web-address.json`),
    and its graphics acceleration: `{"type":"askChromeGpu"}` is answered
    with `picture-chrome-gpu.json` (`on`, null without Chrome's settings
    file); `picture-set-chrome-gpu.json` switches it: a running Chrome quits
    as its menu's Exit does, the setting changes in Chrome's Local State
    once Chrome's processes have gone (nothing changes if they don't
    within 15 s), and Chrome starts again with `--restore-last-session`;
    answered with notices and the state. And Crunchyroll's dubs and
    subtitles (on theater's media buttons too, while Crunchyroll is in
    focus), by its player's own menu through Windows UI Automation
    (`pc/src/crunchyroll.ts`): `{"type":"askCrunchyroll"}` is answered with
    `picture-crunchyroll.json` (`state` `open`, with the `audio` and
    `subtitles` there are, each its language's `name` in Crunchyroll and
    whether `playing`; or `noPlayer`, with none);
    `picture-crunchyroll-track.json` picks one by name, answered the same
    (after a notice if it didn't change).
  - Discord's: through Discord's local API (`pc/src/discord-api.ts`, with
    the user's own Discord app in the data folder's `discord-api.json`),
    except Go Live and the statuses, which it can't do: those press
    Discord's own buttons by name through Windows UI Automation, as
    everything here does when the API can't be used.
    `{"type":"askDiscord"}` is answered with
    `picture-discord-voice.json` (`found`, `muted`, `deafened`; null when it
    couldn't tell). `picture-discord.json` does `mute` or `deafen` (toggled,
    answered with the voice state), `online`, `idle`, `doNotDisturb`,
    `invisible` (the latter three Forever), `goLiveChrome` /
    `goLiveVlc` (shares that window; needs a voice channel joined),
    `reconnect` (joins the voice channel Discord was last seen in; the PC
    app keeps it in its `discordLastVoice` setting, from the full state's
    `discord.voice.link` and from each Disconnect) or `disconnect` (leaves
    the voice channel), answered with a notice; each in its turn among the
    clicks. The voice call's people: `{"type":"askDiscordCall"}` is
    answered with `picture-discord-call.json`, its `state` one of `inCall`
    (the `channel`'s name and its `people` but the user, by name, each
    Discord's `id`, their `name` as Discord shows it, their `volume` in
    Discord's percent, 0 to 200, and whether `muted`, both as this PC hears
    them), `notInVoice`, `noDiscord`, `notSetUp` (no app in the file),
    `needsApproval` (Discord hasn't let the app in), `approving` (Discord is
    asking the user now) or `failed`. With `"approve": true`, Discord asks
    the user first, if it needs to. `picture-set-discord-person.json` sets
    one person's `volume` or `muted` (or both), answered with the call.
    The streams in the call, which the API knows nothing of, go through
    Discord's window (`pc/src/discord-streams.ts`):
    `{"type":"askDiscordStreams"}` is answered with
    `picture-discord-streams.json`, its `state` one of `inCall` (its
    `streams` but the user's own, by name: each one's `id`, the streamer's
    username; their `name` as Discord shows it; whether it's being
    watched; and its `volume` in Discord's percent, 0 to 200, 0 when muted,
    null when it isn't watched or couldn't be read), `notInVoice`,
    `noDiscord`, `notShown` (Discord's window shows something other than
    the call) or `failed`. With `"show": true` (the menu's Streams just
    opened), Discord's window first opens the call's page, if it shows
    another. `picture-discord-streams-do.json` does `watch` (watches just
    those streams: one fills the LG; several share the call's page, full
    screen) or `close` (stops watching those, back to the call's page: out
    of full screen unless others are still watched; with none, only that),
    in its turn among the clicks, answered with the streams, after a notice
    if it went wrong. `picture-set-discord-stream.json` sets a watched
    stream's `volume`, answered with the streams.
    The menu's "Join a server": `picture-ask-discord-servers.json` is
    answered with `picture-discord-servers.json`, the voice channels of the
    last 5 servers joined (`servers`, newest first, one per server, each
    its `channel`, `server` and `link`; empty before any; calls aren't in
    it; the PC app keeps them in its `discordRecentVoice` setting, from
    the same sightings as `discordLastVoice`). `picture-discord-join.json`
    joins one as `reconnect` does, in its turn among the clicks: its `link`
    is looked up in that saved list (one that isn't there gets the notice
    "Iris doesn't know that voice channel"), and the answer is `servers`
    again.
  - File Explorer's: folder shortcuts (the PC app's `explorerFolders`
    setting; the Desktop, the videos folder and `C:\AI` until changed).
    `{"type":"askExplorerFolders"}` is answered with
    `picture-explorer-folders.json`: the shortcuts (`folders`, full paths,
    in order) and `recent`, the folders of the videos last watched in VLC
    (from the watch history: at most 5, newest first, each once, only ones
    still there), which open as the shortcuts do.
    `picture-add-explorer-folder.json` adds one picked on the phone (it must
    be there), or without `folder` the one the File Explorer window in focus
    shows (in its turn among the clicks); `picture-remove-explorer-folder.json`
    removes one; both answered with the list.
    `picture-open-explorer-folder.json` opens a saved one in the File
    Explorer window in focus (its tab in front), or a new window when none
    has focus, in its turn among the clicks.
    `picture-play-explorer-selection.json` plays the files selected in the
    File Explorer window in focus in VLC, in watch order (by folder and
    name, numbers by value; File Explorer gives the focused file first),
    the first now and the rest queued, answered with a notice.
  - VLC's: the VLC panel above.
  - qBittorrent's (opened from Chrome's menu's qBittorrent button, or when
    qBittorrent has focus), through qBittorrent's Web UI on 127.0.0.1
    (on, with "Bypass authentication for clients on localhost"; its port
    read from qBittorrent's settings file). `{"type":"askQbittorrent"}` is
    answered with `picture-qbittorrent.json` (`state`: `notInstalled`,
    `notRunning`, `noWebUi` or `running`; how many torrents aren't stopped,
    `active`; how many Pause stopped in the last 24 hours that are still
    stopped, `resumable`; the `latest` torrent to finish downloading,
    by name, null for none; and the torrents `downloading` now, neither
    stopped nor finished, each with its `name`, `progress` from 0 to 1 and
    `speed` in bytes a second), then `picture-proton-vpn.json` (its row
    tops the menu). With `"torrentsOnly": true` (the menu's refresh every
    2 seconds while open), only `picture-qbittorrent.json`. `picture-qbittorrent-do.json` does `show` (qBittorrent
    brought into Chrome's quadrant, started if need be; the quadrant's app
    stays Chrome), `backToChrome`, `stop` (every torrent that isn't stopped),
    `pause` (the same, the PC app keeping which and when in its
    `qbittorrentPaused` setting), `resume` (only those Pause stopped in the
    last 24 hours and still stopped; the note then cleared), `openLatest`
    (the latest download's own folder, or for one file the folder it's in
    with the file selected, opened in File Explorer's quadrant's window when it has one, else a new
    window; never a folder the phone names) or `quit` (qBittorrent quits
    for real, through the Web UI's shutdown, else its windows asked to
    close; a notice once its processes have gone, or that they haven't
    within 15 s); each answered with notices and the state.
- **The readout** (`picture-sender-stats.json`): once a second while
  connected, what the PC app's encoder is doing (see `SenderStats` in
  `pc/src/contract.ts`).
- **Failure** (`picture-failed.json`): an error with the code
  `pictureFailed`, when the PC app can't capture or send the picture, in
  words for the user. Any other error code on `/picture` is a notice; the
  picture goes on.
- Anything else the phone app sends on it is ignored.

## The files

- `full-state.json`: the full state. Each project's `state` is `running`,
  `stopped`, `starting` (from Start until it's seen running), `failed` (with
  a `failure` saying why, in words for the user) or `stopping` (from Stop
  until it's gone). A phone app shows a state it doesn't know as unknown.
  (Until 2026-12-13 it also had `artemis`, the hand-off for Open Artemis;
  Apollo and Artemis are gone, and a phone app ignores it from an older PC
  app.)
  `projectFolders` are where the PC app looks for projects to add. A
  project's `webAddress`, only when it has one, is the page it serves
  (always `http://` or `https://`), which the phone app's Open button opens
  in the browser while it's running.
  `shortcuts` are the phone app's one-tap buttons, in the settings file's
  order: each with its `kind` (`switch`, `app` or `action`) and `state`:
  `on` (a switch on, an app running), `off` (a switch off, an app closed,
  an action waiting), `busy` (from a tap until it's done: an app opening
  until it's seen running), `unknown` (a switch whose check couldn't
  run) or `starting` (an app running whose health address doesn't answer
  yet, an AI engine loading its model; a tap closes it, as one running). `outcome`, kept until the next tap, is what the last one came to
  when worth saying: why it didn't work (`ok` false), or an action's last
  line of output; the phone app shows it when the shortcut stops being
  busy. A phone app shows a kind or state it doesn't know as unknown.
  `canWarn` (only when true): a switch that can warn while it's on, which
  a phone app may keep watching in the background while it's on;
  `warning`, only while it's on and something needs the user: what, in
  words for them (Voice: the phone's AudioRelay has been disconnected a
  while). `phoneApp`, when it has one: the Android app that goes with it,
  by package name, which a phone app opens from its warning.
  `onPicturePage` (only when true): the phone app shows it on its Picture
  page, under the LG's resolution button, instead of in the grid.
  `askFirst`, only while something is at work that a tap would cut short,
  or may be: what, in words for the user (Stop AI: "ComfyUI is rendering.";
  or, with engines running that haven't been asked since a phone app
  connected, "Iris hasn't checked yet whether ComfyUI is working."). The phone
  app asks before tapping, offering to go ahead now (`run`), when idle
  (`runWhenIdle`), or not at all.
- `full-state-ask-first.json`: a full state with Stop AI asking first, as
  the AI stack's engines it would stop are at work.
- `full-state-starting.json`: a full state with an engine starting.
- `full-state-resources.json`: a full state with `resources`, what the AI
  stack holds, read every few seconds only while a phone app is connected
  (none otherwise, and none without a stack file): the graphics card's
  memory (`gpu`, in MiB; none if nvidia-smi can't say), RAM, the
  processor's use (`cpuPercent`, none until it has been read twice), and
  each running engine: on the `gpu` or the `cpu`, the RAM its processes
  hold, what it's `doing` in a word while at work (`rendering`,
  `answering`; none while idle), and on the GPU what
  it `holds` there, in words (a Basalt model, ComfyUI's models), if
  anything. `activity.jobs` names cooperating jobs and their RAM and GPU
  reservations. A missing `activity` means an older PC. `unavailable` means
  Iris could not read ownership. `conflict` is a recent refusal and `reported`
  is a model ID returned by a local engine. Neither contains a prompt or
  a T3 run ID. Unregistered jobs and games can consume resources at any time.
  `apps` is the heaviest apps on the PC, the heaviest first:
  every program whose processes together hold more than 1 GB of RAM or
  more than 500 MB of the graphics card's memory (`gpuMiB`, none when it
  holds none or Windows can't say), each with the `id` that `close-app.json`
  names it by and a `name` (its program's, or its engine's); Chrome's with
  `oneTab` (see `one-tab.json`). Parts of Windows, and Iris itself, are
  never listed.
- `full-state-every-state.json`: a full state with a project in each state,
  and shortcuts busy, unknown, and with a failed and a good outcome.
- `full-state-guest-page.json`: a full state with a guest page (ADR 0005):
  a project with `guestPage` (only when true, set by hand in the PC app's
  settings), which the phone app shows as a row of its own, opening its
  `webAddress` inside Iris rather than in the browser.
- `full-state-warning.json`: a full state with a switch that's on and
  warning (with the app that goes with it), and one that can warn but is
  off, so has no warning.
- `shortcut.json`: a tap on a shortcut: `do` is `on` or `off` for a switch,
  `open` or `close` for an app, `run` for an action (anything else, for
  that kind, is refused with `wrong-for-shortcut.json`). Stop AI also
  takes `runWhenIdle` (`shortcut-when-idle.json`): the T3 Code threads
  using the engines are asked to pause, then each engine is stopped once
  it's idle; its outcome names the threads asked. Asking for what
  already is (on when it's on) changes nothing. Answered at once with the
  full state, the shortcut busy.
- `full-state-threads.json`: a full state with the thread watch on.
  `threadWatch` is the PC app's watch on T3 Code's threads (each a
  conversation with a coding agent, in T3 Code on the PC): `on`, and while
  it's on, how many threads are `working` and how many are `waiting` on the
  user now (helper threads that another thread started aren't counted),
  those threads themselves (`active`, at most 20: the ones `waiting` first,
  then those `working`, each with its `title`, `project` and, when it's
  known, its `link`), and
  the `news`, newest first, at most 20: each thread that, since the watch
  was turned on, has `finished` or has `failed` (with a `detail`: why, in T3
  Code's words), or that is `waiting` on the user (a question to answer,
  something to approve; with a `detail` when it ended its turn on a question
  in plain words, the question, or when a helper thread of its is what
  needs the user, which), with the thread's `title`, its `project`'s title
  (`""` if T3 Code names none), when (`at`, an ISO time; `""` if T3 Code
  doesn't say) and, when it's known, a `link` to the thread's own page
  (always `https://`). A piece of news has an `id` no other has, so a phone
  app tells each once; a thread has at most one, which goes when the thread
  works again (a phone app then takes back what it said). A thread the user
  stopped is never news. A phone app shows a `what` it doesn't know as
  unknown. And `recent`, newest first, at most 10: the threads that stopped
  last, `finished` or `failed`, whenever that was (not only since the watch
  was turned on, so a PC app started again lists the same), in the same
  shape as the news, less those in `active` (one that ended on a question
  is `waiting` there). They aren't news: a phone app lists them and tells
  none. An older PC app sends no `recent`. With the watch off, `threadWatch` is only `{ "on": false }`; an
  older PC app sends none, which reads as off.
- `full-state-pc-status.json`: a full state with what the Hermit Purple row
  says of the PC. `lg` is the LG's state as its shortcut switch (the one
  with `lgModeBeforeOff`) has it: `on`, `off` or `unknown`; none without
  such a switch. `nowPlaying` is the video playing in a web browser (from
  Windows' media sessions: Chrome, Edge, Firefox, Brave, Opera) or VLC
  (from its window title), the one that began playing last, or once none
  plays, the last one that did (`playing` false), even after it's closed;
  music apps aren't counted. `discord` is the user's voice in Discord while
  it's open: `muted` and `deafened` (null when that couldn't be
  told), and while in a voice channel, `voice`: its `channel`, `server`,
  and whether it's streaming (`live`). `nowPlaying` and `discord` are read
  only while a phone app has the live WebSocket open (every 5 s); once none
  has, `discord` goes and `nowPlaying` stays as it was. An older PC app
  sends none of the three.
- `full-state-threads-problem.json`: a full state whose thread watch is on
  but can't read T3 Code's threads: `problem` says why, in words for the
  user, beside what was last read.
- `set-thread-watch.json`: turns the thread watch on or off (kept in the PC
  app's `threadWatch` setting). Asking for what already is changes nothing.
  Answered at once with the full state, before T3 Code has been read.
- `settle-thread.json`: settles a thread in T3 Code, by its id, as T3
  Code's own Settle does (the phone's long press on a thread). Answered
  once T3 Code has, with the full state (T3 Code's threads are then read
  again); or with `settle-failed.json`: T3 Code refuses a thread still
  running, waiting on the user, or with a message queued.
- `close-app.json`: closes one of the resources' heavy apps, by its `id`
  there: its windows are asked to close, as the user closing them would.
  `close-app-by-force.json` (`force`: true) ends its processes at once, as
  Task Manager's End task does: the phone's second press. Answered with the
  full state (the list follows within a few seconds); or with a
  `badCommand` error whose message says why not: it has no window to ask
  (only force can end it), or it isn't running any more. A part of Windows,
  or Iris itself, counts as not running.
- `one-tab.json`: sends the tabs of every Chrome window to OneTab (the
  Chrome extension), by its "Send all tabs from all windows" shortcut as set
  in Chrome: the button beside Chrome's line in the resources, which has
  `oneTab`: true (only Chrome's has it). Answered with the full state once
  OneTab's page shows; or with a `badCommand` error whose message says why
  not: no Chrome window, no such shortcut set in Chrome, or OneTab didn't
  answer.
- `full-state-newer-version.json`: a full state from a PC app with a newer
  protocol version (`2`), which a phone app built for `1` answers with
  "update needed".
- `start.json`, `stop.json`: the commands to start and stop a project, by
  its id.
- `scan.json`: asks what the PC app could add; `candidates.json`, its
  answer: each folder one level down in a project folder (not hidden ones,
  whose names start with `.` or `$`), with its name, the commands found in
  it, and whether it's a project already. The commands: a package.json's
  scripts (`npm start` first, then `npm run <script>`), then its launchers,
  the `.bat`, `.cmd` and `.ps1` files whose names start with start, run,
  launch or serve (start first; a `.ps1` through `powershell -NoProfile
  -File`; a name with spaces quoted). A folder with none has no commands.
  `hidden`: the user hid it (`hide-folder.json`); a phone app shows hidden
  ones apart, to show again (`show-folder.json`).
- `hide-folder.json`, `show-folder.json`: hide a folder from the candidates,
  or show it again (kept in the PC app's `hiddenFolders` setting). Hiding
  one hidden already, or showing one that isn't, changes nothing; the
  folder must be a full path, but needn't exist.
- `list-folder.json`: asks for the folders in a folder on the PC, for the
  phone app's folder browser; `folder-listing.json`, its answer: the folder
  (written the PC's way), its `parent` (`""` at a drive's root), and the
  folders in it by name, each with its full path (never files, nor hidden
  ones, nor System Volume Information, nor junctions); and the commands
  found in it, as for the candidates. A `folder` of `""` lists the drives
  (`folder-listing-drives.json`), whose `parent` is null. Only reads; the
  folder must be a full path that exists and can be opened.
- `add-project.json`: adds a project (a blank or missing `name` means the
  folder's name); one project per folder. `add-project-folder.json`,
  `remove-project-folder.json`: change the project folders (removing one
  touches nothing in it). Folders are full paths.
- `edit-project.json`: renames a project and changes its command (a blank
  or missing `name` means the folder's name), and its `webAddress` (a blank
  one takes it away; a missing one, from an older phone app, leaves it); its
  id and folder stay. A web address that isn't `http://` or `https://` with
  no spaces is refused (`bad-web-address.json`).
  `reorder-projects.json`: puts the projects it names first, in that order,
  then any it leaves out, in the order they had. `remove-project.json`:
  takes a project off the list; nothing is stopped or deleted on the PC.
- `bad-request.json`, `unknown-project.json`, `already-running.json`,
  `not-running.json`, `bad-command.json`, `bad-web-address.json`, `settings-busy.json`,
  `save-failed.json`, `unknown-shortcut.json`, `shortcut-busy.json`,
  `wrong-for-shortcut.json`, `settle-failed.json`: the errors a command can
  be answered with.
- `refused.json`: the answer to any device other than the allowed phone.
