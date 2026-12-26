import { describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeNextRunAt, CATCH_UP_DELAY_MS, FIRST_RUN_DELAY_MS, STARTUP_DELAY_MS } from '../src/shared/schedule';
import { claimsToCsv } from '../src/shared/csv';
import { defaultSettings, normalizeSettings, type ClaimRecord, type Settings } from '../src/shared/types';
import { canClaimGame } from '../src/shared/stores';
import { defaultVaultData, normalizeVaultData, Vault, type VaultCipher } from '../src/main/vault';
import { formatCountdown, formatEndsAt } from '../src/shared/format';

function schedule(overrides: Partial<Settings> = {}): Settings {
  return { ...defaultSettings(), autoClaim: true, frequency: 'sixHours', dailyHour: 18, ...overrides };
}

describe('schedule', () => {
  const now = new Date(2026, 11, 20, 12, 0, 0).getTime();

  it('waits 30 minutes before the first automatic run', () => {
    expect(computeNextRunAt(schedule(), null, now, false)).toBe(now + FIRST_RUN_DELAY_MS);
  });

  it('returns null when automatic claiming is off', () => {
    expect(computeNextRunAt(schedule({ autoClaim: false }), '2026-12-20T10:00:00.000Z', now, true)).toBeNull();
  });

  it('catches up 20 seconds after a missed interval and waits for a future one', () => {
    const recent = new Date(now - 7 * 60 * 60_000).toISOString();
    expect(computeNextRunAt(schedule(), recent, now, false)).toBe(now + CATCH_UP_DELAY_MS);
    const justNow = new Date(now - 10_000).toISOString();
    expect(computeNextRunAt(schedule(), justNow, now, false)).toBe(now - 10_000 + 6 * 60 * 60_000);
  });

  it('runs daily at the chosen local hour and counts a run today as done', () => {
    const yesterday = new Date(2026, 11, 19, 18, 5, 0).toISOString();
    const targetToday = new Date(2026, 11, 20, 18, 0, 0).getTime();
    expect(computeNextRunAt(schedule({ frequency: 'daily' }), yesterday, now, false)).toBe(targetToday);

    const ranToday = new Date(2026, 11, 20, 9, 0, 0).toISOString();
    const tomorrow = new Date(2026, 11, 21, 18, 0, 0).getTime();
    expect(computeNextRunAt(schedule({ frequency: 'daily' }), ranToday, now, false)).toBe(tomorrow);
  });

  it('catches up after today’s daily hour was missed', () => {
    const yesterday = new Date(2026, 11, 19, 18, 5, 0).toISOString();
    const late = new Date(2026, 11, 20, 19, 0, 0).getTime();
    expect(computeNextRunAt(schedule({ frequency: 'daily' }), yesterday, late, false)).toBe(late + CATCH_UP_DELAY_MS);
  });

  it('runs once at startup only while pending', () => {
    expect(computeNextRunAt(schedule({ frequency: 'startup' }), null, now, true)).toBe(now + STARTUP_DELAY_MS);
    expect(computeNextRunAt(schedule({ frequency: 'startup' }), null, now, false)).toBeNull();
  });
});

describe('settings', () => {
  it('keeps valid values and ignores unknown keys and invalid values', () => {
    const base = defaultSettings();
    const next = normalizeSettings({
      autoClaim: false,
      frequency: 'hourly',
      dailyHour: 99,
      steamMinRating: 80,
      stores: { epic: false, steam: 'yes', gog: true },
      somethingElse: true,
    }, base);
    expect(next.autoClaim).toBe(false);
    expect(next.frequency).toBe('hourly');
    expect(next.dailyHour).toBe(base.dailyHour);
    expect(next.steamMinRating).toBe(80);
    expect(next.stores).toEqual({ epic: false, steam: true, gog: true, indiegala: true });
    expect('somethingElse' in next).toBe(false);
  });

  it('resets to defaults for non-object input', () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
  });
});

