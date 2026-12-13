// Discord's menu on the Picture page (the user's ask, 2026-12-04; their
// choice of pressing Discord's own buttons by name): the status, and Go Live
// with Chrome or VLC; and mute, deafen, the voice channel and leaving it
// when Discord's local API can't be used, which does those otherwise
// (discord-api.ts; the user's ask, 2026-12-09). Discord has no official way to
// set the status or start Go Live (research, 2026-12-04: its local RPC does
// mute and deafen only for an app the user registers), but its buttons are
// named in Windows UI Automation, wherever its window is, so they're found
// and pressed by name. A small C# class does it, compiled once per
// PowerShell session (Add-Type), on one line since the session takes one
// line a command.
//
// The names, read from Discord on this PC (2026-12-04): the voice panel's
// "Mute" and "Deafen" (toggle buttons), "Manage profile and status" (opens
// the profile popout), its "Your Status: <status>" (opens "Status
// Actions": "Online", and "Idle", "Do Not Disturb …" and "Invisible …",
// each opening durations down to "Forever").
//
// Go Live, tried on this PC (2026-12-11, with the user's leave, live for
// half a minute): the voice panel's share button has no name, only a
// hidden text "Share Your Screen" right after it (as have Turn On Camera's
// and Start An Activity's). It opens a picker with tabs "Applications",
// "Entire Screen" and "Devices", a button for each window named by its
// title ("… - Google Chrome", "VLC media player"), and no close button
// (Esc closes it, but only with Discord in front). Pressing a window's
// button goes live at once (no "Go Live" button any more); the voice panel
// then has "Stop Streaming".
//
// Seen in a voice channel on this PC (2026-12-04, joined for a moment with
// the user's leave, muted and deafened): the panel's button "Voice Details
// Voice Connected", then a link "<channel> / <server>" ("General /
// serfer"), a "Disconnect" button, and a "Share Your Screen" button (and
// "Turn On Camera", "Start An Activity"). The Mute and Deafen buttons keep
// those names whatever their state (their toggle state says it). The
// status shows as a text right after "Manage profile and status" ("Idle",
// "Online").
//
// Seen while watching someone's stream (2026-12-09): the call's tiles are
// buttons, "Call tile, stream, <username>" and "Call tile, <username>", and
// the call's "Full Screen" button is there even while Discord's controls
// are faded out. It shows the whole call as it's laid out, full screen;
// there it's named "Exit Full Screen". F11 (Discord's own) takes only the
// window out of that, leaving the stream filling it.

import type { DiscordAction, DiscordInfo } from './contract';
import { STREAMS_CLASS } from './apps/discord/discord-streams';

