import type { AppState, Game, StoreId } from './types';

export interface StoreMeta {
  name: string;
  shortName: string;
  monogram: string;
  /** Host suffixes that belong to the store. Other hosts never get the store preload. */
  hosts: string[];
  loginUrl: string;
  about: string;
}

export const STORE_META: Record<StoreId, StoreMeta> = {
  epic: {
    name: 'Epic Games Store',
    shortName: 'Epic Games',
    monogram: 'E',
    hosts: ['epicgames.com'],
    loginUrl: 'https://www.epicgames.com/id/login?redirectUrl=https%3A%2F%2Fstore.epicgames.com%2Fen-US%2F',
    about: 'Weekly free games and limited-time 100% off offers.',
  },
  steam: {
    name: 'Steam',
    shortName: 'Steam',
    monogram: 'S',
    hosts: ['steampowered.com', 'steamcommunity.com'],
    loginUrl: 'https://store.steampowered.com/login/?redir=',
    about: 'Free-to-keep games. The claim uses the same request as the Add to Account button.',
  },
  gog: {
    name: 'GOG',
    shortName: 'GOG',
    monogram: 'G',
    hosts: ['gog.com'],
    loginUrl: 'https://www.gog.com/en',
    about: 'The running GOG giveaway.',
  },
  indiegala: {
    name: 'IndieGala',
    shortName: 'IndieGala',
    monogram: 'iG',
    hosts: ['indiegala.com'],
    loginUrl: 'https://www.indiegala.com/login',
    about: 'Freebies from the IndieGala freebies page.',
  },
};

export function hostMatches(hostname: string, suffixes: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/**
 * True when the URL is https and belongs to the given store's domains.
 */
export function isStoreUrl(rawUrl: string, store: StoreId): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' && hostMatches(url.hostname, STORE_META[store].hosts);
  } catch {
    return false;
  }
}

export function isHttpUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export function storeName(store: StoreId): string {
  return STORE_META[store].shortName;
}

/**
 * Electron session partition for a store. With secure storage available, the "persist:" prefix
 * keeps an isolated local browser profile under the app's user-data folder between runs.
 * Without it, the session stays in memory only.
 */
export function storeProfilePartition(store: StoreId, persistent = true): string {
  return `${persistent ? 'persist:' : ''}claimshelf-${store}`;
}

/**
 * True when the current account has the game: the store's own ownership mark, or a claim this
 * app completed. History alone is not ownership, because the user may sign in to another account.
 */
export function isInLibrary(game: Game, state: Pick<AppState, 'claimedKeys'>): boolean {
  return game.inLibrary === true || state.claimedKeys.includes(game.id);
}

export function countGameState(games: readonly Game[], state: Pick<AppState, 'claimedKeys'>): {
  current: number;
  upcoming: number;
  inLibrary: number;
} {
  let current = 0;
  let upcoming = 0;
  let inLibrary = 0;
  for (const game of games) {
    if (isInLibrary(game, state)) {
      inLibrary += 1;
      continue;
    }
    if (game.upcoming) upcoming += 1;
    else current += 1;
  }
  return { current, upcoming, inLibrary };
}

/**
 * A claim is useful only for a listed, current, unclaimed game from an enabled store.
 */
export function canClaimGame(game: Game, state: Pick<AppState, 'settings' | 'claimedKeys'>): boolean {
  return !game.upcoming && !game.unavailable && !game.notFree && state.settings.stores[game.store] && !isInLibrary(game, state);
}
