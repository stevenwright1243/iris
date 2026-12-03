# 12: Projects in the settings window

**What to build:** the user can do at the PC everything they can do from the phone app with projects: add (found or custom command), rename, change the command, reorder, remove, and add or remove project folders. A change made in either place shows in the other straight away. Parent spec: [spec.md](../spec.md).

**Blocked by:** 10 (Edit projects from the phone), 11 (Tray, settings window, and picking the phone).

**Status:** built (2026-12-03); waiting on the user's trial with the phone

- [x] The settings window lists the projects and project folders and offers add, edit, reorder and remove, all through the preload bridge's existing commands (Iris core gains nothing new).
- [x] The settings window updates when the phone app changes something, and the phone app updates when the settings window does.
- [x] Errors (e.g. `badCommand`) show in the settings window in plain words.
- [x] The settings window shows a note for each saved project entry Iris can't use, saying which one and why (agreed 2026-12-02; until now only the PC app's log says so, through `unusableProjects` in `pc/src/settings.ts`). The phone app's list stays clean. This is the one thing Iris core gains here.
- [ ] Tried for real: add a project in the settings window and see it appear on the phone; rename it on the phone and see the settings window change.

## Built (2026-12-03)

Built before ticket 11's trial with the phone, since nothing here depends on how that goes.

- **The page** (`settings-window-projects.ts`, with `page-dom.ts`'s helpers and two new sections in `index.html`): Projects (each with its state in a word, Up, Down, Edit and Remove; "Add a project" opens a panel with what the project finder found, each with its commands to pick from, and boxes for a folder and command of the user's own) and Project folders (Remove, and a box to add one). Every button sends one of the phone app's commands through `iris.send`; the lists are drawn from the full state that comes back through `onState`.
- **A form open while the phone changes things:** the edit form keeps only what the user typed, so saving it doesn't undo a rename made on the phone meanwhile; a project removed on the phone closes its form; the add panel asks the project finder again on each new full state. One command is sent at a time, so a double click can't add twice.
- **The note:** Iris core gained `unusableEntries()` and `onUnusableChange` (the lines it already logged, for projects and shortcuts both); the window shows them under the projects and hears of changes through the bridge's new `onUnusable` event.
- **The window is bigger** (640 by 760), since it now holds three sections.
- **Tests** (`server-window.test.ts`): a project added in the window reaches the phone's WebSocket, one renamed on the phone shows in the window's state, reorder, remove and the folders go through the same commands, a refused command answers in words, and the unusable entries are given and given again when the file is mended. The page itself has no tests (no seam reaches a page).
- **Tried on this PC** with a scratch data folder (driven through the window): add from a found folder, "Use this folder", a refused add's message, reorder, rename, remove, a refused and an accepted project folder, and the note renumbering itself after a remove. A code review followed, and its fixes (the edit form keeping only typed text, one command at a time, the add panel asking again) passed the checks but were not tried in the window.

**Not done:** hiding a found folder (the phone app can; here hidden ones are just left out), and a Browse button for folders (the ticket keeps to the existing commands, so the path is typed or pasted).
