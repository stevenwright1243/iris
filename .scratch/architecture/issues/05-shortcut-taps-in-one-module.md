# 05: What a shortcut tap does, in one module

**What to build:** on the phone, four places know a shortcut: `ProjectsViewModel` (the grid's taps, pending, "close?", "ask first?"), `PageShortcut` (the zoom pad's Voice switch, with its own tap path and pending rule), `ShortcutGrid`'s drawing code (a tile's word from 9 strings, its badge; no test reaches it) and `WarningAlerts`. One module turns the full state's shortcuts into tiles and decides every tap. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05), not on the phone yet (the APK comes after ticket 06)

**Blocked by:** 04

- [x] First, tests of what a tile says today (`ui/shortcuts/ShortcutTileTest.kt`): its word and badge for every kind and state, plain, failed and with a warning (120 cases, the expected values written out by hand from the drawing code before it moved).
- [x] `ui/shortcuts/ShortcutTaps.kt`: what a tap does by kind and state, the taps whose result isn't shown yet (`pending`), "close?" and "ask first?" (`closing`, `asking`, `confirmClose`, `answerAsk`), and what a tap came to (`note`, which its owner hands each full state; `say` shows a message).
- [x] `ui/shortcuts/ShortcutTile.kt`: the tile, with what it shows worked out without Compose: `word` (a string resource), `badge` (`TileBadge`), `lit`, `spinning`, `wordIsAlarm`. `ShortcutGrid`'s drawing code only draws.
- [x] `ProjectsViewModel` and `PageShortcut` each use a `ShortcutTaps`; `ProjectsViewModel` keeps the grid's own parts (the order, the icons, the warnings and the background watch).
- [x] `ProjectsViewModelTest` and `PageShortcutTest` pass with every assertion unchanged (208 unit tests in all).
- [x] No APK yet: one after ticket 06.

**One difference kept, as a named option** (`endsWhenBusyEnds`, on for the zoom pad only): the grid keeps a tap pending until the changed state shows and says any outcome once a shortcut stops being busy; the Voice switch ends a tap that saw it busy as soon as it isn't, changed or not, and says only a failed outcome. Its tests rely on that.

**What may differ for the Voice switch** (not covered by a test): when the PC app's answer already shows the switch changed and not busy, it now stays greyed until the pushed state shows the change, where before it un-greyed on the answer. A moment at most.

`WarningAlerts` (the background watch's reading of kind and state) was left as it is.