// The C# class. `State()` answers "state mute <on|off|unknown> deafen …";
// `Toggle(name)` presses Mute or Deafen and answers the state; `Status`
// picks one (Forever, for those with durations); `GoLive(marker)` shares
// the window whose name has `marker` in it. Each answers `noDiscord`
// without Discord's window, or `missing <name>` for the first button it
// couldn't find.
const CLASS = [
  'using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading; using System.Windows.Automation;',
  'namespace IrisDiscord { public static class Discord {',
  'internal static AutomationElement Window() { foreach (var p in Process.GetProcessesByName("Discord")) { if (p.MainWindowHandle != IntPtr.Zero) return AutomationElement.FromHandle(p.MainWindowHandle); } return null; }',
  'internal static AutomationElement Find(AutomationElement root, ControlType type, Func<string, bool> named) {',
  'Condition c = type == null ? Condition.TrueCondition : new PropertyCondition(AutomationElement.ControlTypeProperty, type);',
  // An element can go while it's being read (a popout opening): skipped.
  'AutomationElementCollection all; try { all = root.FindAll(TreeScope.Descendants, c); } catch (ElementNotAvailableException) { return null; }',
  'foreach (AutomationElement e in all) { string n; try { n = e.Current.Name ?? ""; } catch (ElementNotAvailableException) { continue; } if (named(n)) return e; } return null; }',
  'internal static AutomationElement Wait(AutomationElement root, ControlType type, Func<string, bool> named) { for (int i = 0; i < 20; i++) { var e = Find(root, type, named); if (e != null) return e; Thread.Sleep(150); } return null; }',
  'internal static bool Press(AutomationElement e) { try { return PressNow(e); } catch (ElementNotAvailableException) { return false; } catch (InvalidOperationException) { return false; } }',
  'static bool PressNow(AutomationElement e) { object p;',
  'if (e.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { ((InvokePattern)p).Invoke(); return true; }',
  'if (e.TryGetCurrentPattern(TogglePattern.Pattern, out p)) { ((TogglePattern)p).Toggle(); return true; }',
  'if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { ((SelectionItemPattern)p).Select(); return true; }',
  'if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) { var x = (ExpandCollapsePattern)p; if (x.Current.ExpandCollapseState != ExpandCollapseState.Expanded) x.Expand(); return true; }',
  'return false; }',
  'internal static string Toggled(AutomationElement e) { object p; if (e != null && e.TryGetCurrentPattern(TogglePattern.Pattern, out p)) return ((TogglePattern)p).Current.ToggleState == ToggleState.On ? "on" : "off"; return "unknown"; }',
  'static AutomationElement Voice(AutomationElement w, string name) { return Find(w, ControlType.Button, n => n == name || n == "Un" + name.ToLower()); }',
  'public static string State() { var w = Window(); if (w == null) return "noDiscord"; return "state mute " + Toggled(Voice(w, "Mute")) + " deafen " + Toggled(Voice(w, "Deafen")); }',
  // The voice panel in one walk of the window, the names and types fetched
  // together (a CacheRequest) rather than one call each: the state, then
  // " voice [live ]in <channel / server>" while in a voice channel.
  'public static string Panel() { var w = Window(); if (w == null) return "noDiscord";',
  'var cache = new CacheRequest(); cache.Add(AutomationElement.NameProperty); cache.Add(AutomationElement.ControlTypeProperty);',
  'AutomationElementCollection all; try { using (cache.Activate()) { all = w.FindAll(TreeScope.Descendants, Condition.TrueCondition); } } catch (ElementNotAvailableException) { return "noDiscord"; }',
  'AutomationElement mute = null, deafen = null, link = null; bool connected = false, live = false; string channel = null;',
  'foreach (AutomationElement e in all) { string n = e.Cached.Name ?? ""; var t = e.Cached.ControlType; if (t == ControlType.Button) {',
  'if (n == "Mute" && mute == null) mute = e; else if (n == "Deafen" && deafen == null) deafen = e; else if (n.StartsWith("Voice Details")) connected = true;',
  'else if (n.StartsWith("Stop Streaming") || n.StartsWith("Stop Sharing")) live = true; }',
  'else if (t == ControlType.Hyperlink && connected && channel == null && n.Contains(" / ")) { channel = n; link = e; } }',
  // The channel link's web address (its value), for Reconnect.
  'string url = ""; try { object v; if (link != null && link.TryGetCurrentPattern(ValuePattern.Pattern, out v)) url = ((ValuePattern)v).Current.Value ?? ""; } catch (ElementNotAvailableException) {}',
  'return "state mute " + Toggled(mute) + " deafen " + Toggled(deafen) + (connected ? " voice " + (live ? "live " : "") + "at " + (url == "" ? "-" : url) + " in " + (channel ?? "") : ""); }',
  // Whether the user is streaming, for when the local API says the rest.
  'public static string Live() { var w = Window(); return w != null && Find(w, ControlType.Button, n => n.StartsWith("Stop Streaming") || n.StartsWith("Stop Sharing")) != null ? "live" : "notLive"; }',
  // Leaves the voice channel: the voice panel's Disconnect.
  'public static string Disconnect() { var w = Window(); if (w == null) return "noDiscord"; var b = Find(w, ControlType.Button, n => n == "Disconnect"); if (b == null) return "notInVoice"; return Press(b) ? "ok" : "missing Disconnect"; }',
  // Joins the voice channel shown once Discord's window title starts with
  // `title` ("General | serfer": the channel opened by its link), through
  // its "Join Voice" button; `missing channel` if it never opens.
  'public static string JoinVoice(string title) { AutomationElement w = null; bool shown = false;',
  'for (int i = 0; i < 40 && !shown; i++) { w = Window(); if (w != null) { try { shown = (w.Current.Name ?? "").StartsWith(title); } catch (ElementNotAvailableException) {} } if (!shown) Thread.Sleep(150); }',
  'if (w == null) return "noDiscord"; if (!shown) return "missing channel";',
  'var join = Wait(w, ControlType.Button, n => n == "Join Voice"); if (join == null) return "missing Join Voice"; return Press(join) ? "ok" : "missing Join Voice"; }',
  'public static string Toggle(string name) { var w = Window(); if (w == null) return "noDiscord"; var b = Voice(w, name); if (b == null || !Press(b)) return "missing " + name; Thread.Sleep(300); return State(); }',
  'static void Close(AutomationElement e) { try { object p; if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p) && ((ExpandCollapsePattern)p).Current.ExpandCollapseState == ExpandCollapseState.Expanded) ((ExpandCollapsePattern)p).Collapse(); } catch {} }',
  // While a stream is full screen Discord has no status button, so it
  // leaves full screen for the moment it takes.
  'public static string Status(string which) { var w = Window(); if (w == null) return "noDiscord";',
  'var exit = Find(w, ControlType.Button, n => n == "Exit Full Screen"); if (exit == null) return StatusNow(w, which);',
  'Press(exit); Wait(w, ControlType.Button, n => n == "Manage profile and status"); var answer = StatusNow(w, which);',
  'var full = Wait(w, ControlType.Button, n => n == "Full Screen"); if (full != null) Press(full); return answer; }',
  'static string StatusNow(AutomationElement w, string which) {',
  'var profile = Find(w, ControlType.Button, n => n == "Manage profile and status"); if (profile == null) return "missing Manage profile and status"; Press(profile);',
  'var status = Wait(w, ControlType.Button, n => n.StartsWith("Your Status")); if (status == null) { Close(profile); return "missing Your Status"; } Press(status);',
  'var item = Wait(w, ControlType.MenuItem, n => n.StartsWith(which)); if (item == null) { Close(profile); return "missing " + which; } Press(item);',
  'if (which != "Online") { var forever = Wait(w, ControlType.MenuItem, n => n == "Forever"); if (forever == null) { Close(profile); return "missing Forever"; } Press(forever); }',
  'Thread.Sleep(300); Close(profile); return "ok"; }',
  // The voice panel's share button, in one walk of the window, and whether
  // the user is already streaming. The button was once named "Share Your
  // Screen"; Discord now leaves it nameless, its label a text right after it.
  'static AutomationElement ShareButton(AutomationElement w, out bool live) { live = false;',
  'var cache = new CacheRequest(); cache.Add(AutomationElement.NameProperty); cache.Add(AutomationElement.ControlTypeProperty);',
  'AutomationElementCollection all; try { using (cache.Activate()) { all = w.FindAll(TreeScope.Descendants, Condition.TrueCondition); } } catch (ElementNotAvailableException) { return null; }',
  'AutomationElement named = null, before = null, labelled = null;',
  'foreach (AutomationElement e in all) { string n = e.Cached.Name ?? ""; var t = e.Cached.ControlType;',
  'if (t == ControlType.Button) { if (n.StartsWith("Stop Streaming") || n.StartsWith("Stop Sharing")) live = true; else if (n.IndexOf("Share Your Screen", StringComparison.OrdinalIgnoreCase) >= 0 || n.IndexOf("Share Screen", StringComparison.OrdinalIgnoreCase) >= 0) named = e; else before = e; }',
  'else if (t == ControlType.Text && n == "Share Your Screen" && labelled == null) labelled = before; }',
  'return named ?? labelled; }',
  // Whether a window whose title has `marker` in it is open: Discord's
  // picker has no close button, so it isn't opened for nothing.
  'static bool Open(string marker) { foreach (var p in Process.GetProcesses()) { try { if (p.MainWindowHandle != IntPtr.Zero && (p.MainWindowTitle ?? "").IndexOf(marker, StringComparison.OrdinalIgnoreCase) >= 0) return true; } catch (InvalidOperationException) {} } return false; }',
  'public static string GoLive(string marker) { if (!Open(marker)) return "noWindow"; var w = Window(); if (w == null) return "noDiscord";',
  'bool live; var share = ShareButton(w, out live); if (live) return "alreadyLive"; if (share == null) return "notInVoice"; if (!Press(share)) return "missing Share Your Screen";',
  'var apps = Wait(w, null, n => n.StartsWith("Applications")); if (apps != null) Press(apps);',
  'var tile = Wait(w, ControlType.Button, n => n.IndexOf(marker, StringComparison.OrdinalIgnoreCase) >= 0 && !n.EndsWith(" - Discord")); if (tile == null || !Press(tile)) return "missing " + marker;',
  // Picking the window goes live at once now; Discord once asked for Go Live too.
  'for (int i = 0; i < 20; i++) { var b = Find(w, ControlType.Button, n => n == "Go Live" || n.StartsWith("Stop Streaming")); if (b != null) { string n = ""; try { n = b.Current.Name ?? ""; } catch (ElementNotAvailableException) {} if (n == "Go Live" && !Press(b)) return "missing Go Live"; return "ok"; } Thread.Sleep(150); }',
  'return "missing Go Live"; }',
  // Full-screens the stream being watched in the window `hwnd`: `noStream`
  // without one. Streams the user hasn't started watching have a "Watch
  // Stream" inside their tile, and their own has their own name (a text
  // beside "Manage profile and status"); neither counts.
  'static double Area(AutomationElement e) { var r = e.Cached.BoundingRectangle; return r.IsEmpty ? 0 : r.Width * r.Height; }',
  'public static string FullScreenStream(long hwnd) { AutomationElementCollection all;',
  'var cache = new CacheRequest(); cache.Add(AutomationElement.NameProperty); cache.Add(AutomationElement.ControlTypeProperty); cache.Add(AutomationElement.BoundingRectangleProperty);',
  'AutomationElement w; try { w = AutomationElement.FromHandle(new IntPtr(hwnd)); using (cache.Activate()) { all = w.FindAll(TreeScope.Descendants, Condition.TrueCondition); } } catch (ElementNotAvailableException) { return "noStream"; }',
  'var tiles = new List<AutomationElement>(); var unwatched = new List<System.Windows.Rect>(); var mine = new List<string>(); bool me = false, button = false;',
  'foreach (AutomationElement e in all) { string n = e.Cached.Name ?? ""; var t = e.Cached.ControlType;',
  'if (n == "Watch Stream" && !e.Cached.BoundingRectangle.IsEmpty) unwatched.Add(e.Cached.BoundingRectangle);',
  'if (t == ControlType.Button) { if (n.StartsWith("Call tile, ") && Area(e) > 0) tiles.Add(e); else if (n == "Full Screen") button = true; else if (n == "Manage profile and status") me = true; else if (n == "Mute") me = false; }',
  'else if (me && t == ControlType.Text) mine.Add("Call tile, stream, " + n); }',
  // The biggest of other people's streams (one that's focused also has a
  // small tile in the row under it).
  'AutomationElement stream = null; foreach (var e in tiles) { string n = e.Cached.Name; if (!n.StartsWith("Call tile, stream, ") || mine.Exists(m => m.Equals(n, StringComparison.OrdinalIgnoreCase)) || unwatched.Exists(r => e.Cached.BoundingRectangle.Contains(r))) continue; if (stream == null || Area(e) > Area(stream)) stream = e; }',
  'if (stream == null) return "noStream"; if (!button) return "missing Full Screen";',
  // Full Screen shows the call as it's laid out, so a stream that's one
  // tile among others its size (the grid) is focused first, by its tile.
  'if (tiles.Exists(e => e != stream && Area(e) > Area(stream) / 2)) { if (!Press(stream)) return "missing " + stream.Cached.Name; Thread.Sleep(400); }',
  'var full = Find(w, ControlType.Button, n => n == "Full Screen"); return full != null && Press(full) ? "ok" : "missing Full Screen"; }',
  // Takes the call out of full screen again: `noStream` if it isn't in it.
  // `stuck` if the call ended while it was full screen: the voice channel's
  // page is left filling the screen with neither the exit button nor the
  // rest of Discord (its status button), and only Esc leaves it.
  'public static string LeaveFullScreen(long hwnd) { AutomationElement w; try { w = AutomationElement.FromHandle(new IntPtr(hwnd)); } catch (ElementNotAvailableException) { return "noStream"; }',
  'var exit = Find(w, ControlType.Button, n => n == "Exit Full Screen"); if (exit != null) return Press(exit) ? "ok" : "noStream";',
  'return Find(w, ControlType.Button, n => n == "Manage profile and status") == null ? "stuck" : "noStream"; } }',
  // The streams in the call (discord-streams.ts).
  STREAMS_CLASS,
  '}',
].join(' ');

