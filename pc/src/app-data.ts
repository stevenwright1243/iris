// Where the user's data lives, and reading and saving its files safely (main
// process; Node only, no Electron inside, so it can be tested). The
// `app-data-safety` way: one folder, `Documents\Apps\Iris`, that explains
// itself in an ABOUT.md; files written so a crash mid-save, a broken file, or
// a newer or older build never loses what's in them. Built from the generic
// part of Hermit Purple's `src/app-data.ts`; what the settings hold is in
// settings.ts.
import fs from 'node:fs';
import path from 'node:path';

/** Everything in a saved file: an object with any keys, values unchecked. */
export type Saved = Record<string, unknown>;

/**
 * The data folder: `Apps\Iris` in the Documents folder Windows gives
 * (`documents`, from Electron's `app.getPath('documents')`), unless the
 * environment variable IRIS_DATA_DIR points elsewhere, as every automated run
 * does (a temporary folder), so they never touch the real one.
 */
export const dataFolder = (
  documents: string,
  env: Record<string, string | undefined>,
) => env.IRIS_DATA_DIR ?? path.join(documents, 'Apps', 'Iris');

// Update this whenever a file or folder is added to the data folder: the
// app rewrites the folder's ABOUT.md when this text changes.
const ABOUT = `# Iris

This folder belongs to Iris, the app that starts and stops the user's
projects on this PC from their Android phone, over Tailscale. It's built from
\`C:\\AI\\Iris\` (https://github.com/stevenwright1243/iris); this folder is
written by its PC app.

- \`settings.json\`: the PC app's settings, re-read whenever it's saved:
  - \`projects\`: the user's projects, each with an \`id\` (any text, unique),
    a \`name\`, its \`folder\`, the \`command\` that starts it, and its
    \`order\` in the list (lowest first); optionally the \`webAddress\` of the
    page it serves, and \`guestPage: true\` for one whose page the phone shows
    inside Iris, on a row of its own (mobile novels). An entry the app can't use (one of
    those missing, or an id an earlier entry has) is left as it is and not
    shown; the PC app's log says which and why.
  - \`allowedPhone\`: the one device let in, as Tailscale names it: its
    stable device \`id\` and \`name\`. Picked in the PC app's settings window
    (open it from the tray icon); the phone can't change it. Until it's
    set, every device is refused.
  - \`port\`: the port the PC app listens on, on the PC's Tailscale address
    (4870 unless set).
  - \`projectFolders\`: the folders the PC app looks in (one level down)
    when the phone asks what projects it could add. Removing one only stops
    it looking there; nothing in it is touched.
  - \`hiddenFolders\`: folders hidden from that list on the phone (shown
    apart, under Hidden, to show again). Nothing in them is touched.
  - \`shortcuts\`: the phone's one-tap buttons, written by hand. Each has an
    \`id\`, a \`name\`, the \`folder\` its commands run in, an optional \`icon\`
    (an .ico, .exe, .dll with \`,<index>\`, or .png) and a \`kind\`:
    - \`switch\`: \`on\` and \`off\` commands, and \`isOn\`, how the PC app
      tells which it is: \`{ "file": <path> }\` (on while it exists),
      \`{ "processes": <folder>, "commandLine": <pattern> }\` (on while a
      process under that folder, or whose command line matches that
      regular expression, runs; either or both), or \`{ "command": <check> }\`
      (on while it exits with 0; run every 10 seconds). An optional
      \`lgModeBeforeOff\` (\`5k2k\` or \`4k\`) sets the LG to that resolution
      first when it's turned off (the LG monitor's switch). Or
      \`builtIn\` in place of the commands and check, for one built into
      the PC app (\`monitorSwitch\`: the monitor switch, on while the HP is
      the active monitor). A switch's \`iconOn\` is its icon while on.
    - \`app\`: an \`open\` command; running while a process is under its
      folder, or under \`processes\` if given (a \`*\` in it stands for any
      part of one folder's name). Closed by its \`close\` command if it has
      one, otherwise as a project is stopped.
    - \`action\`: a \`run\` command; the phone shows its last line of output.
      Or \`builtIn\` in place of \`run\`, for one built into the PC app
      (\`stopAi\`: Stop AI).
    An entry can instead be \`{ "stack": "<id>" }\`: a place in the grid for
    that engine or app of the AI stack file (C:\\AI\\ai-stack\\stack.json),
    which says the rest. Only what this list names is shown: nothing from
    the stack file appears by itself.
  - \`threadWatch\`: \`true\` while the thread watch is on (the switch in the
    phone's Settings): the PC app then reads T3 Code's threads every few
    seconds, and the phone notifies when one finishes, fails or waits on
    the user. It only reads from T3 Code, with a read-only pass it asks T3
    Code for and keeps in memory, never in this folder.
  - \`dictationWords\`: the words for dictation to get right (names,
    jargon), each as it should be written; one that dictation writes as
    something else has that after an equals sign (\`Melo = mellow\`), and
    is swapped in for it. Kept from the phone's Settings, and from the
    phone's dictation button held 3 seconds.
  - \`dictationStyle\`: how dictations are written: \`formal\` (unless set),
    \`casual\` (less punctuation) or \`veryCasual\` (no capitals or
    punctuation). Picked in the phone's Settings.
  - \`pcDictation\`: \`false\` to turn off dictating on the PC by holding
    Ctrl+Win (the tray menu's switch). What's dictated is never kept here.
  - \`t3Folder\`: T3 Code's own folder (\`.t3\` in the user's folder unless
    set), where the PC app finds T3 Code's command and its running server.
  - \`quadrantApps\`: each quarter of the LG's app (\`topLeft\`, \`topRight\`,
    \`bottomLeft\`, \`bottomRight\`; null for none), each its \`name\` and
    \`exe\`, picked on the phone's Picture page. The phone's quadrant
    buttons bring it forward into its quarter, starting it if need be. Copied
    once from Hermit Purple's settings when first needed.
  - \`webAddresses\`: the web addresses the Picture page opens in Chrome,
    each an \`id\`, a \`name\` and a plain http or https \`url\`, in order.
    Copied once from Hermit Purple's, likewise.
  - \`watchHistory\`: the last 20 videos played in VLC, newest first, each
    its \`file\`, VLC's \`name\` for it and when (\`watchedAt\`), recorded
    while the PC app runs. Copied once from Hermit Purple's, likewise.
  - \`explorerFolders\`: File Explorer's menu's folder shortcuts on the
    Picture page, full paths, in order (the Desktop, the videos folder and
    C:\\AI until first changed).
  - \`discordLastVoice\`: the voice channel Discord was last seen in, which
    Discord's menu's Reconnect joins.
  - \`discordRecentVoice\`: the voice channels of the last 5 servers Discord
    was seen in (one per server, newest first, each its \`channel\`,
    \`server\` and \`link\`), which Discord's menu's "Join a server" lists.
  - \`qbittorrentPaused\`: the torrents qBittorrent's menu's Pause stopped,
    each its \`hash\` and when (\`pausedAt\`), so Resume starts again only
    those, and only within 24 hours. Recorded by the PC app; Resume clears
    it.
  - \`activeMonitor\`: only while the HP is the active monitor (the phone's
    monitor switch: the picture and the window buttons on the HP, turned
    to landscape): \`monitor\` \`hp\`, the HP's \`device\` name and its whole
    display \`mode\` from before (put back when the LG is active again).
    Written by the PC app before it changes anything, and taken out once
    the LG is active again.
- \`discord-api.json\`: the Discord app (made by the user on Discord's
  developer site) through which the Picture page's Discord menu mutes,
  deafens, leaves and rejoins the voice call, lists its people and sets
  their volume: its \`clientId\` and
  \`clientSecret\` (written by hand), and the \`accessToken\`,
  \`refreshToken\` and \`expiresAt\` Discord gives once the user approves
  it in Discord (written by the PC app). Secret: don't share it. Without it,
  the menu says the call isn't set up.
- \`discord-devices.json\`: while the phone's mic is on (the Picture page's
  mic button), Discord's mic and speaker from before (\`before\`) and the
  ones Iris set (\`set\`), by Windows' device ids, so they're put back when
  the mic goes off or the PC app next starts. Written by the PC app and
  deleted once they're back.
- \`settings.json.broken-<date>\`: a settings file the app couldn't read, set
  aside instead of written over (if there is one).
- \`logs\\<project id>.log\`: what a project printed the last time the PC app
  started it (each start replaces it), for finding out why it didn't work.
  Safe to delete.
- \`logs\\shortcut-<shortcut id>.log\`: what a shortcut's command printed the
  last time it was tapped. Safe to delete.
- \`phone-log.txt\`: what the phone app saw, one line each (when, a tag, the
  text), sent while the phone's "Send diagnostics to the PC" is on, for
  finding out why something on the phone didn't work. At 1 MB it's moved to
  \`phone-log.old.txt\` (replacing the last). Safe to delete.

To move Iris to another PC, copy this folder with the PC app closed.
`;

