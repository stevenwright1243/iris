// The GPU trial's picture sender, against a fake picture helper: a stand-in
// process whose stdout, stderr and stdin are streams the test writes and
// reads. The real helper (picture-helper/) is never started.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import type { PictureFromPc } from './contract';
import { pictureFailed } from './contract';
import { helperMessageIn, helperPictureSender } from './helper-picture-sender';

// A fake helper: what the test writes to `stdout` is what it "says"; what
// the sender writes to its stdin is collected in `heard`.
const fakeHelper = () => {
  const process = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    stdin: new PassThrough(),
    kill: vi.fn(() => true),
  });
  const heard: string[] = [];
  process.stdin.on('data', (chunk: Buffer) =>
    heard.push(...chunk.toString().split('\n').filter(Boolean)),
  );
  const say = (message: unknown) =>
    process.stdout.write(`${JSON.stringify(message)}\n`);
  // `as unknown as`: it has only the parts of a child process the sender uses.
  return {
    process: process as unknown as ChildProcessWithoutNullStreams,
    fake: process,
    heard,
    say,
  };
};

// Lets the streams' events run.
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

const STATS = {
  type: 'senderStats',
  encoder: 'NVENC (helper)',
  width: 3840,
  height: 2160,
  fps: 60,
  mbps: 40.1,
  encodeMs: 6.2,
  limitedBy: 'none',
  sound: 'none',
};

describe('the helper picture sender', () => {
  it('passes the helper’s offer and stats to the viewer, and the viewer’s answer back', async () => {
    const helper = fakeHelper();
    const sender = helperPictureSender(() => helper.process);
    const toViewer = vi.fn<(message: PictureFromPc) => void>();
    sender.start(toViewer);
    helper.say({ type: 'offer', sdp: 'v=0 offer' });
    helper.say(STATS);
    sender.fromViewer({ type: 'answer', sdp: 'v=0 answer' });
    sender.fromViewer({
      type: 'candidate',
      candidate: 'candidate:1 1 udp 1 100.64.0.2 5000 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    });
    await settle();
    expect(toViewer.mock.calls.map(([m]) => m)).toEqual([
      { type: 'offer', sdp: 'v=0 offer' },
      STATS,
    ]);
    expect(helper.heard.map((line) => JSON.parse(line) as unknown)).toEqual([
      { type: 'answer', sdp: 'v=0 answer' },
      {
        type: 'candidate',
        candidate: 'candidate:1 1 udp 1 100.64.0.2 5000 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      },
    ]);
  });

  it('tells the viewer why when the helper fails, once', async () => {
    const helper = fakeHelper();
    const sender = helperPictureSender(() => helper.process);
    const toViewer = vi.fn<(message: PictureFromPc) => void>();
    sender.start(toViewer);
    helper.say({ type: 'failed', reason: 'it couldn’t capture the LG.' });
    await settle();
    helper.fake.emit('exit', 1);
    expect(toViewer.mock.calls.map(([m]) => m)).toEqual([
      pictureFailed('it couldn’t capture the LG.'),
    ]);
  });

  it('tells the viewer when the helper stops by itself', () => {
    const helper = fakeHelper();
    const sender = helperPictureSender(() => helper.process);
    const toViewer = vi.fn<(message: PictureFromPc) => void>();
    sender.start(toViewer);
    helper.fake.emit('exit', 3);
    expect(toViewer).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'pictureFailed',
        message: expect.stringContaining('exit code 3') as unknown,
      }),
    );
  });

  it('ends the helper when the viewer leaves, saying nothing more', () => {
    const helper = fakeHelper();
    const sender = helperPictureSender(() => helper.process);
    const toViewer = vi.fn<(message: PictureFromPc) => void>();
    sender.start(toViewer);
    sender.stop();
    helper.fake.emit('exit', null);
    expect(helper.fake.kill).toHaveBeenCalled();
    expect(toViewer).not.toHaveBeenCalled();
  });

  it('starts a new helper for a new viewer, and no longer hears the old one', async () => {
    const helpers = [fakeHelper(), fakeHelper()];
    let next = 0;
    const sender = helperPictureSender(() => helpers[next++]!.process);
    const first = vi.fn<(message: PictureFromPc) => void>();
    const second = vi.fn<(message: PictureFromPc) => void>();
    sender.start(first);
    sender.start(second);
    helpers[0]!.say({ type: 'offer', sdp: 'old' });
    helpers[1]!.say({ type: 'offer', sdp: 'new' });
    await settle();
    expect(helpers[0]!.fake.kill).toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ type: 'offer', sdp: 'new' });
  });
});

describe('a line from the helper', () => {
  it('is understood only as one of its messages, with only their fields', () => {
    expect(helperMessageIn('{"type":"offer","sdp":"x","extra":1}')).toEqual({
      type: 'offer',
      sdp: 'x',
    });
    expect(helperMessageIn(JSON.stringify({ ...STATS, extra: 1 }))).toEqual(
      STATS,
    );
    expect(
      helperMessageIn('{"type":"senderStats","fps":"60"}'),
    ).toBeUndefined();
    // Whether the phone's mic is arriving, only when the helper says.
    expect(helperMessageIn(JSON.stringify({ ...STATS, mic: true }))).toEqual({
      ...STATS,
      mic: true,
    });
    expect(helperMessageIn(JSON.stringify({ ...STATS, mic: 'yes' }))).toEqual(
      STATS,
    );
    expect(helperMessageIn('not json')).toBeUndefined();
    expect(helperMessageIn('{"type":"candidate"}')).toBeUndefined();
  });
});
