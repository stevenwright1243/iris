# 05: AudioRelay retired from Voice

**What to build:** once the user has tried the new mic button and chosen to keep it, take AudioRelay's Voice switch away. Parent spec: [spec.md](../spec.md).

**Status:** needs-info (waits on the user's trial of 04)

**Blocked by:** 04

- [ ] The Voice shortcut out of `tools/shortcuts/shortcuts.json` and the user's `settings.json` (with their go-ahead), its page slot taken by the new button.
- [ ] `tools/voice/`'s AudioRelay watcher and its warning retired (the warning plumbing kept if anything else uses it); `CoreAudio.cs` stays for 03.
- [ ] The Hermit Purple row's virtual-mic icon follows the new mic instead of AudioRelay.
- [ ] The planning doc and GLOSSARY.md say Voice is Iris's own mic.