/** Makes the folder if needed, and its ABOUT.md if missing or out of date. */
export const prepareFolder = (folder: string) => {
  fs.mkdirSync(folder, { recursive: true });
  const about = path.join(folder, 'ABOUT.md');
  if (!fs.existsSync(about) || fs.readFileSync(about, 'utf8') !== ABOUT) {
    writeSafely(about, ABOUT);
  }
};

// Writes to a temporary file beside the real one, then renames it into
// place, so a crash mid-write leaves the old file whole. If the write fails
// (the file read-only, the disk full), the temporary file goes and the error
// is passed on.
const writeSafely = (file: string, text: string) => {
  const temporary = `${file}.tmp`;
  try {
    fs.writeFileSync(temporary, text);
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
};

/**
 * Writes everything in `saved` to a JSON file, safely (see `writeSafely`);
 * throws if it can't.
 */
export const writeSaved = (file: string, saved: Saved) =>
  writeSafely(file, `${JSON.stringify(saved, null, 2)}\n`);

// The file's object, or undefined if it isn't a JSON object (or is gone).
const parse = (file: string): Saved | undefined => {
  try {
    // Less a byte order mark (an invisible U+FEFF some editors, like
    // Notepad, put first), which JSON.parse won't take.
    const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
    const parsed: unknown = JSON.parse(text);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
    ) {
      return parsed as Saved;
    }
  } catch {
    // Missing, or not JSON.
  }
  return undefined;
};

