import type { StoreId } from '../../shared/types';
import { epicAdapter } from './epic';
import { gogAdapter } from './gog';
import { indieGalaAdapter } from './indiegala';
import { steamAdapter } from './steam';
import type { StoreAdapter } from './types';

export const STORE_ADAPTERS: Record<StoreId, StoreAdapter> = {
  epic: epicAdapter,
  steam: steamAdapter,
  gog: gogAdapter,
  indiegala: indieGalaAdapter,
};

export { epicAdapter, steamAdapter, gogAdapter, indieGalaAdapter };
