import { parse } from 'node-html-parser';
import type { ClaimOutcome, Game, StoreFeed, StoreLogin } from '../../shared/types';
import type { StoreAdapter, StoreContext } from './types';
import { isoOrUndefined, mapLimit, plainText, request } from './util';

export const STEAM_ORIGIN = 'https://store.steampowered.com';
export const STEAM_SEARCH_URL =
  `${STEAM_ORIGIN}/search/?sort_by=Price_ASC&maxprice=free&category1=998&specials=1&ndl=1&l=english`;
export const STEAM_FREE_LICENSE_URL = `${STEAM_ORIGIN}/freelicense/addfreelicense/`;
const STEAM_USERDATA_URL = `${STEAM_ORIGIN}/dynamicstore/userdata/?l=english`;

export interface SteamSearchRow {
  appId: number;
  title: string;
  url: string;
  image?: string;
}

export interface SteamSearchResult {
  rows: SteamSearchRow[];
  login?: StoreLogin;
  country: string;
}

export interface SteamStorePage {
  claimId: string;
  fields: Record<string, string>;
  blockText: string;
}

export function parseSteamLoginHtml(html: string): StoreLogin | undefined {
  const root = parse(html);
  const actions = root.querySelector('#global_actions');
  if (!actions) return undefined;
  return root.querySelector('#account_pulldown') ? 'connected' : 'signed_out';
}

