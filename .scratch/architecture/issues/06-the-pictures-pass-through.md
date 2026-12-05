# 06: The picture's pass-through middle

**What to build:** `PictureViewModel` (325 lines) is mostly 58 one-line forwards to `PictureSession`, with no test, so each new action on Hermit Purple's page is written in five or six files; and the theater's sizing and split-screen rules sit in `PictureScreen`'s drawing code (150–206), where no test reaches. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** 05

- [ ] `PictureSession` answers the page's actions itself (the six action interfaces: touch, keys bar, panel row, VLC panel, Explorer menu, Discord menu); `PictureViewModel` keeps only what needs the page's lifetime (the session's run, pause and resume, the low-latency setting, the page shortcut, theater and floating).
- [ ] First, tests of the theater's rules as they are today (its size in a window too short, when it stays at its own place); then the rules as plain functions the screen calls.
- [ ] `PictureSessionTest` passes with its expectations unchanged.
- [ ] The version raised, the APK built and sent by Taildrop: the one APK for tickets 04, 05 and 06. Tell the user what to try (the grid's tiles, the Voice switch, Hermit Purple's page and theater, split screen).
