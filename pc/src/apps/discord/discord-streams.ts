// The streams in Discord's call (the user's ask, 2026-12-11): who's live,
// watching one full screen or several at once on the call's page, closing
// them, and each one's volume. Discord's local API knows nothing of streams
// (read in Discord's code, 2026-12-11), so it's all done through Discord's
// own buttons and menus, by name, with Windows UI Automation, as discord.ts
// does the rest; `STREAMS_CLASS` is compiled with its class.
//
// How Discord's call page works (its code, and a call on this PC,
// 2026-12-11): it's tiles, "Call tile, stream, <username>" for a stream and
// "Call tile, <username>" for a person, either all one size (the grid: the
// call's home page) or one of them big with the rest in a row under it,
// which the page's "Hide Members" takes away. Pressing a tile makes it the
// big one, or, if it is, brings the grid back; pressing a stream not being
// watched also starts watching it, in place of any other. Such a tile has
// "Watch Stream" in it ("Watch" when small), and, once another is being
// watched, a button that adds it to that: "Start watching multiple
// streams". A stream tile's right-click menu has "Stop Watching", "Mute"
// and a "Stream Volume" slider (Discord's percent, 0 to 200), and is the
// only place its volume shows: so reading a volume flashes that menu up for
// about half a second, and it's read once and remembered.
//
// Opening and closing that menu without the mouse: UI Automation's
// ShowContextMenu opens it (only its newer interface has that, hence the
// `ComImport`s), and a click posted to Discord's window beside it closes it
// (Discord takes that as "close the menu" and nothing more). Not Esc: that
// also leaves full screen, before Discord sees it. While it's open, nothing
// else in Discord's window is in UI Automation's tree.

import type { DiscordStreams, DiscordStreamsAction } from '../../contract';

