import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  STORE_IDS,
  defaultSettings,
  defaultStoreStatuses,
  normalizeSettings,
  type ClaimRecord,
  type Game,
  type Settings,
  type StoreId,
  type StoreLogin,
  type StoreStatus,
} from '../shared/types';

const VAULT_HEADER = 'CLAIMSHELF-VAULT-1\n';
const MAX_GAMES = 300;
const MAX_HISTORY = 5000;
const MAX_KEYS = 2000;
const MAX_ORIGINS_PER_STORE = 20;
const MAX_KEYS_PER_ORIGIN = 300;
const MAX_VALUE_LENGTH = 80_000;

export interface SavedCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  session: boolean;
  expirationDate?: number;
  sameSite?: string;
  hostOnly?: boolean;
}

export interface SessionSnapshot {
  cookies: SavedCookie[];
  /** Local storage by origin, for example {"https://store.steampowered.com": {"key": "value"}}. */
  localStorage: Record<string, Record<string, string>>;
  savedAt: string;
}

export interface VaultData {
  settings: Settings;
  storeStatuses: Record<StoreId, StoreStatus>;
  games: Game[];
  history: ClaimRecord[];
  claimedKeys: string[];
  sessions: Partial<Record<StoreId, SessionSnapshot>>;
  lastRunAt: string | null;
  listFetchedAt: string | null;
  knownGameIds: string[];
}

export interface VaultCipher {
  readonly persistent: boolean;
  readonly label: string;
  readonly detail: string;
  encrypt(plain: string): string;
  decrypt(encoded: string): string;
}

export interface VaultLoadResult {
  data: VaultData;
  /** Set when a saved vault existed but could not be read. */
  error?: string;
}

export interface VaultSaveResult {
  ok: boolean;
  error?: string;
}

