// File Explorer's menu on the Picture page: the folder the File Explorer
// window in focus shows, and opening a folder in it (or a file's folder,
// with the file selected). Windows lists every
// File Explorer window (each tab, since Windows 11 has tabs) through the
// Shell's COM object, Shell.Application; a tab is matched to its window by
// the window's handle, and the tab in front by its ShellTabWindowClass
// child window (the first one is the tab shown), asked of each tab through
// IServiceProvider and IShellBrowser (the way AutoHotkey's users find the
// active tab). A small C# class does that, compiled once per PowerShell
// session (Add-Type), on one line since the session takes one line a
// command; it runs on PowerShell's own thread, which is single-threaded, as
// the Shell's COM objects want.
import path from 'node:path';

// Only the COM methods it calls are written out; `GetWindow` is the first
// method of IShellBrowser (from IOleWindow), so the rest can be left off.
const TABS = [
  'using System; using System.Reflection; using System.Runtime.InteropServices;',
  'namespace IrisExplorer {',
  '[ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IComServiceProvider { [PreserveSig] int QueryService(ref Guid service, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object found); }',
  '[ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IShellBrowser { [PreserveSig] int GetWindow(out IntPtr hwnd); }',
  'public static class Tabs {',
  '[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);',
  'static object Get(object o, string name) { return o.GetType().InvokeMember(name, BindingFlags.GetProperty, null, o, null); }',
  'static object Call(object o, string name, params object[] args) { return o.GetType().InvokeMember(name, BindingFlags.InvokeMethod, null, o, args); }',
  // The tab in front in the window `hwnd`, or null.
  'static object Front(long hwnd) {',
  'IntPtr shown = FindWindowEx(new IntPtr(hwnd), IntPtr.Zero, "ShellTabWindowClass", null);',
  'object shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application")); object windows = Call(shell, "Windows"); int count = (int)Get(windows, "Count");',
  'var browser = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837"); var iid = typeof(IShellBrowser).GUID;',
  'for (int i = 0; i < count; i++) { object tab; long at; try { tab = Call(windows, "Item", i); if (tab == null) continue; at = Convert.ToInt64(Get(tab, "HWND")); } catch { continue; }',
  'if (at != hwnd) continue; if (shown == IntPtr.Zero) return tab;',
  'object found; IntPtr its; if (((IComServiceProvider)tab).QueryService(ref browser, ref iid, out found) == 0 && ((IShellBrowser)found).GetWindow(out its) == 0 && its == shown) return tab; }',
  'return null; }',
  'public static string Folder(long hwnd) { object tab = Front(hwnd); if (tab == null) return "none"; try { return "path " + (string)Get(Get(Get(Get(tab, "Document"), "Folder"), "Self"), "Path"); } catch (Exception e) { return "error " + e.Message; } }',
  'public static string Open(long hwnd, string path) { object tab = Front(hwnd); if (tab == null) return "none"; try { Call(tab, "Navigate2", path); return "ok"; } catch (Exception e) { return "error " + e.Message; } }',
  // Whether a tab shows `folder` yet (false while it's still on its way).
  'static bool Shows(object tab, string folder) { try { return string.Equals((string)Get(Get(Get(Get(tab, "Document"), "Folder"), "Self"), "Path"), folder, StringComparison.OrdinalIgnoreCase); } catch { return false; } }',
  // `folder` with its file `name` selected (alone), in view and focused
  // (SelectItem's flags 1, 4, 8 and 16): the folder is waited for up to 3 s,
  // then the selection is tried until it takes, up to 2 s more, since the
  // folder's files are listed a moment after it opens.
  'public static string Show(long hwnd, string folder, string name) { object tab = Front(hwnd); if (tab == null) return "none"; try { if (!Shows(tab, folder)) Call(tab, "Navigate2", folder);',
  'for (int waited = 0; !Shows(tab, folder); waited += 50) { if (waited >= 3000) return "error the folder never opened"; System.Threading.Thread.Sleep(50); }',
  'for (int waited = 0; ; waited += 50) { try { object view = Get(tab, "Document"); object item = Call(Get(view, "Folder"), "ParseName", name); if (item != null) { Call(view, "SelectItem", item, 29); if ((int)Get(Call(view, "SelectedItems"), "Count") > 0) return "ok"; } } catch {} if (waited >= 2000) return "ok unselected"; System.Threading.Thread.Sleep(50); } } catch (Exception e) { return "error " + e.Message; } }',
  // The files selected, one `file <path>` line each, in the Shell's order
  // (the focused one first; folders left out).
  'public static string Selected(long hwnd) { object tab = Front(hwnd); if (tab == null) return "none"; try { object items = Call(Get(tab, "Document"), "SelectedItems"); int count = (int)Get(items, "Count"); var lines = new System.Text.StringBuilder("selected\\n");',
  'for (int i = 0; i < count; i++) { object item = Call(items, "Item", i); if (item == null || (bool)Get(item, "IsFolder")) continue; lines.Append("file ").Append((string)Get(item, "Path")).Append("\\n"); }',
  'return lines.ToString(); } catch (Exception e) { return "error " + e.Message; } } } }',
].join(' ');

// PowerShell's single-quoted text: a quote inside is doubled.
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

const compile = `if (-not ('IrisExplorer.Tabs' -as [type])) { Add-Type -TypeDefinition ${quoted(TABS)} }`;