/**
 * Everything in a JSON file, or undefined if it's missing or can't be read
 * as an object, which is left as it is. For reading again a file that's
 * being edited: a moment later it may be whole.
 */
export const readSavedIfWhole = (file: string): Saved | undefined =>
  parse(file);

/**
 * Everything in a JSON file, known to this version or not, or `{}` when
 * there's no file. A file that can't be read as an object is moved aside
 * (`<file>.broken-<date>`, never written over), and `{}` used.
 */
export const readSaved = (file: string): Saved => {
  if (!fs.existsSync(file)) {
    return {};
  }
  const saved = parse(file);
  if (saved) {
    return saved;
  }
  // `:` isn't allowed in Windows file names, so the time's are swapped out.
  const stamp = new Date().toISOString().replaceAll(':', '-');
  fs.renameSync(file, `${file}.broken-${stamp}`);
  return {};
};

/**
 * Saves changes to a JSON file whose known fields `known` reads (each over
 * its default). Every field already in the file is written back, even ones
 * this version doesn't know, so going back to an older build doesn't wipe
 * what a newer one saved.
 */
export const saveChanges = <T extends object>(
  file: string,
  known: (saved: Saved) => T,
  changes: Partial<T>,
) => {
  const saved = readSaved(file);
  writeSaved(file, { ...saved, ...known(saved), ...changes });
};
