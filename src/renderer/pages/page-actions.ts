import type { Game, StoreId } from '../../shared/types';
import type { PageId } from '../nav';

export interface PageActions {
  onRun: () => void;
  onClaim: (game: Game) => void;
  onSignIn: (store: StoreId) => void;
  onOpenGame: (gameId: string) => void;
  onNavigate: (page: PageId) => void;
  onUpdateSettings: (patch: Record<string, unknown>) => void;
}
