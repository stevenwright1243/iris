// The Windows port's part for Chrome (see windows-port.ts): where it's
// installed, its graphics acceleration setting, quitting it, and sending
// its tabs to OneTab. Crunchyroll's, which runs in Chrome, is
// apps/crunchyroll/crunchyroll-port.ts. Its fake, for the tests, is
// chrome-fake.ts.
import fs from 'node:fs';
import path from 'node:path';
import { appWindow, chromeBrowserWindow } from '../../app-windows';
import { pressesOfCode, pressesWith } from '../../keys';
import {
  foregroundRoot,
  isMinimized,
  restoreWindow,
  sendKeyPresses,
  topLevelWindows,
} from '../../win32';
import { focusWindow, waitFor } from '../../window-mover';
import { localStateFile, readGpuSetting, writeGpuSetting } from './chrome-gpu';
import {
  ONETAB_TITLE,
  oneTabShortcutIn,
  pressesForChromeShortcut,
} from './one-tab';

/**
 * How OneTab's button went: `sent`; or no Chrome window open (`noChrome`),
 * no shortcut set in Chrome for it (`noShortcut`), one with a key the PC
 * app can't press (`unpressable`), the window wouldn't come forward
 * (`noFocus`), or OneTab's page never showed (`noAnswer`).
 */
export type OneTabOutcome =
  | 'sent'
  | 'noChrome'
  | 'noShortcut'
  | 'unpressable'
  | 'noFocus'
  | 'noAnswer';

export interface ChromePort {
  /**
   * Whether Chrome's graphics acceleration is on (chrome-gpu.ts), or
   * undefined when Chrome's settings file isn't there.
   */
  chromeGpu(): boolean | undefined;
  /** Switches it in Chrome's settings file, Chrome not running; answers whether it saved. */
  setChromeGpu(on: boolean): boolean;
  /**
   * Quits Chrome as its menu's Exit does (its window given focus, then
   * Alt+F, X), so every window and tab is kept for its next start;
   * answers whether it had a window to ask.
   */
  quitChrome(exe: string): Promise<boolean>;
  /**
   * Sends the tabs of every Chrome window to OneTab (one-tab.ts): a Chrome
   * window given focus, then the shortcut Chrome's settings have for
   * OneTab's "Send all tabs from all windows". Answers `sent` once a Chrome
   * window shows OneTab's page (within a few seconds), or why not.
   */
  sendTabsToOneTab(): Promise<OneTabOutcome>;
  /** The Chrome installed (for every user, or for this one), or undefined. */
  installedChrome(): string | undefined;
}

// Where Chrome's installer puts it: for every user, or for one.
const installedChrome = () =>
  [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LOCALAPPDATA,
  ]
    .filter((folder): folder is string => Boolean(folder))
    .map((folder) =>
      path.join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    )
    .find((exe) => fs.existsSync(exe));

// Chrome's settings for the user's profile (its only one, Default), parsed;
// undefined if they can't be read.
const chromePreferences = (): unknown => {
  const file = path.join(
    process.env.LOCALAPPDATA ?? '',
    'Google',
    'Chrome',
    'User Data',
    'Default',
    'Preferences',
  );
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};

/** The real Chrome part. */
export const realChromePort = (): ChromePort => ({
  chromeGpu: () => readGpuSetting(localStateFile(process.env)),
  setChromeGpu: (on) => writeGpuSetting(localStateFile(process.env), on),
  installedChrome,
  // Alt+F opens Chrome's menu, and X is its Exit's key (E&xit); a moment
  // between, for the menu to open.
  quitChrome: async (exe) => {
    const hwnd = appWindow(topLevelWindows(), exe);
    if (hwnd === undefined) {
      return false;
    }
    if (!(foregroundRoot() === hwnd || (await focusWindow(hwnd)))) {
      return false;
    }
    sendKeyPresses(pressesWith(['alt'], 0x46));
    await new Promise((resolve) => setTimeout(resolve, 400));
    sendKeyPresses(pressesOfCode(0x58));
    return true;
  },
  sendTabsToOneTab: async () => {
    const shortcut = oneTabShortcutIn(chromePreferences());
    if (shortcut === undefined) {
      return 'noShortcut';
    }
    const presses = pressesForChromeShortcut(shortcut);
    if (!presses) {
      return 'unpressable';
    }
    const hwnd = chromeBrowserWindow(topLevelWindows())?.hwnd;
    if (hwnd === undefined) {
      return 'noChrome';
    }
    if (isMinimized(hwnd)) {
      restoreWindow(hwnd);
      await waitFor(() => !isMinimized(hwnd), 1000);
    }
    if (!(foregroundRoot() === hwnd || (await focusWindow(hwnd)))) {
      return 'noFocus';
    }
    sendKeyPresses(presses);
    // OneTab closes the tabs and shows its page, in front.
    const showsOneTab = () =>
      chromeBrowserWindow(topLevelWindows())?.title === ONETAB_TITLE;
    return (await waitFor(showsOneTab, 5000, 100)) ? 'sent' : 'noAnswer';
  },
});
