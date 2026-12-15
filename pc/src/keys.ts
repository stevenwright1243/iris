// The keys bar's keys (pure logic, from Hermit Purple's keys.ts): which keys
// and shortcuts there are, the key presses that send each, and the sticky
// modifiers' state. The Windows port sends the presses (`sendKeys`).
import type {
  ExtendedKeyName,
  ModifierName,
  ShortcutName,
  SkipName,
} from './contract';

// Each key's Windows "virtual-key code" (Microsoft's list, "Virtual-Key
// Codes"), and whether Windows counts it as an "extended" key: the arrows
// and navigation keys have twins on the number pad, and the extended flag
// says it's the separate key, not the number pad's; Print Screen is
// extended too. `scan` gives the scan code (which physical key) for a key
// Windows can't look one up for: Pause, whose real key sends E1 1D 45, so
// its key messages carry 0x45.
interface KeySpec {
  code: number;
  extended: boolean;
  scan?: number;
}

const EXTENDED_KEYS: Record<ExtendedKeyName, KeySpec> = {
  esc: { code: 0x1b, extended: false },
  tab: { code: 0x09, extended: false },
  delete: { code: 0x2e, extended: true },
  left: { code: 0x25, extended: true },
  up: { code: 0x26, extended: true },
  right: { code: 0x27, extended: true },
  down: { code: 0x28, extended: true },
  home: { code: 0x24, extended: true },
  end: { code: 0x23, extended: true },
  pageUp: { code: 0x21, extended: true },
  pageDown: { code: 0x22, extended: true },
  insert: { code: 0x2d, extended: true },
  printScreen: { code: 0x2c, extended: true },
  pause: { code: 0x13, extended: false, scan: 0x45 },
  f1: { code: 0x70, extended: false },
  f2: { code: 0x71, extended: false },
  f3: { code: 0x72, extended: false },
  f4: { code: 0x73, extended: false },
  f5: { code: 0x74, extended: false },
  f6: { code: 0x75, extended: false },
  f7: { code: 0x76, extended: false },
  f8: { code: 0x77, extended: false },
  f9: { code: 0x78, extended: false },
  f10: { code: 0x79, extended: false },
  f11: { code: 0x7a, extended: false },
  f12: { code: 0x7b, extended: false },
  // Windows' volume keys (VK_VOLUME_UP, _DOWN, _MUTE): the PC's own volume.
  volumeUp: { code: 0xaf, extended: true },
  volumeDown: { code: 0xae, extended: true },
  volumeMute: { code: 0xad, extended: true },
};

/** One key going down or up (with its scan code when Windows can't look it up). */
export interface KeyPress {
  code: number;
  up: boolean;
  extended: boolean;
  scan?: number;
}

/** The presses that send a key: down, then up. */
export const pressesFor = (key: ExtendedKeyName): KeyPress[] => {
  const { code, extended, scan } = EXTENDED_KEYS[key];
  // `...(...)` adds `scan` only when given.
  const given = scan === undefined ? {} : { scan };
  return [
    { code, up: false, extended, ...given },
    { code, up: true, extended, ...given },
  ];
};

// The programs, by file name, whose full-screen key is F rather than F11
// (the user's asks in Hermit Purple, 2026-11-18): Chrome, for YouTube's and
// most web video players' F (F11 would make Chrome itself full screen), and
// VLC.
const F_FOR_FULL_SCREEN = ['chrome', 'vlc'];

/**
 * A program's full-screen key's virtual-key code, by the program's name
 * (its file's, without `.exe`, any case): F for Chrome and VLC, else F11.
 */
export const fullScreenKeyOf = (program: string | undefined) =>
  program !== undefined && F_FOR_FULL_SCREEN.includes(program.toLowerCase())
    ? 0x46
    : 0x7a;

/**
 * The keys that take a program (by name, as above) out of full screen,
 * pressed in turn until one does. F11 leaves most programs' full screen,
 * and Chrome's F leaves a web video's after it. VLC has two full screens
 * (seen 2026-12-15): its video's, which Esc leaves (Esc never enters it,
 * as F would), and its "Fullscreen Interface", which ignores F and Esc and
 * is left only by F11; so Esc, then F11.
 */
export const leaveFullScreenKeysOf = (program: string | undefined) => {
  switch (program?.toLowerCase()) {
    case 'vlc':
      return [0x1b, 0x7a];
    case 'chrome':
      return [0x7a, 0x46];
    default:
      return [0x7a];
  }
};

// The skip buttons' keys for any app but VLC: YouTube's (and most web video
// players'): Left and Right jump 5 seconds, Home goes to the start.
const SKIP_KEYS: Record<
  Exclude<SkipName, 'nextMedia' | 'skipIntro'>,
  ExtendedKeyName
