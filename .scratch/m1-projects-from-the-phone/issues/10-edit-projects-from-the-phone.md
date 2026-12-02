# 10: Edit projects from the phone

**What to build:** the user keeps the project list tidy from the phone app: rename a project, change its command, reorder the list, and remove a project from Iris, which never touches its folder or files. Parent spec: [spec.md](../spec.md).

**Blocked by:** 09 (Add projects from the phone).

**Status:** done (2026-12-02)

- [x] Iris core edits a project's name and command (keeping its id, so it stays the same project), sets the list's order, and removes a project from the list only.
- [x] Editing or removing an unknown project is refused with `unknownProject`; an empty command with `badCommand`.
- [x] Removing a running project leaves it running (removing never stops or deletes anything); the phone app says so before removing.
- [x] Contract examples exist for the edit, reorder and remove commands; both sides parse them.
- [x] Server tests cover each edit, the order surviving a reload, removal leaving the folder untouched, and the refusals.
- [ ] The phone app has an Edit project screen (name, command, remove) and a way to reorder the list; state holder tests cover them. (The screen is built; the state holder tests weren't written, as the thread ran with light testing.)
- [x] Tried for real on the phone (see Tried below).

## Built (2026-12-02)

- New commands: `editProject` (name and command; a blank name means the folder's), `reorderProjects` (the ids named come first, in that order, then the rest as they were; an id named twice counts once; an unknown one refuses the whole reorder with `unknownProject`), `removeProject`. Each saves through ticket 09's `saveOneChange`, changing only the project's own entry (the first usable one with that id): entries Iris can't use, later copies with the same id, and unknown fields stay where they are. A reorder changes only each project's `order`.
- Phone app: tapping a project on the list opens its Edit project screen: command and name with Save, its place in the list with Move up and Move down (sent at once, shown live), and Remove from Iris, which asks first and says when the project is running that it will keep running. The screen scrolls, so it fits split screen and landscape.

## Tried (2026-12-02)

On the S24+ over Tailscale (0.8.0), with the PC app on a scratch data folder and three stand-in projects (Alpha, Beta, Gamma, each a script that keeps running). The user renamed, moved and removed projects ("everything seems to have worked"). On the PC after: the saved list held only Gamma, and Alpha and Beta, removed while running, were still running, as they should be.

## Comments

**2026-12-02.** Each edit here saves through ticket 09's per-project save (its Comments hold the rules: the file is the truth, save first then show, a half-written file refuses the command). A server test checks that an edit keeps a field this version doesn't know on the edited project, and leaves an entry Iris can't use where it was.
