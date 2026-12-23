import type { ClaimOutcome, Game, StoreFeed, StoreLogin } from '../../shared/types';
import type { StoreAdapter, StoreContext } from './types';
import { asRecord, isoOrUndefined, plainText, request } from './util';

export const EPIC_FEED_URL =
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US';
export const EPIC_PRODUCT_BASE = 'https://store.epicgames.com/en-US';
export const EPIC_FREE_GAMES_URL = 'https://store.epicgames.com/en-US/free-games';

interface PromoWindow {
  start?: string;
  end?: string;
}

function readWindow(group: unknown, now: Date, mode: 'current' | 'upcoming'): PromoWindow | null {
  const groups = Array.isArray(group) ? group : [];
  for (const rawGroup of groups) {
    const groupRecord = asRecord(rawGroup);
    const offers = Array.isArray(groupRecord?.promotionalOffers) ? groupRecord.promotionalOffers : [];
    for (const rawOffer of offers) {
      const offer = asRecord(rawOffer);
      if (!offer) continue;
      const discount = asRecord(offer.discountSetting);
      if (discount?.discountPercentage !== 0) continue;
      const startIso = isoOrUndefined(typeof offer.startDate === 'string' ? offer.startDate : undefined);
      const endIso = isoOrUndefined(typeof offer.endDate === 'string' ? offer.endDate : undefined);
      if (!startIso || !endIso) continue;
      const start = Date.parse(startIso);
      const end = Date.parse(endIso);
      if (mode === 'current' && start <= now.getTime() && now.getTime() < end) return { start: startIso, end: endIso };
      if (mode === 'upcoming' && start > now.getTime()) return { start: startIso, end: endIso };
    }
  }
  return null;
}

function normalizeSlug(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return '';
  // Older product slugs can end in "/home"; the actual store page uses the first segment.
  return trimmed.split('/')[0] ?? '';
}

export function resolveEpicSlug(element: Record<string, unknown>): string {
  const candidates: unknown[] = [];
  const catalogNs = asRecord(element.catalogNs);
  if (Array.isArray(catalogNs?.mappings)) {
    for (const mapping of catalogNs.mappings) candidates.push(asRecord(mapping)?.pageSlug);
  }
  if (Array.isArray(element.offerMappings)) {
    for (const mapping of element.offerMappings) candidates.push(asRecord(mapping)?.pageSlug);
  }
  candidates.push(element.productSlug);
  for (const candidate of candidates) {
    const slug = normalizeSlug(candidate);
    if (slug) return slug;
  }
  return '';
}

function pickImage(element: Record<string, unknown>): string | undefined {
  const images = Array.isArray(element.keyImages) ? element.keyImages : [];
  const typed = images.map(asRecord).filter((image): image is Record<string, unknown> => image !== null);
  const selected =
    typed.find((image) => image.type === 'OfferImageWide') ??
    typed.find((image) => image.type === 'Thumbnail') ??
    typed[0];
  const url = typeof selected?.url === 'string' ? selected.url : '';
  return /^https:\/\//.test(url) ? url : undefined;
}

/**
 * Reads Epic's public promotions feed. Only offers whose active or upcoming promotion is
 * 100% off are returned. This does not claim or reserve anything.
 */
