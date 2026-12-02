# Trying a change on the phone

How to put a build on the user's phone and have them try it against the PC app, when they're away from home (mobile data, Tailscale on). First done for ticket 04 (2026-12-02).

## Steps

1. **Raise the version** in `phone/app/build.gradle.kts` (`versionCode` and `versionName`), so the phone's Settings screen shows the new one. Build: `gradlew assembleDebug`. The APK is `phone/app/build/outputs/apk/debug/iris-<version>-debug.apk`.
2. **Start the PC app on a scratch data folder** (never the real `Documents\Apps\Iris`): a new folder in the scratchpad holding a `settings.json` with the test projects and the phone as `allowedPhone`, `IRIS_DATA_DIR` pointing at it, then `npm start` in `pc/` under the watchdog. The phone's stable device id: `tailscale whois --json <the phone's address>`, `Node.StableID`; its address is in `tailscale status`. Wait for `Iris is listening on <address>:<port>` in the log.
3. **Check from this PC**: `curl http://<the PC's Tailscale address>:4870/state` answers 403 (this PC isn't the phone).
4. **Send the APK**: `tailscale file cp <apk> stevens-s24:`. It lands in the phone's My Files, `Internal storage > Iris`.
5. **Tell the user the steps** in the reply, as a numbered list, and end the turn: tap the file named `iris-<version>-debug.apk`, choose Update, open Iris, and what to look for. The PC's name for the phone's Settings screen, if it isn't saved yet, is the `Self.DNSName` of `tailscale status --json`.
6. **When the user answers**, check first that the PC app is still listening (`netstat -ano | grep :4870`): it stops if the session restarted meanwhile. Start it again before reading their answer as a failure.
7. **After**: stop the PC app's whole process tree, check nothing listens on the port, and delete the scratch data folder.

## Known

- No Windows Firewall rule was needed for the development Electron to be reached over Tailscale.
- The app's signing key lets a debug build update the installed app; without it (GitHub's builds) the phone refuses the update.