// The C#, beside discord.ts' class, whose helpers (Window, Find, Wait,
// Press) it uses. `List` answers "streams" ("streams partial" when the page
// hides some tiles), then a line per stream ("stream watched <name>" or
// "stream unwatched <name>"); or `noDiscord`, `notInVoice`, `notShown`
// (Discord shows another page) or `busy` (a menu is open). The rest answer
// `ok`, `volume <percent>`, one of those, or `missing <what>`.
export const STREAMS_CLASS = [
  // UI Automation's own interfaces, for ShowContextMenu. `_VtblGapN_M`
  // skips M functions that aren't used.
  '[ComImport, Guid("30cbe57d-d9d0-452a-ab13-7ac5ac4825ee"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IUia { void _VtblGap1_3(); IElement ElementFromHandle(IntPtr h); void _VtblGap2_16(); [return: MarshalAs(UnmanagedType.IUnknown)] object CreatePropertyCondition(int id, object value); }',
  '[ComImport, Guid("d22108aa-8ac5-49a5-837b-37bbb3d7591e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IElement { void _VtblGap1_2(); IElement FindFirst(int scope, [MarshalAs(UnmanagedType.IUnknown)] object condition); }',
  '[ComImport, Guid("8471DF34-AEE0-4A01-A7DE-7DB9AF12C296"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IElement3 { void _VtblGap1_88(); void ShowContextMenu(); }',
  'public static class Streams {',
  '[DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);',
  'const string TILE = "Call tile, "; const string STREAM = "Call tile, stream, "; const string ADD = "Start watching multiple streams";',
  'class Tile { public string Who; public AutomationElement Element; public System.Windows.Rect Rect; public bool Watched = true; public double Area { get { return Rect.Width * Rect.Height; } } }',
  // What the call's page shows: every tile (Who null for a person's), the
  // buttons that matter, and whether a menu hides it all.
  'class Page { public List<Tile> Tiles = new List<Tile>(); public List<AutomationElement> Adds = new List<AutomationElement>(); public AutomationElement Full, Exit, Show, Hide, Stop, Call; public bool Connected, Menu; }',
  // One walk of the window, with the names, types and places fetched
  // together.
  'static Page Look(AutomationElement w) { var page = new Page(); var watch = new List<System.Windows.Rect>(); AutomationElementCollection all;',
  'var cache = new CacheRequest(); cache.Add(AutomationElement.NameProperty); cache.Add(AutomationElement.ControlTypeProperty); cache.Add(AutomationElement.BoundingRectangleProperty);',
  'try { using (cache.Activate()) { all = w.FindAll(TreeScope.Descendants, Condition.TrueCondition); } } catch (ElementNotAvailableException) { return page; }',
  'foreach (AutomationElement e in all) { string n = e.Cached.Name ?? ""; var t = e.Cached.ControlType; var r = e.Cached.BoundingRectangle;',
  'if (t == ControlType.Menu) page.Menu = true;',
  'if ((n == "Watch Stream" || n == "Watch") && !r.IsEmpty) watch.Add(r);',
  'if (t == ControlType.Hyperlink && page.Connected && page.Call == null) page.Call = e;',
  'if (t != ControlType.Button) continue;',
  'if (n.StartsWith(TILE)) { if (!r.IsEmpty && r.Width > 0) page.Tiles.Add(new Tile { Who = n.StartsWith(STREAM) ? n.Substring(STREAM.Length) : null, Element = e, Rect = r }); }',
  'else if (n == ADD) page.Adds.Add(e); else if (n == "Full Screen") page.Full = e; else if (n == "Exit Full Screen") page.Exit = e;',
  'else if (n == "Show Members") page.Show = e; else if (n == "Hide Members") page.Hide = e; else if (n == "Stop Watching") page.Stop = e; else if (n.StartsWith("Voice Details")) page.Connected = true; }',
  'foreach (var tile in page.Tiles) tile.Watched = tile.Who != null && !watch.Exists(r => tile.Rect.Contains(r)); return page; }',
  // Each stream once (the big one also has a tile in the row): its biggest.
  'static List<Tile> StreamsOf(Page page) { var found = new List<Tile>(); foreach (var tile in page.Tiles) { if (tile.Who == null) continue; var same = found.Find(f => f.Who == tile.Who); if (same == null) found.Add(tile); else if (tile.Area > same.Area) found[found.IndexOf(same)] = tile; } return found; }',
  'static Tile StreamOf(Page page, string who) { return StreamsOf(page).Find(t => t.Who == who); }',
  // The big tile, or null in the grid: at least twice any other's size.
  'static Tile Big(Page page) { Tile big = null; foreach (var t in page.Tiles) if (big == null || t.Area > big.Area) big = t; return big != null && !page.Tiles.Exists(t => t != big && t.Area > big.Area / 2) ? big : null; }',
  // The call's page: opened, when Discord shows another, by the voice
  // panel's link to the call (its name, after its "Voice Details").
  'static Page Open(AutomationElement w, out string why) { why = null; var page = Look(w); if (page.Menu) { why = "busy"; return page; } if (page.Tiles.Count > 0) return page;',
  'if (!page.Connected) { why = "notInVoice"; return page; } if (page.Call == null || !Discord.Press(page.Call)) { why = "notShown"; return page; }',
  'for (int i = 0; i < 20 && page.Tiles.Count == 0; i++) { Thread.Sleep(150); page = Look(w); } if (page.Tiles.Count == 0) why = "notShown"; return page; }',
  // Brings the hidden row of tiles back.
  'static Page Row(AutomationElement w, Page page) { if (page.Show == null || !Discord.Press(page.Show)) return page; Thread.Sleep(600); return Look(w); }',
  'public static string List(bool show) { var w = Discord.Window(); if (w == null) return "noDiscord"; string why = null; var page = show ? Open(w, out why) : Look(w); if (why != null) return why; if (page.Menu) return "busy";',
  'if (page.Tiles.Count == 0) return page.Connected ? "notShown" : "notInVoice";',
  'if (show && page.Show != null) { page = Row(w, page); if (page.Hide != null) { var hide = page.Hide; page.Show = null; Discord.Press(hide); } }',
  'var lines = "streams" + (page.Show != null ? " partial" : ""); foreach (var t in StreamsOf(page)) lines += "\\nstream " + (t.Watched ? "watched " : "unwatched ") + t.Who; return lines; }',
  'static bool WaitWatched(AutomationElement w, string who, bool watched) { for (int i = 0; i < 30; i++) { var t = StreamOf(Look(w), who); if ((t != null && t.Watched) == watched) return true; Thread.Sleep(200); } return false; }',
  // A stream tile's right-click menu.
  'static bool OpenMenu(AutomationElement w, string who) { try { var uia = (IUia)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("e22ad333-b25f-460c-83d0-0581107395c9")));',
  'var window = uia.ElementFromHandle(new IntPtr(w.Current.NativeWindowHandle)); var tile = window.FindFirst(4, uia.CreatePropertyCondition(30005, STREAM + who)); if (tile == null) return false; ((IElement3)tile).ShowContextMenu(); return true; } catch (COMException) { return false; } catch (InvalidCastException) { return false; } }',
  'static AutomationElement Menu(AutomationElement w) { return Discord.Find(w, ControlType.Menu, n => true); }',
  // Closed by a click beside it: only while it's open, or the click would
  // reach what's under it. It's near the window's left edge, unless the
  // menu itself is there.
  'static void CloseMenu(AutomationElement w) { for (int i = 0; i < 8; i++) { var menu = Menu(w); if (menu == null) return; if (i % 4 == 0) { try { var at = menu.Current.BoundingRectangle; var window = w.Current.BoundingRectangle; int x = at.Left - window.Left > 20 ? 4 : (int)(at.Right - window.Left) + 60; int y = (int)(window.Height / 2);',
  'var h = new IntPtr(w.Current.NativeWindowHandle); var l = new IntPtr((y << 16) | x); PostMessage(h, 0x200, IntPtr.Zero, l); Thread.Sleep(40); PostMessage(h, 0x201, new IntPtr(1), l); Thread.Sleep(40); PostMessage(h, 0x202, IntPtr.Zero, l); } catch (ElementNotAvailableException) { return; } } Thread.Sleep(120); } }',
  // Stops watching one stream: by the page's button when it's the only one,
  // which flashes no menu.
  'static bool StopOne(AutomationElement w, string who) { var page = Look(w); var t = StreamOf(page, who); if (t == null || !t.Watched) return true; var watched = StreamsOf(page).FindAll(s => s.Watched);',
  'if (watched.Count == 1 && page.Show == null && page.Stop != null) Discord.Press(page.Stop);',
  'else { if (!OpenMenu(w, who)) return false; var stop = Discord.Wait(w, ControlType.MenuItem, n => n == "Stop Watching"); if (stop == null) { CloseMenu(w); return false; } Discord.Press(stop); }',
  'Thread.Sleep(400); return WaitWatched(w, who, false); }',
  'static void Grid(AutomationElement w) { var page = Look(w); var big = Big(page); if (big == null || (big.Who != null && !big.Watched)) return; Discord.Press(big.Element); Thread.Sleep(700); }',
  'static void FullScreen(AutomationElement w) { var page = Look(w); if (page.Exit == null && page.Full != null) Discord.Press(page.Full); }',
  // Watches just `names`: one fills the screen; several are the call's
  // page, with its tiles in the grid, full screen.
  'public static string Watch(string[] names) { var w = Discord.Window(); if (w == null) return "noDiscord"; string why; var page = Open(w, out why); if (why != null) return why;',
  'foreach (var name in names) if (StreamOf(page, name) == null) { page = Row(w, page); break; }',
  'foreach (var name in names) if (StreamOf(page, name) == null) return "missing stream";',
  'bool one = names.Length == 1; var others = StreamsOf(page).FindAll(s => s.Watched && Array.IndexOf(names, s.Who) < 0); bool some = StreamsOf(page).Exists(s => s.Watched && Array.IndexOf(names, s.Who) >= 0);',
  // Discord itself swaps one stream for another.
  'if (!one || some || others.Count > 1) foreach (var other in others) StopOne(w, other.Who);',
  'foreach (var name in names) { if (!one && some) Grid(w); page = Look(w); var t = StreamOf(page, name); if (t == null) { page = Row(w, page); t = StreamOf(page, name); } if (t == null) return "missing stream"; if (t.Watched) { some = true; continue; }',
  'var add = some ? page.Adds.Find(a => t.Rect.Contains(a.Cached.BoundingRectangle)) : null; if (some && add == null) return "missing " + ADD;',
  'if (!Discord.Press(add ?? t.Element)) return "missing stream"; if (!WaitWatched(w, name, true)) return "missing picture"; some = true; Thread.Sleep(500); }',
  'if (one) { page = Look(w); var big = Big(page); var t = StreamOf(page, names[0]); if (t != null && (big == null || big.Who != names[0])) { Discord.Press(t.Element); Thread.Sleep(700); } } else Grid(w);',
  'FullScreen(w); return "ok"; }',
  // Stops watching `names` and shows the call's page: out of full screen,
  // unless others are still being watched.
  'public static string Close(string[] names) { var w = Discord.Window(); if (w == null) return "noDiscord"; string why; var page = Open(w, out why); if (why != null) return why;',
  'foreach (var name in names) if (StreamOf(page, name) == null) { Row(w, page); break; } bool ok = true; foreach (var name in names) if (!StopOne(w, name)) ok = false; page = Look(w);',
  'if (page.Exit != null && !StreamsOf(page).Exists(s => s.Watched)) { Discord.Press(page.Exit); Thread.Sleep(700); } Grid(w); return ok ? "ok" : "missing Stop Watching"; }',
  // A stream's volume, set first unless `to` is below 0; 0 while muted,
  // and setting one above 0 unmutes it.
  'public static string Volume(string who, double to) { var w = Discord.Window(); if (w == null) return "noDiscord"; if (Menu(w) != null) return "busy"; if (!OpenMenu(w, who)) return "missing stream";',
  'var slider = Discord.Wait(w, ControlType.Slider, n => n == "Stream Volume"); object p; if (slider == null || !slider.TryGetCurrentPattern(RangeValuePattern.Pattern, out p)) { CloseMenu(w); return "missing Stream Volume"; }',
  'var range = (RangeValuePattern)p; var mute = Discord.Find(w, ControlType.CheckBox, n => n == "Mute"); bool muted = Discord.Toggled(mute) == "on";',
  'if (to >= 0) { if (muted && to > 0) { Discord.Press(mute); muted = false; } range.SetValue(to); Thread.Sleep(200); }',
  'var now = muted ? 0 : Math.Round(range.Current.Value); CloseMenu(w); return "volume " + now; } }',
].join(' ');

