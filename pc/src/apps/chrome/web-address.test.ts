// Hermit Purple's web address tests.
import { describe, expect, it } from 'vitest';
import { webAddress } from './web-address';

describe('a typed web address', () => {
  it('gets https:// when it has no scheme', () => {
    expect(webAddress('github.com/stevenwright1243')).toBe(
      'https://github.com/stevenwright1243',
    );
  });

  it('keeps http:// or https:// as typed, tidied', () => {
    expect(webAddress('HTTP://Example.com')).toBe('http://example.com/');
    expect(webAddress('  https://example.com/a?b=1  ')).toBe(
      'https://example.com/a?b=1',
    );
  });

  it('takes a local address with a port', () => {
    expect(webAddress('localhost:3000')).toBe('https://localhost:3000/');
  });

  it("refuses anything that isn't a web page", () => {
    for (const typed of [
      '',
      '   ',
      'javascript:alert(1)',
      'file:///C:/Windows',
      'ftp://example.com',
      'chrome://settings',
      '--incognito',
      'not an address',
      'hello',
    ]) {
      expect(webAddress(typed), typed).toBeUndefined();
    }
  });
});