export function steamAppIdFromUrl(rawUrl: string): number | null {
  try {
    const match = /\/app\/(\d+)(?:\/|$)/.exec(new URL(rawUrl).pathname);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

export function parseSteamSearch(html: string): SteamSearchResult {
  const root = parse(html);
  const container = root.querySelector('div#search_result_container');
  if (!container) throw new Error("Steam's search page has an unexpected format.");

  const login = parseSteamLoginHtml(html);
  const countryMatch =
    /&quot;COUNTRY&quot;:&quot;([A-Z]{2})&quot;/.exec(html) ??
    /["']COUNTRY["']\s*:\s*["']([A-Z]{2})["']/.exec(html);
  const country = countryMatch?.[1] ?? 'US';

  const rows: SteamSearchRow[] = [];
  const seen = new Set<number>();
  for (const node of container.querySelectorAll('a.search_result_row')) {
    const href = node.getAttribute('href') ?? '';
    if (!href) continue;
    let url: URL;
    try {
      url = new URL(href, STEAM_ORIGIN);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' || url.hostname !== 'store.steampowered.com') continue;
    const appId = Number(node.getAttribute('data-ds-appid')) || steamAppIdFromUrl(url.toString());
    if (!appId || !Number.isInteger(appId) || seen.has(appId)) continue;
    const title = plainText(node.querySelector('span.title')?.text ?? '', 240);
    if (!title) continue;

    const priceText = node.querySelector('[data-price-final]')?.getAttribute('data-price-final') ?? '';
    if (/^\d+$/.test(priceText) && Number(priceText) > 0) continue;

    const discountText = node.querySelector('.discount_pct')?.text?.trim() ?? '';
    const discountAttr =
      node.querySelector('.discount_block[data-discount]')?.getAttribute('data-discount') ??
      node.querySelector('[data-discount]')?.getAttribute('data-discount') ??
      '';
    if (discountText && !/-100\s*%/.test(discountText)) continue;
    if (!discountText && discountAttr && discountAttr !== '100') continue;

    const img = node.querySelector('img');
    const rawImage = img?.getAttribute('src')?.trim() || img?.getAttribute('data-src')?.trim() || '';
    let image: string | undefined;
    if (rawImage) {
      try {
        const imageUrl = new URL(rawImage, STEAM_ORIGIN);
        if (imageUrl.protocol === 'https:') image = imageUrl.toString();
      } catch {
        image = undefined;
      }
    }

    seen.add(appId);
    rows.push({
      appId,
      title,
      url: `${STEAM_ORIGIN}/app/${appId}/`,
      ...(image ? { image } : {}),
    });
  }
  return { rows, login, country };
}

/**
 * Reads a Steam game page and returns the package id and form fields of the free-to-keep
 * offer. Only a form that posts to Steam's own /freelicense/ endpoint and sits beside a
 * -100% discount is accepted. A paid package is never returned.
 */
export function parseSteamStorePage(html: string): SteamStorePage | null {
  const root = parse(html);
  for (const block of root.querySelectorAll('div.game_area_purchase_game')) {
    const blockText = block.text.replace(/\s+/g, ' ').trim();
    if (!/-100\s*%/.test(blockText)) continue;
    for (const form of block.querySelectorAll('form')) {
      const action = form.getAttribute('action') ?? '';
      let actionUrl: URL;
      try {
        actionUrl = new URL(action, STEAM_ORIGIN);
      } catch {
        continue;
      }
      if (actionUrl.origin !== STEAM_ORIGIN) continue;
      if (actionUrl.pathname.replace(/\/+$/, '') !== '/freelicense/addfreelicense') continue;

      const fields: Record<string, string> = {};
      for (const input of form.querySelectorAll('input')) {
        const name = input.getAttribute('name');
        if (!name || Object.keys(fields).length >= 20) continue;
        fields[name] = input.getAttribute('value') ?? '';
      }
      const claimId = fields.subid ?? '';
      if (!/^\d+$/.test(claimId) || !fields.sessionid) continue;

      const addLink = block.querySelector('a[href*="addToCart"]')?.getAttribute('href') ?? '';
      const linkMatch = /addToCart\(\s*(\d+)\s*\)/i.exec(addLink);
      if (linkMatch && linkMatch[1] !== claimId) continue;

      return { claimId, fields, blockText };
    }
  }
  return null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Steam writes the end of a free-to-keep offer in the buyer's local time zone, for example
 * "Free to keep when you get it before Dec 20 @ 8:00am." Missing or unusual text is fine.
 */
export function parseSteamEndDate(blockText: string, now: Date = new Date()): string | undefined {
  const match =
    /Free to keep when you get it before\s+([A-Za-z]{3,9})\s+(\d{1,2})(?:\s*@\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm))?/i.exec(blockText);
  if (!match) return undefined;
  const month = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase());
  const day = Number(match[2]);
  if (month < 0 || day < 1 || day > 31) return undefined;
  let hour = match[3] ? Number(match[3]) : 23;
  const minute = match[4] ? Number(match[4]) : match[3] ? 0 : 59;
  if (match[5]) {
    const meridiem = match[5].toLowerCase();
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (meridiem === 'pm' ? 12 : 0);
  } else if (match[3] && (hour < 0 || hour > 23)) {
    return undefined;
  }
  const date = new Date(now.getFullYear(), month, day, hour, minute, 0, 0);
  if (!Number.isFinite(date.getTime())) return undefined;
  // A December offer seen in January belongs to the next year.
  if (date.getTime() < now.getTime() - 36 * 60 * 60_000) date.setFullYear(date.getFullYear() + 1);
  return date.toISOString();
}

export function parseSteamOwned(data: unknown): { apps: Set<number>; packages: Set<number> } | null {
  const root = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const apps = root?.rgOwnedApps;
  if (!Array.isArray(apps) || !apps.every((id) => typeof id === 'number')) return null;
  const packages = Array.isArray(root?.rgOwnedPackages) ? root.rgOwnedPackages.filter((id): id is number => typeof id === 'number') : [];
  return { apps: new Set(apps), packages: new Set(packages) };
}

export function parseSteamRating(data: unknown): number | null | undefined {
  const root = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  if (root?.success !== 1) return undefined;
  const summary = root.query_summary && typeof root.query_summary === 'object'
    ? (root.query_summary as Record<string, unknown>)
    : null;
  const total = typeof summary?.total_reviews === 'number' ? summary.total_reviews : 0;
  const positive = typeof summary?.total_positive === 'number' ? summary.total_positive : 0;
  if (total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((positive / total) * 100)));
}

async function fetchSteamRating(ctx: StoreContext, appId: number): Promise<number | null | undefined> {
  try {
    const response = await request(
      ctx.fetch,
      `${STEAM_ORIGIN}/appreviews/${appId}?json=1&language=all&purchase_type=all&num_per_page=0`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) return undefined;
    return parseSteamRating(await response.json());
  } catch {
    return undefined;
  }
}

async function fetchSteamOwned(ctx: StoreContext): Promise<{ apps: Set<number>; packages: Set<number> } | null> {
  try {
    const response = await request(ctx.fetch, STEAM_USERDATA_URL, { headers: { Accept: 'application/json' } });
    if (!response.ok) return null;
    return parseSteamOwned(await response.json());
  } catch {
    return null;
  }
}

export const steamAdapter: StoreAdapter = {
  id: 'steam',

  async fetchFeed(ctx: StoreContext): Promise<StoreFeed> {
    const searchResponse = await request(ctx.fetch, STEAM_SEARCH_URL, {
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
    if (!searchResponse.ok) throw new Error(`Steam's search page answered HTTP ${searchResponse.status}.`);
    const search = parseSteamSearch(await searchResponse.text());

    const owned = search.login === 'connected' ? await fetchSteamOwned(ctx) : null;
    const candidates = search.rows.slice(0, 40);
    const minRating = ctx.steamMinRating ?? null;

    const games = await mapLimit(candidates, 3, async (row): Promise<Game | null> => {
      const ownedByApp = owned?.apps.has(row.appId) === true;
      let rating: number | null | undefined;
      // Owned games keep their review score on the card; the rating rule below never skips them.
      if (minRating !== null) rating = await fetchSteamRating(ctx, row.appId);

      let claimId: string | undefined;
      let endsAt: string | undefined;
      let inLibrary = ownedByApp;

      if (!ownedByApp) {
        const pageUrl = `${STEAM_ORIGIN}/app/${row.appId}/?l=english`;
        let pageResponse: Response;
        try {
          pageResponse = await request(ctx.fetch, pageUrl, { headers: { Accept: 'text/html,application/xhtml+xml' } });
        } catch {
          return null;
        }
        if (!pageResponse.ok) return null;
        try {
          if (new URL(pageResponse.url).pathname.startsWith('/agecheck')) return null;
        } catch {
          // An unusual final URL is checked by the page parser below.
        }
        const html = await pageResponse.text();
        const page = parseSteamStorePage(html);
        if (!page) return null;
        claimId = page.claimId;
        endsAt = parseSteamEndDate(page.blockText, ctx.now);
        if (owned?.packages.has(Number(claimId))) inLibrary = true;
      }

      const game: Game = {
        id: `steam:${row.appId}`,
        store: 'steam',
        title: row.title,
        url: row.url,
        upcoming: false,
      };
      if (row.image) game.image = row.image;
      if (claimId) game.claimId = claimId;
      if (endsAt) game.endsAt = endsAt;
      if (inLibrary) game.inLibrary = true;
      if (rating !== undefined) game.rating = rating;

      if (minRating !== null && rating !== undefined && !inLibrary) {
        if (rating === null) {
          game.skipped = true;
          game.skipReason = 'No reviews yet';
        } else if (rating < minRating) {
          game.skipped = true;
          game.skipReason = `Rated ${rating}% positive`;
        }
      }
      return game;
    });

    const result = games.filter((game): game is Game => game !== null);
    result.sort((a, b) => a.title.localeCompare(b.title));
    return {
      games: result,
      ...(search.login ? { login: search.login } : {}),
    };
  },

  async claim(game: Game, ctx: StoreContext): Promise<ClaimOutcome> {
    const claimId = game.claimId ?? '';
    const appId = steamAppIdFromUrl(game.url);
    if (!/^\d+$/.test(claimId) || appId === null) {
      return { kind: 'failed', message: 'This game has no free Steam package to claim.' };
    }

    const pageUrl = `${STEAM_ORIGIN}/app/${appId}/?l=english`;
    let pageResponse: Response;
    try {
      pageResponse = await request(ctx.fetch, pageUrl, { headers: { Accept: 'text/html,application/xhtml+xml' } });
    } catch {
      return { kind: 'failed', message: 'Steam did not answer.' };
    }
    if (!pageResponse.ok) return { kind: 'failed', message: `Steam answered HTTP ${pageResponse.status}.` };
    try {
      const pagePath = new URL(pageResponse.url).pathname;
      if (pagePath.startsWith('/login')) return { kind: 'signed_out', message: 'Steam is not signed in.' };
      if (pagePath.startsWith('/agecheck')) {
        return { kind: 'failed', message: 'Steam asked for an age check before showing this game.' };
      }
    } catch {
      // Unusual final URL is handled by the page parser below.
    }
    const page = parseSteamStorePage(await pageResponse.text());
    if (!page || page.claimId !== claimId) {
      return { kind: 'failed', message: 'The free offer is no longer on this Steam page.' };
    }

    const body = new URLSearchParams();
    for (const [name, value] of Object.entries(page.fields)) body.set(name, value);
    body.set('action', 'add_to_cart');
    body.set('subid', claimId);

    let response: Response;
    try {
      response = await request(ctx.fetch, STEAM_FREE_LICENSE_URL, {
        method: 'POST',
        headers: {
          Accept: '*/*',
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: STEAM_ORIGIN,
          Referer: pageUrl,
        },
        body: body.toString(),
      });
    } catch {
      return { kind: 'failed', message: 'Steam did not answer the claim request.' };
    }

    let finalPath = '';
    try {
      finalPath = new URL(response.url).pathname;
    } catch {
      finalPath = '';
    }
    if (response.status === 401 || finalPath.startsWith('/login')) {
      return { kind: 'signed_out', message: 'Steam is not signed in.' };
    }

    const text = await response.text();
    let json: unknown;
    let isJson = false;
    try {
      json = JSON.parse(text);
      isJson = true;
    } catch {
      isJson = false;
    }
    const parsed = isJson && json && typeof json === 'object' && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : null;
    const detail = parsed?.purchaseresultdetail;
    const success = parsed?.success;
    const resultCode = detail ?? success;
    if (resultCode === 9 || resultCode === '9') {
      return { kind: 'already_claimed', message: 'This game is already in your Steam library.' };
    }
    if (response.status === 403) return { kind: 'failed', message: 'Steam refused the claim request (HTTP 403).' };
    if (!response.ok) return { kind: 'failed', message: `Steam answered HTTP ${response.status}.` };
    if (!isJson) {
      return { kind: 'failed', message: "Steam's claim answer could not be read." };
    }
    if (Array.isArray(json) && json.length === 0) return { kind: 'claimed' };
    if (detail === 0 || detail === '0') return { kind: 'claimed' };
    if (detail === undefined && (success === 1 || success === '1' || success === true)) {
      return { kind: 'claimed' };
    }
    return { kind: 'failed', message: 'Steam did not confirm the claim.' };
  },

  async checkLogin(ctx: StoreContext): Promise<{ login: StoreLogin; note?: string }> {
    try {
      const response = await request(ctx.fetch, `${STEAM_ORIGIN}/?l=english`, {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      if (!response.ok) return { login: 'unknown' };
      const login = parseSteamLoginHtml(await response.text());
      return login ? { login } : { login: 'unknown' };
    } catch {
      return { login: 'unknown' };
    }
  },
};
