// What the fake Windows port's parts share (the fakes are in each concern's
// own `*-fake.ts`, put together in test-server.ts). Only tests import this.
import type { Quadrant } from './contract';
import type { KeyPress } from './keys';
import type { DisplayMode, ProcessInfo } from './windows-port';
import type { ChromeInput } from './apps/chrome/chrome-fake';
import type { DiscordInput } from './apps/discord/discord-fake';
import type { ExplorerInput } from './apps/explorer/explorer-fake';
import type { ProtonVpnInput } from './apps/proton-vpn/proton-vpn-fake';
import type { QbittorrentInput } from './apps/qbittorrent/qbittorrent-fake';
import type { VlcInput } from './apps/vlc/vlc-fake';
import type { MediaInput } from './media-fake';

/** What the core part (Windows itself) was asked to do, as the fake records it. */
export type CoreInput =
  | { click: 'left' | 'right'; x: number; y: number }
  | { text: string }
  | { key: string; times: number }
  | { scroll: number; x: number; y: number }
  | { press: 'left'; x: number; y: number }
  | { move: true; x: number; y: number }
  | { release: 'left'; x: number; y: number }
  | { resolution: [number, number, number] }
  | { keys: KeyPress[] }
  | { park: true }
  | { focusLgFront: true }
  | { desktop: true }
  | { start: string; args?: string[] }
  // `monitor`: the active monitor, while it isn't the LG (the HP).
  | { place: Quadrant; exe: string; monitor?: string }
  | { fill: true; monitor?: string }
  | { displayMode: string; mode: DisplayMode };

/**
 * One thing the fake Windows port was asked to do with the mouse, the keys
 * or a program, as its parts record them: each part says its own.
 */
export type FakeInput =
  | CoreInput
  | ChromeInput
  | DiscordInput
  | ExplorerInput
  | MediaInput
  | ProtonVpnInput
  | QbittorrentInput
  | VlcInput;

/**
 * The fake PC's fields more than one part reads or changes: what each part's
 * fake needs of them it asks for with `Pick<SharedFakeState, ...>`.
 */
export interface SharedFakeState {
  // What the fake port was asked to do with the mouse and keyboard, in order.
  input: FakeInput[];
  // What runs on the PC.
  processes: ProcessInfo[];
  // Files and folders that aren't there (any other is).
  missingFiles: string[];
}