// PowerShell's single-quoted text: a quote inside is doubled.
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

const compile = `if (-not ('IrisDiscord.Discord' -as [type])) { Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition ${quoted(CLASS)} }`;

// Each action's call on the class (Reconnect's needs the channel: see
// `discordCommand`).
const CALLS: Record<Exclude<DiscordAction, 'reconnect'>, string> = {
  mute: "Toggle('Mute')",
  deafen: "Toggle('Deafen')",
  online: "Status('Online')",
  idle: "Status('Idle')",
  doNotDisturb: "Status('Do Not Disturb')",
  invisible: "Status('Invisible')",
  goLiveChrome: "GoLive('Google Chrome')",
  goLiveVlc: "GoLive('VLC media player')",
  disconnect: 'Disconnect()',
};

/** A voice channel Discord was seen in: its name, its server's, and its web address. */
export interface VoiceChannelSeen {
  channel: string;
  server: string;
  link: string;
}

/**
 * The `discord://` link that opens a channel in Discord's app, from its
 * web address (https://discord.com/channels/<server id>/<channel id>);
 * undefined for anything else, so nothing but two numbers reaches the link.
 */
export const appLinkOf = (link: string) => {
  const ids = /^https:\/\/discord\.com\/channels\/(\d+)\/(\d+)$/.exec(link);
  return ids ? `discord://-/channels/${ids[1]}/${ids[2]}` : undefined;
};

