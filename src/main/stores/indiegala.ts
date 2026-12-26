import { parse } from 'node-html-parser';
import type { ClaimOutcome, Game, StoreFeed, StoreLogin } from '../../shared/types';
import type { StoreAdapter, StoreContext } from './types';
import { plainText, request } from './util';

export const INDIEGALA_FREEBIES_URL = 'https://freebies.indiegala.com/';
const PRODUCT_ID_RE = /\/imgs\/devs\/freebies\/products\/([0-9a-f-]{36})\//i;

export function parseIndieGalaCsrfToken(html: string): string {
  const root = parse(html);
  const input = root.querySelector('input[name="csrfmiddlewaretoken"]');
  return input?.getAttribute('value')?.trim() ?? '';
}

export function extractIndieGalaProductId(source: string): string | null {
  const match = PRODUCT_ID_RE.exec(source);
  return match ? match[1] : null;
}

function slugFromHref(href: string): { slug: string; url: string } | null {
  try {
    const url = new URL(href, INDIEGALA_FREEBIES_URL);
    if (url.protocol !== 'https:' || url.hostname !== 'freebies.indiegala.com') return null;
    const slug = url.pathname.replace(/^\/+|\/+$/g, '');
    if (!slug || slug.includes('/')) return null;
    return { slug, url: `${url.origin}/${slug}` };
  } catch {
    return null;
  }
}

export function parseIndieGalaLogin(html: string): StoreLogin {
  const root = parse(html);
  const userContainer = root.querySelector('.header-top-user');
  if (userContainer) return userContainer.querySelector('.header-top-notlogged') ? 'signed_out' : 'connected';
  if (root.querySelector('#main-menu-user > .logged')) return 'connected';
  return 'unknown';
}

export function parseIndieGalaFreebies(html: string): Game[] {
  const root = parse(html);
  const games: Game[] = [];
  const seen = new Set<string>();

  for (const card of root.querySelectorAll('.products-col-inner')) {
    const href = card.querySelector('a.fit-click')?.getAttribute('href') ?? '';
    const resolved = slugFromHref(href);
    if (!resolved) continue;
    const title = plainText(card.querySelector('.product-title')?.text ?? '', 240);
    if (!title) continue;
    const img = card.querySelector('img');
    const image = (img?.getAttribute('data-img-src') ?? img?.getAttribute('src') ?? '').trim();
    const productId = (image ? extractIndieGalaProductId(image) : null) ?? extractIndieGalaProductId(card.innerHTML);
    if (!productId) continue;
    const id = `indiegala:${resolved.slug}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const game: Game = {
      id,
      store: 'indiegala',
      title,
      url: resolved.url,
      upcoming: false,
      claimId: productId,
    };
    if (/^https:\/\//.test(image)) game.image = image;
    games.push(game);
  }
  return games;
}

export function parseIndieGalaClaimResponse(data: unknown): ClaimOutcome {
  const status = data && typeof data === 'object' ? (data as Record<string, unknown>).status : undefined;
  if (status === 'ok') return { kind: 'claimed' };
  if (status === 'added') return { kind: 'already_claimed', message: 'This freebie is already in your IndieGala library.' };
  if (status === 'login') return { kind: 'signed_out', message: 'IndieGala is not signed in.' };
  return { kind: 'failed', message: 'IndieGala did not confirm the claim.' };
}

export const indieGalaAdapter: StoreAdapter = {
  id: 'indiegala',

  async fetchFeed(ctx: StoreContext): Promise<StoreFeed> {
    let response: Response;
    try {
      response = await request(ctx.fetch, INDIEGALA_FREEBIES_URL, {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
    } catch {
      throw new Error('IndieGala did not answer.');
    }
    if (response.status === 404) throw new Error('IndieGala’s freebies page is not available right now.');
    if (!response.ok) throw new Error(`IndieGala's freebies page answered HTTP ${response.status}.`);
    const html = await response.text();
    return { games: parseIndieGalaFreebies(html), login: parseIndieGalaLogin(html) };
  },

  async claim(game: Game, ctx: StoreContext): Promise<ClaimOutcome> {
    const slug = game.id.replace(/^indiegala:/, '');
    if (!slug || !game.claimId) return { kind: 'failed', message: 'This IndieGala freebie has no product address.' };
    const pageUrl = `https://freebies.indiegala.com/${encodeURIComponent(slug)}`;

    let pageResponse: Response;
    try {
      pageResponse = await request(ctx.fetch, pageUrl, { headers: { Accept: 'text/html,application/xhtml+xml' } });
    } catch {
      return { kind: 'failed', message: 'IndieGala did not answer.' };
    }
    if (!pageResponse.ok) return { kind: 'failed', message: `IndieGala's product page answered HTTP ${pageResponse.status}.` };
    try {
      if (/\/login(\/|$)/i.test(new URL(pageResponse.url).pathname)) {
        return { kind: 'signed_out', message: 'IndieGala is not signed in.' };
      }
    } catch {
      // Unusual final URL is handled by the HTML checks below.
    }
    const html = await pageResponse.text();
    if (parseIndieGalaLogin(html) === 'signed_out') {
      return { kind: 'signed_out', message: 'IndieGala is not signed in.' };
    }
    const csrfToken = parseIndieGalaCsrfToken(html);
    if (!csrfToken) return { kind: 'failed', message: "IndieGala's product page has changed." };
    const productId = extractIndieGalaProductId(html) ?? game.claimId;

    const endpoint =
      `https://freebies.indiegala.com/developers/ajax/add-to-library/${encodeURIComponent(productId)}/` +
      `${encodeURIComponent(slug)}/freebies`;

    let response: Response;
    try {
      response = await request(ctx.fetch, endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/plain, */*',
          'X-CSRFToken': csrfToken,
          'X-CSRF-Token': csrfToken,
          'X-Requested-With': 'XMLHttpRequest',
          Origin: 'https://freebies.indiegala.com',
          Referer: pageUrl,
        },
      });
    } catch {
      return { kind: 'failed', message: 'IndieGala did not answer the claim request.' };
    }
    if (response.status === 401 || response.status === 403) {
      return { kind: 'signed_out', message: 'IndieGala is not signed in.' };
    }
    if (!response.ok) return { kind: 'failed', message: `IndieGala answered HTTP ${response.status}.` };
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      return { kind: 'failed', message: "IndieGala's claim answer could not be read." };
    }
    return parseIndieGalaClaimResponse(data);
  },

  async checkLogin(ctx: StoreContext): Promise<{ login: StoreLogin; note?: string }> {
    try {
      const response = await request(ctx.fetch, INDIEGALA_FREEBIES_URL, {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      if (!response.ok) return { login: 'unknown' };
      return { login: parseIndieGalaLogin(await response.text()) };
    } catch {
      return { login: 'unknown' };
    }
  },
};
