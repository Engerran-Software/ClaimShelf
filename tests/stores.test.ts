import { describe, expect, it } from 'vitest';
import { parseEpicFeed, resolveEpicSlug } from '../src/main/stores/epic';
import {
  parseSteamEndDate,
  parseSteamLoginHtml,
  parseSteamOwned,
  parseSteamRating,
  parseSteamSearch,
  parseSteamStorePage,
  steamAdapter,
} from '../src/main/stores/steam';
import { gogAdapter, parseGogGiveaway } from '../src/main/stores/gog';
import {
  parseIndieGalaClaimResponse,
  parseIndieGalaCsrfToken,
  parseIndieGalaFreebies,
  parseIndieGalaLogin,
  indieGalaAdapter,
} from '../src/main/stores/indiegala';
import type { Game } from '../src/shared/types';

const NOW = new Date('2026-12-20T12:00:00.000Z');

function epicElement(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Test Game',
    id: 'offer-1',
    description: '<p>A <b>great</b> game.</p>',
    productSlug: 'test-game/home',
    catalogNs: { mappings: [{ pageSlug: 'test-game' }] },
    categories: [{ path: 'games' }],
    keyImages: [
      { type: 'Thumbnail', url: 'https://cdn.example/thumb.jpg' },
      { type: 'OfferImageWide', url: 'https://cdn.example/wide.jpg' },
    ],
    price: { totalPrice: { discountPrice: 0, originalPrice: 1999 } },
    promotions: {
      promotionalOffers: [
        { promotionalOffers: [{ startDate: '2026-12-19T16:00:00.000Z', endDate: '2026-12-21T16:00:00.000Z', discountSetting: { discountPercentage: 0 } }] },
      ],
    },
    ...overrides,
  };
}

