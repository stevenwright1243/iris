// Hermit Purple's keys tests, with Iris's names for the keys.
import { describe, expect, it } from 'vitest';
import {
  createModifiers,
  fullScreenKeyOf,
  leaveFullScreenKeysOf,
  pressesFor,
  pressesForShortcut,
  pressesForSkip,
} from './keys';

// Virtual-key codes from Microsoft's list ("Virtual-Key Codes", winuser.h).
const VK_ESCAPE = 0x1b;
const VK_LEFT = 0x25;
const VK_SHIFT = 0x10;
const VK_CONTROL = 0x11;
const VK_LWIN = 0x5b;
const VK_F = 0x46;
const VK_F11 = 0x7a;

describe('fullScreenKeyOf', () => {
  it.each([
    ['chrome', VK_F],
    ['VLC', VK_F],
    ['Discord', VK_F11],
    [undefined, VK_F11],
  ])('gives %s its full-screen key', (program, code) => {
    expect(fullScreenKeyOf(program)).toBe(code);
  });
});

describe('leaveFullScreenKeysOf', () => {
  it.each([
    // Esc for its video's full screen, F11 for its Fullscreen Interface.
    ['VLC', [VK_ESCAPE, VK_F11]],
    ['chrome', [VK_F11, VK_F]],
    ['Discord', [VK_F11]],
    [undefined, [VK_F11]],
  ])('gives %s the keys that leave its full screen', (program, codes) => {
    expect(leaveFullScreenKeysOf(program)).toEqual(codes);
  });
});

describe('pressesFor', () => {
  it('presses and lets go of a plain key', () => {
    expect(pressesFor('esc')).toEqual([
      { code: VK_ESCAPE, up: false, extended: false },
      { code: VK_ESCAPE, up: true, extended: false },
    ]);
  });

  it('marks the keys Windows calls extended', () => {
    expect(pressesFor('left')).toEqual([
      { code: VK_LEFT, up: false, extended: true },
      { code: VK_LEFT, up: true, extended: true },
    ]);
  });

  it.each([
    ['tab', 0x09, false],
    ['delete', 0x2e, true],
    ['up', 0x26, true],
    ['right', 0x27, true],
    ['down', 0x28, true],
    ['home', 0x24, true],
    ['end', 0x23, true],
    ['pageUp', 0x21, true],
    ['pageDown', 0x22, true],
    ['insert', 0x2d, true],
    ['printScreen', 0x2c, true],
    ['f1', 0x70, false],
    ['f6', 0x75, false],
    ['f12', 0x7b, false],
  ] as const)('sends %s as code %i', (key, code, extended) => {
    expect(pressesFor(key)).toEqual([
      { code, up: false, extended },
      { code, up: true, extended },
    ]);
  });

  // Windows can't look Pause's scan code up from its virtual-key code (the
  // real key sends E1 1D 45), so it's given: 0x45, as in Pause's key
  // messages. Without it, programs see a key with no physical key.
  it("gives Pause's scan code", () => {
    expect(pressesFor('pause')).toEqual([
      { code: 0x13, up: false, extended: false, scan: 0x45 },
      { code: 0x13, up: true, extended: false, scan: 0x45 },
    ]);
  });
});

describe('pressesForSkip', () => {
  // YouTube's keys: Left and Right jump 5 seconds, Home goes to the start.
  it.each([
    ['back5', 'left'],
    ['forward5', 'right'],
    ['restart', 'home'],
  ] as const)('sends %s as %s', (skip, key) => {
    expect(pressesForSkip(skip)).toEqual(pressesFor(key));
  });

  it("sends the next video as Shift+N, YouTube's key and Crunchyroll's", () => {
    const VK_N = 0x4e;
    expect(pressesForSkip('nextMedia')).toEqual([
      { code: VK_SHIFT, up: false, extended: false },
      { code: VK_N, up: false, extended: false },
      { code: VK_N, up: true, extended: false },
      { code: VK_SHIFT, up: true, extended: false },
    ]);
  });
});