// The server's id in a channel's web address; undefined for anything else
// (a call's, with `@me`).
const serverIdOf = (link: string) =>
  /^https:\/\/discord\.com\/channels\/(\d+)\/\d+$/.exec(link)?.[1];

/** The most server voice channels kept for the menu's "Join a server". */
export const MAX_RECENT_VOICE = 5;

/** Whether two sightings are the same channel, by name, server and link. */
export const sameVoiceChannel = (
  a: VoiceChannelSeen | undefined,
  b: VoiceChannelSeen | undefined,
) =>
  a?.link === b?.link && a?.channel === b?.channel && a?.server === b?.server;

/**
 * `recent` (newest first) with `channel` put first: one entry per server (an
 * earlier channel of the same server goes), at most 5. A call's link (it has
 * `@me` where a server's id is) is left out: `recent` comes back unchanged.
 */
export const withRecentVoice = (
  recent: VoiceChannelSeen[],
  channel: VoiceChannelSeen,
): VoiceChannelSeen[] => {
  const server = serverIdOf(channel.link);
  if (server === undefined) {
    return recent;
  }
  return [
    channel,
    ...recent.filter((each) => serverIdOf(each.link) !== server),
  ].slice(0, MAX_RECENT_VOICE);
};

/**
 * A channel's id, from its web address (for Discord's local API); undefined
 * for anything else.
 */
