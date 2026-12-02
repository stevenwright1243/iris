# 09: Add projects from the phone

**What to build:** the user adds projects from the phone app instead of editing the settings file: Iris looks in the project folders and offers what it finds, each with its package.json scripts as command choices, or the user types a custom command; they name it and it appears in the list. They can also add and remove project folders. Parent spec: [spec.md](../spec.md) (project finder, settings shape).

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** done (2026-12-02)

- [x] Iris core's finder looks one level deep in each project folder for `package.json` files and returns each folder with its scripts as command choices; folders already added are marked.
- [x] Adding a project gives it a generated id (not its path), a name (defaulting to the folder's name), a folder and a command, and saves it through the data store; the new full state goes to every connection.
- [x] A custom command can be added for any folder; a missing folder or empty command is refused with `badCommand`.
- [x] Project folders can be added and removed; removing one never touches the files in it.
- [x] Contract examples exist for the scan, add-project and project-folder commands and their errors; both sides parse them.
- [x] Server tests use temp folders with package.json files to cover the finder, adding (found and custom), the refusals, and the project folders being saved and reloaded.
- [ ] The phone app has an Add project screen (candidates with their script choices, or a custom command, plus a name) and project folders in its Settings screen; typing uses the phone's keyboard normally; the screens reflow in split screen and landscape. State holder tests cover the add flow. (The screens are built; the state holder tests weren't written, as the thread ran with light testing.)
- [x] Tried for real: add mobile novels from the phone with its `start` script. (Done with Hermit Purple instead, since mobile novels has no package.json directly in `C:\AI`, the folder used: see Tried below.)
- [x] The opening step (agreed 2026-12-02, see Comments): Iris core is the only thing that saves settings, and saves one project at a time onto the file's own entry, by the rules below; server tests cover each rule, and contract examples exist for the two new errors (a failed save; a settings file that can't be read right now).

## Comments

**2026-12-02, from the architecture review after ticket 04 (Iris core's write path).** Decided with the user, by grilling:

1. **The file is the truth.** Every save reads `settings.json` as it is at that moment and applies the one change on top; what Iris core has in memory is never written out whole.
2. **Save first, then show.** Only a saved change is published. If the save fails (disk full, file locked), the command answers with an error and the full state stays as it was.
3. **Mid-edit means refuse.** If the file is half-written when a command arrives, the command is refused with its own error code and a plain message ("finish editing it on the PC"), and the file is left alone. A broken file is set aside only at start, never while the PC app runs.
4. **The file watch stays**, so edits made by hand keep working. Iris core's own saves fire it too; nothing has changed by then, so nothing is pushed twice.
5. **One project at a time, by id.** Adding, changing, reordering or removing writes onto the file's own entry for that id, so the entries Iris can't use, and the fields of each project this version doesn't know, survive. Of two entries with the same id, the first is the project and the rest count as entries Iris can't use (done on the reading side, 2026-12-02).

Why it matters: writing the list whole from what was read would drop both. Until this ticket, the types forbid it (`SettingsChanges` in `pc/src/settings.ts` leaves `projects` out, and a test holds that). Ticket 10's edits use the same per-project save.

**2026-12-02, from ticket 06's trial (open question: put it to the user before starting).** Two projects in one folder can't be told apart: the running rules go by folder, so while one runs, the other shows Running too and its Start is greyed (seen with two commands for mobile novels' folder). Adding a second command for a folder that's already a project (e.g. its `dev` script beside `start`) would give exactly that. Options: allow it and say so in the add screen; refuse it (one project per folder); or tell them apart only when Iris started them (their own trees), accepting that one started by hand shows both.

## Built (2026-12-02)

- Saving (`settings.ts`, `saveOneChange`): each save reads `settings.json` as it is, judges the change on that (one project per folder, a folder already listed), applies it to the file's own list, and writes safely; only then does Iris core show it. A half-written file answers `settingsBusy` and is left alone; a failed write (tested with a read-only file) answers `saveFailed`, with the temporary file cleaned up; a `projects` or `projectFolders` that isn't a list answers `saveFailed` saying so, and is left for the user to fix.
- New commands: `scan` (answered with `candidates`), `addProject`, `addProjectFolder`, `removeProjectFolder`. The full state gains `projectFolders` (default none). Folders must be full paths (a drive or `\\server\share`) and exist. Ids are `p-` plus the folder's name (`p-mobile-novels`), `-2` and on if an entry in the file has it already.
- Phone app: an Add button on the projects screen (while connected) opens the Add project screen: what the PC app found (a project already is shown as such and can't be picked), and a form (command, with the folder's scripts as chips; name, blank meaning the folder's name; folder). Settings lists the project folders with Remove, and a field to add one. Both screens scroll, so they fit split screen and landscape.

## Tried (2026-12-02)

On the S24+ over Tailscale, with the PC app on a scratch data folder (no projects, no project folders). The user added `c:/ai` as a project folder in Settings, opened Add project, and added Hermit Purple from what was found; it appeared in the list. The first try (0.7.0) showed "Nothing found": the phone's navigation had no ViewModel decorator, so every screen's state holder lived as long as the app and Add project kept its first, empty scan. Fixed in 0.7.1 (`Navigation.kt`, `rememberViewModelStoreNavEntryDecorator`), which worked. Iris's text boxes opened the phone's keyboard with one tap (confirmed by the user); split screen works too (confirmed by the user); landscape wasn't tried.

**Decided by the user (2026-12-02): one project per folder.** The add screen marks folders already added, and adding a second project in a folder that already has one is refused; to use another script, the user edits the project (ticket 10).
