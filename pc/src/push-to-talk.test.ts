// Push to talk's keys (push-to-talk.ts): pure logic.
import { beforeEach, describe, expect, it } from 'vitest';
import { createPushToTalk, type KeysDown } from './push-to-talk';

let done: string[];
let look: (keys: Partial<KeysDown>, now: number) => void;

beforeEach(() => {
  done = [];
  const talk = createPushToTalk({
    start: () => done.push('start'),
    handsFree: () => done.push('handsFree'),
    finish: () => done.push('finish'),
    cancel: () => done.push('cancel'),
  });
  look = (keys, now) =>
    talk.look({ talk: false, esc: false, other: false, ...keys }, now);
});

describe('push to talk', () => {
  it('records while Ctrl+Win is held, and finishes once let go', () => {
    look({ talk: true }, 0);
    look({ talk: true }, 2000);
    expect(done).toEqual(['start']);
    look({}, 3000);
    expect(done).toEqual(['start', 'finish']);
    look({}, 9000);
    expect(done).toEqual(['start', 'finish']);
  });

  it('drops a single tap', () => {
    look({ talk: true }, 0);
    look({}, 100);
    expect(done).toEqual(['start']);
    look({}, 700);
    expect(done).toEqual(['start', 'cancel']);
  });

  it('goes hands-free on two taps, until pressed again', () => {
    look({ talk: true }, 0);
    look({}, 100);
    look({ talk: true }, 300);
    look({}, 400);
    look({ other: true }, 500);
    look({}, 60_000);
    expect(done).toEqual(['start', 'handsFree']);
    look({ talk: true }, 61_000);
    expect(done).toEqual(['start', 'handsFree', 'finish']);
    // Still down from that press: not the start of another.
    look({ talk: true }, 61_100);
    look({}, 61_200);
    expect(done).toHaveLength(3);
    look({ talk: true }, 62_000);
    expect(done).toEqual(['start', 'handsFree', 'finish', 'start']);
  });

  it('is dropped by Esc, held or hands-free', () => {
    look({ talk: true }, 0);
    look({ talk: true, esc: true }, 5000);
    expect(done).toEqual(['start', 'cancel']);
    look({ talk: true }, 5100);
    look({}, 5200);
    expect(done).toEqual(['start', 'cancel']);
  });

  it('is dropped by another key at once (Ctrl+Win+Left), not by one later', () => {
    look({ talk: true }, 0);
    look({ talk: true, other: true }, 200);
    look({}, 300);
    expect(done).toEqual(['start', 'cancel']);
    look({ talk: true }, 1000);
    look({ talk: true, other: true }, 4000);
    look({}, 5000);
    expect(done).toEqual(['start', 'cancel', 'start', 'finish']);
  });

  it("doesn't start with another key already down", () => {
    look({ talk: true, other: true }, 0);
    expect(done).toEqual([]);
  });
});
