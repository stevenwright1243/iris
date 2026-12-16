# The monitor switch: the LG or the HP as the active monitor

Status: ready-for-agent

Asked for 2026-12-15. The user mods Guilty Gear on the LG, and VLC there gets in the way. A button in Hermit Purple's top row, the **monitor switch**, makes the HP the **active monitor**: turned to landscape, it's what the phone's picture shows, where taps land, and where the window buttons place windows, so VLC can be put there and watched while the LG is left alone. A second tap makes the LG the active monitor again.

## Decisions (the user's, 2026-12-15)

The current model (the user's, later on 2026-12-15). It supersedes the earlier decisions below, which described "HP view".

- **The active monitor.** The monitor switch switches the active monitor between the LG and the HP. The picture shows the active monitor, taps land on it, and every window-placing button acts on it: a quadrant button places its app in that quadrant of the active monitor's work area, Place all does all four there, and Fill maximizes or full-screens the program in front there. The quadrant buttons don't switch the active monitor back.
- **Switching to the HP.** The HP is turned to landscape in Windows' display settings (its mode saved first; its physical position doesn't matter: never ask about it or allow for it), the picture shows the HP, and the LG stays at 5K2K (below). No app is moved.
- **Switching back to the LG.** The HP goes back to its saved mode, the picture shows the LG, and the LG goes to 4K for a viewer as usual. Apps on the HP stay there (Windows refits them as it turns); nothing moves back to the LG.
- **The button.** Its own button in the top (quadrant) row, after the whole-LG button and before Theater's camera; a tap switches. Its icon is the two monitors as they sit on the desk, a small upright HP on the left and the wide LG on the right, the active one filled in and the other an outline; the button itself is never lit, since the icon says which is active. Screen readers hear "Make the HP the active monitor" or "Make the LG the active monitor". Fill (⤢) stays a plain tap.
- **The LG stays at 5K2K while the HP is active.** While a phone views, Iris normally switches the LG to 4K (and back to 5K2K once the viewer leaves); on 2026-12-15 that switch broke the user's Guilty Gear Strive testing on the LG. While the HP is active the picture shows the HP, so the LG needn't change: switching to the HP puts the LG back to 5K2K (or leaves it there), a viewer joining with the HP active leaves it at 5K2K, and switching back to the LG with a viewer switches it to 4K as usual.
- **Reconnects:** the active monitor is remembered across a dropped phone or a PC app restart. The phone reopens on the HP, its icon showing the HP active.
- **Delivery:** straight to master, step by step. No trial branch.
- **On the home page too** (the user's ask, 2026-12-16): the shortcut grid has a "Monitor" switch, the grid's tenth tile. A tap does just what the quadrant row's monitor switch does (the viewer, if any, is told), it's lit while the HP is active, and its icon follows the active monitor like the row's (two PNGs, `tools/shortcuts/icons/monitor-lg.png` and `monitor-hp.png`, in Stop AI's blue). It's a built-in switch shortcut (`"builtIn": "monitorSwitch"`, with `iconOn` for its icon while on), so the PC app alone has it: no new phone app. Picked from drawn options (B).

### Superseded (earlier on 2026-12-15)

- "HP view": the app in front on the LG (VLC, or Crunchyroll streaming) moved onto the HP full screen as the HP was turned, and moved back to its quadrant (or maximized on the LG) when it was turned back; quadrant buttons ended HP view first. First as a 1-second hold on Fill, then as its own lit button. The active-monitor model above replaced all of this.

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

## Steps

1. **Picture helper:** stream a chosen monitor, given by the PC app (`IRIS_PICTURE_MONITOR`), and the biggest when none is given. Done.
2. **PC app: the active monitor** (`active-monitor.ts`), kept in `settings.json` (`activeMonitor`):
   - the rotation in and out, remembering the HP's own mode;
   - the stream's monitor and where taps land;
   - the window buttons acting on the active monitor (the Windows port's `setActiveMonitor`);
   - the phone↔PC messages: `setActiveMonitor` and `activeMonitor`;
   - the LG kept at 5K2K while the HP is active.
3. **Phone app:** the monitor switch in the top row, its icon showing the active monitor, and the picture following the monitor.
