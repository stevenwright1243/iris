// The picture: the LG's screen and the PC's sound, sent to the phone app by
// WebRTC (ADR 0002). The PC app's server owns the `/picture` WebSocket and
// the one viewer on it; the picture sender (picture-sender.ts, a hidden
// window) captures and sends. This file is what the two agree on, so the
// server's tests can stand a fake sender in for the real one.
import type {
  DiscordAction,
  DiscordStreamsAction,
  PictureAppControl,
  PictureFromPc,
  PictureFromPhone,
  PictureKeyName,
  PictureToSender,
  ModifierName,
  QbittorrentAction,
  Quadrant,
  ShortcutName,
  VlcButtonName,
} from './contract';
import {
  DISCORD_ACTIONS,
  DISCORD_STREAMS_ACTIONS,
  MODIFIERS,
  PICTURE_KEYS,
  QBITTORRENT_ACTIONS,
  QUADRANTS,
  SHORTCUTS,
  VLC_BUTTONS,
} from './contract';

/** What sends the picture: the real one captures the LG; tests' only record. */
export interface PictureSender {
  /**
   * A viewer has joined (a newer one replacing any other): make it a fresh
   * offer, and from now on hand everything for the viewer to `toViewer`.
   */
  start(toViewer: (message: PictureFromPc) => void): void;
  /** A message from the viewer: its answer or a candidate. */
  fromViewer(message: PictureToSender): void;
  /** The viewer has gone: stop capturing and sending. */
  stop(): void;
}

// The most presses of a key, and notches of the wheel, one message may ask
// for.
const MAX_PRESSES = 200;
const MAX_NOTCHES = 10;
// The longest web address or name taken.
const MAX_TEXT = 2000;
// The most of Discord's streams watched at once, and the longest name one
// goes by (Discord's own names are at most 32 characters).
const MAX_STREAMS = 25;
const MAX_STREAM_ID = 100;

const isStreamId = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= MAX_STREAM_ID;

// A number from 0 to 1. (`value is number`: once it says yes, TypeScript
// lets the value be used as a number.)
const isFraction = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1;

const isQuadrant = (value: unknown): value is Quadrant =>
  QUADRANTS.includes(value as Quadrant);

/** Whether a viewer's message is for the picture sender, not a click or key. */
export const isForSender = (
  message: PictureFromPhone,
): message is PictureToSender =>
  message.type === 'answer' || message.type === 'candidate';

/** Whether a viewer's message is one of the controls for the LG's apps. */
export const isAppControl = (
  message: PictureFromPhone,
): message is PictureAppControl =>
  message.type === 'quadrantApp' ||
  message.type === 'focusLgFront' ||
  message.type === 'askFocusedWindow' ||
  message.type === 'askLgFullScreen' ||
  message.type === 'fill' ||
  message.type === 'placeAll' ||
  message.type === 'askQuadrantChoices' ||
  message.type === 'setQuadrantApp' ||
  message.type === 'openWebAddress' ||
  message.type === 'removeWebAddress' ||
  message.type === 'protonVpnDo' ||
  message.type === 'playWatched' ||
  message.type === 'askVlc' ||
  message.type === 'vlcButton' ||
  message.type === 'vlcTrack' ||
  message.type === 'askLibrary' ||
  message.type === 'askTitle' ||
  message.type === 'playFromLibrary' ||
  message.type === 'askExplorerFolders' ||
  message.type === 'addExplorerFolder' ||
  message.type === 'removeExplorerFolder' ||
  message.type === 'openExplorerFolder' ||
  message.type === 'playExplorerSelection' ||
  message.type === 'askDiscord' ||
  message.type === 'discord' ||
  message.type === 'askDiscordCall' ||
  message.type === 'setDiscordPerson' ||
  message.type === 'askDiscordStreams' ||
  message.type === 'discordStreamsDo' ||
  message.type === 'setDiscordStream' ||
  message.type === 'askDiscordServers' ||
  message.type === 'discordJoin' ||
  message.type === 'askChromeGpu' ||
  message.type === 'setChromeGpu' ||
  message.type === 'askCrunchyroll' ||
  message.type === 'crunchyrollTrack' ||
  message.type === 'askQbittorrent' ||
  message.type === 'qbittorrentDo';