> = {
  back5: 'left',
  forward5: 'right',
  restart: 'home',
};

/**
 * The presses for a skip button in an app other than VLC; the next video's
 * are Shift+N, YouTube's key and Crunchyroll's. Skipping the intro has no
 * key: it's Crunchyroll's button or VLC's next chapter.
 */
export const pressesForSkip = (
  skip: Exclude<SkipName, 'skipIntro'>,
): KeyPress[] =>
  skip === 'nextMedia'
    ? pressesWith(['shift'], 0x4e)
    : pressesFor(SKIP_KEYS[skip]);

/** A key by its virtual-key code alone, down then up (Enter, Backspace, F). */
export const pressesOfCode = (code: number): KeyPress[] => [
  { code, up: false, extended: false },
  { code, up: true, extended: false },
];

// --- Sticky modifiers ----------------------------------------------------------

// The keys bar's modifiers, in the order they're pressed (and let go in
// reverse), with their keys: Shift, Ctrl and Alt (whichever side), and the
// left Windows key, which is extended.
const MODIFIER_KEYS: Record<ModifierName, KeySpec> = {
  shift: { code: 0x10, extended: false },
  ctrl: { code: 0x11, extended: false },
  alt: { code: 0x12, extended: false },
  win: { code: 0x5b, extended: true },
};
const MODIFIERS: ModifierName[] = ['shift', 'ctrl', 'alt', 'win'];

/** Off; on for the next action only ("once"); or on until tapped off ("locked", held down on the PC meanwhile). */
export type ModifierState = 'off' | 'once' | 'locked';

/** Every modifier's state. */
export type ModifierStates = Record<ModifierName, ModifierState>;

// A second tap within this long locks a modifier, as a double-tap on the
// picture double-clicks.
const LOCK_TAP_MS = 400;

const modifierPress = (modifier: ModifierName, up: boolean): KeyPress => ({
  ...MODIFIER_KEYS[modifier],
  up,
});

// Modifiers going down in the fixed order, or let go in reverse.
const pressDown = (modifiers: ModifierName[]) =>
  modifiers.map((modifier) => modifierPress(modifier, false));
const letGo = (modifiers: ModifierName[]) =>
  modifiers.toReversed().map((modifier) => modifierPress(modifier, true));

/**
 * The sticky modifiers' state. A tap turns a modifier on once, a quick
 * second tap locks it (held down on the PC), and a tap on a locked or once
 * one turns it off. Each change answers with the presses to send now.
 * Times are ms, passed in.
 */
export const createModifiers = () => {
  const state: ModifierStates = {
    shift: 'off',
    ctrl: 'off',
    alt: 'off',
    win: 'off',
  };
  // When each modifier was last turned on once, to spot a quick second tap.
  const onceAt: Partial<Record<ModifierName, number>> = {};
  // Those the click-mode button holds (`setHeld`).
  const heldByButton = new Set<ModifierName>();

  // The modifiers on once, which an action uses up: turned off.
  const takeOnce = () => {
    const once = MODIFIERS.filter((m) => state[m] === 'once');
    for (const modifier of once) {
      state[modifier] = 'off';
    }
    return once;
  };

  return {
    states: (): ModifierStates => ({ ...state }),

    /** Whether any is on, once or locked. */
    anyOn: () => MODIFIERS.some((m) => state[m] !== 'off'),

    tap: (modifier: ModifierName, time: number): KeyPress[] => {
      const quick = time - (onceAt[modifier] ?? -Infinity) < LOCK_TAP_MS;
      switch (state[modifier]) {
        case 'off':
          state[modifier] = 'once';
          onceAt[modifier] = time;
          return [];
        case 'once':
          state[modifier] = quick ? 'locked' : 'off';
          return quick ? [modifierPress(modifier, false)] : [];
        case 'locked':
          state[modifier] = 'off';
          return [modifierPress(modifier, true)];
      }
    },

    /**
     * The presses for an action (a key or a shortcut) with the modifiers
     * that are on: the once ones pressed around it (in a fixed order, and
     * not twice when the action presses one itself), then turned off.
     * Locked ones are already held, so the action's own presses of them are
     * left out, or they'd be let go.
     */
    around: (presses: KeyPress[]): KeyPress[] => {
      const held = MODIFIERS.filter((m) => state[m] === 'locked').map(
        (m) => MODIFIER_KEYS[m].code,
      );
      const body = presses.filter(({ code }) => !held.includes(code));
      const own = body.map(({ code }) => code);
      const wrap = takeOnce().filter(
        (m) => !own.includes(MODIFIER_KEYS[m].code),
      );
      return [...pressDown(wrap), ...body, ...letGo(wrap)];
    },

    /**
     * For a click, drag or scroll on the LG: the once modifiers' presses to
     * send before it and after it; they're then off. (Locked ones are held
     * already.)
     */
    forMouse: () => {
      const once = takeOnce();
      return { before: pressDown(once), after: letGo(once) };
    },

    /**
     * Holds a modifier down (locked) or lets it go, whatever it was: for
     * the zoom pad's click-mode button (Shift held, Ctrl held). Answers the
     * presses to send.
     */
    setHeld: (modifier: ModifierName, held: boolean): KeyPress[] => {
      const was = state[modifier];
      state[modifier] = held ? 'locked' : 'off';
      if (held) {
        heldByButton.add(modifier);
      } else {
        heldByButton.delete(modifier);
      }
      if (held && was !== 'locked') {
        return [modifierPress(modifier, false)];
      }
      return !held && was === 'locked' ? [modifierPress(modifier, true)] : [];
    },

    /** Lets go of the locked modifiers and turns them all off. */
    releaseAll: (): KeyPress[] => {
      const locked = MODIFIERS.filter((m) => state[m] === 'locked');
      for (const modifier of MODIFIERS) {
        state[modifier] = 'off';
      }
      heldByButton.clear();
      return letGo(locked);
    },

    /**
     * Whether any is on that the idle release lets go of: not those the
     * click-mode button holds, which stay held while its mode does (the
     * phone app can't tell its key was let go meanwhile).
     */
    anyOnButHeld: () =>
      MODIFIERS.some((m) => state[m] !== 'off' && !heldByButton.has(m)),

    /** Lets go of the modifiers on but those the click-mode button holds. */
    releaseAllButHeld: (): KeyPress[] => {
      const freed = MODIFIERS.filter((m) => !heldByButton.has(m));
      const locked = freed.filter((m) => state[m] === 'locked');
      for (const modifier of freed) {
        state[modifier] = 'off';
      }
      return letGo(locked);
    },
  };
};

