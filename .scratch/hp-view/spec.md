# HP view: VLC on a landscape HP, the phone's picture switching monitors

Status: ready-for-agent

Asked for 2026-12-15. The user mods Guilty Gear on the LG, and VLC there gets in the way. A 1-second hold on the phone's Fill button (⤢, left grid, row 2, column 3) puts VLC on the HP monitor in landscape, and the phone's picture shows the HP. A second hold undoes it.

## Decisions (the user's, 2026-12-15)

- **The gesture.** Holding Fill for 1 s goes into HP view, and holding again leaves it. A tap is still Fill. The button stays lit while in HP view, so the user can tell the state.
- **Which app.** Whichever app is in front on the LG, not only VLC: the user's example is Crunchyroll streaming (said 2026-12-15, after the first round of decisions). "VLC" below means that app.
- **Going in:**
  - The HP is turned to landscape in Windows' display settings. Its physical position doesn't matter: never ask about it or allow for it.
  - VLC moves onto the HP, full screen. Full screen is entered with the app's own way of doing it, as Fill does: F for Chrome and VLC, a Discord stream's own button, F11 for others.
  - The phone's picture shows the HP, and taps on the picture land on the HP.
- **Leaving:**
  - The HP goes back to the orientation it had.
  - VLC goes back to its quadrant on the LG (bottom-right, where its quadrant button puts it), not full screen. An app that is no quadrant's goes back maximized on the LG. This is Claude's default, not yet confirmed by the user.
  - The picture shows the LG again.
- **Quadrant buttons in HP view:** tapping one leaves HP view first, then does its job.
- **Reconnects:** HP view is remembered across a dropped phone or a PC app restart. The phone reopens on the HP with the button lit.
- **Delivery:** straight to master, step by step. No trial branch.

## What the code has (2026-12-15)

- **The picture helper captures one monitor for the whole stream.** `gpu::find_lg()` picks the monitor with the most pixels, and `main.rs` takes no monitor argument. The Chromium fallback does the same (`picture-sender.ts` `findLg`).
- **Changing monitor means restarting the stream,** as `server.ts` `changeLg` already does for an LG resolution change (`picture.stop(); startPicture(viewer)`).
- **The display-settings call already exists:** `win32.ts` `setDisplayMode` (`ChangeDisplaySettingsExW`, koffi). Its `DEVMODEW` already has `dmPosition` and `dmDisplayOrientation`. Rotating needs:
  - `DM_DISPLAYORIENTATION` with width and height swapped;
  - `DM_POSITION`, so the HP stays to the LG's left;
  - `EnumDisplaySettingsW`, to read the HP's current mode, orientation and position before changing them.
- **Monitors are told apart by size.** The LG is the biggest monitor (`lgMonitor`) and the HP is the biggest of the rest (`otherMonitor`). A landscape HP (2560x1440) is still smaller than the LG.
- **Taps go to the LG's bounds** at the time of each tap (`picture-input.ts` `onLg` and `lgBounds()`).
- **The phone reshapes the picture** when its aspect changes. The `lg` message sets `lgMode`, which is null for any size but 4K or 5K2K.
- **`HoldKey`** (1 s hold, `lit`) is a rectangular key for the media strip. The grid's `PadButton` is square and has no hold.

## Steps

1. **Picture helper:** stream a chosen monitor, given by the PC app (for example `serve --monitor <device>`), and the biggest when none is given.
2. **PC app: HP view mode.** Kept in `settings.json`:
   - the rotation in and out, remembering the HP's own orientation;
   - VLC's moves;
   - the stream's monitor and where taps land;
   - the phone↔PC messages: the hold, and the state;
   - quadrant buttons leaving HP view first.
3. **Phone app:** the hold on ⤢, the lit state, and the picture following the monitor.
