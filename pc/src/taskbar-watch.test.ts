// The taskbar watcher, with Windows' taskbar and the screen changes stood in for.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepTaskbarAutoHiding, type TaskbarPort } from './taskbar-watch';

// A taskbar whose auto-hide a screen change can knock off, and which can
// have Explorer's "Taskbar" popup open.
class FakeTaskbar implements TaskbarPort {
  hiding: boolean;
  popupOpen = false;
  reapplied = 0;
  constructor(private readonly wants: boolean) {
    this.hiding = wants;
  }
  wantsAutoHide = () => this.wants;
  autoHides = () => this.hiding;
  reapplyAutoHide = () => {
    this.reapplied++;
    this.hiding = true;
  };
  snapshot = () => (this.hiding ? 'hiding' : 'showing');
  closePopup = () => {
    const was = this.popupOpen;
    this.popupOpen = false;
    return was;
  };
}

// Screen changes the test sets off by hand.
const fakeScreens = () => {
  let listener = () => {};
  return {
    onChange: (given: () => void) => {
      listener = given;
      return () => (listener = () => {});
    },
    change: () => listener(),
  };
};

const times = { settleMs: 100, popupEveryMs: 20 };

describe('the taskbar watcher', () => {
  let logged: string[];
  beforeEach(() => {
    vi.useFakeTimers();
    logged = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      logged.push(line);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('puts auto-hide back once the screens settle after a change', () => {
    const taskbar = new FakeTaskbar(true);
    const screens = fakeScreens();
    const stop = keepTaskbarAutoHiding(taskbar, screens.onChange, times);
    vi.advanceTimersByTime(100);
    // Hiding as it should: left alone.
    expect(taskbar.reapplied).toBe(0);

    // A mode change: several changes in a row, and Explorer drops auto-hide.
    screens.change();
    taskbar.hiding = false;
    vi.advanceTimersByTime(60);
    screens.change();
    vi.advanceTimersByTime(60);
    // Not yet: the last change was only 60 ms ago.
    expect(taskbar.reapplied).toBe(0);
    vi.advanceTimersByTime(40);
    expect(taskbar.reapplied).toBe(1);
    expect(taskbar.hiding).toBe(true);
    // One line as the burst began, one once it settled, one for the fix.
    expect(logged).toEqual([
      expect.stringMatching(/Screens changing; taskbars: hiding$/),
      expect.stringMatching(/Screens settled; taskbars: showing$/),
      expect.stringMatching(/auto-hide is back on\.$/),
    ]);

    stop();
    screens.change();
    taskbar.hiding = false;
    vi.advanceTimersByTime(1000);
    expect(taskbar.reapplied).toBe(1);
  });

  it('presses OK on the popup and checks auto-hide after it', () => {
    const taskbar = new FakeTaskbar(true);
    const stop = keepTaskbarAutoHiding(taskbar, fakeScreens().onChange, times);
    taskbar.popupOpen = true;
    taskbar.hiding = false;
    vi.advanceTimersByTime(20);
    expect(taskbar.popupOpen).toBe(false);
    expect(taskbar.reapplied).toBe(1);
    expect(logged[0]).toMatch(/Pressed OK on Windows' "Taskbar" popup/);
    stop();
  });

  it('leaves the taskbar showing when Windows is set not to auto-hide it', () => {
    const taskbar = new FakeTaskbar(false);
    const screens = fakeScreens();
    const stop = keepTaskbarAutoHiding(taskbar, screens.onChange, times);
    screens.change();
    vi.advanceTimersByTime(1000);
    expect(taskbar.reapplied).toBe(0);
    stop();
  });
});
