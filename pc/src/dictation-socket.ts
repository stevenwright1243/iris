// The phone's dictation, `/dictate` (contract/README.md): the phone app sends
// the user's speech as they speak, then says it's the end, and hears back the
// text to put in its field. Sent as it's spoken, so there's no wait for it
// to upload. Nothing of it is kept.
import type { RawData, WebSocket } from 'ws';
import type { DictationFromPc } from './contract';
import type { HowToWrite } from './dictation-text';
import { dictate, SAMPLE_RATE, type SpeechEngine } from './speech-engine';

// The most speech one dictation may be: ten minutes (the phone app stops at
// five). Two bytes a sample.
const MOST_BYTES = 10 * 60 * SAMPLE_RATE * 2;

/** The most one message of it may be (the phone app sends a tenth of a second, or it all at once to try again). */
export const MAX_DICTATION_MESSAGE = MOST_BYTES;

// Less than this is a slip of the finger (0.3 s), which the engine would
// make a word up for.
const LEAST_BYTES = 0.3 * SAMPLE_RATE * 2;

// A message's bytes, however `ws` hands them over.
const bytesOf = (data: RawData): Buffer =>
  Array.isArray(data)
    ? Buffer.concat(data)
    : Buffer.isBuffer(data)
      ? data
      : Buffer.from(data);

const isEnd = (text: string) => {
  try {
    const message: unknown = JSON.parse(text);
    return (message as { type?: unknown } | null)?.type === 'dictationEnd';
  } catch {
    return false;
  }
};

/** Takes one dictation from `client`, answers it and closes. */
export const takeDictation = (
  client: WebSocket,
  speech: SpeechEngine,
  howToWrite: () => HowToWrite,
) => {
  speech.warm();
  const heard: Buffer[] = [];
  let bytes = 0;
  let over = false;
  const answer = (message: DictationFromPc) => {
    if (client.readyState === client.OPEN) {
      client.send(JSON.stringify(message));
      client.close();
    }
  };
  const finish = async () => {
    if (bytes < LEAST_BYTES) {
      answer({ type: 'dictationText', text: '', pressEnter: false });
      return;
    }
    try {
      const pcm = Buffer.concat(heard);
      const dictated = await dictate(speech, pcm, howToWrite());
      answer({ type: 'dictationText', ...dictated });
    } catch (error) {
      answer({
        type: 'dictationFailed',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };
  // An error (the phone gone) is followed by the close; with no listener
  // it would crash the PC app.
  client.on('error', () => {});
  client.on('message', (data, isBinary) => {
    if (over) {
      return;
    }
    if (isBinary) {
      const piece = bytesOf(data);
      bytes += piece.length;
      heard.push(piece);
      if (bytes > MOST_BYTES) {
        over = true;
        answer({
          type: 'dictationFailed',
          message: 'That was too long to write down in one go.',
        });
      }
    } else if (isEnd(String(data))) {
      over = true;
      void finish();
    }
  });
};
