import type { ClaimShelfApi } from '../shared/api';

/**
 * The desktop app always provides window.claimShelf through its preload.
 * In a plain browser preview (npm run dev), a local mock stands in for it.
 */
export async function getApi(): Promise<ClaimShelfApi> {
  if (window.claimShelf) return window.claimShelf;
  if (import.meta.env.DEV) {
    const { createMockApi } = await import('./mock');
    return createMockApi();
  }
  throw new Error('The ClaimShelf bridge is not available. Restart the app.');
}
