// The OneTab shortcut, as read from Chrome's Preferences (one-tab.ts).
import { expect, it } from 'vitest';
import { pressesWith } from '../../keys';
import {
  ONETAB_ID,
  oneTabShortcutIn,
  pressesForChromeShortcut,
} from './one-tab';

// Chrome's Preferences as seen on the user's PC: OneTab's Open OneTab on
// Alt+Shift+1 (also kept for the Mac), another extension's command, and
// OneTab's "all windows" on Alt+Shift+2.
const preferences = (allWindows?: string) => ({
  extensions: {
    commands: {
      'mac:Alt+Shift+1': {
        command_name: 'display-onetab',
        extension: ONETAB_ID,
        global: false,
      },
      'windows:Alt+Shift+1': {
        command_name: 'display-onetab',
        extension: ONETAB_ID,
        global: false,
      },
      'windows:Alt+Shift+D': {
        command_name: 'toggle',
        extension: 'eimadpbcbfnmbkopoojfekhnkhdbieeh',
        global: false,
      },
      ...(allWindows && {
        [`windows:${allWindows}`]: {
          command_name: 'send-all-tabs-in-all-windows-to-onetab',
          extension: ONETAB_ID,
          global: false,
        },
      }),
    },
  },
});

it("reads OneTab's all-windows shortcut, only when one is set", () => {
  expect(oneTabShortcutIn(preferences('Alt+Shift+2'))).toBe('Alt+Shift+2');
  expect(oneTabShortcutIn(preferences())).toBeUndefined();
  expect(oneTabShortcutIn({})).toBeUndefined();
  expect(oneTabShortcutIn(null)).toBeUndefined();
});

it("presses a shortcut's modifiers around its key", () => {
  expect(pressesForChromeShortcut('Alt+Shift+2')).toEqual(
    pressesWith(['alt', 'shift'], 0x32),
  );
  expect(pressesForChromeShortcut('Ctrl+Shift+O')).toEqual(
    pressesWith(['ctrl', 'shift'], 0x4f),
  );
  expect(pressesForChromeShortcut('Ctrl+Comma')).toEqual(
    pressesWith(['ctrl'], 0xbc),
  );
});

it("leaves alone a shortcut whose key isn't handled", () => {
  expect(pressesForChromeShortcut('Alt+Shift+Home')).toBeUndefined();
  expect(pressesForChromeShortcut('MediaPlayPause')).toBeUndefined();
  expect(pressesForChromeShortcut('Command+Shift+2')).toBeUndefined();
});
