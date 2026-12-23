import { describe, expect, it } from 'vitest';
import { applyStoreHeaders, chromeMajor, chromeUserAgent } from '../src/main/user-agent';

describe('store browser identity', () => {
  it('uses the Chromium major version from the running Electron build', () => {
    expect(chromeMajor('156.0.8078.159')).toBe('156');
    expect(chromeUserAgent('156.0.8078.159')).toBe(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
    );
    expect(chromeMajor('')).toBe('156');
    expect(chromeMajor(undefined)).toMatch(/^\d+$/);
  });

  it('never exposes Electron or the app name in the user agent', () => {
    const ua = chromeUserAgent('156.0.8078.159');
    expect(ua).not.toMatch(/Electron|ClaimShelf/i);
    expect(ua).toContain('Chrome/156.0.0.0');
  });

  it('overrides leaked or differently cased request headers', () => {
    const headers: Record<string, string> = {
      'user-agent': 'Mozilla/5.0 Electron/45.8.2 ClaimShelf/1.0.0',
      'accept-language': 'de-DE',
      Accept: 'text/html',
    };
    const result = applyStoreHeaders(headers, chromeUserAgent('156.0.8078.159'));
    expect(result).toEqual({
      Accept: 'text/html',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    });
  });
});
