# 09: Add projects from the phone

**What to build:** the user adds projects from the phone app instead of editing the settings file: Iris looks in the project folders and offers what it finds, each with its package.json scripts as command choices, or the user types a custom command; they name it and it appears in the list. They can also add and remove project folders. Parent spec: [spec.md](../spec.md) (project finder, settings shape).

**Blocked by:** 04 (Tracer: the phone app shows the project list).

**Status:** ready-for-agent

- [ ] Iris core's finder looks one level deep in each project folder for `package.json` files and returns each folder with its scripts as command choices; folders already added are marked.
- [ ] Adding a project gives it a generated id (not its path), a name (defaulting to the folder's name), a folder and a command, and saves it through the data store; the new full state goes to every connection.
- [ ] A custom command can be added for any folder; a missing folder or empty command is refused with `badCommand`.
- [ ] Project folders can be added and removed; removing one never touches the files in it.
- [ ] Contract examples exist for the scan, add-project and project-folder commands and their errors; both sides parse them.
- [ ] Server tests use temp folders with package.json files to cover the finder, adding (found and custom), the refusals, and the project folders being saved and reloaded.
- [ ] The phone app has an Add project screen (candidates with their script choices, or a custom command, plus a name) and project folders in its Settings screen; typing uses the phone's keyboard normally; the screens reflow in split screen and landscape. State holder tests cover the add flow.
- [ ] Tried for real: add mobile novels from the phone with its `start` script.
