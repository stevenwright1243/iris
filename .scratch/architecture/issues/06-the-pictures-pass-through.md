# 06: The picture's pass-through middle

**What to build:** `PictureViewModel` (325 lines) is mostly 58 one-line forwards to `PictureSession`, with no test, so each new action on Hermit Purple's page is written in five or six files; and the theater's sizing and split-screen rules sit in `PictureScreen`'s drawing code (150–206), where no test reaches. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05, phone app 0.58.2), not tried on the phone

**Blocked by:** 05

- [x] `PictureSession` answers the page's actions itself: it implements the action interfaces (touch, keys bar, panel row, VLC panel, Discord menu, and File Explorer's folders), which moved to `data/PictureActions.kt`. `PictureViewModel` passes them on by Kotlin's class delegation (`PictureTouchActions by session`...), with nothing written out: a new action in one of those interfaces is written in the session only.
- [x] Written out in `PictureViewModel` still, as they do more than pass on: `click` (the hover and click modes live there) and `browseForFolder` (it opens the phone's folder browser, which the session can't; so `ExplorerMenuActions` is that one function on top of the new `ExplorerFolderActions`).
- [x] First, tests of the theater's sizing rule as it is today (`TheaterSizeTest`, 7 cases worked out by hand: at its own place, filling the width, limited by the height, the boundary, not in theater); then the rule as a plain function the screen calls (`ui/picture/TheaterSize.kt`).
- [x] `PictureSessionTest` passes unchanged (215 unit tests in all).
- [x] The version raised (0.58.2), the APK built and sent by Taildrop: the one APK for tickets 04, 05 and 06.

**Less than planned:** `PictureViewModel` went from 325 lines to 268, not to a handful. About 25 forwards went; 14 functions and 19 values the screen reads straight from the state holder (`chooseView`, `setSoundOn`, `maximize`, `view`, `soundOn`...) are in no action interface, so they still pass through one by one. Taking those away means the screen reading the session itself, or one screen state in place of 19 values: a ticket of its own if the page keeps growing. The split-screen and back-in-theater rules are still in the drawing code (they're Compose effects, not arithmetic).
