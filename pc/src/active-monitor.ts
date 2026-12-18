// The active monitor (GLOSSARY.md; .scratch/monitor-switch/spec.md): the LG,
// or the HP, picked with the phone's monitor switch. While the HP is
// active, it's turned to landscape if it's portrait, the picture shows it,
// taps land there (`shownMonitor`, `shownBounds`), and the window buttons
// (quadrants, Place all, Fill) act there, through the Windows port's
// `setActiveMonitor`. The switch itself moves no window.
//
// An active HP is kept in the settings (`activeMonitor`) from before
// anything changes until it's undone, so it outlasts a dropped phone or a PC
// app restart, and a PC app stopped midway can still put the HP back. Each
// switch runs as one step in its turn among the clicks and keys, so no tap
// lands midway.
import type { ActiveMonitor } from './contract';
import type { IrisCore } from './iris-core';
import type { PictureInputs } from './picture-input';
import type { ActiveHp } from './settings';
import type { DisplayMode, PixelRect, WindowsPort } from './windows-port';

/**
 * A portrait display's mode turned to landscape (Windows' orientation 0,
 * its width and height swapped, at the same refresh rate), placed with its
 * right edge where it was, so it stays against the LG's left edge, and its
 * middle at the same height. Undefined for one that's landscape already.
 */
export const landscapeOf = (mode: DisplayMode): DisplayMode | undefined => {
  if (mode.height <= mode.width) {
    return undefined;
  }
  const width = mode.height;
  const height = mode.width;
  return {
    width,
    height,
    refreshRate: mode.refreshRate,
    x: mode.x + mode.width - width,
    y: Math.round(mode.y + mode.height / 2 - height / 2),
    orientation: 0,
  };
};

const sameMode = (a: DisplayMode, b: DisplayMode) =>
  a.width === b.width &&
  a.height === b.height &&
  a.refreshRate === b.refreshRate &&
  a.x === b.x &&
  a.y === b.y &&
  a.orientation === b.orientation;

/** What a switch came to: whether it changed, and what to tell the user. */
export interface MonitorSwitched {
  changed: boolean;
  /** In words for the user, in order: why not, or what's amiss. */
  said: string[];
}

export interface MonitorSwitch {
  /** The active monitor now. */
  active(): ActiveMonitor;
  /**
   * The monitor the picture shows, by its device name: the HP while it's
   * active and on the desktop; undefined for the LG.
   */
  shownMonitor(): string | undefined;
  /** Where on the desktop the picture shows now (the HP, or the LG). */
  shownBounds(): PixelRect | undefined;
  /**
   * Makes `monitor` the active monitor, in its turn among the clicks and
   * keys; resolves whether it changed and what the user is to be told.
   */
  set(monitor: ActiveMonitor): Promise<MonitorSwitched>;
}

// Takes a message for the user.
type Say = (message: string) => void;

export const createMonitorSwitch = ({
  windows,
  core,
  inTurn,
}: {
  windows: WindowsPort;
  core: Pick<IrisCore, 'activeHp' | 'setActiveHp'>;
  inTurn: PictureInputs['inTurn'];
}): MonitorSwitch => {
  // The window moves act on the active monitor: the HP if it was active
  // before a PC app restart, else the LG.
  windows.setActiveMonitor(core.activeHp()?.device);

  // Puts the HP's mode from before back, unless it has it already; why
  // not, in words for the user.
  const putHpBack = async ({ device, mode }: ActiveHp) => {
    const hp = windows.hpDisplay();
    if (hp?.device === device && sameMode(hp.mode, mode)) {
      return undefined;
    }
    return windows.setDisplayMode(device, mode);
  };

  // Saving the LG as the active monitor; why not, said to the user.
  const forget = (say: Say) => {
    const saved = core.setActiveHp(null);
    if (!saved.ok) {
      say(
        `The LG couldn't be saved as the active monitor: ${saved.error.message}`,
      );
    }
  };

  const toHp = async (say: Say): Promise<boolean> => {
    const hp = windows.hpDisplay();
    if (!hp) {
      say("Windows doesn't list the HP, so it can't be the active monitor");
      return false;
    }
    // Saved first, so the HP can be put back whatever happens next.
    const saved: ActiveHp = { monitor: 'hp', device: hp.device, mode: hp.mode };
    const answer = core.setActiveHp(saved);
    if (!answer.ok) {
      say(`The HP didn't become the active monitor: ${answer.error.message}`);
      return false;
    }
    const landscape = landscapeOf(hp.mode);
    const problem =
      landscape && (await windows.setDisplayMode(hp.device, landscape));
    if (problem) {
      say(`The HP wasn't turned to landscape: ${problem}`);
      // It may have changed after all, later than it was waited for.
      await putHpBack(saved);
      forget(say);
      return false;
    }
    windows.setActiveMonitor(hp.device);
    return true;
  };

  // The HP as it was, and the LG the active monitor again. Apps on the HP
  // stay there (Windows refits them as it turns; the user's choice,
  // 2026-12-15). If the HP can't be put back, it stays active, so its mode
  // from before isn't lost and the user can try again.
  const toLg = async (saved: ActiveHp, say: Say): Promise<boolean> => {
    if (windows.monitorBounds(saved.device)) {
      const problem = await putHpBack(saved);
      if (problem) {
        say(
          `The HP wasn't turned back: ${problem} Tap the monitor switch again to try again.`,
        );
        return false;
      }
    } else {
      say("The HP isn't on the desktop, so it wasn't turned back");
    }
    forget(say);
    windows.setActiveMonitor(undefined);
    return true;
  };

  const shownMonitor = () => {
    const saved = core.activeHp();
    return saved && windows.monitorBounds(saved.device)
      ? saved.device
      : undefined;
  };

  return {
    active: () => (core.activeHp() ? 'hp' : 'lg'),
    shownMonitor,
    shownBounds: () => {
      const device = shownMonitor();
      return device ? windows.monitorBounds(device) : windows.lgBounds();
    },
    // Asking for the monitor that's active already changes nothing. What
    // was said is kept outside the step, so a step that throws keeps it.
    set: async (monitor) => {
      const said: string[] = [];
      const say: Say = (message) => void said.push(message);
      const changed = await inTurn(
        `Making the ${monitor.toUpperCase()} the active monitor`,
        async () => {
          const saved = core.activeHp();
          if (monitor === 'hp' && !saved) {
            return toHp(say);
          }
          if (monitor === 'lg' && saved) {
            return toLg(saved, say);
          }
          return false;
        },
        false,
      );
      return { changed, said };
    },
  };
};
