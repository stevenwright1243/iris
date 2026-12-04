// The app in focus on the PC, for the phone's app button (the keys bar's
// button that opens the menu of whatever app has focus: Chrome's web
// addresses, File Explorer's folders, VLC's panel). Once the viewer asks,
// the PC app looks every few hundred milliseconds (a look is a couple of
// Win32 calls) and tells it whenever the app changes, with its icon (made
// once per program, then kept).
import type { PictureFocusedApp } from './contract';
import type { WindowsPort } from './windows-port';

/** How often the app in focus is looked at. */
export const FOCUS_EVERY_MS = 300;

/** The icon's size, in pixels: sharp on the phone's button. */
const ICON_SIZE = 96;

export interface FocusedAppWatch {
  /** Tells the viewer the app in focus now, and from now on each change. */
  start(): void;
  stop(): void;
}

export const watchFocusedApp = (
  windows: Pick<WindowsPort, 'focusedProgram' | 'iconPng'>,
  toViewer: (message: PictureFocusedApp) => void,
  everyMs = FOCUS_EVERY_MS,
): FocusedAppWatch => {
  let timer: ReturnType<typeof setInterval> | undefined;
  // The program last told (lower case), null for none; undefined before
  // the first look, so the first is always told.
  let told: string | null | undefined;
  // Each program's icon in base64, null when it has none.
  const icons = new Map<string, string | null>();
  // Whether a look is under way (one waiting on an icon).
  let looking = false;

  const iconOf = async (exe: string) => {
    const key = exe.toLowerCase();
    if (!icons.has(key)) {
      const png = await windows
        .iconPng(exe, 0, ICON_SIZE)
        .catch(() => undefined);
      icons.set(key, png ? png.toString('base64') : null);
    }
    return icons.get(key) ?? null;
  };

  const look = async () => {
    const program = windows.focusedProgram();
    const key = program ? program.exe.toLowerCase() : null;
    if (key === told) {
      return;
    }
    told = key;
    if (!program) {
      toViewer({ type: 'focusedApp', name: null, exe: null, icon: null });
      return;
    }
    const icon = await iconOf(program.exe);
    // Only if it's still the one in focus (and still watched).
    if (told === key && timer) {
      toViewer({ type: 'focusedApp', ...program, icon });
    }
  };

  const lookOnce = () => {
    if (looking) {
      return;
    }
    looking = true;
    void look()
      .catch((error: unknown) =>
        console.error('Looking at the app in focus went wrong:', error),
      )
      .finally(() => {
        looking = false;
      });
  };

  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };

  return {
    start: () => {
      stop();
      told = undefined;
      timer = setInterval(lookOnce, everyMs);
      lookOnce();
    },
    stop,
  };
};
