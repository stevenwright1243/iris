// The taskbar watcher, with Windows' taskbar and the screen changes stood in for.
import { describe, expect, it, vi } from 'vitest';
import { keepTaskbarAutoHiding, type TaskbarPort } from './taskbar-watch';

// A taskbar whose auto-hide a screen change can knock off.
class FakeTaskbar implements TaskbarPort {
  hiding: boolean;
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
}
const fakeTaskbar = (wants: boolean) => new FakeTaskbar(wants);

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

describe('the taskbar watcher', () => {
  it('puts auto-hide back once the screens settle after a change', () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const taskbar = fakeTaskbar(true);
    const screens = fakeScreens();
    const stop = keepTaskbarAutoHiding(taskbar, screens.onChange, 100);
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

    stop();
    screens.change();
    taskbar.hiding = false;
    vi.advanceTimersByTime(1000);
    expect(taskbar.reapplied).toBe(1);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('leaves the taskbar showing when Windows is set not to auto-hide it', () => {
    vi.useFakeTimers();
    const taskbar = fakeTaskbar(false);
    const screens = fakeScreens();
    const stop = keepTaskbarAutoHiding(taskbar, screens.onChange, 100);
    screens.change();
    vi.advanceTimersByTime(1000);
    expect(taskbar.reapplied).toBe(0);
    stop();
    vi.useRealTimers();
  });
});
