// Play/pause for the app in focus, through Windows' media sessions (the
// keyboard's media keys go to whichever session Windows calls current,
// which isn't the app in focus: on the user's PC it was Spotify, playing on
// their phone through Spotify Connect, so the phone's music paused while
// they looked at YouTube, 2026-12-03). The session is found by the app's
// name in its app id ("Chrome", "MSEdge", Spotify's
// "SpotifyAB.SpotifyMusic_…!Spotify") and only that one is toggled, through
// PowerShell's access to Windows' WinRT media API
// (GlobalSystemMediaTransportControlsSessionManager).

/**
 * The PowerShell line that toggles play/pause on the media session whose
 * app id has `name` in it, printing `toggled`, or `none` without one.
 * `name` is kept to letters, digits, dots, dashes and underscores, so it
 * can't break out of the line.
 */
export const togglePlayPauseCommand = (name: string) => {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '');
  return [
    'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
    // WinRT's async calls, waited for as .NET tasks.
    "$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1",
    '$manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]',
    '$asked = $asTask.MakeGenericMethod($manager).Invoke($null, @($manager::RequestAsync()))',
    '$null = $asked.Wait(3000)',
    `$session = $asked.Result.GetSessions() | Where-Object { $_.SourceAppUserModelId -like '*${safe}*' } | Select-Object -First 1`,
    "if ($session) { $toggled = $asTask.MakeGenericMethod([bool]).Invoke($null, @($session.TryTogglePlayPauseAsync())); $null = $toggled.Wait(3000); 'toggled' } else { 'none' }",
  ].join('; ');
};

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