// Text as PowerShell code that gives it back, whatever characters a name
// has: what's typed into PowerShell goes through Windows' old character set.
const psText = (text: string) =>
  `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(text, 'utf8').toString('base64')}'))`;

const psTexts = (texts: readonly string[]) =>
  `[string[]]@(${texts.map(psText).join(', ')})`;

/** A stream as Discord's page shows it; `id`: its tile's name, the streamer's username. */
interface StreamSeen {
  id: string;
  watching: boolean;
}

/** What the class's `List` answered. */
export interface StreamsSeen {
  state: DiscordStreams['state'] | 'busy';
  /** The page hides some tiles, so there may be more. */
  partial: boolean;
  streams: StreamSeen[];
}

/** The class's `List` answer, read; `failed` for anything else. */
export const streamsIn = (answer: string): StreamsSeen => {
  const list = /^streams( partial)?\s*$/m.exec(answer);
  if (!list) {
    const why = /^(busy|noDiscord|notInVoice|notShown)\s*$/m.exec(answer)?.[1];
    return {
      state: (why as StreamsSeen['state'] | undefined) ?? 'failed',
      partial: false,
      streams: [],
    };
  }
  return {
    state: 'inCall',
    partial: list[1] !== undefined,
    // `matchAll`: every line that looks like that, each with its parts.
    streams: [
      ...answer.matchAll(/^stream (watched|unwatched) (.+?)\r?$/gm),
    ].map(([, watched, id]) => ({ id: id!, watching: watched === 'watched' })),
  };
};

