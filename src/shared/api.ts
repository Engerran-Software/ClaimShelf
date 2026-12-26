import type { AppState, ClaimOutcomeKind, StoreId } from './types';
import type { UpdateState } from './update';

export interface ToastMessage {
  kind: 'success' | 'info' | 'attention' | 'error';
  message: string;
}

export interface ClaimGameResult {
  ok: boolean;
  kind?: ClaimOutcomeKind | 'busy' | 'not_found' | 'not_available';
  message: string;
}

export interface ExportResult {
  ok: boolean;
  path?: string;
  canceled?: boolean;
  message?: string;
}

/**
 * The only bridge the page gets. Every method is fixed; the page cannot send arbitrary IPC messages.
 */
export interface ClaimShelfApi {
  getState(): Promise<AppState>;
  onState(callback: (state: AppState) => void): () => void;
  onToast(callback: (toast: ToastMessage) => void): () => void;
  updateSettings(patch: Record<string, unknown>): Promise<AppState>;
  runNow(): Promise<boolean>;
  claimGame(gameId: string): Promise<ClaimGameResult>;
  signIn(store: StoreId): Promise<void>;
  signOut(store: StoreId): Promise<void>;
  openGame(gameId: string): Promise<void>;
  exportCsv(): Promise<ExportResult>;
  openDataFolder(): Promise<void>;
  clearAllData(): Promise<void>;
  getUpdateState(): Promise<UpdateState>;
  onUpdate(callback: (state: UpdateState) => void): () => void;
  checkForUpdates(): Promise<UpdateState>;
  restartToInstall(): Promise<boolean>;
  openExternal(url: string): Promise<void>;
}

declare global {
  interface Window {
    claimShelf?: ClaimShelfApi;
  }
}