describe('sticky modifiers', () => {
  it('start off', () => {
    const modifiers = createModifiers();
    expect(modifiers.states()).toEqual({
      shift: 'off',
      ctrl: 'off',
      alt: 'off',
      win: 'off',
    });
    expect(modifiers.anyOn()).toBe(false);
  });

  it('turn on once with a tap, sending nothing yet', () => {
    const modifiers = createModifiers();
    expect(modifiers.tap('ctrl', 0)).toEqual([]);
    expect(modifiers.states().ctrl).toBe('once');
    expect(modifiers.anyOn()).toBe(true);
  });

  it('go off again with a later tap', () => {
    const modifiers = createModifiers();
    modifiers.tap('ctrl', 0);
    expect(modifiers.tap('ctrl', 1000)).toEqual([]);
    expect(modifiers.states().ctrl).toBe('off');
  });

  it('lock with a quick second tap, holding the key down', () => {
    const modifiers = createModifiers();
    modifiers.tap('shift', 0);
    expect(modifiers.tap('shift', 300)).toEqual([
      { code: VK_SHIFT, up: false, extended: false },
    ]);
    expect(modifiers.states().shift).toBe('locked');
  });

  it('unlock with a tap, letting the key go', () => {
    const modifiers = createModifiers();
    modifiers.tap('win', 0);
    modifiers.tap('win', 100);
    expect(modifiers.tap('win', 5000)).toEqual([
      { code: VK_LWIN, up: true, extended: true },
    ]);
    expect(modifiers.states().win).toBe('off');
  });
});

describe('an action with modifiers', () => {
  it('presses the once ones around it, then turns them off', () => {
    const modifiers = createModifiers();
    modifiers.tap('ctrl', 0);
    modifiers.tap('shift', 10);
    expect(modifiers.around(pressesFor('end'))).toEqual([
      { code: VK_SHIFT, up: false, extended: false },
      { code: VK_CONTROL, up: false, extended: false },
      { code: 0x23, up: false, extended: true },
      { code: 0x23, up: true, extended: true },
      { code: VK_CONTROL, up: true, extended: false },
      { code: VK_SHIFT, up: true, extended: false },
    ]);
    expect(modifiers.states()).toMatchObject({ ctrl: 'off', shift: 'off' });
  });

  it("leaves locked ones alone: they're held already, and stay", () => {
    const modifiers = createModifiers();
    modifiers.tap('alt', 0);
    modifiers.tap('alt', 100);
    expect(modifiers.around(pressesFor('tab'))).toEqual(pressesFor('tab'));
    expect(modifiers.states().alt).toBe('locked');
  });

  it('gives a click the once ones to press before and let go after', () => {
    const modifiers = createModifiers();
    modifiers.tap('shift', 0);
    modifiers.tap('alt', 0);
    modifiers.tap('alt', 100);
    expect(modifiers.forMouse()).toEqual({
      before: [{ code: VK_SHIFT, up: false, extended: false }],
      after: [{ code: VK_SHIFT, up: true, extended: false }],
    });
    expect(modifiers.states()).toMatchObject({ shift: 'off', alt: 'locked' });
  });
});

describe('holding a modifier for the click-mode button', () => {
  it('holds it down, once, and lets it go', () => {
    const modifiers = createModifiers();
    expect(modifiers.setHeld('shift', true)).toEqual([
      { code: VK_SHIFT, up: false, extended: false },
    ]);
    expect(modifiers.setHeld('shift', true)).toEqual([]);
    expect(modifiers.states().shift).toBe('locked');
    expect(modifiers.setHeld('shift', false)).toEqual([
      { code: VK_SHIFT, up: true, extended: false },
    ]);
    expect(modifiers.setHeld('shift', false)).toEqual([]);
  });

  it("isn't let go by the idle release, which still lets go of the rest", () => {
    const modifiers = createModifiers();
    modifiers.setHeld('ctrl', true);
    expect(modifiers.anyOnButHeld()).toBe(false);
    modifiers.tap('alt', 0);
    modifiers.tap('alt', 100);
    expect(modifiers.anyOnButHeld()).toBe(true);
    expect(modifiers.releaseAllButHeld()).toEqual([
      { code: 0x12, up: true, extended: false },
    ]);
    expect(modifiers.states()).toMatchObject({ ctrl: 'locked', alt: 'off' });
    // A new viewer, or the viewer leaving, lets go of everything.
    expect(modifiers.releaseAll()).toEqual([
      { code: VK_CONTROL, up: true, extended: false },
    ]);
  });
});

