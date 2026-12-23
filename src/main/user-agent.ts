const FALLBACK_CHROME_MAJOR = '156';

/**
 * Major Chromium version used by this Electron build. Electron 45.8.x ships Chromium 156,
 * so the user agent must keep the same major version as the Sec-CH-UA headers.
 */
export function chromeMajor(version: string | undefined = process.versions.chrome): string {
  const match = typeof version === 'string' ? /^(\d+)/.exec(version) : null;
  return match?.[1] ?? FALLBACK_CHROME_MAJOR;
}

/** A plain Windows Chrome user agent with no Electron or app name in it. */
export function chromeUserAgent(version: string | undefined = process.versions.chrome): string {
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor(version)}.0.0.0 Safari/537.36`;
}

export const STORE_USER_AGENT = chromeUserAgent();

/**
 * Force the user agent and language on every request in a store session. A session user agent
 * does not cover some service-worker requests, and those must not leak the Electron name.
 */
export function applyStoreHeaders(
  headers: Record<string, string>,
  userAgent: string = STORE_USER_AGENT,
): Record<string, string> {
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'user-agent' || lower === 'accept-language') delete headers[key];
  }
  headers['User-Agent'] = userAgent;
  headers['Accept-Language'] = 'en-US,en;q=0.9';
  return headers;
}
