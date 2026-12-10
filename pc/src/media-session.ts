// Play/pause for the app in focus, through Windows' media sessions (the
// keyboard's media keys go to whichever session Windows calls current,
// which isn't the app in focus: on the user's PC it was Spotify, playing on
// their phone through Spotify Connect, so the phone's music paused while
// they looked at YouTube, 2026-12-03). The session is found by the app's
// name in its app id ("Chrome", "MSEdge", Spotify's
// "SpotifyAB.SpotifyMusic_…!Spotify") and only that one is toggled, through
// PowerShell's access to Windows' WinRT media API
// (GlobalSystemMediaTransportControlsSessionManager). The same API lists
// the sessions, for what's playing on the PC (pc-status.ts).
import type { MediaSession } from './windows-port';

// The PowerShell line that makes a `call` on the media session whose app id
// has `name` in it, printing `done`, `refused` if the app wouldn't, or
// `none` without one. `name` is kept to letters, digits, dots, dashes and
// underscores, so it can't break out of the line.
const onSession = (
  name: string,
  call:
    | 'TryTogglePlayPauseAsync()'
    | 'TrySkipNextAsync()'
    | 'TryChangePlaybackPositionAsync(0)',
) => {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '');
  return [
    'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
    // WinRT's async calls, waited for as .NET tasks.
    "$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1",
    '$manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]',
    '$asked = $asTask.MakeGenericMethod($manager).Invoke($null, @($manager::RequestAsync()))',
    '$null = $asked.Wait(3000)',
    `$session = $asked.Result.GetSessions() | Where-Object { $_.SourceAppUserModelId -like '*${safe}*' } | Select-Object -First 1`,
    `if ($session) { $called = $asTask.MakeGenericMethod([bool]).Invoke($null, @($session.${call})); if ($called.Wait(3000) -and $called.Result) { 'done' } else { 'refused' } } else { 'none' }`,
  ].join('; ');
};

/** The PowerShell line that toggles play/pause in the app named `name`, with `onSession`'s answers. */
export const togglePlayPauseCommand = (name: string) =>
  onSession(name, 'TryTogglePlayPauseAsync()');

/** The PowerShell line that goes back to the start in the app named `name`, with `onSession`'s answers. */
export const restartCommand = (name: string) =>
  onSession(name, 'TryChangePlaybackPositionAsync(0)');

/** The PowerShell line that skips to what's next in the app named `name`, with `onSession`'s answers. */
export const skipNextCommand = (name: string) =>
  onSession(name, 'TrySkipNextAsync()');

/**
 * The PowerShell line that lists Windows' media sessions as JSON: an array
 * of `{app, title, artist, status}` (tried on this PC, 2026-12-04: Spotify's
 * read as `"status":"Paused"`).
 */
export const listSessionsCommand = () =>
  [
    'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
    "$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1",
    '$manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]',
    '$props = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]',
    '$asked = $asTask.MakeGenericMethod($manager).Invoke($null, @($manager::RequestAsync()))',
    '$null = $asked.Wait(3000)',
    '$list = foreach ($s in $asked.Result.GetSessions()) { $p = $asTask.MakeGenericMethod($props).Invoke($null, @($s.TryGetMediaPropertiesAsync())); $null = $p.Wait(3000); [pscustomobject]@{ app = [string]$s.SourceAppUserModelId; title = [string]$p.Result.Title; artist = [string]$p.Result.Artist; status = [string]$s.GetPlaybackInfo().PlaybackStatus } }',
    'ConvertTo-Json -Compress -InputObject @($list)',
  ].join('; ');

/** The sessions in `listSessionsCommand`'s answer; none if it isn't what's expected. */
export const sessionsIn = (answer: string): MediaSession[] => {
  try {
    const parsed: unknown = JSON.parse(answer.trim() || '[]');
    if (!Array.isArray(parsed)) {
      return [];
    }
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    return parsed
      .filter(
        (each): each is Record<string, unknown> =>
          typeof each === 'object' && each !== null,
      )
      .map((each) => ({
        app: text(each.app),
        title: text(each.title),
        artist: text(each.artist),
        status: text(each.status),
      }));
  } catch {
    return [];
  }
};

// The web browsers whose media sessions count as video, each by a piece of
// its app id (Firefox's is a hash of its folder; this is the usual one),
// with its name for the user.
const BROWSERS: [RegExp, string][] = [
  [/chrome/i, 'Chrome'],
  [/msedge/i, 'Edge'],
  [/brave/i, 'Brave'],
  [/opera/i, 'Opera'],
  [/firefox|308046B0AF4A39CB/i, 'Firefox'],
];

/** A browser's name for the user, by its media session's app id; undefined for any other app. */
export const browserOf = (app: string) =>
  BROWSERS.find(([pattern]) => pattern.test(app))?.[1];

/** How play/pause goes for the app in focus, by its program's name. */
export type PlayPauseWay = 'vlcRemote' | 'session';

/**
 * How to play or pause the app in focus: VLC through its remote control
 * (its rc `pause`, as the VLC panel does: it has no media session, and
 * Windows' media command posted to its window made it crash, the user
 * found, 2026-12-03); every other app through its own media session.
 */
export const playPauseWay = (program: string): PlayPauseWay =>
  program.toLowerCase() === 'vlc' ? 'vlcRemote' : 'session';