export function parseEpicFeed(payload: unknown, now: Date = new Date()): Game[] {
  const root = asRecord(payload);
  const catalog = asRecord(asRecord(root?.data)?.Catalog);
  const searchStore = asRecord(catalog?.searchStore);
  const elements = searchStore?.elements;
  if (!Array.isArray(elements)) throw new Error("Epic's response has an unexpected format.");

  const current: Game[] = [];
  const upcoming: Game[] = [];
  const seen = new Set<string>();
  const currentTitles = new Set<string>();

  for (const raw of elements) {
    const element = asRecord(raw);
    if (!element) continue;
    const title = typeof element.title === 'string' ? element.title.trim() : '';
    if (!title) continue;
    const price = asRecord(asRecord(element.price)?.totalPrice);
    if (!price || price.discountPrice !== 0) continue;
    const promotions = asRecord(element.promotions);
    const active = readWindow(promotions?.promotionalOffers, now, 'current');
    if (!active) continue;
    const slug = resolveEpicSlug(element);
    const categories = Array.isArray(element.categories) ? element.categories : [];
    const isBundle = categories.some((category) => asRecord(category)?.path === 'bundles');
    const path = isBundle ? 'bundle' : 'p';
    const offerId = typeof element.id === 'string' ? element.id : '';
    const id = slug ? `epic:${path}/${slug}` : offerId ? `epic:offer/${offerId}` : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    currentTitles.add(title);

    const game: Game = {
      id,
      store: 'epic',
      title,
      url: slug ? `${EPIC_PRODUCT_BASE}/${path}/${slug}` : EPIC_FREE_GAMES_URL,
      upcoming: false,
      startAt: active.start,
      endsAt: active.end,
    };
    const description = plainText(typeof element.description === 'string' ? element.description : '', 280);
    if (description && description.toLowerCase() !== title.toLowerCase()) game.description = description;
    const image = pickImage(element);
    if (image) game.image = image;
    if (slug) game.claimId = id.replace(/^epic:(p|bundle)\//, '');
    current.push(game);
  }

  for (const raw of elements) {
    const element = asRecord(raw);
    if (!element) continue;
    const title = typeof element.title === 'string' ? element.title.trim() : '';
    if (!title || currentTitles.has(title)) continue;
    const price = asRecord(asRecord(element.price)?.totalPrice);
    if (!price || price.discountPrice !== 0) continue;
    const promotions = asRecord(element.promotions);
    const next = readWindow(promotions?.upcomingPromotionalOffers, now, 'upcoming');
    if (!next) continue;
    const slug = resolveEpicSlug(element);
    const categories = Array.isArray(element.categories) ? element.categories : [];
    const isBundle = categories.some((category) => asRecord(category)?.path === 'bundles');
    const path = isBundle ? 'bundle' : 'p';
    const offerId = typeof element.id === 'string' ? element.id : '';
    const id = slug ? `epic:${path}/${slug}` : offerId ? `epic:offer/${offerId}` : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const game: Game = {
      id,
      store: 'epic',
      title,
      url: slug ? `${EPIC_PRODUCT_BASE}/${path}/${slug}` : EPIC_FREE_GAMES_URL,
      upcoming: true,
      startAt: next.start,
      endsAt: next.end,
    };
    const image = pickImage(element);
    if (image) game.image = image;
    upcoming.push(game);
  }

  current.sort((a, b) => Date.parse(a.endsAt ?? '') - Date.parse(b.endsAt ?? '') || a.title.localeCompare(b.title));
  upcoming.sort((a, b) => Date.parse(a.startAt ?? '') - Date.parse(b.startAt ?? '') || a.title.localeCompare(b.title));
  return [...current, ...upcoming];
}

export function parseEpicLoginHtml(html: string): StoreLogin {
  const match = /isloggedin=["'](true|false)["']/i.exec(html);
  if (!match) return 'unknown';
  return match[1].toLowerCase() === 'true' ? 'connected' : 'signed_out';
}

export const epicAdapter: StoreAdapter = {
  id: 'epic',

  async fetchFeed(ctx: StoreContext): Promise<StoreFeed> {
    const response = await request(ctx.fetch, EPIC_FEED_URL, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Epic's free games feed answered HTTP ${response.status}.`);
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error("Epic's response was not valid JSON.");
    }
    return { games: parseEpicFeed(payload, ctx.now) };
  },

  async claim(_game: Game, _ctx: StoreContext): Promise<ClaimOutcome> {
    // Epic claims run in an isolated browser window, not through this API adapter.
    return { kind: 'failed', message: 'Epic claims must use the store window.' };
  },

  async checkLogin(ctx: StoreContext): Promise<{ login: StoreLogin; note?: string }> {
    try {
      const response = await request(ctx.fetch, 'https://store.epicgames.com/en-US/', {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      if (!response.ok) return { login: 'unknown' };
      return { login: parseEpicLoginHtml(await response.text()) };
    } catch {
      return { login: 'unknown' };
    }
  },
};