/** The percent in the class's `Volume` answer, if any. */
export const streamVolumeIn = (answer: string) => {
  const volume = /^volume (\d+)\s*$/m.exec(answer)?.[1];
  return volume === undefined ? undefined : Number(volume);
};

/** What to tell the user after watching or closing, from the class's answer; undefined when it went well. */
export const streamsNotice = (answer: string) => {
  if (/^ok\s*$/m.test(answer)) {
    return undefined;
  }
  if (/^noDiscord/m.test(answer)) {
    return "Discord isn't open";
  }
  if (/^notInVoice/m.test(answer)) {
    return "Discord isn't in a voice channel";
  }
  if (/^notShown/m.test(answer)) {
    return "Discord didn't open the call";
  }
  if (/^busy/m.test(answer)) {
    return 'A menu is open in Discord: close it first';
  }
  const missing = /^missing (.+?)\s*$/m.exec(answer)?.[1];
  if (missing === 'stream') {
    return "That stream isn't in Discord's call any more";
  }
  if (missing === 'picture') {
    return "The stream didn't start";
  }
  return missing
    ? `Discord's "${missing}" wasn't found`
    : "Discord's streams went wrong";
};

/** What the people in the call go by: display names by username, and the user's own username. */
export interface CallNames {
  own?: string;
  names: Map<string, string>;
}