export const channelIdOf = (link: string) =>
  /^https:\/\/discord\.com\/channels\/\d+\/(\d+)$/.exec(link)?.[1];

/** The PowerShell line that runs `call`, a call on one of the C# classes here or in discord-streams.ts. */
export const discordCallCommand = (call: string) => `${compile}; ${call}`;

/** The PowerShell line that reads whether the user is streaming (`Live`). */
export const discordLiveCommand = () =>
  `${compile}; [IrisDiscord.Discord]::Live()`;

/** Whether the class's `Live` answer says they are. */
export const liveIn = (answer: string) => /^live\s*$/m.test(answer);

/** The PowerShell line that reads whether Discord is muted and deafened. */
export const discordStateCommand = () =>
  `${compile}; [IrisDiscord.Discord]::State()`;

/** The PowerShell line that reads Discord's voice panel (`Panel`): the state, and the voice channel. */
export const discordPanelCommand = () =>
  `${compile}; [IrisDiscord.Discord]::Panel()`;

/**
 * The PowerShell line that full-screens the stream being watched in
 * Discord's window `hwnd`, by its call's own Full Screen button; or, with
 * `on` false, takes it out again by Exit Full Screen. Answers `ok`, or why
 * it didn't (`stuck`: full screen with no such button, so Esc is needed).
 */
export const discordFullScreenCommand = (hwnd: number, on: boolean) =>
  `${compile}; [IrisDiscord.Discord]::${on ? 'FullScreenStream' : 'LeaveFullScreen'}(${hwnd})`;

