// Seam 1: the phone's dictation (`/dictate`), with a fake speech engine. The
// setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { FullState } from './contract';
import {
  example,
  fake,
  LAPTOP,
  openDictation,
  restart,
  send,
  url,
  useServerHarness,
} from './test-server';

useServerHarness();

// Opens `/dictate`, which must be let in.
const dictating = async () => {
  const opened = await openDictation();
  if (opened.status !== 'open') {
    throw new Error(`Refused: ${opened.status}`);
  }
  return opened;
};

// A second of speech (its bytes don't matter: the engine is a fake).
const SECOND = Buffer.alloc(32_000);

const end = JSON.stringify(example('dictation-end.json'));

describe('dictation', () => {
  it('answers speech with its text, tidied, and closes', async () => {
    await send(example('set-dictation-words.json'));
    fake.speechHeard = 'Um, is tailscale up? Ask snowball. Press enter.';
    const { socket, next, closed } = await dictating();
    socket.send(SECOND);
    socket.send(SECOND);
    socket.send(end);
    expect(await next()).toEqual(example('dictation-text.json'));
    await closed;
    expect(fake.speech).toHaveLength(1);
    expect(fake.speech[0]!.bytes).toBe(64_000);
    expect(fake.speech[0]!.words).toContain('Snowball');
    expect(fake.speech[0]!.words).toContain('Tailscale');
  });

  it('answers a slip of the finger with nothing, unheard', async () => {
    const { socket, next } = await dictating();
    socket.send(Buffer.alloc(3200));
    socket.send(end);
    expect(await next()).toEqual({
      type: 'dictationText',
      text: '',
      pressEnter: false,
    });
    expect(fake.speech).toEqual([]);
  });

  it("says why it couldn't, in words", async () => {
    fake.speechProblem = 'The speech engine stopped. Try again.';
    const { socket, next, closed } = await dictating();
    socket.send(SECOND);
    socket.send(end);
    expect(await next()).toEqual(example('dictation-failed.json'));
    await closed;
  });

  it('drops what the phone closes before the end', async () => {
    const { socket, closed } = await dictating();
    socket.send(SECOND);
    socket.close();
    await closed;
    expect(fake.speech).toEqual([]);
  });

  it('mutes Discord from its start until its end', async () => {
    const { socket, next } = await dictating();
    socket.send(SECOND);
    await vi.waitFor(() => expect(fake.hushes).toEqual(['mute']));
    socket.send(end);
    await next();
    await vi.waitFor(() => expect(fake.hushes).toEqual(['mute', 'unmute']));
  });

  it('unmutes Discord when dropped, or when the phone goes quiet', async () => {
    const dropped = await dictating();
    await vi.waitFor(() => expect(fake.hushes).toEqual(['mute']));
    dropped.socket.close();
    await vi.waitFor(() => expect(fake.hushes).toEqual(['mute', 'unmute']));
    fake.hushes.length = 0;
    const { socket } = await dictating();
    socket.send(SECOND);
    await vi.waitFor(() => expect(fake.hushes).toEqual(['mute', 'unmute']));
    // It was only a bad patch: the user's still speaking.
    socket.send(SECOND);
    await vi.waitFor(() =>
      expect(fake.hushes.slice(0, 3)).toEqual(['mute', 'unmute', 'mute']),
    );
    socket.close();
  });

  it('is refused for another device, and for a web page', async () => {
    expect(await openDictation('http://example.com')).toMatchObject({
      status: 403,
    });
    fake.caller = LAPTOP;
    await restart();
    expect(await openDictation()).toMatchObject({ status: 403 });
  });
});

describe('the words for dictation', () => {
  it('are kept, shown and replaced, without blanks or repeats', async () => {
    const state = async () =>
      (await (await fetch(url('/state'))).json()) as FullState;
    expect(await state()).not.toHaveProperty('dictationWords');
    const { status, body } = await send({
      type: 'setDictationWords',
      words: [' Snowball ', '', 'Hyte', 'Snowball'],
    });
    expect(status).toBe(200);
    expect((body as FullState).dictationWords).toEqual(['Snowball', 'Hyte']);
    const saved = JSON.parse(
      fs.readFileSync(path.join(fake.folder, 'settings.json'), 'utf8'),
    ) as { dictationWords: string[] };
    expect(saved.dictationWords).toEqual(['Snowball', 'Hyte']);
    await send({ type: 'setDictationWords', words: [] });
    expect(await state()).not.toHaveProperty('dictationWords');
  });

  it('take one more, with what dictation writes in its place', async () => {
    await send({ type: 'setDictationWords', words: ['Snowball'] });
    const { status, body } = await send(example('add-dictation-word.json'));
    expect(status).toBe(200);
    expect((body as FullState).dictationWords).toEqual([
      'Snowball',
      'Melo = mellow',
    ]);
    // The same word again, spelt anew, heard another way, and one alone.
    await send({ type: 'addDictationWord', word: 'MELO', heard: 'mello' });
    const { body: after } = await send({
      type: 'addDictationWord',
      word: 'CUA',
    });
    expect((after as FullState).dictationWords).toEqual([
      'Snowball',
      'MELO = mellow, mello',
      'CUA',
    ]);
    // What's heard belongs to the last word it was given to.
    const { body: moved } = await send({
      type: 'addDictationWord',
      word: 'Mellow Yellow',
      heard: 'Mellow',
    });
    expect((moved as FullState).dictationWords).toEqual([
      'Snowball',
      'MELO = mello',
      'CUA',
      'Mellow Yellow = Mellow',
    ]);
    fake.speechHeard = 'Tell mello I use the kua driver.';
    await send({ type: 'addDictationWord', word: 'CUA', heard: 'Kua' });
    const { socket, next } = await dictating();
    socket.send(SECOND);
    socket.send(end);
    expect(await next()).toMatchObject({
      text: 'Tell MELO I use the CUA driver.',
    });
    // The engine is given the words, not what's heard for them.
    expect(fake.speech.at(-1)!.words).toContain('MELO');
    expect(fake.speech.at(-1)!.words).not.toContain('MELO = mello');
  });

  it("won't add what can't be a line of the list", async () => {
    for (const bad of [
      { word: ' ' },
      { word: 'a = b' },
      { word: 'Melo', heard: 'mellow, mello' },
      { word: 7 },
    ]) {
      const { status } = await send({ type: 'addDictationWord', ...bad });
      expect(status).toBe(400);
    }
    expect(
      (await (await fetch(url('/state'))).json()) as FullState,
    ).not.toHaveProperty('dictationWords');
  });

  it('come with a style, which dictations are written in', async () => {
    const { body } = await send(example('set-dictation-style.json'));
    expect((body as FullState).dictationStyle).toBe('veryCasual');
    fake.speechHeard = 'Hey, are you free?';
    const { socket, next } = await dictating();
    socket.send(SECOND);
    socket.send(end);
    expect(await next()).toMatchObject({ text: 'hey are you free?' });
    const formal = await send({ type: 'setDictationStyle', style: 'formal' });
    expect(formal.body).not.toHaveProperty('dictationStyle');
    const odd = await send({ type: 'setDictationStyle', style: 'posh' });
    expect(odd.status).toBe(400);
  });

  it('must be words', async () => {
    const { status } = await send({ type: 'setDictationWords', words: [1] });
    expect(status).toBe(400);
  });
});
