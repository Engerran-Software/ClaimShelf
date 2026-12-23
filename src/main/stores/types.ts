import type { ClaimOutcome, Game, StoreFeed, StoreId, StoreLogin } from '../../shared/types';

export type SessionFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface StoreContext {
  fetch: SessionFetch;
  now: Date;
  steamMinRating?: number | null;
}

export interface StoreAdapter {
  id: StoreId;
  fetchFeed(ctx: StoreContext): Promise<StoreFeed>;
  claim(game: Game, ctx: StoreContext): Promise<ClaimOutcome>;
  checkLogin(ctx: StoreContext): Promise<{ login: StoreLogin; note?: string }>;
}
