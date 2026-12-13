// OneTab, from the phone's Resources row (the user's ask, 2026-12-12): its
// OneTab button, next to Chrome, sends the tabs of every Chrome window to
// OneTab (the Chrome extension) in one press, the user's choice over one
// window a press. OneTab has a command for that, "Send all tabs from all
// windows to OneTab", which Chrome runs on a keyboard shortcut set at
// chrome://extensions/shortcuts (none by default; Alt+Shift+2 set on this
// PC, 2026-12-12). Chrome offers extensions' commands to nothing but keys,
// so the PC app brings a Chrome window forward and presses that shortcut,
// read from Chrome's own settings each time, so another one set there
// works too.
//
// Seen on this PC (2026-12-12): Chrome keeps the shortcut in its profile's
// Preferences file (JSON), under `extensions.commands`, as
// `"windows:Alt+Shift+2": { "command_name": …, "extension": … }`, written a
// few seconds after it's set. OneTab's own page is titled "OneTab", so a
// Chrome window showing it is "OneTab - Google Chrome".

import type { ModifierName } from '../../contract';
import { pressesWith, type KeyPress } from '../../keys';

/** OneTab's id in the Chrome Web Store (its folder under the profile's Extensions). */
export const ONETAB_ID = 'chphlpgkkbolifaimnlloiipkdnihall';

// OneTab's command for every window's tabs.
const ALL_WINDOWS = 'send-all-tabs-in-all-windows-to-onetab';

/** The title of a Chrome window showing OneTab's page. */
export const ONETAB_TITLE = 'OneTab - Google Chrome';

/**
 * The shortcut set for OneTab's "Send all tabs from all windows" in
 * Chrome's Preferences (parsed), as Chrome writes it ("Alt+Shift+2"), or
 * undefined when none is set.
 */
export const oneTabShortcutIn = (preferences: unknown): string | undefined => {
  const commands = (
    preferences as { extensions?: { commands?: unknown } } | null
  )?.extensions?.commands;
  if (typeof commands !== 'object' || commands === null) {
    return undefined;
  }
  // `Object.entries`: each key with its value.
  for (const [key, value] of Object.entries(commands)) {
    const { command_name: name, extension } = (value ?? {}) as Record<
      string,
      unknown
    >;
    if (
      key.startsWith('windows:') &&
      name === ALL_WINDOWS &&
      extension === ONETAB_ID
    ) {
      return key.slice('windows:'.length);
    }
  }
  return undefined;
};

// Chrome's names for its modifiers.
const MODIFIERS: Record<string, ModifierName> = {
  Ctrl: 'ctrl',
  Alt: 'alt',
  Shift: 'shift',
};

// The other keys Chrome allows in a shortcut that are pressed here: the
// letters and digits (their own virtual-key codes), and these.
const NAMED: Record<string, number> = { Comma: 0xbc, Period: 0xbe };

/**
 * The key presses for a Chrome shortcut ("Alt+Shift+2", "Ctrl+Shift+Comma"),
 * or undefined for one with a key not handled here (Home, the arrows, media
 * keys): a letter, digit, comma or period, with Ctrl, Alt or Shift.
 */
export const pressesForChromeShortcut = (
  shortcut: string,
): KeyPress[] | undefined => {
  const parts = shortcut.split('+');
  const key = parts.pop() ?? '';
  const modifiers = parts.map((part) => MODIFIERS[part]);
  // `.some(...)`: any modifier Chrome named that isn't one of the three.
  if (modifiers.length === 0 || modifiers.some((each) => !each)) {
    return undefined;
  }
  const code = /^[A-Z0-9]$/.test(key) ? key.charCodeAt(0) : NAMED[key];
  // `as`: every modifier was checked above.
  return code === undefined
    ? undefined
    : pressesWith(modifiers as ModifierName[], code);
};
