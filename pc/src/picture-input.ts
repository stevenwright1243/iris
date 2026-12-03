// What the viewer does on the PC through the picture: taps and long presses
// on it click the LG, and the phone's keyboard types into the program with
// keyboard focus. The points come as fractions of the LG; the Windows port
// gives the LG's real pixels and does the clicking and typing.
import type { PictureInput } from './contract';
import type { PixelRect, WindowsPort } from './windows-port';

/** Takes the viewer's clicks and keys, one at a time, in order. */
export interface PictureInputs {
  take(input: PictureInput): void;
}

// A fraction of the LG to its real pixel. A fraction of 1 (the right or
// bottom edge) is one pixel past the LG's last, so it keeps to its last.
const pixelOn = (lg: PixelRect, fx: number, fy: number) => ({
  x: Math.min(Math.floor(lg.x + fx * lg.width), lg.x + lg.width - 1),
  y: Math.min(Math.floor(lg.y + fy * lg.height), lg.y + lg.height - 1),
});

export const pictureInputs = (windows: WindowsPort): PictureInputs => {
  // Every action waits its turn, so a second tap can't move the cursor
  // while the first still holds the button (which would make it a drag),
  // and typing lands after the click that chose where it goes. A failure is
  // logged and the next action goes ahead.
  let queue = Promise.resolve();
  const enqueue = (what: string, action: () => void | Promise<void>) => {
    queue = queue
      .then(action)
      .catch((error: unknown) => console.error(`${what} went wrong:`, error));
  };

  return {
    take: (input) => {
      switch (input.type) {
        case 'click':
          enqueue('A click on the LG', async () => {
            // Looked up at its turn, so a new resolution is used at once.
            const lg = windows.lgBounds();
            if (lg) {
              const { x, y } = pixelOn(lg, input.x, input.y);
              await windows.click(x, y, input.button);
            }
          });
          break;
        case 'text':
          enqueue('Typing', () => windows.typeText(input.text));
          break;
        case 'key':
          enqueue(`Pressing ${input.key}`, () =>
            windows.pressKey(input.key, input.times),
          );
          break;
      }
    },
  };
};
