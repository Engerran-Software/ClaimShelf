import { session, type Cookie, type Session } from 'electron';
import { STORE_IDS, type StoreId } from '../shared/types';
import { STORE_META, hostMatches, storeProfilePartition } from '../shared/stores';
import type { SavedCookie, SessionSnapshot, VaultData } from './vault';
import type { SessionFetch } from './stores/types';
import { STORE_USER_AGENT, applyStoreHeaders } from './user-agent';

// hCaptcha on Epic's login page needs storage access inside its frames.
const ALLOWED_STORE_PERMISSIONS = new Set(['storage-access', 'top-level-storage-access']);

const MAX_LOCAL_ORIGINS = 20;
const MAX_LOCAL_KEYS = 300;
const MAX_LOCAL_VALUE = 40_000;
const MAX_LOCAL_TOTAL = 80_000;
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function allowedSameSite(value: string | undefined): 'unspecified' | 'no_restriction' | 'lax' | 'strict' | undefined {
  if (value === 'unspecified' || value === 'no_restriction' || value === 'lax' || value === 'strict') return value;
  return undefined;
}

function cookiesForStore(cookies: Cookie[], store: StoreId): Cookie[] {
  const hosts = STORE_META[store].hosts;
  return cookies.filter(
    (cookie) => typeof cookie.domain === 'string' && hostMatches(cookie.domain.replace(/^\./, ''), hosts),
  );
}

function savedCookie(cookie: Cookie): SavedCookie {
  const clean: SavedCookie = {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain ?? '',
    path: cookie.path || '/',
    secure: cookie.secure === true,
    httpOnly: cookie.httpOnly === true,
    session: cookie.session === true,
    hostOnly: cookie.hostOnly === true,
  };
  if (typeof cookie.expirationDate === 'number') clean.expirationDate = cookie.expirationDate;
  const sameSite = allowedSameSite(cookie.sameSite);
  if (sameSite) clean.sameSite = sameSite;
  return clean;
}

function cleanLocalValues(input: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return result;
  let count = 0;
  let total = 0;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (count >= MAX_LOCAL_KEYS) break;
    if (typeof value !== 'string' || !key || key.length > 500 || BLOCKED_KEYS.has(key)) continue;
    if (total + value.length > MAX_LOCAL_TOTAL) break;
    result[key] = value;
    count += 1;
    total += value.length;
  }
  return result;
}

function isValidOrigin(origin: string, store: StoreId): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' && url.origin === origin && hostMatches(url.hostname, STORE_META[store].hosts);
  } catch {
    return false;
  }
}

/**
 * Store browser sessions. Each store gets its own Electron session. With secure system storage
 * available, that session uses a persistent local profile inside the app's data folder so
 * sign-ins and store trust cookies survive restarts. Cookies and local storage are also copied
 * into the encrypted vault as a snapshot. Without secure storage, the session stays in memory.
 */
export class StoreSessions {
  private readonly sessions = new Map<StoreId, Session>();
  private readonly windowStores = new Map<number, StoreId>();

  constructor(
    private readonly getData: () => VaultData,
    private readonly onChange: () => void,
    private readonly persistent = true,
  ) {}

  partitionFor(store: StoreId): string {
    return storeProfilePartition(store, this.persistent);
  }

  registerWindow(webContentsId: number, store: StoreId): void {
    this.windowStores.set(webContentsId, store);
  }

  unregisterWindow(webContentsId: number): void {
    this.windowStores.delete(webContentsId);
  }

  windowStore(webContentsId: number): StoreId | undefined {
    return this.windowStores.get(webContentsId);
  }

