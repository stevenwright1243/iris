// Keeps the LG's taskbar auto-hiding (the user's ask, 2026-12-04). After a
// screen change (Iris switching the LG between 5K2K and 4K, Apollo adding
// its phone-sized screen for Artemis), Explorer can lose track of which
// monitor its taskbar is on: it had the LG's taskbar filed under the HP's
// bottom edge, said "only one toolbar can automatically hide" and stopped
// hiding it. Windows' own setting still said auto-hide. So once the screens
// have settled after a change, Iris looks, and if the taskbar should
// auto-hide but isn't, turns auto-hide off and on again, as Taskbar
// settings would.
//
// The popup also came once on its own (2026-12-05, 08:53, as the LG went to
// 4K for the phone), with the taskbars right after it, and not again over
// five more switches. So that it never sits over the picture, Iris presses
// OK on it (the user's choice), and each screen change writes a timed line
// on the taskbars to the log, to find what leads up to it next time.

/** What the watcher needs of Windows' taskbar (win32.ts has the real one). */
export interface TaskbarPort {
  /** Whether Windows' taskbar setting asks for auto-hide (the user's choice). */
  wantsAutoHide(): boolean;
  /** Whether the main taskbar auto-hides now, filed under its own monitor's edge. */
  autoHides(): boolean;
  /** Turns auto-hide off and on again, so Explorer files the taskbar afresh. */
  reapplyAutoHide(): void;
  /** One line on the taskbars' state, for the log. */
  snapshot(): string;
  /** Presses OK on Explorer's "Taskbar" popup if it's open; whether it was. */
  closePopup(): boolean;
}

/** How long after the last screen change before looking (a mode change comes in bursts). */
export const SETTLE_MS = 5000;
/** How often to look for the popup. */
export const POPUP_EVERY_MS = 2000;

// The time of day, for the log's lines (its others have none).
const timeOfDay = () => new Date().toTimeString().slice(0, 8);

/**
 * Looks now and after each burst of screen changes (`onScreensChange` calls
 * its listener on each and returns a way to stop), and for the popup every
 * few seconds; returns a way to stop.
 */
export const keepTaskbarAutoHiding = (
  taskbar: TaskbarPort,
  onScreensChange: (listener: () => void) => () => void,
  { settleMs = SETTLE_MS, popupEveryMs = POPUP_EVERY_MS } = {},
) => {
  // Guards one look: Windows' answers come through native calls, which
  // shouldn't take the PC app down.
  const safely = (what: string, look: () => void) => {
    try {
      look();
    } catch (error) {
      console.error(`The taskbar's ${what} couldn't be checked:`, error);
    }
  };
  // Puts auto-hide back if Explorer has dropped it; says so in the log.
  const mendAutoHide = () => {
    if (taskbar.wantsAutoHide() && !taskbar.autoHides()) {
      taskbar.reapplyAutoHide();
      console.log(
        `${timeOfDay()} The taskbar had stopped auto-hiding; auto-hide is back on${taskbar.autoHides() ? '' : ", but Windows still isn't hiding it"}.`,
      );
    }
  };

  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let changing = false;
  const settled = () =>
    safely('auto-hide', () => {
      settleTimer = undefined;
      changing = false;
      console.log(
        `${timeOfDay()} Screens settled; taskbars: ${taskbar.snapshot()}`,
      );
      mendAutoHide();
    });
  const screensChanged = () => {
    // The first change of a burst: the taskbars as they stand before
    // Explorer has caught up.
    if (!changing) {
      changing = true;
      safely('state', () =>
        console.log(
          `${timeOfDay()} Screens changing; taskbars: ${taskbar.snapshot()}`,
        ),
      );
    }
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settled, settleMs);
  };

  const popupTimer = setInterval(
    () =>
      safely('popup', () => {
        if (!taskbar.closePopup()) {
          return;
        }
        console.log(
          `${timeOfDay()} Pressed OK on Windows' "Taskbar" popup; taskbars: ${taskbar.snapshot()}`,
        );
        mendAutoHide();
      }),
    popupEveryMs,
  );

  const stopListening = onScreensChange(screensChanged);
  settleTimer = setTimeout(() => safely('auto-hide', mendAutoHide), settleMs);
  return () => {
    clearTimeout(settleTimer);
    clearInterval(popupTimer);
    stopListening();
  };
};
