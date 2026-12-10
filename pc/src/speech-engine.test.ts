// The speech engine's child process (speech-engine.ts): started, waited on and
// ended, with a fake child.
import { describe, expect, it, vi } from 'vitest';
import {
  createSpeechEngine,
  dictate,
  type FromSpeechChild,
  type SpeechChild,
  type ToSpeechChild,
} from './speech-engine';

// A fake child: what it was sent, and ways to answer and to die.
const fakeChild = () => {
  const sent: ToSpeechChild[] = [];
  let say: (message: FromSpeechChild) => void = () => {};
  let die: () => void = () => {};
  let killed = false;
  const child: SpeechChild = {
    send: (message) => void sent.push(message),
    onMessage: (listener) => (say = listener),
    onExit: (listener) => (die = listener),
    kill: () => (killed = true),
  };
  return {
    child,
    sent,
    say: (message: FromSpeechChild) => say(message),
    die: () => die(),
    killed: () => killed,
  };
};

const PCM = new Uint8Array([1, 2]);

describe('the speech engine', () => {
  it('starts one child, at the first word, and answers each dictation', async () => {
    const fake = fakeChild();
    const startChild = vi.fn(() => fake.child);
    const engine = createSpeechEngine({ startChild });
    expect(startChild).not.toHaveBeenCalled();
    engine.warm();
    engine.warm();
    const first = engine.hear(PCM, ['Iris']);
    const second = engine.hear(PCM, []);
    expect(startChild).toHaveBeenCalledTimes(1);
    expect(fake.sent[0]).toMatchObject({ pcm: PCM, words: ['Iris'] });
    fake.say({ id: fake.sent[1]!.id, problem: 'No model.' });
    fake.say({ id: fake.sent[0]!.id, text: 'Hello.' });
    await expect(first).resolves.toBe('Hello.');
    await expect(second).rejects.toThrow('No model.');
    engine.close();
    expect(fake.killed()).toBe(true);
  });

  it('says so when its child dies, and starts another next time', async () => {
    const children = [fakeChild(), fakeChild()];
    let next = 0;
    const engine = createSpeechEngine({
      startChild: () => children[next++]!.child,
    });
    const lost = engine.hear(PCM, []);
    children[0]!.die();
    await expect(lost).rejects.toThrow('The speech engine stopped.');
    const heard = engine.hear(PCM, []);
    children[1]!.say({ id: children[1]!.sent[0]!.id, text: 'Back.' });
    await expect(heard).resolves.toBe('Back.');
    engine.close();
  });

  it('ends its child once idle, or when it takes too long', async () => {
    const idle = fakeChild();
    const resting = createSpeechEngine({
      startChild: () => idle.child,
      idleMs: 10,
    });
    resting.warm();
    await vi.waitFor(() => expect(idle.killed()).toBe(true));

    const stuck = fakeChild();
    const waiting = createSpeechEngine({
      startChild: () => stuck.child,
      limitMs: 10,
    });
    await expect(waiting.hear(PCM, [])).rejects.toThrow('took too long');
    expect(stuck.killed()).toBe(true);
  });

  it("says why it can't start, when there's speech to hear", async () => {
    const engine = createSpeechEngine({
      startChild: () => {
        throw new Error("The speech model isn't on this PC.");
      },
    });
    engine.warm();
    await expect(engine.hear(PCM, [])).rejects.toThrow(
      "The speech model isn't on this PC.",
    );
  });

  it("tidies a dictation, with Iris's words and the user's", async () => {
    const asked: (readonly string[])[] = [];
    const engine = {
      warm: () => {},
      hear: async (_pcm: Uint8Array, words: readonly string[]) => {
        asked.push(words);
        return 'Um, ask snowball about tailscale.';
      },
      close: () => {},
    };
    expect(
      await dictate(engine, PCM, { words: ['Snowball'], style: 'formal' }),
    ).toEqual({
      text: 'Ask Snowball about Tailscale.',
      pressEnter: false,
    });
    expect(asked[0]).toContain('Snowball');
  });
});
