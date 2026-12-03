# Trying a change on the phone

How to put a build on the user's phone and have them try it against the PC app, when they're away from home (mobile data, Tailscale on). First done for ticket 04; `tools/phone-trial.ps1` does the setup and teardown since ticket 07 (its header has the options).

## Steps

1. **Raise the version** in `phone/app/build.gradle.kts` (`versionCode` and `versionName`), so the phone's Settings screen shows the new one. It goes in the commit that marks the ticket done.
2. **Write the trial's projects** to a JSON file in the scratchpad: an array of `{id, name, folder, command, order}`. Give each project its own folder: the running rules go by folder, so two projects in one folder show the same state (ticket 06's trial); the script refuses it.
3. **Start the trial** under the watchdog from the PowerShell tool (it builds the APK, a few minutes):
   `node "$HOME/.claude/tools/watchdog.mjs" --log "<scratchpad>\trial.log" --timeout 900 -- powershell -NoProfile -ExecutionPolicy Bypass -File C:\AI\Iris\tools\phone-trial.ps1 start -DataDir "<scratchpad>\iris-trial" -Projects "<projects.json>"`
   It finishes once the PC app listens, this PC is refused (403) and the APK is sent; the PC app runs on after it, on the scratch data folder (never the real `Documents\Apps\Iris`). Its last lines name the PC's name for the phone's Settings screen and the PC app's log.
4. **Tell the user the steps** in the reply, as a numbered list, and end the turn: tap the file named `iris-<version>-debug.apk` (My Files > Internal storage > Iris), choose Update, open Iris, and what to look for.
5. **When the user answers**, check first that the PC app is still listening (`netstat -ano | grep :4870`): it stops if the session restarted meanwhile. Start it again before reading their answer as a failure. Check on the PC what they can't see (leftover processes, console windows) by process name or folder, never by a search text that's in your own command line.
6. **A trial already running** (perhaps from another session): `phone-trial.ps1 status` names its data folder (recorded in `tools/phone-trial.current`), whether its PC app listens, and its shortcuts; `restart` and `stop` use that folder when `-DataDir` is left out.
   **A change to the PC app mid-trial**: `phone-trial.ps1 restart` (under the watchdog too) ends only the PC app's own processes and starts it again on the same folder, keeping what the user changed there (project folders, added projects) and leaving their projects running. **A change to `tools/shortcuts/shortcuts.json`**: `restart -Shortcuts C:\AI\Iris\tools\shortcuts\shortcuts.json` puts that list in the trial first. A change to the phone app is a new APK instead: `./gradlew assembleDebug`, then `tailscale file cp <apk> stevens-s24:`; raise the version first so the Settings screen tells the builds apart.
7. **After**: `phone-trial.ps1 stop -DataDir "<scratchpad>\iris-trial" -EndProjects` closes the PC app through its window (as the user would), ends what's left of it and of the trial's projects, checks the port and deletes the folder. Without `-EndProjects`, the projects' processes are left running, and they keep the trial's log files open (they inherit the PC app's redirected output), so the folder can't be deleted until they end: leave it in the scratchpad and say so.

## Known

- No Windows Firewall rule was needed for the development Electron to be reached over Tailscale.
- The app's signing key lets a debug build update the installed app; without it (GitHub's builds) the phone refuses the update.
- Quitting the PC app by closing its window leaves what it started running (by design); ending its process tree by force would take the projects it started with it.
