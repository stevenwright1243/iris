# Research: the PC app (process detection, start/stop, Electron, server)

Date: 2026-12-01. Searcher's evidence for the parent session to judge; not decisions.

**Summary**

1. Telling "is it running": no Node library gives another process's working directory on Windows. `Win32_Process` gives the command line and exe path (135 ms in-process on this PC, ~270 ms through a fresh `powershell.exe`); the folder usually shows in the exe path (`<folder>\node_modules\electron\dist\electron.exe`) or in the absolute script path npm's shims write. The working directory needs PEB reading (undocumented, doable with koffi). WMIC is gone from Windows 11 (2026).
2. Starting: Node refuses `.cmd` without a shell (CVE-2024-27980), and `shell: true` with an args array is now runtime-deprecated (DEP0190, Node 24+). Node's docs give `spawn('cmd.exe', ['/c', ...])` as the form to use. Electron 45's main process runs **Node 24.23**, not the PC's Node 26.
3. libuv's source settles two things the docs don't: a non-detached child is put in a kill-on-close job, but **only the direct child**; its own children break away silently. And `detached: true` means `DETACHED_PROCESS` (no console), which is what makes grandchildren pop visible console windows.
4. Stopping: `taskkill` without `/F` sends WM_CLOSE to the process's windows. A windowless console process (a dev server) "can only be terminated forcefully". `tree-kill` is `taskkill /pid N /T /F` (unchanged since 2019), and `/T` can't find children whose parent already exited.
5. Electron 45.6.0 (2026-12-02) is the latest. Forge 8.0.1 (2026-09-29) is unchanged since what hermit-purple uses. `openAsHidden` has been removed from `setLoginItemSettings`. Tailscale Serve is Go's `httputil.ReverseProxy`: it passes WebSocket upgrades through and flushes `text/event-stream` straight away.

---

## 1. Telling whether a project is running

### What the data looks like on this PC (read-only check, 2026-12-01)

`Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='electron.exe' OR Name='cmd.exe'"` took **135 ms** inside a running PowerShell, and a whole fresh `powershell.exe -NoProfile` process doing the full query took **270 ms** (one measurement each). No Electron project was running at the time. The npm chains running looked like this:

```
cmd.exe   44196 ← 12200  "cmd.exe /d /c npx -y rea-agents@6.8.0 mcp"
node.exe  42600 ← 44196  "C:\Program Files\nodejs\\node.exe" "...\npm\bin\npx-cli.js" -y rea-agents@6.8.0 mcp
cmd.exe   42532 ← 42600  C:\WINDOWS\system32\cmd.exe /d /s /c rea mcp
node.exe  40532 ← 42532  "node" "C:\Users\steve\AppData\Local\npm-cache\_npx\...\node_modules\.bin\\..\rea-agents\scripts\rea.mjs" mcp
```

So npm runs a script through `cmd.exe /d /s /c <script>`. A command that goes through a `node_modules\.bin` shim gets an **absolute** path in the final node's command line, because the shims build it from `%~dp0`. A script written as `node server.js` would show only the relative `server.js`, so it can't be matched without the working directory. `ExecutablePath` for a Forge/Electron project would be `<folder>\node_modules\electron\dist\electron.exe` (not seen live today: nothing was running).

### Sources

