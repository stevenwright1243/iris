# 10: Edit projects from the phone

**What to build:** the user keeps the project list tidy from the phone app: rename a project, change its command, reorder the list, and remove a project from Iris, which never touches its folder or files. Parent spec: [spec.md](../spec.md).

**Blocked by:** 09 (Add projects from the phone).

**Status:** ready-for-agent

- [ ] Iris core edits a project's name and command (keeping its id, so it stays the same project), sets the list's order, and removes a project from the list only.
- [ ] Editing or removing an unknown project is refused with `unknownProject`; an empty command with `badCommand`.
- [ ] Removing a running project leaves it running (removing never stops or deletes anything); the phone app says so before removing.
- [ ] Contract examples exist for the edit, reorder and remove commands; both sides parse them.
- [ ] Server tests cover each edit, the order surviving a reload, removal leaving the folder untouched, and the refusals.
- [ ] The phone app has an Edit project screen (name, command, remove) and a way to reorder the list; state holder tests cover them.

## Comments

**2026-12-02.** Each edit here saves through ticket 09's per-project save (its Comments hold the rules: the file is the truth, save first then show, a half-written file refuses the command). A server test checks that an edit keeps a field this version doesn't know on the edited project, and leaves an entry Iris can't use where it was.