describe('letting go of every modifier', () => {
  it('lets go of the locked ones in reverse order, and turns all off', () => {
    const modifiers = createModifiers();
    for (const modifier of ['win', 'shift'] as const) {
      modifiers.tap(modifier, 0);
      modifiers.tap(modifier, 100);
    }
    modifiers.tap('ctrl', 200);
    expect(modifiers.releaseAll()).toEqual([
      { code: VK_LWIN, up: true, extended: true },
      { code: VK_SHIFT, up: true, extended: false },
    ]);
    expect(modifiers.anyOn()).toBe(false);
  });
});

describe('shortcuts', () => {
  it('copy is Ctrl+C', () => {
    expect(pressesForShortcut('copy')).toEqual([
      { code: VK_CONTROL, up: false, extended: false },
      { code: 0x43, up: false, extended: false },
      { code: 0x43, up: true, extended: false },
      { code: VK_CONTROL, up: true, extended: false },
    ]);
  });

  it('Task Manager is Ctrl+Shift+Esc', () => {
    expect(pressesForShortcut('taskManager')).toEqual([
      { code: VK_CONTROL, up: false, extended: false },
      { code: VK_SHIFT, up: false, extended: false },
      { code: VK_ESCAPE, up: false, extended: false },
      { code: VK_ESCAPE, up: true, extended: false },
      { code: VK_SHIFT, up: true, extended: false },
      { code: VK_CONTROL, up: true, extended: false },
    ]);
  });

  it.each([
    ['cut', ['ctrl'], 0x58],
    ['paste', ['ctrl'], 0x56],
    ['undo', ['ctrl'], 0x5a],
    ['redo', ['ctrl'], 0x59],
    ['selectAll', ['ctrl'], 0x41],
    ['save', ['ctrl'], 0x53],
    ['find', ['ctrl'], 0x46],
    ['newTab', ['ctrl'], 0x54],
    ['closeTab', ['ctrl'], 0x57],
    ['reopenTab', ['ctrl', 'shift'], 0x54],
    ['switchWindow', ['alt'], 0x09],
    ['closeWindow', ['alt'], 0x73],
    ['fileExplorer', ['win'], 0x45],
    ['screenshot', ['win', 'shift'], 0x53],
    ['refresh', [], 0x74],
    ['fullScreen', [], 0x7a],
  ] as const)('%s holds %j with the key %i', (shortcut, held, code) => {
    const presses = pressesForShortcut(shortcut);
    expect(presses.filter(({ up }) => !up).map((p) => p.code)).toEqual([
      ...held.map(
        (m) => ({ shift: 0x10, ctrl: 0x11, alt: 0x12, win: 0x5b })[m],
      ),
      code,
    ]);
  });

  it('combine with once modifiers, without pressing one twice', () => {
    const modifiers = createModifiers();
    modifiers.tap('shift', 0);
    modifiers.tap('ctrl', 10);
    expect(modifiers.around(pressesForShortcut('paste'))).toEqual([
      { code: VK_SHIFT, up: false, extended: false },
      { code: VK_CONTROL, up: false, extended: false },
      { code: 0x56, up: false, extended: false },
      { code: 0x56, up: true, extended: false },
      { code: VK_CONTROL, up: true, extended: false },
      { code: VK_SHIFT, up: true, extended: false },
    ]);
  });

  it("don't let go of a locked modifier they use", () => {
    const modifiers = createModifiers();
    modifiers.tap('ctrl', 0);
    modifiers.tap('ctrl', 100);
    expect(modifiers.around(pressesForShortcut('copy'))).toEqual([
      { code: 0x43, up: false, extended: false },
      { code: 0x43, up: true, extended: false },
    ]);
  });
});