/**
 * Discord's voice panel, from the class's `Panel` answer: undefined
 * without Discord's window. Whether it's live is from the name of the
 * button that stops a stream ("Stop Streaming").
 */
export const panelIn = (answer: string): DiscordInfo | undefined => {
  const voice = voiceIn(answer);
  if (!voice.found) {
    return undefined;
  }
  const info: DiscordInfo = { muted: voice.muted, deafened: voice.deafened };
  const inVoice = / voice (live )?at (\S+) in (.*)$/m.exec(answer);
  if (inVoice) {
    // "General / serfer": the channel, then the server, after the last " / ".
    const where = (inVoice[3] ?? '').trim();
    const cut = where.lastIndexOf(' / ');
    const link = inVoice[2] ?? '-';
    info.voice = {
      channel: cut === -1 ? where : where.slice(0, cut),
      server: cut === -1 ? '' : where.slice(cut + 3),
      live: inVoice[1] !== undefined,
      // `-`: its address couldn't be read.
      ...(link !== '-' && { link }),
    };
  }
  return info;
};

/**
 * The PowerShell line that does one of Discord's menu's actions; for
 * Reconnect, `channel` is the one to join: its link opens it in Discord
 * (tried on this PC, 2026-12-04), then its Join Voice is pressed.
 * Undefined for Reconnect without a channel whose link can be opened.
 */
export const discordCommand = (
  action: DiscordAction,
  channel?: VoiceChannelSeen,
) => {
  if (action !== 'reconnect') {
    return `${compile}; [IrisDiscord.Discord]::${CALLS[action]}`;
  }
  const open = channel && appLinkOf(channel.link);
  if (!channel || !open) {
    return undefined;
  }
  // The window's title once it shows the channel: "General | serfer - Discord".
  const title = channel.server
    ? `${channel.channel} | ${channel.server}`
    : `${channel.channel} | `;
  return `Start-Process ${quoted(open)}; ${compile}; [IrisDiscord.Discord]::JoinVoice(${quoted(title)})`;
};

/** Whether Discord is muted and deafened, as the menu shows it. */
export interface DiscordVoice {
  found: boolean;
  muted: boolean | null;
  deafened: boolean | null;
}

const onOff = (word: string | undefined) =>
  word === 'on' ? true : word === 'off' ? false : null;

/** The voice state in the class's answer (`state …`), or Discord not found. */
export const voiceIn = (answer: string): DiscordVoice => {
  const found = /state mute (\w+) deafen (\w+)/.exec(answer);
  return found
    ? { found: true, muted: onOff(found[1]), deafened: onOff(found[2]) }
    : { found: false, muted: null, deafened: null };
};

const STATUS_WORDS: Partial<Record<DiscordAction, string>> = {
  online: 'Online',
  idle: 'Idle',
  doNotDisturb: 'Do Not Disturb',
  invisible: 'Invisible',
};

/**
 * What to tell the user after an action, from the class's answer;
 * undefined when the voice state the menu shows says it all.
 */
export const discordNotice = (action: DiscordAction, answer: string) => {
  if (/noDiscord/.test(answer)) {
    return "Discord isn't open";
  }
  if (/notInVoice/.test(answer)) {
    return action === 'disconnect'
      ? "Discord isn't in a voice channel"
      : 'Join a voice channel in Discord first';
  }
  if (/noWindow/.test(answer)) {
    return `${action === 'goLiveVlc' ? 'VLC' : 'Chrome'} isn't open`;
  }
  if (/alreadyLive/.test(answer)) {
    return 'Already live on Discord: stop that stream first';
  }
  if (/missing channel/.test(answer)) {
    return "Discord didn't open the channel";
  }
  const missing = /missing (.+)/.exec(answer)?.[1]?.trim();
  if (missing) {
    return `Discord's "${missing}" wasn't found`;
  }
  if (!/^(ok|state )/m.test(answer)) {
    return `Discord's ${action} went wrong`;
  }
  const status = STATUS_WORDS[action];
  if (status) {
    return `Discord: ${status}`;
  }
  if (action === 'goLiveChrome' || action === 'goLiveVlc') {
    return `Live on Discord with ${action === 'goLiveChrome' ? 'Chrome' : 'VLC'}`;
  }
  if (action === 'disconnect') {
    return 'Left the voice channel';
  }
  return undefined;
};
