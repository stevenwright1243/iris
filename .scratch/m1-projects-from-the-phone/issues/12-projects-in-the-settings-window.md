# 12: Projects in the settings window

**What to build:** the user can do at the PC everything they can do from the phone app with projects: add (found or custom command), rename, change the command, reorder, remove, and add or remove project folders. A change made in either place shows in the other straight away. Parent spec: [spec.md](../spec.md).

**Blocked by:** 10 (Edit projects from the phone), 11 (Tray, settings window, and picking the phone).

**Status:** ready-for-agent

- [ ] The settings window lists the projects and project folders and offers add, edit, reorder and remove, all through the preload bridge's existing commands (Iris core gains nothing new).
- [ ] The settings window updates when the phone app changes something, and the phone app updates when the settings window does.
- [ ] Errors (e.g. `badCommand`) show in the settings window in plain words.
- [ ] Tried for real: add a project in the settings window and see it appear on the phone; rename it on the phone and see the settings window change.