- **Win32_Process** (Microsoft, win32 docs repo, current): `CommandLine`: "Command line used to start a specific process, if applicable." `ExecutablePath` carries the qualifier `Privileges ("SeDebugPrivilege")`: it can be empty for elevated processes when read without admin rights. There is **no working-directory property**. https://learn.microsoft.com/windows/win32/cimwin32prov/win32-process
- **WMIC removed** (Microsoft KB5067470): disabled by default in 23H2/24H2, removed on upgrade to 25H2, and now "no longer available as a Feature on Demand". "WMI itself is unaffected", and Microsoft recommends PowerShell. The sources disagree on which update removed it: Microsoft says the August 2026 preview update, Pureinfotech/Windows Latest say September 2026. https://support.microsoft.com/help/5067470 · https://www.windowslatest.com/2026/08/21/tested-windows-11-has-fully-removed-the-legacy-tool-wmic-abused-by-cybercriminals-for-malware-and-ransomware/ This matters because older npm libraries shell out to `wmic`. r/node, u/cyco130, 2026-02-05, on process-tree packages: "Being outdated (e.g. relies on `wmic` on Windows which is no longer available)". https://www.reddit.com/r/node/comments/1qwkvke/
- **NtQueryInformationProcess** (Microsoft, sdk-api repo): "The NtQueryInformationProcess function and the structures that it returns are internal to the operating system and subject to change from one release of Windows to another." `ProcessBasicInformation` "Retrieves a pointer to a PEB structure". https://learn.microsoft.com/windows/win32/api/winternl/nf-winternl-ntqueryinformationprocess
  - Community code reads `PEB.ProcessParameters` (offset 0x20 on x64), then `CurrentDirectory.DosPath` (a UNICODE_STRING at 0x38 on x64) with `ReadProcessMemory`. The offsets are hard-coded and were "tested only on Windows 7 and 8" (Stack Overflow 2967650, archived copy). https://kaweah.freedombox.rocks/kiwix/stackoverflow.com_en_all_2023-11/questions/2967650/is-it-possible-to-determine-the-working-directory-of-another-process · The structure layout is documented by Geoff Chappell: https://www.geoffchappell.com/studies/windows/km/ntoskrnl/inc/api/pebteb/curdir.htm
  - AutoIt's `_WinAPI_GetProcessWorkingDirectory` does the same thing; its docs warn that it "uses undocumented API functions and may stop working properly in future versions of Windows". https://autoitscript.com/autoit3/docs/libfunctions/_WinAPI_GetProcessWorkingDirectory.htm
  - Through koffi this is feasible: hermit-purple already does `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` and `QueryFullProcessImageNameW` (`C:\AI\hermit-purple\src\win32.ts`, lines 906–943). The PEB read also needs `PROCESS_VM_READ`. This works for the user's own non-elevated processes and fails for elevated ones (inference from the access rules; not tested).
- **npm libraries** (versions and dates from registry.npmjs.org, 2026-12-01):
  - `ps-list` 9.0.0 (2025-09-26): "The `cmd`, `cpu`, `memory`, `uid`, `path`, and `startTime` properties are not available on Windows." It uses the `fastlist` binary. https://cdn.jsdelivr.net/npm/ps-list@9.0.0/readme.md
  - `@vscode/windows-process-tree` 0.8.0 (2026-07-01), the one VS Code uses: `ProcessDataFlag { None, Memory, CommandLine }`. `commandLine` is "at most 512 chars, strings exceeding this length are truncated". There's **no cwd and no exe path**, and it's a native addon, so it would need rebuilding for Electron. https://cdn.jsdelivr.net/npm/@vscode/windows-process-tree@0.8.0/typings/windows-process-tree.d.ts
  - `pid-cwd` 1.2.0: last published 2019-04-08 (stale).
  - Also current, not examined in depth: `find-process` 2.1.1 (2026-03-17), `pidtree` 1.0.0 (2026-06-08), `systeminformation` 5.33.31 (2026-11-30).

### Live updates

- WMI process events (Microsoft archive blog, "Accidental denial of service... watching WMI events for object creation"): "if a process doesn't live very long, the chances of it failing to be caught does go up the longer the polling interval is". `__InstanceCreationEvent ... WITHIN n` is _intrinsic_, which means WMI polls internally. https://learn.microsoft.com/en-us/archive/blogs/winsdk/accidental-denial-of-service-through-inefficient-program-design-part-1-watching-wmi-events-for-object-creation-e-g-win32_process
- `Win32_ProcessStartTrace` (extrinsic, no polling) needs admin. On Stack Overflow, a non-elevated `ManagementEventWatcher` on it failed with "Access is denied" and worked elevated (user604627, Feb 2011, archived Q 4908906). One forum reply: a 0.1 s WITHIN "can eat up up to 30% of CPU ... in WmiPrvSE.exe". These are single reports. https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/questions/4908906/c-raise-an-event-when-a-new-process-starts

