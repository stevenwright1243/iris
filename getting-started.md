# Iris: planning doc

A hub for managing the user's Windows PC (hyte) from their Android phone (Galaxy S24+), mostly while away from home, over Tailscale: starting and stopping their projects, PC-level controls, and, taking over from Hermit Purple (`C:\AI\hermit-purple`), seeing and driving the PC's screen. The words used here are defined in [GLOSSARY.md](GLOSSARY.md).

## Status (as of 2026-12-01)

**Read this first when picking the project up in a new chat or tool.**

**Agreed with the user (2026-12-01, grilling + an LLM council on the phone side):** the goal, the shape below, and Milestone 1. Nothing is built yet.

**Next steps:**

1. Git: the private GitHub repo `stevenwright1243/iris` exists (2026-12-01). The Check workflow waits for step 3, since there's nothing to check until the scaffolds exist. Still to do: the user runs `/mattpocock-skills:setup-matt-pocock-skills` (GitHub Issues as the tracker).
2. Research (step 2 of `new-project`), on Opus searchers, findings in `research/` with links, a pick and a runner-up each:
   1. **Trust:** how the PC app knows a request comes from the user's phone (Tailscale identity vs a token held by the phone app).
   2. **Waking:** the router's model (at 192.168.8.1, GL.iNet's default address; unconfirmed), whether it can join the tailnet and send Wake-on-LAN, and arming the PC's Realtek Ethernet card to wake (only the Wi-Fi card is armed now).
   3. **Vibepollo:** does it keep Apollo's phone-sized virtual display and Artemis pairing; how to switch.
   4. **Opening Artemis** from the phone app, ideally straight into the PC's session.
   5. **Finding running projects** on Windows by folder and command, whoever started them.
   6. **The phone app's toolchain:** Android Studio and SDK (neither installed; Java 17 is), networking library, installing over wireless debugging, checks (lint, tests).
   7. **What the two halves send each other:** one written definition both TypeScript and Kotlin follow.
   8. **Electron:** starting at Windows sign-in; live updates to the phone (WebSocket or similar).
3. CLAUDE.md, the checks (type check, lint, one real test on each side), and the data folder in `Documents\Apps\Iris` (`app-data-safety`).
4. Spec Milestone 1 as tickets (`to-spec`, `to-tickets`).

**Key decisions, and why:**

- **The phone app is native Kotlin with Jetpack Compose, separate from the stream** ([ADR 0001](docs/adr/0001-native-android-phone-app.md)): it fixes Hermit Purple's two pains (the keyboard, and controls that couldn't reflow inside a video). The council preferred a web app; the user chose native.
- **The live picture stays with the host and stock Artemis.** The host moves from Apollo 0.4.6 to Vibepollo early, for the pairing fix (CVE-2026-32253).
- **The PC app is Electron + TypeScript**, so Hermit Purple's Win32 code (koffi) carries over. It starts at Windows sign-in, with a tray icon and a settings window that edits the same settings as the phone app (unlike Hermit Purple's ADR 0002: the phone app can now type, and both places are wanted).
- **One repo**, `pc/` and `phone/`, so what the two halves exchange is defined in one place.
- **Projects are found, then picked:** Iris looks in the project folders (e.g. `C:\AI`, the Desktop) for package.json scripts and the like; a custom command can be typed. A project runs hidden, managed by Iris; it's detected as running whoever started it; Stop closes its windows first and kills the process tree only if it's still running after a few seconds.
- **Waking:** the PC sleeps when left. When the phone app can't reach it, it wakes it automatically through the router (Wake-on-LAN) and connects once it's up; a Wake button stays for retrying.
- **Hermit Purple is replaced by Iris** over time and retired once Iris covers it; until then it keeps doing remote control.

**Out of scope for now:** project logs, git and CI status; Claude Code / T3 Code threads; the Play Store and other users (sideloaded, one PC, one phone); iPhone, Mac and Linux.

## Milestones

| #   | Milestone          | What it gives                                                                                                                                                                                                                                       |
| --- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Projects from the phone | The phone app wakes the PC if needed, lists the projects, starts and stops them with live running state, and has an "Open Artemis" button as a risk test of the hand-off. The PC app starts at sign-in, with a tray icon and a settings window. |

Later milestones (porting Hermit Purple's remote control, PC-level controls) are left to `/mattpocock-skills:wayfinder`. Each milestone gets a spec issue, linked here once it has one.
