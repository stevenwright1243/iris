// The Windows port's part for VLC (see windows-port.ts): what it's playing,
// its tracks and buttons through its rc interface (vlc.ts), and opening
// videos in it. Its fake, for the tests, is vlc-fake.ts.
import { windowOfProgramNamed } from '../../app-windows';
import type { VlcButtonName } from '../../contract';
import {
  playInVlc,
  playVideosInVlc,
  pressVlcButton,
  reopenVlcAt,
  setVlcTrack,
  startDetached,
  VLC,
  vlcOpenFile,
  vlcPlayback,
  vlcState,
  type VlcState,
} from '../../vlc';
import { foregroundRoot, topLevelWindows } from '../../win32';
import { focusWindow, waitFor } from '../../window-mover';

export interface VlcPort {
  /** VLC's window title ("<video> - VLC media player"), or undefined with none open. */
  vlcTitle(): string | undefined;
  /**
   * What VLC is playing: its file and how far in (whole seconds); 'paused'
   * while it's paused or stopped; undefined with no VLC or nothing open (vlc.ts).
   */
  vlcPlayback(): Promise<
    { file: string; seconds: number } | 'paused' | undefined
  >;
  /** Closes VLC (forced if it won't quit) and opens `file` in a new one at `seconds`; answers whether it started. */
  reopenVlcAt(file: string, seconds: number): Promise<boolean>;
  /**
   * The file VLC has open, asked over its rc interface: undefined when VLC
   * isn't answering or has no file open (a stream), `paused` while paused
   * (it won't say then, and isn't unpaused for this).
   */
  vlcOpenFile(): Promise<string | 'paused' | undefined>;
  /** Plays a file in VLC (added to its playlist), or starts VLC with it; resolves whether it went. */
  playInVlc(file: string): Promise<boolean>;
  /** VLC's state for its panel: the open video's tracks and the volume (vlc.ts). */
  vlcState(): Promise<VlcState>;
  /** Picks an audio or subtitle track by VLC's id, answering the new state. */
  vlcTrack(kind: 'audio' | 'subtitles', id: number): Promise<VlcState>;
  /**
   * One of the VLC panel's buttons VLC's rc interface does (all but the
   * Open ones): answers the state after a change of video or Close, the
   * volume after a volume button, or undefined.
   */
  vlcButton(
    button: VlcButtonName,
  ): Promise<VlcState | { volume: number } | undefined>;
  /**
   * Brings VLC's window to the front with focus, for its Open shortcuts,
   * starting VLC first if it isn't running; resolves whether it's in front.
   */
  bringVlcForward(): Promise<boolean>;
  /** Plays videos in VLC, the first now and the rest queued in its playlist's place. */
  playVideosInVlc(files: string[]): Promise<boolean>;
}

/** The real VLC part. */
export const realVlcPort = (): VlcPort => ({
  vlcTitle: () => windowOfProgramNamed(topLevelWindows(), 'vlc.exe')?.title,
  bringVlcForward: async () => {
    const vlcWindow = () =>
      windowOfProgramNamed(topLevelWindows(), 'vlc.exe')?.hwnd;
    let hwnd = vlcWindow();
    if (hwnd === undefined) {
      if (!(await startDetached(VLC))) {
        return false;
      }
      await waitFor(() => vlcWindow() !== undefined, 10_000, 250);
      hwnd = vlcWindow();
      if (hwnd === undefined) {
        return false;
      }
    }
    return foregroundRoot() === hwnd || focusWindow(hwnd);
  },
  vlcOpenFile,
  vlcPlayback,
  reopenVlcAt,
  playInVlc,
  vlcState,
  vlcTrack: setVlcTrack,
  vlcButton: pressVlcButton,
  playVideosInVlc,
});