### Options the evidence supports

| Option                                                                                                                                 | Gives                                                                                       | Costs                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Poll `Win32_Process` through one long-lived hidden `powershell.exe` (send a query on stdin, read JSON back)                         | pid, ppid, exe path, command line                                                           | ~135 ms per query; a child process to supervise. A fresh PowerShell each time is ~270 ms.                                                                                             |
| B. koffi: `CreateToolhelp32Snapshot` (pid/ppid/name) + `QueryFullProcessImageNameW` (exe path), with the parent chain walked in memory | everything except the command line and cwd, no subprocess, cheap enough to poll every 1–2 s | Win32 code to write. The command line needs PEB reading too, or `NtQueryInformationProcess` class 60 (ProcessCommandLineInformation, Win 8.1+: **not confirmed** in Microsoft's page) |
| C. B plus a PEB read of `CurrentDirectory`                                                                                             | cwd, so `node server.js` can be matched                                                     | undocumented offsets (stable on x64 for years per community code, but Microsoft says it may change); only works for non-elevated targets                                              |
| D. WMI events                                                                                                                          | push instead of polling                                                                     | admin needed for the extrinsic ones; the intrinsic ones poll anyway                                                                                                                   |

Matching rules the data supports: (1) exe path under `<folder>\` (Electron projects); (2) a command-line argument under `<folder>\` (shim-run node tools such as vite, electron-forge); (3) the cwd equals `<folder>` (needs C); (4) for processes Iris started itself, its own pid tree. Hand-started terminals put `cmd.exe` / `pwsh` / `WindowsTerminal` above `npm`, so "parent is npm" alone isn't a reliable rule.

How others do it: PM2 tracks only the pids it spawned (PM2 7.1.1 changelog: stale `_tree_pids` "could cause an unrelated pid to be SIGKILLed on stop"). https://unpkg.com/pm2@7.1.1/CHANGELOG.md · VS Code reads its own terminals' process trees with windows-process-tree (above). fkill finds processes by name/pid/port with `ps-list` and kills through the `taskkill` package (fkill 10.0.3 source, `index.js`). https://cdn.jsdelivr.net/npm/fkill@10.0.3/index.js None of them detects "started by hand, by folder".

**Pitfalls**: `ExecutablePath` is empty for elevated processes without admin rights. Command lines can hold `\\` doubled separators and relative paths (seen above). Windows paths are case-insensitive (hermit-purple's `samePath`).

**Could not find**: a maintained Node library that returns another process's cwd on Windows; Microsoft documentation of ProcessCommandLineInformation on the page checked; any benchmark of Toolhelp32 versus CIM.

## 2. Starting a project hidden

- **Node docs (main branch, fetched 2026-12-01), "Spawning .bat and .cmd files on Windows"**: they can be run "using `child_process.spawn()` with the `shell` option set (not recommended, see DEP0190), or using `child_process.exec()`, or spawning `cmd.exe` and passing the `.bat` or `.cmd` file as an argument". Example: `spawn('cmd.exe', ['/c', 'my.bat'])`. https://github.com/nodejs/node/blob/main/doc/api/child_process.md
- **DEP0190**, "Passing `args` to `execFile`/`spawn` with `shell` option": a runtime deprecation since v24.0.0. "the values are not escaped, only space-separated, which can lead to shell injection." https://github.com/nodejs/node/blob/main/doc/api/deprecations.md
- **CVE-2024-27980** (Node security release 2024-04-10): spawn raises EINVAL "if and only if: 'shell' option is unset, platform is Windows, filename ends in .bat or .cmd". https://nodejs.org/en/blog/vulnerability/april-2024-security-releases-2
- **Electron's Node**: Electron 45.6.0 (2026-12-02) bundles Node **24.23.0**; 44.11.3 (hermit-purple's version) bundles Node 24.22.2 (https://electronjs.org/headers/index.json). So the main process follows Node 24's rules, not Node 26's.
- **detached** (Node docs): "On Windows, setting `options.detached` to `true` makes it possible for the child process to continue running after the parent exits. The child process will have its own console window."
- **libuv source** (`src/win/process.c`, v1.x, fetched 2026-12-01), the primary evidence for how this really behaves:
  - Non-detached: "Each process created with uv_spawn that is not spawned with the UV_PROCESS_DETACHED flag is assigned to a job of its own", with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` and `JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK`, "so only the processes that we explicitly add are affected, and _their_ subprocesses are not."
  - Detached: `process_flags |= DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP` (no console at all, which contradicts the docs' "its own console window").
  - `windowsHide`: "Avoid creating console window if stdio is not inherited" → `CREATE_NO_WINDOW`, plus `SW_HIDE`.
  - https://github.com/libuv/libuv/blob/v1.x/src/win/process.c
- **Community**: a Node core maintainer says the child "can still create a console window manually or through its own children" (nodejs/node#7653). https://github.com/nodejs/node/issues/7653 · An Electron developer on the Syncthing forum still saw a terminal despite `detached: true, windowsHide: true`, and notes Windows Terminal as the default console host on Windows 11 (forum, 2025). https://forum.syncthing.net/t/how-to-start-syncthing-while-hiding-the-terminal/24712 · An execa issue commenter: "DETACHED_PROCESS cannot be combined with CREATE_NO_WINDOW or CREATE_NEW_CONSOLE" (one person). https://github.com/sindresorhus/execa/issues/433

**What follows (inference from the libuv source; needs a test on this PC):** `spawn('cmd.exe', ['/d', '/s', '/c', 'npm start'], { cwd, windowsHide: true, stdio: 'ignore' or a log file })` without `detached` gives the whole tree one hidden console. If Iris quits, the job kills **only that cmd.exe**; npm's node and the project's electron.exe have silently broken away and keep running. So "the project outlives Iris" may come for free without `detached`, and `detached` is what brings the visible console windows back. `stdio: 'pipe'` would leave the children writing into a closed pipe once Iris is gone (EPIPE risk), so a log file or `ignore` is the safer form.

**Hidden console and apps that expect one**: a process under `CREATE_NO_WINDOW` still has a console, just not a visible one, so `process.stdout` works. Interactive prompts (e.g. a dev server asking "port in use, use another?") would wait forever. Could not find a report specific to Electron/Forge.

**Could not find**: whether Electron/Chromium puts the _main_ process in a job of its own that would capture children (the only hit is Electron 37.0.0-beta.7: "not all processes quit on close" on Windows, PR #47485, scope unchecked). https://releases.electronjs.org/release/v37.0.0-beta.7

## 3. Stopping

- **taskkill** (Microsoft docs): `/f` "Specifies that process(es) be forcefully terminated". `/t` "Terminates the specified process and any child processes which were started by it". https://learn.microsoft.com/windows-server/administration/windows-commands/taskkill
- Without `/F`, taskkill sends WM_CLOSE: "taskkill.exe works by iterating all windows on the system, and sending a WM_CLOSE when the process owner matches the specified pid" (containers/winquit README). https://github.com/containers/winquit · A windowless console process gives "can only be terminated forcefully" (Stack Overflow Q 55616090, plus Caddy forum 2017). The console's close event gives attached processes "5 seconds to exit gracefully". https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/questions/55616090/how-to-avoid-force-kill-to-stop-a-console-application · https://caddy.community/t/taskkill-requires-f-to-terminate-caddy/1102
- hermit-purple already has `closeWindow = (hwnd) => PostMessage(hwnd, WM_CLOSE, 0, 0)` and `topLevelWindows()` with pids (`src\win32.ts` lines 272–281, 833–870): the "ask the windows to close" half already exists.
- **tree-kill** 1.2.2 (last published 2019-12-11) on win32: `exec('taskkill /pid ' + pid + ' /T /F', callback)`. https://cdn.jsdelivr.net/npm/tree-kill@1.2.2/index.js · fkill 10.0.3 uses the `taskkill` package with `tree: true` by default.
- execa's source: "taskkill /T also cannot find the descendants of a process which exited", and killing the direct child first "would orphan its descendants". https://app.unpkg.com/execa@10.2.0/files/lib/terminate/kill-descendants.js · Cursor forum (2026): with Node `detached: true`, grandchildren were orphaned on Windows. https://forum.cursor.com/t/cursor-sdk-local-runtime-on-windows-background-shells-are-only-partially-killed-at-the-end-of-a-run-so-grandchild-processes-are-orphaned-and-keep-running/176867
- Job objects: Raymond Chen on kill-on-job-close (Old New Thing). https://devblogs.microsoft.com/oldnewthing/wp-json/wp/v2/posts/2433 · A 2026 package, `kill-em-all`, written because others failed (r/node 2026-02-05, author's own post, "initial tests"). https://github.com/cyco130/kill-em-all

**How Electron apps react to WM_CLOSE**: the BrowserWindow's `close` event fires. The usual template quits on `window-all-closed`, but an app that hides to the tray on `close` (as Iris itself will) will just hide and not quit. That's a pattern, not a documented guarantee (Stack Overflow Q 67109366). https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/questions/67109366/shutdown-electron-client-gracefully-from-external

**Options**: (a) WM_CLOSE to the tree's visible top-level windows (koffi, existing code), wait, then a fresh snapshot of the tree, then `taskkill /T /F` on the **root first**, then kill any survivors from the snapshot by pid. (b) Iris's own job object for processes it started (`CreateJobObject` + `AssignProcessToJobObject` through koffi, without kill-on-close, then `TerminateJobObject`). This only works for children created after the assignment, because libuv lets grandchildren break away from _its_ job; a job Iris makes itself without the breakaway flags would hold them. (c) For windowless dev servers, Ctrl+C through `GenerateConsoleCtrlEvent` from a helper attached to the console (not researched further).

**Pitfalls**: take the snapshot before killing (the parent dying loses the links). conhost.exe sits under each console root and goes with `/T`. Pid reuse: check the process's creation time before killing a pid saved earlier.

**Could not find**: a primary source on how Electron's main process handles WM_CLOSE sent to a hidden window; reliability numbers for taskkill /T.

## 4. Electron specifics

- **Versions** (registry.npmjs.org and releases.electronjs.org, 2026-12-01): electron **45.6.0** (2026-12-02 UTC; 45.5.0 was 2026-11-24, also 44.11.6 on the same day); 46.0.0-alpha.15 (2026-11-30). @electron-forge/cli and plugin-vite **8.0.1** (2026-09-29), the same as hermit-purple. vite 8.4.1, koffi **3.4.0** (2026-11-30; hermit-purple has 3.3.8). Forge 8: the Vite plugin is "no longer experimental and is covered by semver"; there's an optional `hotRestart` for main-process rebuilds. https://github.com/electron/forge/releases
- **setLoginItemSettings** (Electron docs, main): history "Removed `openAsHidden` option" (PR #52351; releases.electronjs.org lists it under v44.0.0-beta.1, not checked further). Windows options: `path` "Defaults to `process.execPath`", `args` ("Take care to wrap paths in quotes"), `enabled` (the Task Manager startup-approved key), `name`. For Squirrel: "set the launch path to your executable's name but a directory up, which is a stub application automatically generated by Squirrel which will automatically launch the latest version", i.e. `path.resolve(path.dirname(process.execPath), '..', path.basename(process.execPath))`. `getLoginItemSettings().executableWillLaunchAtLogin` ignores args. https://github.com/electron/electron/blob/main/docs/api/app.md
- **Known pitfalls**: electron/electron#32657 "openAtLogin doesn't work if app install path has space" (2022, closed as stale 2024-05-08; a workaround added the quotes through registry-js). https://github.com/electron/electron/issues/32657 · #42016 / #43333: doesn't work in APPX (not relevant to Squirrel). · In development, `process.execPath` is `node_modules\electron\dist\electron.exe`, so a login item set from `npm start` would start bare Electron (several reports, e.g. Arch mattermost FS#75165).
- **Starting hidden**: since `openAsHidden` is gone (and was macOS-only), use `args: ['--hidden']` (or any flag) and have the app not open the settings window when it sees it.
- **Alternatives**: a Startup-folder shortcut or a Task Scheduler "at log on" task (with a delay option). Neither is searched in depth here. Both would let the _development_ copy start at sign-in (`cmd /c npm start` in the repo, hidden). Could not find community comparisons for Electron specifically.
- **Single instance**: `app.requestSingleInstanceLock([additionalData])`: "If it failed to obtain the lock, you can assume that another instance ... is already running ... and exit immediately." Hermit-purple **doesn't** use it (no match in `src\main.ts`). It matters here because a sign-in copy plus an `npm start` copy would both try to bind the server port.
- **Packaging**: Forge's Squirrel maker gives Setup.exe + .nupkg + RELEASES and installs per user into `%LOCALAPPDATA%\<name>`; the zip maker "has no platform-specific dependencies". https://www.electronforge.io/config/makers/squirrel.windows · https://www.electronforge.io/config/makers/zip. Hermit-purple's forge config keeps Squirrel for Windows and limits zip to darwin.

**Could not find**: a 2026 Squirrel.Windows maintenance status; reports on the `enabled`/StartupApproved behaviour on Windows 11 26H1.

## 5. The server in the main process

Versions (registry.npmjs.org, 2026-12-01): `ws` 8.23.1 (2026-11-27), `fastify` 5.12.8 (2026-11-02), `hono` 4.13.23 (2026-11-26), `@hono/node-server` 2.1.11 (2026-11-20). All are actively published.

- Hono: "WebSocket support is built into @hono/node-server": install `ws`, create `new WebSocketServer({ noServer: true })` and pass it to `serve({ websocket })`. `@hono/node-ws` is deprecated. https://hono.dev/helpers/websocket · Two 2026 CVEs name @hono/node-server (CVE-2026-73565, CVE-2026-126343); fix versions not found.
- Plain `node:http` + `ws` (the `noServer` upgrade pattern) is what Hono wraps anyway, with two dependencies' worth of surface.
- **Tailscale Serve**: its proxy is Go's `httputil.ReverseProxy` (`ipn/ipnlocal/serve.go`). https://github.com/tailscale/tailscale/blob/main/ipn/ipnlocal/serve.go Go's ReverseProxy handles upgrades (`handleUpgradeResponse`) and for `text/event-stream` "return -1 // negative means immediately" (it flushes each write). https://github.com/golang/go/blob/master/src/net/http/httputil/reverseproxy.go So both WebSocket and SSE should pass through (inference from source; not tested). Serve adds `Tailscale-User-Login` etc. and strips spoofed copies. Its docs advise the backend "only listen on localhost" when trusting those headers. https://tailscale.com/docs/features/tailscale-serve
- **Android client**: okhttp-sse has "no reconnect, no resume" and drops the retry hint (DroidKaigi 2026 talk). https://speakerdeck.com/jss/server-sent-events-on-android-real-time-streams-that-survive-the-factory-floor-droidkaigi-2026 · OkHttp WebSocket has protocol ping/pong, with reconnects left to app code. Two blog sources conflict on whether Doze throttles or kills connections (dev.to, 2026). Either way the phone app needs a reconnect loop that re-reads the full state, which makes push-only-diffs a poor fit for both.

**Options**: (a) `node:http` + `ws`: least code to learn, one message format both ways. (b) Hono + node-server with built-in WS: routing and typed handlers, a little more weight. (c) Fastify + @fastify/websocket: heaviest, plugin system mostly unneeded for one client. SSE plus plain POSTs is equally viable through Serve; WebSocket only pays off if the phone sends often.

**Could not find**: any Tailscale doc that names WebSocket/SSE explicitly; fix versions for the Hono CVEs.

## 6. hermit-purple files to copy

- `C:\AI\hermit-purple\src\app-data.ts`: data folder (`Documents\Apps\Hermit Purple`, `HERMIT_PURPLE_DATA_DIR` override), `ABOUT.md` text, `writeSafely` (temp file + rename), `.broken-<date>` set-aside, field-by-field reading, unknown fields kept on save. Mixed with app-specific types (App, QuadrantApps, WebAddress, watch history) that Iris must strip out.
- `C:\AI\hermit-purple\src\app-data.test.ts`: its tests, with `fs.mkdtempSync(os.tmpdir() ...)` per test.
- `C:\AI\hermit-purple\src\tray.ts`: tray icon drawn from raw pixels (no image file), menu (open data folder, quit), tooltip status, `openFolder`.
- `C:\AI\hermit-purple\src\win32.ts`: koffi helpers (1,078 lines). Relevant to Iris: `exePathOfProcess` (OpenProcess + QueryFullProcessImageNameW), `topLevelWindows` (with pids), `processIdOfWindow`, `closeWindow` (WM_CLOSE), `isElevated`, `windowTitle`. Most of the rest is input/display code for later milestones.
- `C:\AI\hermit-purple\src\start-program.ts`: `spawn(exe, args, { cwd, detached: true, stdio: 'ignore' }).unref()`, with an `error` listener so a failed start doesn't crash main.
- `C:\AI\hermit-purple\src\app-windows.ts`: pure window filtering plus `samePath` (case-insensitive).
- `C:\AI\hermit-purple\src\main.ts`: wiring (electron-squirrel-startup, `whenReady`, tray creation, data folder); no single-instance lock, no login item.
- `C:\AI\hermit-purple\forge.config.mts`, `vite.main.config.mts` (koffi marked `external`), `vite.preload.config.mts`, `vite.renderer.config.mts`, `package.json` scripts (`lint` = oxlint + oxfmt + glossary check, `typecheck`, `test` = vitest).

**Gaps against `app-data-safety`**: (1) `ABOUT.md` names the repo and GitHub link and the files, as required. (2) No `shell.trashItem` use (the skill wants deletions to go to the Recycle Bin; hermit-purple has nothing user-made to delete, but Iris will when the user removes a project). (3) The module isn't self-contained: it imports `app-windows`, `view`, `watch-history` and `web-address`, so copying it means splitting the generic part (folder, ABOUT, safe write, read-over-defaults, keep unknowns) from the settings shape. (4) `prepareFolder` rewrites ABOUT.md only when its text differs, which matches "rewrites it when what's inside changes". (5) The test-folder rule is met through the env var in tests and in `--click-test`.

## Open questions for the parent session

- Test on this PC: does a non-detached, `windowsHide` `npm start` of mobile novels keep running, with no console window, after the Electron parent exits? (The libuv source says yes for grandchildren.)
- Is a PEB cwd read worth it, or is "exe/argument under the folder" enough for the user's real projects? Which projects run `node <relative script>`?
- Projects with no window (dev servers): is Ctrl+C through a console helper wanted, or straight to `/F`?
- Login item from a packaged Squirrel build, or a Task Scheduler entry that also covers the dev copy?
