# Trying a change on the phone

How to put a build on the user's phone and have them try it against the PC app, when they're away from home (mobile data, Tailscale on).

## The user's everyday PC app: the usual way

Since 2026-12-05 the user's own copy of the PC app runs from this checkout on their real data, `Documents\Apps\Iris`, started by `tools/iris-app.ps1` (at sign-in too; its header has the options). Most changes are tried on it:

- **A change to the PC app**: after its commit, `iris-app.ps1 restart` under the watchdog (`node "$HOME/.claude/tools/watchdog.mjs" --log "<scratchpad>\restart.log" --timeout 300 -- powershell -NoProfile -ExecutionPolicy Bypass -File C:\AI\Iris\tools\iris-app.ps1 restart`). It ends only the PC app's own processes, leaving the user's projects running, and finishes once the app listens and this PC is refused (403). The phone loses Iris for a few seconds.
- **A change to the phone app**: a new APK (`./gradlew assembleDebug`, then `tailscale file cp <apk> stevens-s24:`); raise the version first so the Settings screen tells the builds apart.
- **A change to `tools/shortcuts/shortcuts.json`** reaches it only through the `shortcuts` in its `settings.json`, which is the user's real data: ask first, then change that list (the PC app follows the file).
- `iris-app.ps1 status` says whether it listens and where its log is (`%LOCALAPPDATA%\Iris\pc-app.log`). It's the user's real data: no test projects, no made-up shortcuts, nothing deleted.

## Seeing what the phone saw: the phone log

While the phone's Settings › Diagnostics › "Send diagnostics to the PC" is on, the phone app sends its `PhoneLog.say(tag, text)` lines to the PC app each second, which adds them to `phone-log.txt` in its data folder (`Documents\Apps\Iris`, or a trial's folder; at 1 MB it moves to `phone-log.old.txt`). One line each: when (UTC), the tag, the text.

- **After the user tries a change, read the log's tail first** (`Get-Content <data folder>\phone-log.txt -Tail 60`), before asking for a video. Ask the user to switch it on if the file isn't growing. A video is still the way to see how it looks.
- **A change that bets on how the phone behaves** (an Android API new to this app, One UI's own ways, timing) says what it observes through `PhoneLog.say`, so the first trial shows whether the bet held. 0.64.0 bet on a listener that never fired, unseen until the user's next video, and 0.70.1 needed a readout build to see a late report.
- **A video from the user** (a screen recording in an attachment): `node "$HOME/.claude/tools/video-frames.mjs" <video> --out <scratchpad>\<name>` makes contact sheets with each frame's time on it, for Read; its header has the options (a time window and a higher `--fps` to see motion, `--crop` and a wider `--width` for small text).
- What's logged now: `cover` (the windows the accessibility service sees and the share of Iris in sight) and `theater` (theater's window and where the picture is going), both in `ui/picture/`.

## A trial on a scratch folder

For a change that mustn't touch the user's data (made-up projects, a risky change to how settings are saved): `tools/phone-trial.ps1` (its header has the options). The everyday app holds the port, so it's stopped for the trial (`iris-app.ps1 stop`) and started again after (`iris-app.ps1 start`), with the user's go-ahead: the phone shows the trial's projects meanwhile, not theirs.

1. **Raise the version** in `phone/app/build.gradle.kts` (`versionCode` and `versionName`), so the phone's Settings screen shows the new one. It goes in the commit that marks the ticket done.
2. **Write the trial's projects** to a JSON file in the scratchpad: an array of `{id, name, folder, command, order}`. Give each project its own folder: the running rules go by folder, so two projects in one folder show the same state (ticket 06's trial); the script refuses it.
3. **Start the trial** under the watchdog from the PowerShell tool (it builds the APK, a few minutes):
   `node "$HOME/.claude/tools/watchdog.mjs" --log "<scratchpad>\trial.log" --timeout 900 -- powershell -NoProfile -ExecutionPolicy Bypass -File C:\AI\Iris\tools\phone-trial.ps1 start -DataDir "<scratchpad>\iris-trial" -Projects "<projects.json>"`
   It finishes once the PC app listens, this PC is refused (403) and the APK is sent; the PC app runs on after it, on the scratch data folder (never the real `Documents\Apps\Iris`). Its last lines name the PC's name for the phone's Settings screen and the PC app's log.
4. **Tell the user the steps** in the reply, as a numbered list, and end the turn: tap the file named `iris-<version>-debug.apk` (My Files > Internal storage > Iris), choose Update, open Iris, and what to look for.
5. **When the user answers**, check first that the PC app is still listening (`netstat -ano | grep :4870`): a trial's stops if the session restarted meanwhile. Start it again before reading their answer as a failure. Check on the PC what they can't see (leftover processes, console windows) by process name or folder, never by a search text that's in your own command line.
6. **A trial already running**, perhaps from another session: `phone-trial.ps1 status` names its data folder (recorded in `tools/phone-trial.current`), whether its PC app listens, and its shortcuts; `restart` and `stop` use that folder when `-DataDir` is left out. `start` refuses while one listens, or while the everyday app does.
   **A change to the PC app mid-trial**: `phone-trial.ps1 restart` (under the watchdog too) ends only the PC app's own processes and starts it again on the same folder, keeping what was changed there and leaving its projects running. **A change to `tools/shortcuts/shortcuts.json`**: `restart -Shortcuts C:\AI\Iris\tools\shortcuts\shortcuts.json` puts that list in the trial first.
7. **After**: `phone-trial.ps1 stop -DataDir "<scratchpad>\iris-trial" -EndProjects` ends the PC app's processes (it runs in the tray, with no window to close) and the trial's projects', checks the port and deletes the folder. Without `-EndProjects`, the projects' processes are left running, and they keep the trial's log files open (they inherit the PC app's redirected output), so the folder can't be deleted until they end: leave it in the scratchpad and say so.

## Known

- No Windows Firewall rule was needed for the development Electron to be reached over Tailscale, until an "allow access?" prompt closed unanswered and left Block rules for `pc\node_modules\electron\dist\electron.exe` (2026-12-03): the phone then timed out with no other sign. Any Electron run from `pc\` can raise that prompt, a scratch script included, since it's the same program; `phone-trial.ps1` (start, restart, status) warns about such rules, and taking them away needs the user's administrator approval.
- The app's signing key lets a debug build update the installed app; without it (GitHub's builds) the phone refuses the update.
- **The data folder's `logs\` holds the user's private text.** Each project's and shortcut's output has its own log there (`p-sillytavern.log` carries SillyTavern's chat); a search over the folder printed some of it (2026-12-05). Search only the PC app's own log (`trial-pc-app.log` in a trial), and by an Iris-only phrase.
- Quitting the PC app by closing its window leaves what it started running (by design); ending its process tree by force would take the projects it started with it.
