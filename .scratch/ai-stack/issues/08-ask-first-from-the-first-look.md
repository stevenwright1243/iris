# 08: Stop AI asks first from the moment a phone connects

**What to build:** the AI watch asks the engines whether they're working only while a phone is connected, every few seconds (`pc/src/ai-watch.ts`). Until the first answers come back, Stop AI's tile carries no `askFirst`, so a tap in the first few seconds after opening the phone app stops a render without asking. From the AI stack's review, 2026-12-05 (ticket 05's Review). Parent spec: [spec.md](../spec.md).

**Status:** needs-triage

**Blocked by:** none

- [ ] Choose: ask the engines once on the tap itself (Iris core checks before running Stop AI at once, and answers "ask first" if one is working), or carry `askFirst` until the first look has answered.
- [ ] A test through the server: an engine working, a phone that taps Stop AI as soon as it connects, and Stop AI asks rather than stopping.