describe('CSV export', () => {
  it('quotes cells, keeps rows, and blocks spreadsheet formulas', () => {
    const records: ClaimRecord[] = [
      { id: '1', gameId: 'steam:1', store: 'steam', title: '=HYPERLINK("http://evil")', url: 'https://store.steampowered.com/app/1/', claimedAt: '2026-12-20T10:00:00.000Z' },
      { id: '2', gameId: 'gog:2', store: 'gog', title: 'A "good" game', url: 'https://www.gog.com/en/game/two', claimedAt: '2026-12-20T11:00:00.000Z' },
    ];
    const csv = claimsToCsv(records);
    expect(csv).toContain('"\'=HYPERLINK(""http://evil"")"');
    expect(csv).toContain('"A ""good"" game"');
    expect(csv.split('\r\n')[0]).toBe('"Title","Store","Claimed at","Store page"');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});

describe('format helpers', () => {
  it('formats giveaway end times and countdowns', () => {
    const now = Date.parse('2026-12-20T12:00:00.000Z');
    expect(formatEndsAt('2026-12-20T13:00:00.000Z', now)).toBe('Ends in 1 h');
    expect(formatEndsAt('2026-12-22T14:00:00.000Z', now)).toBe('Ends in 2d 2h');
    expect(formatEndsAt('2026-12-20T11:00:00.000Z', now)).toBe('Ended');
    expect(formatEndsAt(undefined, now)).toBe('Limited time');
    expect(formatCountdown(now + 20_000, now)).toBe('in 20 s');
    expect(formatCountdown(now + (2 * 60 + 59.6) * 60_000, now)).toBe('in 3h');
    expect(formatCountdown(now + (23 * 60 + 59.6) * 60_000, now)).toBe('in 1d');
    expect(formatCountdown(now + 59_400, now)).toBe('in 59 s');
    expect(formatCountdown(now + 59_600, now)).toBe('in 1 min');
    expect(formatCountdown(now + 59_999, now)).toBe('in 1 min');
    expect(formatCountdown(now + 60_000, now)).toBe('in 1 min');
    expect(formatCountdown(now + 59.4 * 60_000, now)).toBe('in 59 min');
    expect(formatCountdown(now + 59.6 * 60_000, now)).toBe('in 1h');
    expect(formatCountdown(now + 3_600_000 - 1, now)).toBe('in 1h');
    expect(formatCountdown(now + 3_600_000, now)).toBe('in 1h');
    expect(formatCountdown(now, now)).toBe('Due now');
    expect(formatCountdown(null, now)).toBe('Not scheduled');
  });
});

class FakeCipher implements VaultCipher {
  persistent = true;
  label = 'Test cipher';
  detail = 'Reversible test cipher';
  encrypt(plain: string): string { return Buffer.from(plain, 'utf8').toString('base64'); }
  decrypt(encoded: string): string { return Buffer.from(encoded, 'base64').toString('utf8'); }
}

describe('vault', () => {
  it('encrypts, saves and loads settings, history and session snapshots', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'claimshelf-vault-'));
    const file = path.join(dir, 'vault.bin');
    const vault = new Vault(file, new FakeCipher());
    const data = defaultVaultData();
    data.settings.autoClaim = false;
    data.claimedKeys = ['steam:1'];
    data.history = [{ id: 'c1', gameId: 'steam:1', store: 'steam', title: 'Game', url: 'https://store.steampowered.com/app/1/', claimedAt: '2026-12-20T10:00:00.000Z' }];
    data.sessions.steam = {
      cookies: [{ name: 'steamLoginSecure', value: 'secret-cookie', domain: 'store.steampowered.com', path: '/', secure: true, httpOnly: true, session: true }],
      localStorage: { 'https://store.steampowered.com': { key: 'value' } },
      savedAt: '2026-12-20T10:00:00.000Z',
    };

    expect((await vault.save(data)).ok).toBe(true);
    const raw = await fs.readFile(file, 'utf8');
    expect(raw).toContain('CLAIMSHELF-VAULT-1');
    expect(raw).not.toContain('secret-cookie');
    expect(raw).not.toContain('Game');

    const loaded = await vault.load();
    expect(loaded.error).toBeUndefined();
    expect(loaded.data.settings.autoClaim).toBe(false);
    expect(loaded.data.claimedKeys).toEqual(['steam:1']);
    expect(loaded.data.sessions.steam?.cookies[0].value).toBe('secret-cookie');
    expect(loaded.data.sessions.steam?.localStorage['https://store.steampowered.com'].key).toBe('value');
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('starts fresh and keeps an unreadable vault aside instead of overwriting it', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'claimshelf-vault-'));
    const file = path.join(dir, 'vault.bin');
    await fs.writeFile(file, 'CLAIMSHELF-VAULT-1\nnot-valid-ciphertext\n');
    const vault = new Vault(file, new FakeCipher());
    const loaded = await vault.load();
    expect(loaded.error).toMatch(/could not be decrypted/i);
    expect(loaded.data).toEqual(defaultVaultData());
    const files = await fs.readdir(dir);
    expect(files.some((name) => name.startsWith('vault.bin.unreadable-'))).toBe(true);
    await vault.clearBackups();
    const afterClear = await fs.readdir(dir);
    expect(afterClear.some((name) => name.startsWith('vault.bin.unreadable-'))).toBe(false);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('writes nothing without a secure cipher and normalizes stored data', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'claimshelf-vault-'));
    const file = path.join(dir, 'vault.bin');
    const unavailable: VaultCipher = {
      persistent: false, label: 'None', detail: 'None',
      encrypt() { throw new Error('no'); }, decrypt() { throw new Error('no'); },
    };
    const vault = new Vault(file, unavailable);
    expect((await vault.load()).data).toEqual(defaultVaultData());
    expect((await vault.save(defaultVaultData())).ok).toBe(false);
    await expect(fs.access(file)).rejects.toThrow();

    const normalized = normalizeVaultData({
      settings: { autoClaim: 'no', dailyHour: 5 },
      games: [{ id: 'x', store: 'nope', title: 'X', url: 'https://example.com' }, { id: 'ok', store: 'steam', title: 'OK', url: 'http://insecure.example', upcoming: false }],
      history: [{ id: '1', gameId: 'steam:1', store: 'steam', title: 'T', url: 'https://store.steampowered.com/app/1/', claimedAt: '2026-12-20T00:00:00.000Z' }],
      claimedKeys: ['a', 5, 'b'],
      sessions: { steam: { cookies: [{ name: 'x', value: 'y', domain: 'store.steampowered.com' }], localStorage: { 'http://bad': { a: 'b' }, 'https://ok.example': { a: 'b' } } } },
    });
    expect(normalized.settings.dailyHour).toBe(5);
    expect(normalized.games).toEqual([]);
    expect(normalized.claimedKeys).toEqual(['a', 'b']);
    expect(normalized.history).toHaveLength(1);
    expect(normalized.sessions.steam?.cookies).toHaveLength(1);
    expect(Object.keys(normalized.sessions.steam?.localStorage ?? {})).toEqual(['https://ok.example']);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe('notFree state', () => {
  it('excludes notFree games from canClaimGame and preserves the flag in vault normalization', () => {
    const base = { settings: defaultSettings(), claimedKeys: [] as string[] };
    expect(canClaimGame({
      id: 'epic:p/paid-now',
      store: 'epic',
      title: 'Paid Now',
      url: 'https://store.epicgames.com/en-US/p/paid-now',
      upcoming: false,
      notFree: true,
    }, base)).toBe(false);

    const normalized = normalizeVaultData({
      games: [{
        id: 'epic:p/paid-now',
        store: 'epic',
        title: 'Paid Now',
        url: 'https://store.epicgames.com/en-US/p/paid-now',
        upcoming: false,
        notFree: true,
      }],
    });
    expect(normalized.games[0]?.notFree).toBe(true);
  });
});
