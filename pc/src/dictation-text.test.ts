// What the user dictated, tidied (dictation-text.ts): pure logic.
import { describe, expect, it } from 'vitest';
import { tidyDictation, wordsWith } from './dictation-text';

const tidy = (heard: string, words: string[] = []) =>
  tidyDictation(heard, words).text;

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
    expect(tidyDictation('Run the tests. Press enter.', [])).toEqual({
      text: 'Run the tests.',
      pressEnter: true,
    });
    expect(tidyDictation('Sounds good, press enter', [])).toEqual({
      text: 'Sounds good',
      pressEnter: true,
    });
    expect(tidyDictation('Press enter.', [])).toEqual({
      text: '',
      pressEnter: true,
    });
    expect(tidyDictation('Then press enter to go on.', [])).toEqual({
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
    expect(tidy('I paid in a dollar shop.', ['A$AP'])).toBe(
      'I paid in a dollar shop.',
    );
  });

  it('of nothing heard is nothing', () => {
    expect(tidyDictation('  ', ['Iris'])).toEqual({
      text: '',
      pressEnter: false,
    });
  });
});

describe('the words to get right', () => {
  it("are Iris's own and the user's, whose spelling wins", () => {
    const words = wordsWith(['IRIS', 'Snowball']);
    expect(words).toContain('Tailscale');
    expect(words).toContain('Snowball');
    expect(words).toContain('IRIS');
    expect(words).not.toContain('Iris');
  });
});
