// Keeps the LG's taskbar auto-hiding (the user's ask, 2026-12-04). After a
// screen change (Iris switching the LG between 5K2K and 4K, Apollo adding
// its phone-sized screen for Artemis), Explorer can lose track of which
// monitor its taskbar is on: it had the LG's taskbar filed under the HP's
// bottom edge, said "only one toolbar can automatically hide" and stopped
// hiding it. Windows' own setting still said auto-hide. So once the screens
// have settled after a change, Iris looks, and if the taskbar should
// auto-hide but isn't, turns auto-hide off and on again, as Taskbar
// settings would.

/** What the watcher needs of Windows' taskbar (win32.ts has the real one). */
export interface TaskbarPort {
  /** Whether Windows' taskbar setting asks for auto-hide (the user's choice). */
  wantsAutoHide(): boolean;
  /** Whether the main taskbar auto-hides now, filed under its own monitor's edge. */
  autoHides(): boolean;
  /** Turns auto-hide off and on again, so Explorer files the taskbar afresh. */
  reapplyAutoHide(): void;
}

/** How long after the last screen change before looking (a mode change comes in bursts). */
export const SETTLE_MS = 5000;

/**
 * Looks now and after each burst of screen changes (`onScreensChange` calls
 * its listener on each and returns a way to stop); returns a way to stop.
 */
export const keepTaskbarAutoHiding = (
  taskbar: TaskbarPort,
  onScreensChange: (listener: () => void) => () => void,
  settleMs = SETTLE_MS,
) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    timer = undefined;
    try {
      if (taskbar.wantsAutoHide() && !taskbar.autoHides()) {
        taskbar.reapplyAutoHide();
        console.log(
          `The taskbar had stopped auto-hiding after a screen change; auto-hide is back on${taskbar.autoHides() ? '' : ", but Windows still isn't hiding it"}.`,
        );
      }
    } catch (error) {
      console.error("The taskbar's auto-hide couldn't be checked:", error);
    }
  };
  const lookOnceSettled = () => {
    clearTimeout(timer);
    timer = setTimeout(look, settleMs);
  };
  const stopListening = onScreensChange(lookOnceSettled);
  lookOnceSettled();
  return () => {
    clearTimeout(timer);
    stopListening();
  };
};
