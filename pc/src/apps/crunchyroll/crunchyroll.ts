// Crunchyroll's dub and subtitles, in Chrome (the user's ask, 2026-12-10).
// Crunchyroll has no way for another program to change them, and Chrome
// keeps its remote control (the DevTools port) off the user's own profile,
// so the player's own menu is worked by name through Windows UI Automation,
// as Discord's buttons are (discord.ts): no Chrome extension to install.
// A small C# class does it, compiled once per PowerShell session
// (Add-Type), on one line since the session takes one line a command.
//
// Seen on this PC (2026-12-10): the player's button "Audio and subtitle
// language options" is there while the controls are faded out too (they're
// only made see-through), and opens a menu holding two more, "Audio Track
// Selection" and "Subtitle and closed caption selection", whose rows are
// radio buttons named for the languages ("Japanese", "English", "None").
// The rows are only there while the menu is open, so reading them opens it
// for a moment, which brings the player's controls up on the PC's screen.
// Crunchyroll saves what's picked as the account's preference, as when it's
// picked by hand.
//
// Seen on this PC (2026-12-12): as the opening starts, the player shows a
// button "Skip Intro" (Invoke) for a few seconds, and as the ending starts,
// "Skip Credits"; each jumps past it. Faded out, the button stays in the
// tree, and pressing it still skips while in the opening (tried: paused
// mid-opening, it jumped to the opening's exact end). A leftover one can
// stay after, even into the next episode, where pressing it does nothing
// (tried), so whether the time jumped says if it skipped. The player's time
// is the name of a group, "1:09 elapsed 23:40 total", there while the
// controls are hidden too.

import type { CrunchyrollTrack } from '../../contract';

/** Crunchyroll's dubs (`audio`) and subtitles, as its player's menu lists them. */
export interface CrunchyrollTracks {
  audio: CrunchyrollTrack[];
  subtitles: CrunchyrollTrack[];
}

/**
 * Whether a Chrome window's title is a Crunchyroll page's: an episode's
 * ("… - Watch on Crunchyroll - Google Chrome") or a series' ("Watch … -
 * Crunchyroll - Google Chrome"), not a search for it or its news.
 */
export const isCrunchyroll = (title: string) =>
  /\bCrunchyroll - Google Chrome$/.test(title);

// The C# class. `Tracks(hwnd, kind, name)` opens the menu in that Chrome
// window, picks the row named `name` (base64, since names such as "Русский"
// don't survive the session's pipe) in the `kind` menu ("audio" or
// "subtitle"; none picked if blank), and answers a line for each row, `audio
// on <name in base64>` or `subtitle off …`, then closes the menu again if it
// was closed; `noPlayer` if the window shows no player. A picked dub is
// another video, so the rows are given a few seconds to say it's on.
const CLASS = [
  'using System; using System.Text; using System.Threading; using System.Windows.Automation;',
  'namespace IrisCrunchyroll { public static class Player {',
  'static Condition Type(ControlType t) { return new PropertyCondition(AutomationElement.ControlTypeProperty, t); }',
  'static bool Open(ExpandCollapsePattern menu) { return menu.Current.ExpandCollapseState == ExpandCollapseState.Expanded; }',
  // The rows of the menu whose name starts with `kind`; null while it isn't there.
  'static AutomationElementCollection Rows(AutomationElement w, string kind) {',
  'foreach (AutomationElement m in w.FindAll(TreeScope.Descendants, Type(ControlType.Menu))) { if ((m.Current.Name ?? "").StartsWith(kind, StringComparison.OrdinalIgnoreCase)) return m.FindAll(TreeScope.Descendants, Type(ControlType.RadioButton)); }',
  'return null; }',
  'static bool On(AutomationElement row) { object p; return row.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p) && ((SelectionItemPattern)p).Current.IsSelected; }',
  'static AutomationElement Named(AutomationElementCollection rows, string name) { if (rows != null) foreach (AutomationElement row in rows) { if (row.Current.Name == name) return row; } return null; }',
  'static string Lines(AutomationElement w, string kind) { var lines = new StringBuilder(); var rows = Rows(w, kind);',
  'if (rows != null) foreach (AutomationElement row in rows) lines.Append(kind).Append(On(row) ? " on " : " off ").Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(row.Current.Name ?? ""))).Append("\\n");',
  'return lines.ToString(); }',
  // The menu's button, and what opens and closes it; null without a player.
  'static ExpandCollapsePattern Menu(AutomationElement w) {',
  'var b = w.FindFirst(TreeScope.Descendants, new AndCondition(Type(ControlType.Button), new PropertyCondition(AutomationElement.NameProperty, "Audio and subtitle language options")));',
  'object p; return b != null && b.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p) ? (ExpandCollapsePattern)p : null; }',
  'static string Work(AutomationElement w, string kind, string name) {',
  'ExpandCollapsePattern menu = null; for (int i = 0; i < 3 && menu == null; i++) { menu = Menu(w); if (menu == null) Thread.Sleep(500); }',
  'if (menu == null) return "noPlayer"; bool wasOpen = Open(menu);',
  'try { if (!wasOpen) menu.Expand(); for (int i = 0; i < 30 && Rows(w, "subtitle") == null; i++) Thread.Sleep(100);',
  'if (name != "") { object p; var row = Named(Rows(w, kind), name); if (row != null && !On(row) && row.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { ((InvokePattern)p).Invoke();',
  'for (int i = 0; i < 20; i++) { Thread.Sleep(200); try { row = Named(Rows(w, kind), name); if (row != null && On(row)) break; } catch (ElementNotAvailableException) {} } } }',
  'return "menu\\n" + Lines(w, "audio") + Lines(w, "subtitle"); }',
  // A new dub may have brought a new player, and its menu button with it.
  'finally { if (!wasOpen) { try { menu = Menu(w); if (menu != null && Open(menu)) menu.Collapse(); } catch (ElementNotAvailableException) {} catch (InvalidOperationException) {} } } }',
  // Presses the player's Next Episode: `ok`, or `noNext` without it (the last one).
  'public static string Next(long hwnd) { try {',
  'var b = AutomationElement.FromHandle(new IntPtr(hwnd)).FindFirst(TreeScope.Descendants, new AndCondition(Type(ControlType.Button), new PropertyCondition(AutomationElement.NameProperty, "Next Episode")));',
  'object p; if (b == null || !b.TryGetCurrentPattern(InvokePattern.Pattern, out p)) return "noNext"; ((InvokePattern)p).Invoke(); return "ok"; }',
  'catch (ElementNotAvailableException) { return "noNext"; } catch (InvalidOperationException) { return "noNext"; } }',
  // Where the player is, in seconds, from its "1:09 elapsed 23:40 total";
  // -1 if it can't be read (no player, or the next episode loading).
  'static int Elapsed(AutomationElement w) { try { foreach (AutomationElement g in w.FindAll(TreeScope.Descendants, Type(ControlType.Group))) { string n = g.Current.Name ?? ""; int at = n.IndexOf(" elapsed"); if (at <= 0 || n.IndexOf(" ") < at) continue;',
  "int s = 0; foreach (string part in n.Substring(0, at).Split(':')) { int v; if (!int.TryParse(part, out v)) { s = -1; break; } s = s * 60 + v; } if (s >= 0) return s; } } catch (ElementNotAvailableException) {} return -1; }",
  // Presses the player's skip button: "Skip Intro" and "Skip Credits" seen
  // on this PC, "Skip Recap" guessed. It's in the page all through the
  // opening or credits, faded out or not, and skips then; a leftover one
  // elsewhere does nothing. So `ok` only if the time then jumped (past the
  // opening, or on to the next episode), else `noSkip`.
  'public static string Skip(long hwnd) { try { var w = AutomationElement.FromHandle(new IntPtr(hwnd)); AutomationElement skip = null;',
  'foreach (AutomationElement b in w.FindAll(TreeScope.Descendants, Type(ControlType.Button))) { string n = b.Current.Name ?? ""; if (n == "Skip Intro" || n == "Skip Recap" || n == "Skip Credits") { skip = b; break; } }',
  'object p; if (skip == null || !skip.TryGetCurrentPattern(InvokePattern.Pattern, out p)) return "noSkip";',
  'int before = Elapsed(w); ((InvokePattern)p).Invoke(); if (before < 0) return "ok";',
  // Playing on adds a second a second, so a skip is more than a few.
  'for (int i = 0; i < 12; i++) { Thread.Sleep(150); int now = Elapsed(w); if (now < 0 || Math.Abs(now - before) > 3) return "ok"; }',
  'return "noSkip"; }',
  'catch (ElementNotAvailableException) { return "noSkip"; } catch (InvalidOperationException) { return "noSkip"; } }',
  'public static string Tracks(long hwnd, string kind, string name) {',
  'try { return Work(AutomationElement.FromHandle(new IntPtr(hwnd)), kind, Encoding.UTF8.GetString(Convert.FromBase64String(name))); }',
  'catch (ElementNotAvailableException) { return "noPlayer"; } catch (InvalidOperationException e) { return "error " + e.Message; } } } }',
].join(' ');

