import type { ClaimOutcome, Game, StoreFeed, StoreLogin } from '../../shared/types';
import type { StoreAdapter, StoreContext } from './types';
import { asRecord, isoOrUndefined, readString, request } from './util';

export const GOG_HOME_URL = 'https://www.gog.com/en/';
export const GOG_STATUS_URL = 'https://www.gog.com/giveaway/status';
export const GOG_CLAIM_URL = 'https://www.gog.com/giveaway/claim';
export const GOG_OWNED_URL = 'https://www.gog.com/user/data/games';

const STORE_STATE_PATTERN = /<script id="gogcom-store-state" type="application\/json">([\s\S]*?)<\/script>/;

function keyPath(key: string): string {
  return key.split('?')[0];
}

function titleFromSlug(slug: string): string {
  return slug
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * GOG's homepage embeds a GIVEAWAY_SECTION in its store state. The section key lists the
 * section id and a second key holds its properties. Returns null when no giveaway is running.
 */
export function parseGogGiveaway(html: string, now: Date = new Date()): Game | null {
  const match = STORE_STATE_PATTERN.exec(html);
  if (!match) throw new Error("GOG's homepage has an unexpected format.");
  let state: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(match[1]);
    const record = asRecord(parsed);
    if (!record) throw new Error('Not an object');
    state = record;
  } catch {
    throw new Error("GOG's store state could not be read.");
  }

  let sectionId: string | null = null;
  let sectionEntryKey: string | null = null;
  for (const [key, rawEntry] of Object.entries(state)) {
    const path = keyPath(key);
    if (!/\/v1\/pages\/[^/]+$/.test(path)) continue;
    const body = asRecord(asRecord(rawEntry)?.body);
    if (!Array.isArray(body?.sections)) continue;
    for (const rawSection of body.sections) {
      const section = asRecord(rawSection);
      if (section?.sectionType === 'GIVEAWAY_SECTION' && typeof section.sectionId === 'string') {
        sectionId = section.sectionId;
        sectionEntryKey = key;
        break;
      }
    }
    if (sectionId) {
      void sectionEntryKey;
      break;
    }
  }
  if (!sectionId) return null;

  let properties: Record<string, unknown> | null = null;
  for (const [key, rawEntry] of Object.entries(state)) {
    if (keyPath(key).endsWith(`/sections/${sectionId}`)) {
      properties = asRecord(asRecord(rawEntry)?.body)?.properties as Record<string, unknown> | null;
      break;
    }
  }
  if (!properties) throw new Error("GOG lists a giveaway section but its data is missing.");

  const endDate = isoOrUndefined(readString(properties, ['endDate']));
  if (endDate && Date.parse(endDate) <= now.getTime()) return null;

  const product = asRecord(properties.product);
  if (!product) return null;
  const slug = readString(product, ['slug']);
  const title = readString(product, ['title']) || titleFromSlug(slug);
  if (!title) return null;

  const image = readString(product, ['coverHorizontal', 'image']);
  const game: Game = {
    id: `gog:${slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    store: 'gog',
    title,
    url: slug ? `https://www.gog.com/en/game/${slug}` : GOG_HOME_URL,
    upcoming: false,
  };
  if (slug) game.claimId = slug;
  if (endDate) game.endsAt = endDate;
  if (/^https:\/\//.test(image)) game.image = image;
  return game;
}

export function parseGogSession(html: string): StoreLogin {
  if (!/<[a-z]/i.test(html)) return 'unknown';
  if (/header-top-user|account-menu|login/i.test(html) && /menu-user|account|logout/i.test(html)) return 'connected';
  return 'unknown';
}

export function parseGogOwnedResponse(data: unknown): boolean | null {
  const owned = asRecord(data)?.owned;
  return Array.isArray(owned) ? true : null;
}

export const gogAdapter: StoreAdapter = {
  id: 'gog',

  async fetchFeed(ctx: StoreContext): Promise<StoreFeed> {
    let response: Response;
    try {
      response = await request(ctx.fetch, GOG_HOME_URL, { headers: { Accept: 'text/html,application/xhtml+xml' } });
    } catch {
      throw new Error('GOG did not answer.');
    }
    if (!response.ok) throw new Error(`GOG's homepage answered HTTP ${response.status}.`);
    const game = parseGogGiveaway(await response.text(), ctx.now);
    if (!game) return { games: [] };

    let login: StoreLogin | undefined;
    try {
      const status = await request(ctx.fetch, GOG_STATUS_URL, { headers: { Accept: 'application/json' } });
      if (status.status === 401 || status.status === 403) {
        login = 'signed_out';
      } else if (status.status === 404) {
        login = undefined;
      } else if (status.ok) {
        login = 'connected';
        try {
          const data = asRecord(await status.json());
          if (data?.isClaimed === true) game.inLibrary = true;
        } catch {
          // The giveaway stays listed even if its status payload cannot be read.
        }
      }
    } catch {
      login = undefined;
    }
    return { games: [game], ...(login ? { login } : {}) };
  },

  async claim(game: Game, ctx: StoreContext): Promise<ClaimOutcome> {
    if (!game.claimId) return { kind: 'failed', message: 'This GOG giveaway has no product address.' };
    let response: Response;
    try {
      response = await request(ctx.fetch, GOG_CLAIM_URL, {
        method: 'GET',
        headers: { Accept: 'application/json', Referer: GOG_HOME_URL, Origin: 'https://www.gog.com' },
      });
    } catch {
      return { kind: 'failed', message: 'GOG did not answer the claim request.' };
    }

    let finalPath = '';
    try {
      finalPath = new URL(response.url).pathname;
    } catch {
      finalPath = '';
    }
    if (response.status === 401 || response.status === 403 || /login/.test(finalPath)) {
      return { kind: 'signed_out', message: 'GOG is not signed in.' };
    }
    if (!response.ok) return { kind: 'failed', message: `GOG answered HTTP ${response.status}.` };

    const text = (await response.text()).trim();
    if (!text) return { kind: 'claimed' };
    let record: Record<string, unknown> | null = null;
    try {
      record = asRecord(JSON.parse(text));
    } catch {
      return { kind: 'failed', message: "GOG's claim answer could not be read." };
    }
    if (record && Object.keys(record).length === 0) return { kind: 'claimed' };
    const message = readString(record, ['message']);
    if (/already\s+claimed/i.test(message)) {
      return { kind: 'already_claimed', message: 'This giveaway is already in your GOG library.' };
    }
    return { kind: 'failed', message: message ? `GOG: ${message.slice(0, 160)}` : 'GOG did not confirm the claim.' };
  },

  async checkLogin(ctx: StoreContext): Promise<{ login: StoreLogin; note?: string }> {
    try {
      const response = await request(ctx.fetch, GOG_OWNED_URL, { headers: { Accept: 'application/json' } });
      if (response.status === 401 || response.status === 403) return { login: 'signed_out' };
      if (!response.ok) return { login: 'unknown' };
      const contentType = response.headers.get('content-type') ?? '';
      if (!/json/i.test(contentType)) return { login: 'signed_out' };
      const data: unknown = await response.json();
      return parseGogOwnedResponse(data) ? { login: 'connected' } : { login: 'signed_out' };
    } catch {
      return { login: 'unknown' };
    }
  },
};
