// Web addresses the user types on the Picture page's panel (pure logic,
// from Hermit Purple's web-address.ts): tidied into one Chrome can open, or
// refused. The PC app passes the address to chrome.exe on its command line,
// so only plain http and https addresses get through: nothing that could
// read as one of Chrome's switches (`--incognito`), or open a file or
// Chrome's own pages.

// A scheme typed at the start, like `https://`.
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * The address to open for what the user typed: https:// added when there's
 * no scheme, and tidied (`new URL` lower-cases the site and adds a `/` to a
 * bare one). Undefined for anything that isn't an http or https address of
 * a site (one with a dot in its name, or localhost).
 */
export const webAddress = (typed: string): string | undefined => {
  const text = typed.trim();
  if (text === '' || /\s/.test(text)) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(HAS_SCHEME.test(text) ? text : `https://${text}`);
  } catch {
    return undefined;
  }
  const isWeb = url.protocol === 'https:' || url.protocol === 'http:';
  const isSite = url.hostname.includes('.') || url.hostname === 'localhost';
  return isWeb && isSite ? url.href : undefined;
};