/**
 * The message in a viewer's WebSocket text, or undefined if it isn't one
 * this version knows. Only the message's own fields are kept.
 */
export const pictureMessageIn = (raw: string): PictureFromPhone | undefined => {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const {
    type,
    sdp,
    candidate,
    sdpMid,
    sdpMLineIndex,
    x,
    y,
    button,
    text,
    key,
    times,
    notches,
    stage,
    mode,
    quadrant,
    exe,
    shortcut,
    modifier,
    address,
    save,
    name,
    id,
    do: does,
    file,
    kind,
    path,
    held,
    folder,
    on,
    torrentsOnly,
    approve,
    volume,
    muted,
    show,
    streams,
    link,
  } = body as Record<string, unknown>;
  if (type === 'answer' && typeof sdp === 'string') {
    return { type, sdp };
  }
  if (
    type === 'candidate' &&
    typeof candidate === 'string' &&
    (sdpMid === null || typeof sdpMid === 'string') &&
    (sdpMLineIndex === null || Number.isInteger(sdpMLineIndex))
  ) {
    // `as`: the check above has made sure it's a whole number or null.
    return {
      type,
      candidate,
      sdpMid,
      sdpMLineIndex: sdpMLineIndex as number | null,
    };
  }
  if (
    type === 'click' &&
    isFraction(x) &&
    isFraction(y) &&
    (button === 'left' || button === 'right')
  ) {
    return { type, x, y, button };
  }
  if (type === 'hover' && isFraction(x) && isFraction(y)) {
    return { type, x, y };
  }
  if (type === 'parkCursor' || type === 'watchFocusedApp') {
    return { type };
  }
  if (type === 'text' && typeof text === 'string' && text !== '') {
    return { type, text };
  }
  if (
    type === 'key' &&
    PICTURE_KEYS.includes(key as PictureKeyName) &&
    Number.isInteger(times) &&
    (times as number) >= 1 &&
    (times as number) <= MAX_PRESSES
  ) {
    return { type, key: key as PictureKeyName, times: times as number };
  }
  if (
    type === 'scroll' &&
    isFraction(x) &&
    isFraction(y) &&
    Number.isInteger(notches) &&
    notches !== 0 &&
    Math.abs(notches as number) <= MAX_NOTCHES
  ) {
    return { type, x, y, notches: notches as number };
  }
  if (
    type === 'drag' &&
    (stage === 'start' || stage === 'move' || stage === 'end') &&
    isFraction(x) &&
    isFraction(y)
  ) {
    return { type, stage, x, y };
  }
  if (type === 'lgResolution' && (mode === '4k' || mode === '5k2k')) {
    return { type, mode };
  }
  if (type === 'mic' && typeof on === 'boolean') {
    return { type, on };
  }
  if (type === 'shortcut' && SHORTCUTS.includes(shortcut as ShortcutName)) {
    return { type, shortcut: shortcut as ShortcutName };
  }
  if (type === 'modifier' && MODIFIERS.includes(modifier as ModifierName)) {
    return { type, modifier: modifier as ModifierName };
  }
  if (
    type === 'holdModifier' &&
    MODIFIERS.includes(modifier as ModifierName) &&
    typeof held === 'boolean'
  ) {
    return { type, modifier: modifier as ModifierName, held };
  }
  if (type === 'quadrantApp' && isQuadrant(quadrant)) {
    return { type, quadrant };
  }
  if (
    type === 'fill' ||
    type === 'focusLgFront' ||
    type === 'askFocusedWindow' ||
    type === 'askLgFullScreen' ||
    type === 'placeAll' ||
    type === 'askQuadrantChoices'
  ) {
    return { type };
  }
  if (
    type === 'openWebAddress' &&
    typeof address === 'string' &&
    address.length <= MAX_TEXT &&
    typeof save === 'boolean' &&
    typeof name === 'string' &&
    name.length <= MAX_TEXT
  ) {
    return { type, address, save, name };
  }
  if (type === 'removeWebAddress' && typeof id === 'string') {
    return { type, id };
  }
  if (type === 'protonVpnDo' && (does === 'start' || does === 'quit')) {
    return { type, do: does };
  }
  if (
    (type === 'playWatched' || type === 'playFromLibrary') &&
    typeof file === 'string'
  ) {
    return { type, file };
  }
  if (
    type === 'askVlc' ||
    type === 'askLibrary' ||
    type === 'askExplorerFolders' ||
    type === 'playExplorerSelection' ||
    type === 'askDiscord' ||
    type === 'askDiscordServers' ||
    type === 'askChromeGpu' ||
    type === 'askCrunchyroll'
  ) {
    return { type };
  }
  // Only looked up in the saved list, so any text up to a web address's
  // length will do here.
  if (
    type === 'discordJoin' &&
    typeof link === 'string' &&
    link !== '' &&
    link.length <= MAX_TEXT
  ) {
    return { type, link };
  }
  if (type === 'askQbittorrent') {
    return torrentsOnly === true ? { type, torrentsOnly: true } : { type };
  }
  if (
    type === 'qbittorrentDo' &&
    QBITTORRENT_ACTIONS.includes(does as QbittorrentAction)
  ) {
    return { type, do: does as QbittorrentAction };
  }
  if (type === 'discord' && DISCORD_ACTIONS.includes(does as DiscordAction)) {
    return { type, do: does as DiscordAction };
  }
  if (type === 'setChromeGpu' && typeof on === 'boolean') {
    return { type, on };
  }
  if (
    type === 'addExplorerFolder' &&
    (folder === undefined || (typeof folder === 'string' && folder !== ''))
  ) {
    return folder === undefined ? { type } : { type, folder };
  }
  if (
    (type === 'removeExplorerFolder' || type === 'openExplorerFolder') &&
    typeof folder === 'string'
  ) {
    return { type, folder };
  }
  if (type === 'vlcButton' && VLC_BUTTONS.includes(button as VlcButtonName)) {
    return { type, button: button as VlcButtonName };
  }
  if (
    type === 'vlcTrack' &&
    (kind === 'audio' || kind === 'subtitles') &&
    Number.isInteger(id) &&
    (id as number) >= -1
  ) {
    return { type, kind, id: id as number };
  }
  if (
    type === 'crunchyrollTrack' &&
    (kind === 'audio' || kind === 'subtitles') &&
    typeof name === 'string' &&
    name !== '' &&
    name.length <= MAX_TEXT
  ) {
    return { type, kind, name };
  }
  if (type === 'askTitle' && typeof path === 'string') {
    return { type, path };
  }
  if (
    type === 'setQuadrantApp' &&
    isQuadrant(quadrant) &&
    (exe === null || (typeof exe === 'string' && exe !== ''))
  ) {
    return { type, quadrant, exe };
  }
  if (type === 'askDiscordCall') {
    return approve === true ? { type, approve: true } : { type };
  }
  // Discord's ids are numbers too big for JSON's, so they come as text.
  if (
    type === 'setDiscordPerson' &&
    typeof id === 'string' &&
    /^\d{1,25}$/.test(id) &&
    (volume === undefined ||
      (typeof volume === 'number' && volume >= 0 && volume <= 200)) &&
    (muted === undefined || typeof muted === 'boolean') &&
    (volume !== undefined || muted !== undefined)
  ) {
    return {
      type,
      id,
      ...(volume !== undefined && { volume: volume as number }),
      ...(muted !== undefined && { muted: muted as boolean }),
    };
  }
  if (type === 'askDiscordStreams') {
    return show === true ? { type, show: true } : { type };
  }
  if (
    type === 'discordStreamsDo' &&
    DISCORD_STREAMS_ACTIONS.includes(does as DiscordStreamsAction) &&
    Array.isArray(streams) &&
    streams.length <= MAX_STREAMS &&
    streams.every(isStreamId) &&
    // Closing none still goes back to the call's page.
    (streams.length > 0 || does === 'close')
  ) {
    return { type, do: does as DiscordStreamsAction, streams };
  }
  if (
    type === 'setDiscordStream' &&
    isStreamId(id) &&
    typeof volume === 'number' &&
    volume >= 0 &&
    volume <= 200
  ) {
    return { type, id, volume };
  }
  return undefined;
};
