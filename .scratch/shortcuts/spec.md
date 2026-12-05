# Shortcuts: one-tap PC controls on the phone

Agreed with the user 2026-12-03. The first of the planning doc's "PC-level controls".

## What it gives

A grid of icons at the bottom of the phone app's main screen, four to a row, with Open Artemis as a full-width button under it. Each icon is a **shortcut**: one tap does one thing on the PC. Its icon is the program's own (taken from the PC); a lit tile with a check badge means on or running, a dim tile means off, and a word under the name says the state as well (never colour alone).

There are three kinds:

- **Switch**: on and off, each a command, and a way for Iris to tell which it is now: a file exists, a process is running, or a check command exits with 0. A tap runs the opposite of the current state.
- **App**: a program to open and close. It counts as running when any process is under its folder (or matches its own process pattern), however it was started, by the running rules projects use. A tap opens it; closing asks on the phone first, then closes its windows and ends what's left the way Stop does (or runs its own close command if it has one).
- **Action**: one command (no state). Its last line of output is shown when it ends.

## The user's eight (2026-12-03)

| Shortcut   | Kind   | What it runs                                                            | How Iris tells its state                                                     |
| ---------- | ------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Autopilot  | switch | `~/.claude/tools/autopilot/toggle.ps1` (flips it, and the desktop icon) | `~/.claude/autopilot.on` exists                                              |
| Quick RGB  | switch | `rgb.pyw fast-on` / `fast-off` (`C:\AI\Personal\rgb-toggle`)            | the rainbow process (`rgb.pyw run`) is running                               |
| LG monitor | switch | `rgb.pyw lg`                                                            | a check: `lg_screen.is_on()`                                                 |
| Basalt     | app    | `open-basalt.ps1`; closed by `stop-basalt.ps1`                          | processes under `C:\AI\basalt` (finds a second server started elsewhere too) |
| T3 Code    | app    | its exe                                                                 | processes under its install folder                                           |
| Claude     | app    | the Claude desktop app, by its Start menu entry                         | processes under `WindowsApps\Claude_*`                                       |
| ComfyUI    | app    | the portable one, `C:\AI\comfyui\start-comfyui.bat`                     | processes under `C:\AI\comfyui`                                              |
| Dump VRAM  | action | a script: ComfyUI unloads its models (stays running), Basalt is closed  | none                                                                         |

## Decisions

- **Shortcuts are written in `settings.json` by hand for now**; an Add/Edit shortcut screen on the phone comes later as its own step.
- **Real icons from the PC**: a shortcut names an `.ico`, `.exe`, `.dll` (with `,index`) or `.png`; the PC app turns it into a PNG the phone fetches.
- **Close asks first** on the phone (closing T3 Code or Claude can end the session the user is working in). Switches and actions don't ask.
- **Not Projects**: an app shortcut's open command is fire-and-forget (a launcher that exits at once is normal), so its state comes only from what's running, unlike a project's start, which fails when its command ends early. Close shares the projects' stop sequence.
- Built straight onto master, in small commits (the user's choice).

## Tickets

In [issues/](issues/): 01 the PC app's side, 02 icons, 03 the phone's grid, 04 setting up the eight and trying them.