// PowerShell's single-quoted text: a quote inside is doubled.
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

const compile = `if (-not ('IrisCrunchyroll.Player' -as [type])) { Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition ${quoted(CLASS)} }`;

/**
 * The PowerShell line that reads the dubs and subtitles of the Crunchyroll
 * player in Chrome's window `hwnd`, having first picked `pick` if given.
 */
export const crunchyrollCommand = (
  hwnd: number,
  pick?: { kind: 'audio' | 'subtitles'; name: string },
) => {
  const kind = pick?.kind === 'subtitles' ? 'subtitle' : 'audio';
  const name = Buffer.from(pick?.name ?? '', 'utf8').toString('base64');
  return `${compile}; [IrisCrunchyroll.Player]::Tracks(${Math.trunc(hwnd)}, '${kind}', '${name}')`;
};

/**
 * The PowerShell line that goes to the next episode in the Crunchyroll
 * player in Chrome's window `hwnd`: answers `ok`, or `noNext`.
 */
export const crunchyrollNextCommand = (hwnd: number) =>
  `${compile}; [IrisCrunchyroll.Player]::Next(${Math.trunc(hwnd)})`;

/**
 * The PowerShell line that skips the opening or the credits in the
 * Crunchyroll player in Chrome's window `hwnd`, by its own skip button,
 * shown or not: answers `ok` if the player's time then jumped, else
 * `noSkip` (not in the opening or credits).
 */
export const crunchyrollSkipCommand = (hwnd: number) =>
  `${compile}; [IrisCrunchyroll.Player]::Skip(${Math.trunc(hwnd)})`;

/** The dubs and subtitles in the class's answer; undefined without a player. */
export const crunchyrollTracksIn = (
  answer: string,
): CrunchyrollTracks | undefined => {
  if (!/^menu\s*$/m.test(answer)) {
    return undefined;
  }
  const tracks: CrunchyrollTracks = { audio: [], subtitles: [] };
  for (const [, kind, on, name] of answer.matchAll(
    /^(audio|subtitle) (on|off) (\S+)\s*$/gm,
  )) {
    tracks[kind === 'audio' ? 'audio' : 'subtitles'].push({
      // `??`: for TypeScript; the pattern always has a name in it.
      name: Buffer.from(name ?? '', 'base64').toString('utf8'),
      playing: on === 'on',
    });
  }
  return tracks;
};
