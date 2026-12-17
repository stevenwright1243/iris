// What the user dictated, tidied (dictation-text.ts): pure logic.
import { describe, expect, it } from 'vitest';
import type { DictationStyle } from './contract';
import { tidyDictation, wordsWith } from './dictation-text';

const FORMAL = { words: [], style: 'formal' } as const;

const tidy = (heard: string, words: string[] = []) =>
  tidyDictation(heard, { words, style: 'formal' }).text;

const inStyle = (style: DictationStyle, heard: string, words: string[] = []) =>
  tidyDictation(heard, { words, style }).text;

describe('a dictation', () => {
  it('loses its "um"s, and the next word starts the sentence', () => {
    expect(tidy('Um, we could leave on Friday.')).toBe(
      'We could leave on Friday.',
    );
    expect(tidy('I was, um, thinking about it.')).toBe(
      'I was thinking about it.',
    );
    expect(tidy('Next weekend. Uh, we could go.')).toBe(
      'Next weekend. We could go.',
    );
    expect(tidy('We left, um and then came back.')).toBe(
      'We left, and then came back.',
    );
    expect(tidy('Yes. Um. Then we go.')).toBe('Yes. Then we go.');
    expect(tidy('That is all, um.')).toBe('That is all.');
    expect(tidy('Um.')).toBe('');
  });

  it('keeps words that only look like them', () => {
    const said = 'Uh-huh, the ER was busy, and her umbrella broke.';
    expect(tidy(said)).toBe(said);
  });

  it('loses a stuttered little word, not one said twice on purpose', () => {
    expect(tidy('I, I think the the door is open.')).toBe(
      'I think the door is open.',
    );
    expect(tidy('It was very very good, and he had had enough.')).toBe(
      'It was very very good, and he had had enough.',
    );
  });

  it('starts a new line or paragraph when told to', () => {
    expect(tidy('Hello there. New line. How are you?')).toBe(
      'Hello there.\nHow are you?',
    );
    expect(tidy('Milk, new line, eggs.')).toBe('Milk\nEggs.');
    expect(tidy('First part. New paragraph. Second part.')).toBe(
      'First part.\n\nSecond part.',
    );
    expect(tidy('Add a new line of code.')).toBe('Add a new line of code.');
  });

  it('presses Enter when told to at the end, and only then', () => {
    expect(tidyDictation('Run the tests. Press enter.', FORMAL)).toEqual({
      text: 'Run the tests.',
      pressEnter: true,
    });
    expect(tidyDictation('Sounds good, press enter', FORMAL)).toEqual({
      text: 'Sounds good',
      pressEnter: true,
    });
    expect(tidyDictation('Press enter.', FORMAL)).toEqual({
      text: '',
      pressEnter: true,
    });
    expect(tidyDictation('Then press enter to go on.', FORMAL)).toEqual({
      text: 'Then press enter to go on.',
      pressEnter: false,
    });
  });

  it("has the user's words as they write them, whole words only", () => {
    expect(
      tidy('Is tailscale up? Ask claude code, or claude. The tailscales.', [
        'Tailscale',
        'Claude Code',
        'Claude',
      ]),
    ).toBe('Is Tailscale up? Ask Claude Code, or Claude. The tailscales.');
    expect(
      tidy('Ask silly tavern or Comfy UI, on git-hub. The comfy uis.'),
    ).toBe('Ask SillyTavern or ComfyUI, on GitHub. The comfy uis.');
    expect(tidy('I paid in a dollar shop.', ['A$AP'])).toBe(
      'I paid in a dollar shop.',
    );
  });

  it("has the user's words for what's heard in their place", () => {
    const words = ['Melo = mellow, mello', 'CUA=Kua', 'Melocet'];
    expect(
      tidy(
        "Mellow's here. Tell mello and melocet: kua driver, not Kuala.",
        words,
      ),
    ).toBe("Melo's here. Tell Melo and Melocet: CUA driver, not Kuala.");
    // Very casual, where only the user's own words keep their capitals.
    expect(inStyle('veryCasual', 'Feeling mellow, Claude.', words)).toBe(
      'feeling Melo claude',
    );
    // A line with no word before its equals sign is no word.
    expect(tidy('An equals sign.', [' = sign'])).toBe('An equals sign.');
  });

  it('of nothing heard is nothing', () => {
    expect(tidyDictation('  ', { words: ['Iris'], style: 'formal' })).toEqual({
      text: '',
      pressEnter: false,
    });
  });
});

describe("a dictation in the user's style", () => {
  // Wispr Flow's own example, from the user's screenshot.
  const lunch =
    'Hey, are you free for lunch tomorrow? Let’s do 12 if that works for you.';

  it('is as heard when formal', () => {
    expect(inStyle('formal', lunch)).toBe(lunch);
  });

  it('has less punctuation when casual', () => {
    expect(inStyle('casual', lunch)).toBe(
      'Hey are you free for lunch tomorrow? Let’s do 12 if that works for you',
    );
    expect(inStyle('casual', "I'm home. Call me, okay?")).toBe(
      "I'm home. Call me okay?",
    );
    expect(inStyle('casual', 'One. New line. Two.')).toBe('One\nTwo');
  });

  it('has no capitals, and only question marks, when very casual', () => {
    expect(inStyle('veryCasual', lunch)).toBe(
      'hey are you free for lunch tomorrow? let’s do 12 if that works for you',
    );
    expect(inStyle('veryCasual', "I'm home. Ask Claude: it knows!")).toBe(
      "i'm home ask claude it knows",
    );
    expect(inStyle('veryCasual', 'I asked snowball.', ['Snowball'])).toBe(
      'i asked Snowball',
    );
  });

  it('keeps the marks inside numbers, names and times', () => {
    const said = 'It costs 1,000.50 at example.com by 5:30 p.m.';
    expect(inStyle('casual', said)).toBe(said);
    expect(inStyle('veryCasual', said)).toBe(
      'it costs 1,000.50 at example.com by 5:30 pm',
    );
  });

  it('still presses Enter when told to', () => {
    expect(
      tidyDictation('On my way. Press enter.', { words: [], style: 'casual' }),
    ).toEqual({ text: 'On my way', pressEnter: true });
  });
});

describe('the words to get right', () => {
  it("are Iris's own and the user's, whose spelling wins", () => {
    const words = wordsWith(['IRIS', 'Snowball']).map((word) => word.write);
    expect(words).toContain('Tailscale');
    expect(words).toContain('Snowball');
    expect(words).toContain('IRIS');
    expect(words).not.toContain('Iris');
  });
});