/** The sticky modifiers, as `createModifiers` makes them. */
export type Modifiers = ReturnType<typeof createModifiers>;

// --- Shortcuts ---------------------------------------------------------------------

// Named key combinations, for Copy and Paste and the shortcuts menu: the
// modifiers held, and the key (a letter's virtual-key code is its capital's
// character code, 'C' = 0x43; F4 is 0x73, F5 0x74, F11 0x7a). Show desktop
// and Close Explorer aren't keys: the PC app does them itself.
const SHORTCUTS: Record<
  Exclude<
    ShortcutName,
    | 'showLgDesktop'
    | 'closeExplorer'
    | 'playPause'
    | 'back5'
    | 'forward5'
    | 'restart'
    | 'nextMedia'
    | 'skipIntro'
  >,
  { modifiers: ModifierName[]; code: number }
> = {
  copy: { modifiers: ['ctrl'], code: 0x43 },
  cut: { modifiers: ['ctrl'], code: 0x58 },
  paste: { modifiers: ['ctrl'], code: 0x56 },
  undo: { modifiers: ['ctrl'], code: 0x5a },
  redo: { modifiers: ['ctrl'], code: 0x59 },
  selectAll: { modifiers: ['ctrl'], code: 0x41 },
  save: { modifiers: ['ctrl'], code: 0x53 },
  find: { modifiers: ['ctrl'], code: 0x46 },
  refresh: { modifiers: [], code: 0x74 },
  fullScreen: { modifiers: [], code: 0x7a },
  newTab: { modifiers: ['ctrl'], code: 0x54 },
  closeTab: { modifiers: ['ctrl'], code: 0x57 },
  reopenTab: { modifiers: ['ctrl', 'shift'], code: 0x54 },
  switchWindow: { modifiers: ['alt'], code: 0x09 },
  closeWindow: { modifiers: ['alt'], code: 0x73 },
  fileExplorer: { modifiers: ['win'], code: 0x45 },
  taskManager: { modifiers: ['ctrl', 'shift'], code: 0x1b },
  screenshot: { modifiers: ['win', 'shift'], code: 0x53 },
};

/** A key with modifiers held around it (VLC's Ctrl+O, say). */
export const pressesWith = (
  modifiers: ModifierName[],
  code: number,
): KeyPress[] => [
  ...pressDown(modifiers),
  ...pressesOfCode(code),
  ...letGo(modifiers),
];

/** The presses for a shortcut that is keys: its modifiers down, its key, modifiers up. */
export const pressesForShortcut = (
  shortcut: keyof typeof SHORTCUTS,
): KeyPress[] => {
  const { modifiers, code } = SHORTCUTS[shortcut];
  return [...pressDown(modifiers), ...pressesOfCode(code), ...letGo(modifiers)];
};