export interface DiscordStreamsOptions {
  /** Runs a call on the C# class in PowerShell; its answer ('' when it went wrong). */
  ask: (call: string, what: string) => Promise<string>;
  /** The call's names, from Discord's local API; undefined without it. */
  callNames: () => Promise<CallNames | undefined>;
  /** Brings Discord's window to the front on the LG. */
  bringForward: () => Promise<void>;
}

/**
 * Discord's streams on this PC. Remembers each watched stream's volume, as
 * reading one flashes a menu up in Discord; and, while Discord's page hides
 * some tiles, the streams seen before.
 */
export const discordStreams = ({
  ask,
  callNames,
  bringForward,
}: DiscordStreamsOptions) => {
  // The last list that could be read, and the volumes of the streams in it
  // being watched (null: it couldn't be read).
  let last: StreamSeen[] | undefined;
  const volumes = new Map<string, number | null>();

  const call = (name: string, args: string) =>
    `[IrisDiscord.Streams]::${name}(${args})`;

  const readVolume = async (id: string, to = -1) => {
    const answer = await ask(
      call('Volume', `${psText(id)}, ${to}`),
      "A Discord stream's volume",
    );
    const volume = streamVolumeIn(answer);
    if (volume === undefined) {
      console.error(`A Discord stream's volume: ${answer.trim()}`);
    }
    return volume;
  };

  // The streams in the call. `show`: the menu has just been opened, so the
  // call's page is opened if Discord shows another, every stream is looked
  // for, and the volumes are read afresh.
  const list = async (show = false): Promise<DiscordStreams> => {
    const seen = streamsIn(
      await ask(call('List', show ? '$true' : '$false'), "Discord's streams"),
    );
    if (seen.state === 'busy') {
      if (!last) {
        return { state: 'failed', streams: [] };
      }
    } else if (seen.state !== 'inCall') {
      last = undefined;
      volumes.clear();
      return { state: seen.state, streams: [] };
    } else {
      const hidden = seen.partial
        ? (last ?? []).filter(
            (known) => !seen.streams.some(({ id }) => id === known.id),
          )
        : [];
      last = [...seen.streams, ...hidden];
    }
    const { own, names } = (await callNames()) ?? { names: new Map() };
    const streams = last!.filter(({ id }) => id !== own);
    if (show) {
      volumes.clear();
    }
    for (const id of volumes.keys()) {
      if (!streams.some((each) => each.id === id && each.watching)) {
        volumes.delete(id);
      }
    }
    for (const { id, watching } of streams) {
      if (watching && !volumes.has(id)) {
        volumes.set(id, (await readVolume(id)) ?? null);
      }
    }
    return {
      state: 'inCall',
      streams: streams
        .map(({ id, watching }) => ({
          id,
          name: (names.get(id) as string | undefined) ?? id,
          watching,
          volume: volumes.get(id) ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  };

  return {
    list,
    /** Watches just the streams `ids`, or stops watching them; what to tell the user, if anything. */
    act: async (action: DiscordStreamsAction, ids: readonly string[]) => {
      if (action === 'watch') {
        await bringForward();
      }
      const answer = await ask(
        call(action === 'watch' ? 'Watch' : 'Close', psTexts(ids)),
        `Discord's streams' ${action}`,
      );
      const notice = streamsNotice(answer);
      if (notice) {
        console.error(`Discord's streams' ${action}: ${answer.trim()}`);
      }
      return notice;
    },
    /** Sets a stream's volume (Discord's percent). */
    setVolume: async (id: string, volume: number) => {
      const set = await readVolume(id, Math.round(volume));
      if (set !== undefined) {
        volumes.set(id, set);
      }
    },
  };
};