describe('Epic feed', () => {
  it('reads current and upcoming free games and skips paid ones', () => {
    const payload = {
      data: {
        Catalog: {
          searchStore: {
            elements: [
              epicElement(),
              epicElement({ title: 'Upcoming Game', id: 'offer-2', productSlug: 'upcoming-game', catalogNs: { mappings: [] }, promotions: { upcomingPromotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-21T16:00:00.000Z', endDate: '2026-12-28T16:00:00.000Z', discountSetting: { discountPercentage: 0 } }] }] } }),
              epicElement({ title: 'Paid Game', id: 'offer-3', price: { totalPrice: { discountPrice: 499, originalPrice: 1999 } } }),
              epicElement({ title: 'Old Game', id: 'offer-4', promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-10T16:00:00.000Z', endDate: '2026-12-15T16:00:00.000Z', discountSetting: { discountPercentage: 0 } }] }] } }),
            ],
          },
        },
      },
    };
    const games = parseEpicFeed(payload, NOW);
    expect(games.map((game) => game.title)).toEqual(['Test Game', 'Upcoming Game']);
    const current = games[0];
    expect(current).toMatchObject({
      id: 'epic:p/test-game',
      store: 'epic',
      url: 'https://store.epicgames.com/en-US/p/test-game',
      upcoming: false,
      description: 'A great game.',
      image: 'https://cdn.example/wide.jpg',
      claimId: 'test-game',
    });
    expect(games[1]).toMatchObject({ id: 'epic:p/upcoming-game', upcoming: true });
  });

  it('does not list the same title twice during a changeover', () => {
    const payload = {
      data: { Catalog: { searchStore: { elements: [
        epicElement({ title: 'Same Game' }),
        epicElement({ title: 'Same Game', id: 'offer-2', productSlug: 'same-game-next', catalogNs: { mappings: [] }, promotions: { upcomingPromotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-21T16:00:00.000Z', endDate: '2026-12-28T16:00:00.000Z', discountSetting: { discountPercentage: 0 } }] }] } }),
      ] } } },
    };
    expect(parseEpicFeed(payload, NOW)).toHaveLength(1);
  });

  it('keeps upcoming free games even when their current discountPrice is non-zero', () => {
    const payload = {
      data: {
        Catalog: {
          searchStore: {
            elements: [
              epicElement({
                title: 'Future Free Game',
                id: 'offer-upcoming',
                productSlug: 'future-free-game',
                catalogNs: { mappings: [] },
                price: { totalPrice: { discountPrice: 1999, originalPrice: 1999 } },
                promotions: {
                  upcomingPromotionalOffers: [
                    { promotionalOffers: [{ startDate: '2026-12-21T16:00:00.000Z', endDate: '2026-12-28T16:00:00.000Z', discountSetting: { discountPercentage: 0 } }] },
                  ],
                },
              }),
            ],
          },
        },
      },
    };
    const games = parseEpicFeed(payload, NOW);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ title: 'Future Free Game', upcoming: true });
  });

  it('throws a clear error for a changed payload', () => {
    expect(() => parseEpicFeed({ data: {} }, NOW)).toThrow(/unexpected format/i);
  });

  it('prefers page mappings over a product slug', () => {
    expect(resolveEpicSlug({ productSlug: 'legacy/home', catalogNs: { mappings: [{ pageSlug: 'new-slug' }] } })).toBe('new-slug');
    expect(resolveEpicSlug({ productSlug: 'legacy/home' })).toBe('legacy');
  });
});

const STEAM_SEARCH = `<!doctype html><html><body>
<div id="global_actions"><div id="account_pulldown">Account</div></div>
<script>var config = {"COUNTRY":"DE"};</script>
<div id="search_result_container">
  <a class="search_result_row" href="https://store.steampowered.com/app/100/Test_Game/?snr=1" data-ds-appid="100">
    <img src="https://cdn.example/100.jpg"><span class="title">Test Game</span>
    <div class="discount_block" data-discount="100"><div class="discount_pct">-100%</div></div>
    <div class="search_price_discount_combined" data-price-final="0"></div>
  </a>
  <a class="search_result_row" href="https://store.steampowered.com/app/101/Half_Off/" data-ds-appid="101">
    <img src="https://cdn.example/101.jpg"><span class="title">Half Off</span>
    <div class="discount_block" data-discount="50"><div class="discount_pct">-50%</div></div>
    <div class="search_price_discount_combined" data-price-final="999"></div>
  </a>
  <a class="search_result_row" href="https://store.steampowered.com/app/102/Free_But_Other/" data-ds-appid="102">
    <img src="https://cdn.example/102.jpg"><span class="title">Free But Other</span>
    <div class="discount_block" data-discount="100"><div class="discount_pct">-100%</div></div>
    <div class="search_price_discount_combined" data-price-final="12999"></div>
  </a>
</div></body></html>`;

function steamFreePage(subid = '555') {
  return `<html><body><div class="game_area_purchase_game">
    <form name="add_to_cart_${subid}" action="https://store.steampowered.com/freelicense/addfreelicense/" method="POST">
      <input type="hidden" name="snr" value="1_5_9__403">
      <input type="hidden" name="action" value="add_to_cart">
      <input type="hidden" name="sessionid" value="abc123">
      <input type="hidden" name="subid" value="${subid}">
    </form>
    <h2 class="title">Get Test Game</h2>
    <p class="game_purchase_discount_quantity">Free to keep when you get it before Dec 20 @ 8:00am.</p>
    <div class="discount_pct">-100%</div>
    <a href="javascript:addToCart( ${subid});">Add to Account</a>
  </div></body></html>`;
}

const STEAM_PAID_PAGE = `<html><body><div class="game_area_purchase_game">
  <form name="add_to_cart_999" action="https://store.steampowered.com/cart/addtocart" method="POST">
    <input type="hidden" name="sessionid" value="abc123"><input type="hidden" name="subid" value="999">
  </form><div class="discount_pct">-50%</div>
</div></body></html>`;

describe('Steam parsing', () => {
  it('reads only rows with a free price and a 100% discount', () => {
    const result = parseSteamSearch(STEAM_SEARCH);
    expect(result.rows.map((row) => row.appId)).toEqual([100]);
    expect(result.login).toBe('connected');
    expect(result.country).toBe('DE');
    expect(result.rows[0].url).toBe('https://store.steampowered.com/app/100/');
  });

  it('reports login state only with a rendered header', () => {
    expect(parseSteamLoginHtml('<div id="global_actions"></div>')).toBe('signed_out');
    expect(parseSteamLoginHtml('<div id="global_actions"><div id="account_pulldown"></div></div>')).toBe('connected');
    expect(parseSteamLoginHtml('<html></html>')).toBeUndefined();
  });

  it('reads the free license form and never accepts a paid package form', () => {
    const page = parseSteamStorePage(steamFreePage());
    expect(page?.claimId).toBe('555');
    expect(page?.fields.sessionid).toBe('abc123');
    expect(parseSteamStorePage(STEAM_PAID_PAGE)).toBeNull();
  });

  it('rejects a free form that points at another origin or adds a mismatched link', () => {
    const otherOrigin = steamFreePage().replace('https://store.steampowered.com/freelicense/addfreelicense/', 'https://evil.example/freelicense/addfreelicense/');
    expect(parseSteamStorePage(otherOrigin)).toBeNull();
    const mismatch = steamFreePage().replace('addToCart( 555)', 'addToCart( 777)');
    expect(parseSteamStorePage(mismatch)).toBeNull();
  });

  it('reads the free-to-keep end date as local time', () => {
    const now = new Date(2026, 11, 20, 7, 0, 0);
    expect(parseSteamEndDate('Free to keep when you get it before Dec 20 @ 8:00am. Some limitations apply.', now))
      .toBe(new Date(2026, 11, 20, 8, 0, 0).toISOString());
    expect(parseSteamEndDate('Free to keep when you get it before Jan 2 @ 10:00am.', now))
      .toBe(new Date(2027, 0,2, 10, 0, 0).toISOString());
    expect(parseSteamEndDate('No offer text here', now)).toBeUndefined();
  });

  it('reads ownership and review scores', () => {
    expect(parseSteamOwned({ rgOwnedApps: [1, 2], rgOwnedPackages: [10] })).toMatchObject({ apps: new Set([1, 2]), packages: new Set([10]) });
    expect(parseSteamOwned({ rgOwnedApps: 'bad' })).toBeNull();
    expect(parseSteamRating({ success: 1, query_summary: { total_reviews: 100, total_positive: 81 } })).toBe(81);
    expect(parseSteamRating({ success: 1, query_summary: { total_reviews: 0, total_positive: 0 } })).toBeNull();
    expect(parseSteamRating({ success: 0 })).toBeUndefined();
  });

  it('posts the free license form and understands Steam result codes', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    let claimResponse = new Response('[]', { status: 200 });
    const fakeFetch = async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, init });
      if (url.includes('/app/100/')) return new Response(steamFreePage(), { status: 200 });
      return claimResponse;
    };
    const game: Game = { id: 'steam:100', store: 'steam', title: 'Test', url: 'https://store.steampowered.com/app/100/', upcoming: false, claimId: '555' };
    const ctx = { fetch: fakeFetch, now: NOW };

    expect(await steamAdapter.claim(game, ctx)).toEqual({ kind: 'claimed' });
    const claimCall = calls.find((call) => call.init?.method === 'POST');
    expect(claimCall?.url).toBe('https://store.steampowered.com/freelicense/addfreelicense/');
    expect(String(claimCall?.init?.body)).toContain('subid=555');
    expect(String(claimCall?.init?.body)).toContain('sessionid=abc123');

    claimResponse = new Response('{"purchaseresultdetail":9}', { status: 500 });
    expect((await steamAdapter.claim(game, ctx)).kind).toBe('already_claimed');

    claimResponse = new Response('{"success":1}', { status: 200 });
    expect((await steamAdapter.claim(game, ctx)).kind).toBe('claimed');

    claimResponse = new Response('{"success":0}', { status: 200 });
    expect((await steamAdapter.claim(game, ctx)).kind).toBe('failed');

    claimResponse = new Response('{"purchaseresultdetail":15}', { status: 200 });
    expect((await steamAdapter.claim(game, ctx)).kind).toBe('failed');

    claimResponse = new Response('<html>login</html>', { status: 200 });
    expect((await steamAdapter.claim(game, ctx)).kind).toBe('failed');

    claimResponse = new Response('', { status: 401 });
    expect((await steamAdapter.claim(game, ctx)).kind).toBe('signed_out');
  });

  it('keeps the review score on owned Steam games without applying the rating rule', async () => {
    const ratingCalls: string[] = [];
    const fakeFetch = async (url: string): Promise<Response> => {
      if (url.includes('/search/')) return new Response(STEAM_SEARCH, { status: 200 });
      if (url.includes('/dynamicstore/userdata/')) {
        return new Response(JSON.stringify({ rgOwnedApps: [100], rgOwnedPackages: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/appreviews/')) {
        ratingCalls.push(url);
        return new Response(JSON.stringify({ success: 1, query_summary: { total_reviews: 200, total_positive: 100 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(steamFreePage(), { status: 200 });
    };
    const feed = await steamAdapter.fetchFeed({ fetch: fakeFetch, now: NOW, steamMinRating: 80 });
    const game = feed.games.find((item) => item.id === 'steam:100');
    expect(ratingCalls.some((url) => url.includes('/appreviews/100'))).toBe(true);
    expect(game?.inLibrary).toBe(true);
    expect(game?.rating).toBe(50);
    expect(game?.skipped).toBeUndefined();
  });

  it('handles login and agecheck redirects during Steam claim', async () => {
    const game: Game = { id: 'steam:100', store: 'steam', title: 'Test', url: 'https://store.steampowered.com/app/100/', upcoming: false, claimId: '555' };
    const ctxLogin = {
      now: NOW,
      fetch: async () => {
        const res = new Response('<html></html>', { status: 200 });
        Object.defineProperty(res, 'url', { value: 'https://store.steampowered.com/login/' });
        return res;
      },
    };
    expect((await steamAdapter.claim(game, ctxLogin)).kind).toBe('signed_out');

    const ctxAge = {
      now: NOW,
      fetch: async () => {
        const res = new Response('<html></html>', { status: 200 });
        Object.defineProperty(res, 'url', { value: 'https://store.steampowered.com/agecheck/app/100/' });
        return res;
      },
    };
    const ageOutcome = await steamAdapter.claim(game, ctxAge);
    expect(ageOutcome.kind).toBe('failed');
    expect(ageOutcome.message).toMatch(/age check/i);
  });
});

function gogHtml(nowEnd = '2026-12-25T16:00:00.000Z') {
  const state = {
    '/content/v2/en-US/v1/pages/home': { body: { sections: [{ sectionType: 'HERO_SECTION', sectionId: 'hero' }, { sectionType: 'GIVEAWAY_SECTION', sectionId: 'give' }] } },
    '/content/v2/en-US/sections/give?locale=en-US': {
      body: { properties: { endDate: nowEnd, product: { title: 'Circle Empires', slug: 'circle_empires', coverHorizontal: 'https://cdn.example/gog.png' } } },
    },
  };
  return `<html><body><script id="gogcom-store-state" type="application/json">${JSON.stringify(state)}</script></body></html>`;
}

describe('GOG', () => {
  it('reads the giveaway from the homepage state', () => {
    const game = parseGogGiveaway(gogHtml(), NOW);
    expect(game).toMatchObject({
      id: 'gog:circle_empires',
      title: 'Circle Empires',
      url: 'https://www.gog.com/en/game/circle_empires',
      endsAt: '2026-12-25T16:00:00.000Z',
      claimId: 'circle_empires',
    });
  });

  it('returns no game after the end date and throws on a changed homepage', () => {
    expect(parseGogGiveaway(gogHtml('2026-12-01T16:00:00.000Z'), NOW)).toBeNull();
    expect(() => parseGogGiveaway('<html></html>', NOW)).toThrow(/unexpected format/i);
  });

  it('claims with GOG’s giveaway request and reads the answers', async () => {
    let response = new Response('{}', { status: 200 });
    let seenUrl = '';
    let seenMethod = '';
    const fakeFetch = async (url: string, init?: RequestInit): Promise<Response> => {
      seenUrl = url;
      seenMethod = init?.method ?? 'GET';
      return response;
    };
    const game: Game = { id: 'gog:circle_empires', store: 'gog', title: 'Circle Empires', url: 'https://www.gog.com/en/game/circle_empires', upcoming: false, claimId: 'circle_empires' };
    const ctx = { fetch: fakeFetch, now: NOW };
    expect(await gogAdapter.claim(game, ctx)).toEqual({ kind: 'claimed' });
    expect(seenUrl).toBe('https://www.gog.com/giveaway/claim');
    expect(seenMethod).toBe('GET');

    response = new Response('{"message":"Giveaway already claimed"}', { status: 200 });
    expect((await gogAdapter.claim(game, ctx)).kind).toBe('already_claimed');
    response = new Response('', { status: 401 });
    expect((await gogAdapter.claim(game, ctx)).kind).toBe('signed_out');
  });
});

function igHtml(login = false) {
  return `<html><body>
    <div class="right header-top-user">${login ? '<div class="header-top-logged">User</div>' : '<div class="header-top-notlogged">Login</div>'}</div>
    <div class="products-col-inner">
      <a class="fit-click" href="https://freebies.indiegala.com/my-darkest-witch"></a>
      <figure><img data-img-src="https://www.indiegalacdn.com/imgs/devs/freebies/products/9303ce41-bad2-40e2-8b3f-728d85fcb2dc/prodmain/a.png"></figure>
      <div class="left product-title">My Darkest Witch</div>
    </div>
    <div class="products-col-inner">
      <a class="fit-click" href="https://evil.example/not-ours"></a>
      <div class="left product-title">Other</div>
    </div>
  </body></html>`;
}

describe('IndieGala', () => {
  it('lists freebies and reads the login header', () => {
    const games = parseIndieGalaFreebies(igHtml());
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({
      id: 'indiegala:my-darkest-witch',
      title: 'My Darkest Witch',
      claimId: '9303ce41-bad2-40e2-8b3f-728d85fcb2dc',
      url: 'https://freebies.indiegala.com/my-darkest-witch',
    });
    expect(parseIndieGalaLogin(igHtml(false))).toBe('signed_out');
    expect(parseIndieGalaLogin(igHtml(true))).toBe('connected');
    expect(parseIndieGalaLogin('<html></html>')).toBe('unknown');
  });

  it('keeps each IndieGala card image with its own game', () => {
    const id = (hash: string) => `${hash}-1111-4222-8333-444444444444`;
    const rows = [
      ['my-darkest-witch', id('9303ce41'), 'witch'],
      ['ancient-evil', id('a095a1a9'), 'evil'],
      ['mysterious-house', id('62c65ee3'), 'house'],
      ['last-room', id('f48e776f'), 'room'],
    ];
    const html = `<html><body>${rows.map(([slug, product, art]) => `
      <div class="products-col-inner">
        <a class="fit-click" href="https://freebies.indiegala.com/${slug}"></a>
        <figure><img data-img-src="https://www.indiegalacdn.com/imgs/devs/freebies/products/${product}/prodmain/${art}.png"></figure>
        <div class="left product-title">${slug}</div>
      </div>`).join('')}</body></html>`;
    const games = parseIndieGalaFreebies(html);
    expect(games.map((game) => [game.title, game.image, game.claimId])).toEqual(
      rows.map(([slug, product, art]) => [
        slug,
        `https://www.indiegalacdn.com/imgs/devs/freebies/products/${product}/prodmain/${art}.png`,
        product,
      ]),
    );
  });

  it('posts to the add-to-library endpoint with the product page CSRF token', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    let claimResponse = new Response('{"status":"ok"}', { status: 200 });
    const fakeFetch = async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, init });
      if (!init?.method) {
        return new Response(`<html><body><input name="csrfmiddlewaretoken" type="hidden" value="tok123"/><img src="https://www.indiegalacdn.com/imgs/devs/freebies/products/9303ce41-bad2-40e2-8b3f-728d85fcb2dc/prodmain/a.png"></body></html>`, { status: 200 });
      }
      return claimResponse;
    };
    const game: Game = { id: 'indiegala:my-darkest-witch', store: 'indiegala', title: 'My Darkest Witch', url: 'https://freebies.indiegala.com/my-darkest-witch', upcoming: false, claimId: '9303ce41-bad2-40e2-8b3f-728d85fcb2dc' };
    const ctx = { fetch: fakeFetch, now: NOW };
    expect(await indieGalaAdapter.claim(game, ctx)).toEqual({ kind: 'claimed' });
    const post = calls.find((call) => call.init?.method === 'POST');
    expect(post?.url).toBe('https://freebies.indiegala.com/developers/ajax/add-to-library/9303ce41-bad2-40e2-8b3f-728d85fcb2dc/my-darkest-witch/freebies');
    expect((post?.init?.headers as Record<string, string>)['X-CSRFToken']).toBe('tok123');
    expect((post?.init?.headers as Record<string, string>)['X-CSRF-Token']).toBe('tok123');

    claimResponse = new Response('{"status":"added"}', { status: 200 });
    expect((await indieGalaAdapter.claim(game, ctx)).kind).toBe('already_claimed');
    claimResponse = new Response('{"status":"login"}', { status: 200 });
    expect((await indieGalaAdapter.claim(game, ctx)).kind).toBe('signed_out');
    expect(parseIndieGalaClaimResponse({ status: '???' }).kind).toBe('failed');
  });

  it('extracts CSRF token regardless of attribute order and detects login redirects', async () => {
    expect(parseIndieGalaCsrfToken('<input type="hidden" value="revtok" name="csrfmiddlewaretoken"/>')).toBe('revtok');
    expect(parseIndieGalaCsrfToken('<input name="csrfmiddlewaretoken" value="fwdtok" type="hidden">')).toBe('fwdtok');

    const game: Game = { id: 'indiegala:my-darkest-witch', store: 'indiegala', title: 'My Darkest Witch', url: 'https://freebies.indiegala.com/my-darkest-witch', upcoming: false, claimId: '9303ce41-bad2-40e2-8b3f-728d85fcb2dc' };
    const ctx = {
      now: NOW,
      fetch: async () => {
        const res = new Response('<html></html>', { status: 200 });
        Object.defineProperty(res, 'url', { value: 'https://www.indiegala.com/login' });
        return res;
      },
    };
    expect((await indieGalaAdapter.claim(game, ctx)).kind).toBe('signed_out');
  });
});