export function defaultVaultData(): VaultData {
  return {
    settings: defaultSettings(),
    storeStatuses: defaultStoreStatuses(),
    games: [],
    history: [],
    claimedKeys: [],
    sessions: {},
    lastRunAt: null,
    listFetchedAt: null,
    knownGameIds: [],
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function isLogin(value: unknown): value is StoreLogin {
  return value === 'connected' || value === 'signed_out' || value === 'unknown';
}

function cleanKeys(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string').slice(0, max);
}

function normalizeGame(value: unknown): Game | null {
  const game = asRecord(value);
  if (!game) return null;
  const store = game.store;
  if (typeof store !== 'string' || !(STORE_IDS as readonly string[]).includes(store)) return null;
  if (typeof game.id !== 'string' || !game.id || typeof game.title !== 'string' || !game.title || typeof game.url !== 'string') return null;
  if (!/^https:\/\//.test(game.url)) return null;

  const result: Game = {
    id: game.id.slice(0, 200),
    store: store as StoreId,
    title: game.title.slice(0, 300),
    url: game.url.slice(0, 1200),
    upcoming: game.upcoming === true,
  };
  if (typeof game.description === 'string') result.description = game.description.slice(0, 600);
  if (typeof game.image === 'string' && /^https:\/\//.test(game.image)) result.image = game.image.slice(0, 1200);
  if (typeof game.startAt === 'string') result.startAt = game.startAt;
  if (typeof game.endsAt === 'string') result.endsAt = game.endsAt;
  if (typeof game.claimId === 'string') result.claimId = game.claimId.slice(0, 100);
  if (typeof game.rating === 'number' || game.rating === null) result.rating = game.rating;
  if (game.inLibrary === true) result.inLibrary = true;
  if (game.unavailable === true) result.unavailable = true;
  if (game.notFree === true) result.notFree = true;
  if (game.skipped === true) result.skipped = true;
  if (typeof game.skipReason === 'string') result.skipReason = game.skipReason.slice(0, 120);
  return result;
}

function normalizeClaim(value: unknown): ClaimRecord | null {
  const record = asRecord(value);
  if (!record) return null;
  if (typeof record.id !== 'string' || typeof record.gameId !== 'string' || typeof record.title !== 'string') return null;
  if (typeof record.store !== 'string' || !(STORE_IDS as readonly string[]).includes(record.store)) return null;
  if (typeof record.url !== 'string' || !/^https:\/\//.test(record.url) || typeof record.claimedAt !== 'string') return null;
  const clean: ClaimRecord = {
    id: record.id.slice(0, 100),
    gameId: record.gameId.slice(0, 200),
    store: record.store as StoreId,
    title: record.title.slice(0, 300),
    url: record.url.slice(0, 1200),
    claimedAt: record.claimedAt,
  };
  if (typeof record.image === 'string' && /^https:\/\//.test(record.image)) clean.image = record.image.slice(0, 1200);
  return clean;
}

function normalizeSnapshot(value: unknown): SessionSnapshot | null {
  const snapshot = asRecord(value);
  if (!snapshot) return null;
  const cookies: SavedCookie[] = [];
  if (Array.isArray(snapshot.cookies)) {
    for (const item of snapshot.cookies.slice(0, 400)) {
      const cookie = asRecord(item);
      if (!cookie) continue;
      if (typeof cookie.name !== 'string' || typeof cookie.value !== 'string') continue;
      if (typeof cookie.domain !== 'string' || !cookie.domain) continue;
      const clean: SavedCookie = {
        name: cookie.name,
        value: cookie.value.slice(0, 16_000),
        domain: cookie.domain,
        path: typeof cookie.path === 'string' ? cookie.path : '/',
        secure: cookie.secure === true,
        httpOnly: cookie.httpOnly === true,
        session: cookie.session === true,
      };
      if (typeof cookie.expirationDate === 'number') clean.expirationDate = cookie.expirationDate;
      if (typeof cookie.sameSite === 'string') clean.sameSite = cookie.sameSite;
      if (typeof cookie.hostOnly === 'boolean') clean.hostOnly = cookie.hostOnly;
      cookies.push(clean);
    }
  }

  const localStorage: Record<string, Record<string, string>> = {};
  const rawOrigins = asRecord(snapshot.localStorage);
  if (rawOrigins) {
    for (const [origin, values] of Object.entries(rawOrigins).slice(0, MAX_ORIGINS_PER_STORE)) {
      if (!/^https:\/\//.test(origin)) continue;
      const source = asRecord(values);
      if (!source) continue;
      const target: Record<string, string> = {};
      for (const [key, val] of Object.entries(source).slice(0, MAX_KEYS_PER_ORIGIN)) {
        if (typeof val !== 'string') continue;
        const total = Object.values(target).reduce((sum, item) => sum + item.length, 0) + val.length;
        if (total > MAX_VALUE_LENGTH || key.length > 500) continue;
        target[key.slice(0, 500)] = val;
      }
      if (Object.keys(target).length > 0) localStorage[origin] = target;
    }
  }

  return {
    cookies,
    localStorage,
    savedAt: typeof snapshot.savedAt === 'string' ? snapshot.savedAt : new Date(0).toISOString(),
  };
}

/**
 * Turn stored JSON into a complete, bounded VaultData. Bad entries are dropped,
 * never trusted as valid state.
 */
export function normalizeVaultData(raw: unknown): VaultData {
  const base = defaultVaultData();
  const root = asRecord(raw);
  if (!root) return base;

  const data: VaultData = {
    ...base,
    settings: normalizeSettings(root.settings, base.settings),
    storeStatuses: { ...base.storeStatuses },
  };

  const statuses = asRecord(root.storeStatuses);
  if (statuses) {
    for (const store of STORE_IDS) {
      const item = asRecord(statuses[store]);
      if (!item || !isLogin(item.login)) continue;
      const status: StoreStatus = { login: item.login };
      if (typeof item.checkedAt === 'string') status.checkedAt = item.checkedAt;
      if (typeof item.note === 'string') status.note = item.note.slice(0, 300);
      data.storeStatuses[store] = status;
    }
  }

  if (Array.isArray(root.games)) {
    data.games = root.games.map(normalizeGame).filter((game): game is Game => game !== null).slice(0, MAX_GAMES);
  }
  if (Array.isArray(root.history)) {
    data.history = root.history.map(normalizeClaim).filter((record): record is ClaimRecord => record !== null).slice(0, MAX_HISTORY);
  }
  data.claimedKeys = cleanKeys(root.claimedKeys, MAX_KEYS);
  data.knownGameIds = cleanKeys(root.knownGameIds, MAX_KEYS);
  if (typeof root.lastRunAt === 'string' && Number.isFinite(Date.parse(root.lastRunAt))) data.lastRunAt = root.lastRunAt;
  if (typeof root.listFetchedAt === 'string' && Number.isFinite(Date.parse(root.listFetchedAt))) data.listFetchedAt = root.listFetchedAt;

  const sessions = asRecord(root.sessions);
  if (sessions) {
    for (const store of STORE_IDS) {
      const snapshot = normalizeSnapshot(sessions[store]);
      if (snapshot) data.sessions[store] = snapshot;
    }
  }
  return data;
}

export class Vault {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly cipher: VaultCipher,
  ) {}

  get persistent(): boolean {
    return this.cipher.persistent;
  }

  async load(): Promise<VaultLoadResult> {
    if (!this.cipher.persistent) return { data: defaultVaultData() };
    let text: string;
    try {
      text = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { data: defaultVaultData() };
      return { data: defaultVaultData(), error: 'The vault file could not be opened.' };
    }

    try {
      if (!text.startsWith(VAULT_HEADER)) throw new Error('Unknown vault format');
      const decoded = this.cipher.decrypt(text.slice(VAULT_HEADER.length).trim());
      return { data: normalizeVaultData(JSON.parse(decoded)) };
    } catch {
      // Keep the unreadable file for diagnosis instead of overwriting it later.
      try {
        await fs.rename(this.filePath, `${this.filePath}.unreadable-${Date.now()}`);
      } catch {
        // The original error matters more than the backup rename.
      }
      return { data: defaultVaultData(), error: 'The vault could not be decrypted. A fresh vault was started.' };
    }
  }

  save(data: VaultData): Promise<VaultSaveResult> {
    const run = async (): Promise<VaultSaveResult> => {
      if (!this.cipher.persistent) return { ok: false, error: 'Secure storage is not available on this system.' };
      try {
        const encoded = this.cipher.encrypt(JSON.stringify(data));
        const payload = `${VAULT_HEADER}${encoded}\n`;
        const temp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
        await fs.mkdir(path.dirname(this.filePath), { recursive: true });
        await fs.writeFile(temp, payload, { encoding: 'utf8', mode: 0o600 });
        await fs.rename(temp, this.filePath);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'The vault could not be saved.' };
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async clearBackups(): Promise<void> {
    const dir = path.dirname(this.filePath);
    const prefix = `${path.basename(this.filePath)}.unreadable-`;
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch {
      return;
    }
    await Promise.all(entries
      .filter((name) => name.startsWith(prefix))
      .map((name) => fs.rm(path.join(dir, name), { force: true }).catch(() => undefined)));
  }
}
