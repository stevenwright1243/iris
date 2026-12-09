// Seam 1: the phone's diagnostics (`POST /phone-log`), written to
// phone-log.txt in the data folder. The setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { appendPhoneLog } from './phone-log';
import {
  example,
  fake,
  LAPTOP,
  restart,
  url,
  useServerHarness,
} from './test-server';

useServerHarness();

const logFile = () => path.join(fake.folder, 'phone-log.txt');

const send = (body: unknown, contentType = 'application/json') =>
  fetch(url('/phone-log'), {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: JSON.stringify(body),
  });

describe("the phone's log", () => {
  it("writes the example's lines, one each, and answers with nothing", async () => {
    const response = await send(example('phone-log.json'));
    expect(response.status).toBe(204);
    expect(fs.readFileSync(logFile(), 'utf8')).toBe(
      '2026-12-09T12:06:41.250Z cover page 0-1203 · seen I0:0-1203 w1:720-2340 · in sight 60%\n' +
        '2026-12-09T12:06:41.420Z theater window 384x428 dp · place top 20 dp, 384x216 dp\n',
    );
  });

  it('adds to what is there, and keeps a line break in a text on one line', async () => {
    await send(example('phone-log.json'));
    await send({
      type: 'phoneLog',
      lines: [
        { at: '2026-12-09T12:07:00.000Z', tag: 'cover', text: 'one\ntwo' },
      ],
    });
    const lines = fs.readFileSync(logFile(), 'utf8').trimEnd().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('2026-12-09T12:07:00.000Z cover one two');
  });

  it("refuses what isn't a phone log, and writes nothing", async () => {
    for (const body of [
      { type: 'phoneLog' },
      { type: 'phoneLog', lines: [{ at: 'now', tag: 'x' }] },
      { type: 'shortcut', lines: [] },
    ]) {
      const response = await send(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(example('bad-request.json'));
    }
    expect(fs.existsSync(logFile())).toBe(false);
  });

  it('must say it is JSON, as commands must', async () => {
    const response = await send(example('phone-log.json'), 'text/plain');
    expect(response.status).toBe(400);
    expect(fs.existsSync(logFile())).toBe(false);
  });

  it('is refused for a device other than the phone', async () => {
    fake.caller = LAPTOP;
    await restart();
    const response = await send(example('phone-log.json'));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(example('refused.json'));
    expect(fs.existsSync(logFile())).toBe(false);
  });

  it('moves a full log aside to phone-log.old.txt, keeping one old copy', () => {
    const line = {
      at: '2026-12-09T12:00:00.000Z',
      tag: 't',
      text: 'x'.repeat(50),
    };
    // Each line is 76 bytes; past 100 the next write moves the file aside.
    expect(appendPhoneLog(logFile(), [line, line], 100)).toBe(true);
    expect(appendPhoneLog(logFile(), [{ ...line, text: 'newer' }], 100)).toBe(
      true,
    );
    const old = path.join(fake.folder, 'phone-log.old.txt');
    expect(fs.readFileSync(old, 'utf8').split('\n')).toHaveLength(3);
    expect(fs.readFileSync(logFile(), 'utf8')).toBe(
      '2026-12-09T12:00:00.000Z t newer\n',
    );
  });
});