/**
 * The PowerShell line that answers the folder the File Explorer window
 * `hwnd` shows in its tab in front: `path <folder>`, `none` with no such
 * window, or `error <why>`.
 */
export const explorerFolderCommand = (hwnd: number) =>
  `${compile}; [IrisExplorer.Tabs]::Folder(${Math.trunc(hwnd)})`;

/**
 * The PowerShell line that opens `folder` in the File Explorer window
 * `hwnd`'s tab in front: answers `ok`, `none` with no such window, or
 * `error <why>`.
 */
export const openInExplorerCommand = (hwnd: number, folder: string) =>
  `${compile}; [IrisExplorer.Tabs]::Open(${Math.trunc(hwnd)}, ${quoted(folder)})`;

/**
 * The PowerShell line that opens `file`'s folder in the File Explorer window
 * `hwnd`'s tab in front, with the file selected, in view: answers `ok`, `ok
 * unselected` (the folder opened, the file wasn't found in it in time),
 * `none` with no such window, or `error <why>`.
 */
export const showInExplorerCommand = (hwnd: number, file: string) =>
  `${compile}; [IrisExplorer.Tabs]::Show(${Math.trunc(hwnd)}, ${quoted(path.win32.dirname(file))}, ${quoted(path.win32.basename(file))})`;

/**
 * The PowerShell line that lists the files selected in the File Explorer
 * window `hwnd`'s tab in front: `selected` then a `file <path>` line each,
 * `none` with no such window, or `error <why>`.
 */
export const explorerSelectionCommand = (hwnd: number) =>
  `${compile}; [IrisExplorer.Tabs]::Selected(${Math.trunc(hwnd)})`;

// Whether keyboard focus is in a text box (File Explorer's search box,
// address bar, or a name being renamed), by UI Automation: the phone's
// typing goes to File Explorer's search box unless it is (the user's ask,
// 2026-12-05). The file list's columns count as text boxes too (class
// UIProperty), but never take focus; they're left out all the same.
// `WaitForText` waits up to `ms` for focus to get to one, after Ctrl+E.
const FOCUS = [
  'using System; using System.Threading; using System.Windows.Automation;',
  'namespace IrisExplorerFocus { public static class Focus {',
  'static bool InText() { var f = AutomationElement.FocusedElement; if (f == null) return false; var c = f.Current; return c.ControlType == ControlType.Edit && c.ClassName != "UIProperty"; }',
  'public static string Where() { try { return InText() ? "text" : "other"; } catch (Exception e) { return "error " + e.Message; } }',
  'public static string WaitForText(int ms) { for (int waited = 0; ; waited += 25) { try { if (InText()) return "text"; } catch {} if (waited >= ms) return "other"; Thread.Sleep(25); } } } }',
].join(' ');

const compileFocus = `if (-not ('IrisExplorerFocus.Focus' -as [type])) { Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes -TypeDefinition ${quoted(FOCUS)} }`;

/**
 * The PowerShell line that says where keyboard focus is: `text` in a text
 * box, `other` elsewhere, or `error <why>`.
 */
export const keyboardFocusCommand = () =>
  `${compileFocus}; [IrisExplorerFocus.Focus]::Where()`;

/**
 * The PowerShell line that waits up to `ms` for keyboard focus to be in a
 * text box: answers `text` once it is, `other` if it never got there.
 */
export const waitForTextBoxCommand = (ms: number) =>
  `${compileFocus}; [IrisExplorerFocus.Focus]::WaitForText(${Math.trunc(ms)})`;

/** The files in the class's answer to `explorerSelectionCommand`, or undefined if it isn't a list. */
export const filesIn = (answer: string) =>
  /^selected$/m.test(answer)
    ? [...answer.matchAll(/^file (.+)$/gm)].map((found) => found[1]!.trim())
    : undefined;

// Names compared as people read them: numbers by value ("Episode 2"
// before "Episode 10"), case ignored.
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * Files in watch order: by folder, then name, numbers by value. File
 * Explorer gives its selection with the focused file first (after a
 * Shift-click down a series, the last episode; the user found it starting
 * with that one, 2026-12-04), not in the order it shows them.
 */
export const inWatchOrder = (files: string[]) =>
  files.toSorted((one, other) => byName.compare(one, other));

/** The folder in the class's answer to `explorerFolderCommand`, if any. */
export const folderIn = (answer: string) => {
  const found = /^path (.+)$/m.exec(answer);
  return found ? found[1]!.trim() : undefined;
};

/** A folder's own name, for notices: its last part (a drive's `D:`). */
export const folderName = (folder: string) =>
  folder.split('\\').filter(Boolean).pop() ?? folder;

/**
 * A folder as the menu keeps it: Windows' own form (backslashes), without a
 * trailing one except a drive's (`D:\`); undefined unless it's a full path
 * on a drive or a network share.
 */
export const folderPath = (typed: string) => {
  const trimmed = typed.trim().replaceAll('/', '\\');
  if (!/^([A-Za-z]:\\|\\\\[^\\]+\\[^\\]+)/.test(trimmed)) {
    return undefined;
  }
  const single = trimmed.replace(/(?<!^)\\{2,}/g, '\\');
  return /^[A-Za-z]:\\$/.test(single) ? single : single.replace(/\\+$/, '');
};