  get(store: StoreId): Session {
    const existing = this.sessions.get(store);
    if (existing) return existing;

    // "persist:" keeps a private local browser profile under app userData; without it the
    // session stays in memory only.
    const ses = session.fromPartition(this.partitionFor(store));
    ses.setUserAgent(STORE_USER_AGENT, 'en-US,en');
    ses.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(ALLOWED_STORE_PERMISSIONS.has(permission));
    });
    ses.setPermissionCheckHandler((_webContents, permission) => ALLOWED_STORE_PERMISSIONS.has(permission));
    ses.on('will-download', (event, item) => {
      event.preventDefault();
      item.cancel();
    });
    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      callback({ requestHeaders: applyStoreHeaders(details.requestHeaders) });
    });

    this.sessions.set(store, ses);
    return ses;
  }

  fetch(store: StoreId): SessionFetch {
    return (url, init) => this.get(store).fetch(url, init) as Promise<Response>;
  }

  /**
   * Copy saved sign-in cookies into a store profile that does not have them yet. This moves
   * older vault snapshots into the persistent profile on first start without overwriting
   * cookies that the live profile refreshed.
   */
  async restoreAll(): Promise<void> {
    const data = this.getData();
    for (const store of STORE_IDS) {
      const snapshot = data.sessions[store];
      if (!snapshot || snapshot.cookies.length === 0) continue;
      const ses = this.get(store);
      let existing: Cookie[] = [];
      try {
        existing = cookiesForStore(await ses.cookies.get({}), store);
      } catch {
        // If the profile cannot be read, try to set the saved cookies below.
      }
      const hasCookie = (cookie: SavedCookie): boolean => {
        const host = cookie.domain.replace(/^\./, '').toLowerCase();
        const cookiePath = cookie.path || '/';
        return existing.some((item) =>
          item.name === cookie.name &&
          (item.domain ?? '').replace(/^\./, '').toLowerCase() === host &&
          (item.path || '/') === cookiePath,
        );
      };
      const nowSeconds = Date.now() / 1000;
      for (const cookie of snapshot.cookies) {
        if (!cookie.session && typeof cookie.expirationDate === 'number' && cookie.expirationDate <= nowSeconds) continue;
        if (hasCookie(cookie)) continue;
        try {
          const host = cookie.domain.replace(/^\./, '');
          const details: Electron.CookiesSetDetails = {
            url: `${cookie.secure ? 'https' : 'http'}://${host}${cookie.path || '/'}`,
            name: cookie.name,
            value: cookie.value,
            path: cookie.path || '/',
            secure: cookie.secure,
            httpOnly: cookie.httpOnly,
          };
          if (cookie.hostOnly !== true) details.domain = cookie.domain;
          if (!cookie.session && typeof cookie.expirationDate === 'number') details.expirationDate = cookie.expirationDate;
          const sameSite = allowedSameSite(cookie.sameSite);
          if (sameSite) details.sameSite = sameSite;
          await ses.cookies.set(details);
        } catch {
          // One cookie that Chromium rejects must not block the rest of the sign-in.
        }
      }
    }
  }

  localStorageSeed(store: StoreId, origin: string): Record<string, string> {
    if (!isValidOrigin(origin, store)) return {};
    const values = this.getData().sessions[store]?.localStorage[origin];
    return values ? cleanLocalValues(values) : {};
  }

  localStorageSeedForWindow(webContentsId: number, store: StoreId, origin: string): Record<string, string> {
    if (this.windowStores.get(webContentsId) !== store) return {};
    return this.localStorageSeed(store, origin);
  }

  updateLocalStorage(store: StoreId, origin: string, raw: unknown): boolean {
    if (!isValidOrigin(origin, store)) return false;
    const values = cleanLocalValues(raw);
    const data = this.getData();
    if (Object.keys(values).length === 0) {
      const existing = data.sessions[store];
      if (!existing || !(origin in existing.localStorage)) return false;
      delete existing.localStorage[origin];
      this.onChange();
      return true;
    }
    const current = data.sessions[store] ?? { cookies: [], localStorage: {}, savedAt: new Date().toISOString() };
    const currentOrigins = Object.keys(current.localStorage);
    if (!currentOrigins.includes(origin) && currentOrigins.length >= MAX_LOCAL_ORIGINS) return false;
    const before = JSON.stringify(current.localStorage[origin] ?? null);
    if (before === JSON.stringify(values)) return false;
    current.localStorage[origin] = values;
    data.sessions[store] = current;
    this.onChange();
    return true;
  }

  updateLocalStorageFromWindow(webContentsId: number, store: StoreId, origin: string, raw: unknown): boolean {
    if (this.windowStores.get(webContentsId) !== store) return false;
    // One origin cannot report a very large object; cleanLocalValues enforces the limits.
    return this.updateLocalStorage(store, origin, raw);
  }

  /**
   * Copy the current cookies and known local storage into the encrypted vault data.
   * Returns true when something changed.
   */
  async snapshot(store: StoreId): Promise<boolean> {
    const data = this.getData();
    const ses = this.sessions.get(store);
    if (!ses) return false;
    let cookies: SavedCookie[];
    try {
      cookies = cookiesForStore(await ses.cookies.get({}), store).map(savedCookie);
    } catch {
      return false;
    }
    const previous = data.sessions[store];
    const localStore = previous?.localStorage ?? {};
    const signature = JSON.stringify({ cookies, localStore });
    const previousSignature = previous
      ? JSON.stringify({ cookies: previous.cookies, localStore: previous.localStorage })
      : '';
    if (signature === previousSignature) return false;

    data.sessions[store] = {
      cookies,
      localStorage: localStore,
      savedAt: new Date().toISOString(),
    };
    this.onChange();
    return true;
  }

  async snapshotAll(): Promise<void> {
    for (const store of STORE_IDS) {
      if (this.sessions.has(store)) await this.snapshot(store);
    }
  }

  async clear(store: StoreId): Promise<void> {
    const ses = this.get(store);
    try {
      await ses.clearStorageData();
      await ses.clearCache();
      await ses.clearAuthCache();
    } catch {
      // Clearing an already empty store profile is harmless.
    }
    delete this.getData().sessions[store];
    this.onChange();
  }

  async clearAll(): Promise<void> {
    for (const store of STORE_IDS) await this.clear(store);
  }
}

export function isAllowedLocalValue(value: string): boolean {
  return value.length <= MAX_LOCAL_VALUE;
}
