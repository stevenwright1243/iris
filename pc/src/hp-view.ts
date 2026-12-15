// HP view (.scratch/hp-view/spec.md; its button on the phone): the app in
// front on the LG moved onto the HP, full screen, with the HP turned to
// landscape if it's portrait, so the user can work on the LG while it plays;
// and back again. The server shows the HP in the picture while it's on, and
// taps land there (`shownMonitor`, `shownBounds`).
//
// It's kept in the settings (`hpView`) from before anything changes until
// it's all undone, so it outlasts a dropped phone or a PC app restart, and a
// PC app stopped midway can still put the HP back. Each change runs as one
// step in its turn among the clicks and keys, so no tap lands midway.
import { sameProgram } from './app-windows';
import { QUADRANTS } from './contract';
import type { IrisCore } from './iris-core';
import type { PictureInputs } from './picture-input';
import type { HpViewSaved } from './settings';
import type {
  DisplayMode,
  MoveToMonitor,
  PixelRect,
  WindowMove,
  WindowsPort,
} from './windows-port';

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

// Why an app wasn't moved, for the user; undefined when it was (or was
// closed meanwhile, which needs no word).
const moveProblem = (
  name: string,
  outcome: MoveToMonitor | WindowMove,
): string | undefined => {
  switch (outcome) {
    case 'enteredFullScreen':
    case 'moved':
    case 'noWindow':
      return undefined;
    case 'noFullScreen':
      return `${name} didn't go full screen`;
    case 'noLg':
      return "That monitor isn't on the desktop";
    case 'admin':
      return `${name} runs as admin, so Windows won't let it be moved`;
    case 'fullScreen':
      return `${name} stayed full screen, so it wasn't moved: leave it with its own key`;
    case 'noFocus':
      return `Windows wouldn't bring ${name} to the front`;
  }
};

export interface HpView {
  /** Whether HP view is on. */
  isOn(): boolean;
  /**
   * The monitor the picture shows, by its device name: the HP while HP
   * view is on and the HP is on the desktop; undefined for the LG.
   */
  shownMonitor(): string | undefined;
  /** Where on the desktop the picture shows now (the HP, or the LG). */
  shownBounds(): PixelRect | undefined;
  /**
   * Turns HP view on or off, in its turn among the clicks and keys, telling
   * the user why not when it can't; resolves whether it changed.
   */
  set(on: boolean): Promise<boolean>;
}

export const createHpView = ({
  windows,
  core,
  inTurn,
  notify,
}: {
  windows: WindowsPort;
  core: Pick<IrisCore, 'hpView' | 'setHpView' | 'quadrantApps'>;
  inTurn: PictureInputs['inTurn'];
  notify: (message: string) => void;
}): HpView => {
  // Puts the HP's mode from before back, unless it has it already; why
  // not, in words for the user.
  const putHpBack = async ({ device, mode }: HpViewSaved) => {
    const hp = windows.hpDisplay();
    if (hp?.device === device && sameMode(hp.mode, mode)) {
      return undefined;
    }
    return windows.setDisplayMode(device, mode);
  };

  // Saving HP view as off; why not, said to the user.
  const forget = () => {
    const saved = core.setHpView(null);
    if (!saved.ok) {
      notify(`HP view couldn't be saved as off: ${saved.error.message}`);
    }
  };

  const enter = async (): Promise<boolean> => {
    const hp = windows.hpDisplay();
    if (!hp) {
      notify("Windows doesn't list the HP, so HP view can't start");
      return false;
    }
    const app = windows.lgFrontProgram();
    if (!app) {
      notify('No app is in front on the LG to move to the HP');
      return false;
    }
    // Saved first, so the HP can be put back whatever happens next.
    const saved: HpViewSaved = {
      on: true,
      device: hp.device,
      mode: hp.mode,
      app,
    };
    const answer = core.setHpView(saved);
    if (!answer.ok) {
      notify(`HP view didn't start: ${answer.error.message}`);
      return false;
    }
    const landscape = landscapeOf(hp.mode);
    const problem =
      landscape && (await windows.setDisplayMode(hp.device, landscape));
    if (problem) {
      notify(`The HP wasn't turned to landscape: ${problem}`);
      // It may have changed after all, later than it was waited for.
      await putHpBack(saved);
      forget();
      return false;
    }
    const moved = await windows.moveToMonitor(app, hp.device);
    if (moved !== 'enteredFullScreen' && moved !== 'noFullScreen') {
      notify(
        moveProblem(app.name, moved) ??
          `${app.name} closed, so HP view didn't start`,
      );
      await putHpBack(saved);
      forget();
      return false;
    }
    const notice = moveProblem(app.name, moved);
    if (notice) {
      notify(notice);
    }
    return true;
  };

  // The app goes back where it belongs on the LG (its quadrant if it's a
  // quadrant's app; else maximized: Claude's default, 2026-12-15), then the
  // HP as it was. If the HP can't be put back, HP view stays on, so the
  // mode from before isn't lost and the user can try again.
  const leave = async (saved: HpViewSaved): Promise<boolean> => {
    const apps = core.quadrantApps();
    const quadrant = QUADRANTS.find((each) => {
      const app = apps[each];
      return app !== null && sameProgram(app.exe, saved.app.exe);
    });
    const moved = await windows.moveBackToLg(saved.app, quadrant ?? 'whole');
    const notice = moveProblem(saved.app.name, moved);
    if (notice) {
      notify(notice);
    }
    if (windows.monitorBounds(saved.device)) {
      const problem = await putHpBack(saved);
      if (problem) {
        notify(
          `The HP wasn't turned back: ${problem} Tap HP view again to try again.`,
        );
        return false;
      }
    } else {
      notify("The HP isn't on the desktop, so it wasn't turned back");
    }
    forget();
    return true;
  };

  const shownMonitor = () => {
    const saved = core.hpView();
    return saved && windows.monitorBounds(saved.device)
      ? saved.device
      : undefined;
  };

  return {
    isOn: () => core.hpView() !== undefined,
    shownMonitor,
    shownBounds: () => {
      const device = shownMonitor();
      return device ? windows.monitorBounds(device) : windows.lgBounds();
    },
    // Asking for what already is changes nothing.
    set: (on) =>
      inTurn(
        on ? 'Starting HP view' : 'Ending HP view',
        async () => {
          const saved = core.hpView();
          if (on && !saved) {
            return enter();
          }
          if (!on && saved) {
            return leave(saved);
          }
          return false;
        },
        false,
      ),
  };
};
