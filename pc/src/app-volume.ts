// The keys bar's volume buttons, for the app in focus only (the user's ask,
// 2026-12-03: "act on the currently targeted app ... rather than anything
// else"): its own level and mute in Windows' volume mixer, never the PC's
// master volume. Each app's sound is an audio session of one of its
// processes (Chrome's plays from a helper chrome.exe), found by the
// program's name on every active output device. Windows' Core Audio API is
// COM, reached from a small C# class that PowerShell compiles once per
// session (Add-Type), on one line since the session takes one line a
// command.

/** How much one press of a volume button changes an app's level. */
export const VOLUME_STEP = 0.05;

// The C# class: `Change(name, what)` finds the audio sessions of processes
// named `name` (without `.exe`) and turns them up or down by `step` or
// toggles their mute, answering "ok <percent> <muted 0 or 1>", or "none"
// with no session. Only the Core Audio methods it calls are written out,
// with placeholders (`_n`) keeping each interface's method order.
const MIXER = [
  'using System; using System.Diagnostics; using System.Collections.Generic; using System.Runtime.InteropServices;',
  'namespace IrisAudio {',
  '[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDeviceEnumerator { int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices); }',
  '[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDeviceCollection { int GetCount(out int count); int Item(int index, out IMMDevice device); }',
  '[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDevice { int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface); }',
  '[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionManager2 { int _0(); int _1(); int GetSessionEnumerator(out IAudioSessionEnumerator sessions); }',
  '[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionEnumerator { int GetCount(out int count); int GetSession(int index, out IAudioSessionControl2 session); }',
  '[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionControl2 { int _0(); int _1(); int _2(); int _3(); int _4(); int _5(); int _6(); int _7(); int _8(); int _9(); int _10(); int GetProcessId(out uint processId); }',
  '[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ISimpleAudioVolume { int SetMasterVolume(float level, ref Guid context); int GetMasterVolume(out float level); int SetMute(bool mute, ref Guid context); int GetMute(out bool mute); }',
  '[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}',
  'public static class Mixer {',
  'static string NameOf(uint id) { try { return Process.GetProcessById((int)id).ProcessName; } catch { return ""; } }',
  // On a thread of its own in COM's multithreaded mode: PowerShell's own
  // thread is single-threaded, where a session's volume can't be asked of
  // it (seen on this PC: "No such interface").
  'public static string Change(string name, string what, float step) { string answer = "none";',
  'var worker = new System.Threading.Thread(() => { try { answer = ChangeHere(name, what, step); } catch (Exception e) { answer = "error " + e.Message; } }); worker.SetApartmentState(System.Threading.ApartmentState.MTA); worker.Start(); worker.Join(); return answer; }',
  'static string ChangeHere(string name, string what, float step) {',
  'var volumes = new List<ISimpleAudioVolume>();',
  'var devices = (IMMDeviceEnumerator)new MMDeviceEnumerator(); IMMDeviceCollection all; devices.EnumAudioEndpoints(0, 1, out all); int count; all.GetCount(out count);',
  'var managerId = typeof(IAudioSessionManager2).GUID;',
  'for (int d = 0; d < count; d++) { IMMDevice device; all.Item(d, out device); object made; if (device.Activate(ref managerId, 23, IntPtr.Zero, out made) != 0) continue;',
  'IAudioSessionEnumerator sessions; ((IAudioSessionManager2)made).GetSessionEnumerator(out sessions); int n; sessions.GetCount(out n);',
  'for (int s = 0; s < n; s++) { IAudioSessionControl2 session; sessions.GetSession(s, out session); uint pid; session.GetProcessId(out pid);',
  'if (pid != 0 && string.Equals(NameOf(pid), name, StringComparison.OrdinalIgnoreCase)) volumes.Add((ISimpleAudioVolume)session); } }',
  'if (volumes.Count == 0) return "none";',
  'var context = Guid.Empty; float level; bool muted; volumes[0].GetMasterVolume(out level); volumes[0].GetMute(out muted);',
  'if (what == "peek") return "ok " + Math.Round(level * 100) + " " + (muted ? 1 : 0);',
  'if (what == "mute") muted = !muted; else level = Math.Max(0f, Math.Min(1f, level + (what == "up" ? step : -step)));',
  'foreach (var v in volumes) { if (what == "mute") v.SetMute(muted, ref context); else { v.SetMasterVolume(level, ref context); if (what == "up" && muted) v.SetMute(false, ref context); } }',
  'if (what == "up") muted = false;',
  'return "ok " + Math.Round(level * 100) + " " + (muted ? 1 : 0); } } }',
].join(' ');

/** What a volume button asks for (`peek`: only read it, for checks). */
export type VolumeChange = 'up' | 'down' | 'mute' | 'peek';

/**
 * The PowerShell line that changes the volume of the app named `program`
 * (without `.exe`), compiling the class first if this PowerShell hasn't.
 * `program` is kept to letters, digits, dots, dashes and underscores.
 */
export const appVolumeCommand = (program: string, what: VolumeChange) => {
  const safe = program.replace(/[^A-Za-z0-9._-]/g, '');
  return [
    `if (-not ('IrisAudio.Mixer' -as [type])) { Add-Type -TypeDefinition '${MIXER}' }`,
    `[IrisAudio.Mixer]::Change('${safe}', '${what}', ${VOLUME_STEP})`,
  ].join('; ');
};

/**
 * What to tell the user after a volume button, from the class's answer:
 * the app's level, or that it's muted, or that it makes no sound.
 */
export const volumeNotice = (program: string, answer: string) => {
  const found = /ok (\d+) ([01])/.exec(answer);
  if (!found) {
    return `${program} isn't playing any sound`;
  }
  return found[2] === '1'
    ? `${program} muted (${found[1]}%)`
    : `${program} ${found[1]}%`;
};
