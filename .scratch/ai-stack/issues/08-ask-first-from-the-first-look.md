# 08: Stop AI asks first from the moment a phone connects

**What to build:** the AI watch asks the engines whether they're working only while a phone is connected, every few seconds (`pc/src/ai-watch.ts`). Until the first answers come back, Stop AI's tile carries no `askFirst`, so a tap in the first few seconds after opening the phone app stops a render without asking. From the AI stack's review, 2026-12-05 (ticket 05's Review). Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05), not tried on the phone

**Blocked by:** none

- [x] Decided (the user, 2026-12-05): until the engines have been asked, Stop AI always asks first, saying Iris hasn't checked yet. No change to the contract's messages (`askFirst` carries the words; contract/README.md says so).
- [x] The AI watch says whether it has asked since a phone connected (`checked`); the AI stack's `askFirst` (`pc/src/ai-stack.ts`) is nothing with no engine running, "Iris hasn't checked yet whether Basalt and ComfyUI are working." until checked, then what's at work as before.
- [x] A test through the server: "asks first until the running engines have been asked" (`server-stop-ai.test.ts`).
