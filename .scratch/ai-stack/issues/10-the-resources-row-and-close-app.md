# 10: The Resources row: the heaviest apps, and Close app

**What to build:** the user's asks on seeing phone app 0.59.0 (2026-12-05): the AI row is titled **Resources**; opened, it also lists every app on the PC using more than 500 MB of GPU memory or more than 1 GB of RAM, each with a **Close app** button that closes it normally, and force-closes it (as Task Manager's End task does) when pressed again. And the line of what's in use goes back to its normal size: it runs on in one line instead of being cut short. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05, phone app 0.60.0), not tried on the phone

**Blocked by:** none

## Decided (the user, 2026-12-05)

- The usage line: normal size, one line, never "…"; when it's longer than its room it runs on to the right (under the row's arrow), cut only at the row's edge. Ticket 09's shrinking font is undone.
- Parts of Windows itself (the window manager, Defender, Memory Compression...) and Iris itself are **hidden** from the list: force-closing one can freeze the PC.
- **One line per app**: all the processes of one program added up, as Task Manager's Apps view does; Close app closes them all, and an app counts as heavy by its total.

## Found out

- Windows says how much GPU memory each process holds (what Task Manager shows): the `Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory` rows, one for each process and graphics adapter (`pid_<id>_luid_..._phys_0`, `DedicatedUsage` in bytes), read in about 90 ms. nvidia-smi can't on Windows.
- One reading is nonsense: the window manager (`dwm`) showed 70 GB on a 32 GB card. A process said to hold more than the card has is left out of the GPU count.

## Built

- [x] The Windows port's `gpuMemoryByProcess` (`pc/src/real-windows-port.ts`, through its long-lived PowerShell), read with the rest of the resources every few seconds while a phone is connected.
- [x] `pc/src/heavy-apps.ts`: the programs running that the user may close (`runningApps`: by program path; not under Windows' folder, not one Windows names no program for, not Iris's own program), and the heavy ones among them (`heavyApps`: RAM over 1,024 MiB or GPU memory over 500 MiB in all, the heaviest first, named by its program's file name, or by its engine when it's one of the AI stack's). Sent as `resources.apps` (contract `full-state-resources.json`).
- [x] The command `closeApp` (`close-app.json`, `close-app-by-force.json`): Iris core's `closeApp`, through the process list's new `closeOnce` (one step: ask the windows, or end by force; each process only if it's still the one listed, never Iris's own line). Why not, in words: it has no window to ask ("Press Force close to end it."), or it isn't running any more (a part of Windows counts as that).
- [x] The phone (0.60.0): the row is titled Resources; its dropdown lists the apps under the engines ("chrome · 1.3 GB RAM · 0.3 GB GPU"), each with Close app, which reads Force close once pressed, for as long as the app stays listed (`ProjectsViewModel.closeApp`, `AiCard.apps`, `AiBanner.kt`).
- [x] The usage line as decided (`BannerLine.runsOn`, `BannerRow.kt`).
- [x] CODING_STANDARDS.md's Processes rules say what Close app may reach; contract/README.md has `apps` and the command.
- [x] Tests: `pc/src/server-heavy-apps.test.ts` (the list; the two presses; no window; gone; never a part of Windows), the real port's reading on this PC (`real-windows-port.test.ts`), the phone's `ContractTest` and `ProjectsViewModelTest`.

## After the user's first look (2026-12-05)

- [x] "msedgewebview2" showed as an app of its own (55 processes, 2.8 GB, belonging to five apps: Bambu Studio's alone 1.4 GB), and Close app on it would have blanked all five. A web view's processes are now counted as the app's that started them (`HELPERS` in `pc/src/heavy-apps.ts`: the first process above it that isn't a web view too), hidden with it if it's a part of Windows, and closed with it. One whose app has gone is still listed on its own, so it can be closed. Test: "counts an app's web view processes as the app's own".
- [x] "java" at 5 GB was the phone app's build tool left loaded after today's builds (Gradle's daemon and the Kotlin compiler's, 3 hours by default): `phone/gradle.properties` now lets them go after 5 idle minutes (`org.gradle.daemon.idletimeout`).

Not covered: the RAM is each process's working set added up, which counts memory shared between an app's processes more than once (Task Manager's figure is lower for apps like Chrome). After a press, the list follows at the next reading, a few seconds later.
