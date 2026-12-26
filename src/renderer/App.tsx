import { useCallback, useEffect, useRef, useState } from 'react';
import { STORE_IDS, type AppState, type Game, type StoreId } from '../shared/types';
import type { ClaimShelfApi, ToastMessage } from '../shared/api';
import { DISCORD_URL, initialUpdateState, type UpdateState } from '../shared/update';
import { STORE_META, canClaimGame } from '../shared/stores';
import { friendlyError } from '../shared/format';
import { getApi } from './api';
import type { PageId } from './nav';
import { Icon, type IconName } from './components/Icon';
import { LogoMark } from './components/LogoMark';
import { OverviewPage } from './pages/OverviewPage';
import { FreeGamesPage } from './pages/FreeGamesPage';
import { ClaimedPage } from './pages/ClaimedPage';
import { StoresPage } from './pages/StoresPage';
import { SettingsPage } from './pages/SettingsPage';

interface ToastItem extends ToastMessage {
  id: number;
}

const NAV_ITEMS: { page: PageId; label: string; icon: IconName; section: 'library' | 'setup' }[] = [
  { page: 'overview', label: 'Overview', icon: 'grid', section: 'library' },
  { page: 'games', label: 'Free games', icon: 'gift', section: 'library' },
  { page: 'claimed', label: 'Claimed', icon: 'checkCircle', section: 'library' },
  { page: 'stores', label: 'Stores', icon: 'store', section: 'setup' },
  { page: 'settings', label: 'Settings', icon: 'sliders', section: 'setup' },
];

interface NavItemProps {
  icon: IconName;
  label: string;
  active: boolean;
  badge?: number;
  dot?: boolean;
  onClick: () => void;
}

function NavItem({ icon, label, active, badge, dot, onClick }: NavItemProps) {
  return (
    <button
      type="button"
      className={`nav-item${active ? ' is-active' : ''}`}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
    >
      <span className="nav-icon">
        <Icon name={icon} size={19} />
      </span>
      <span className="nav-text">{label}</span>
      {badge !== undefined && badge > 0 ? (
        <span className="nav-badge">{badge > 99 ? '99+' : badge}</span>
      ) : null}
      {dot ? (
        <span className="nav-dot" title="A store needs sign-in" role="img" aria-label="A store needs sign-in" />
      ) : null}
    </button>
  );
}

function ToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: () => void }) {
  const icon: IconName =
    toast.kind === 'success'
      ? 'checkCircle'
      : toast.kind === 'error' || toast.kind === 'attention'
        ? 'alert'
        : 'info';
  return (
    <div className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
      <span className="toast-icon">
        <Icon name={icon} size={18} />
      </span>
      <span className="toast-message">{toast.message}</span>
      <button type="button" className="toast-close" aria-label="Dismiss message" onClick={onDismiss}>
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}

interface ConfirmDialogProps {
  clearing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function ConfirmDialog({ clearing, onCancel, onConfirm }: ConfirmDialogProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !cardRef.current) return;
      const focusable = Array.from(
        cardRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !clearing) onCancel();
      }}
    >
      <div
        ref={cardRef}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="clear-title"
        aria-describedby="clear-desc"
      >
        <div className="modal-icon">
          <Icon name="trash" size={24} />
        </div>
        <h2 id="clear-title">Clear all ClaimShelf data?</h2>
        <p id="clear-desc">
          This removes saved store sign-ins, local store profiles, settings, claim history, the game list
          and your vault from this PC. Your store accounts and games are not changed.
        </p>
        <div className="modal-note">
          <Icon name="info" size={16} />
          <span>
            Settings return to their defaults, and you will need to sign in to each store again.
          </span>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={clearing} autoFocus>
            Cancel
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={clearing}>
            {clearing ? (
              <>
                <span className="spinner spinner-sm" />
                Clearing…
              </>
            ) : (
              <>
                <Icon name="trash" size={15} />
                Clear everything
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>('overview');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingGameId, setPendingGameId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [restartingUpdate, setRestartingUpdate] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const apiRef = useRef<ClaimShelfApi | null>(null);
  const stateRef = useRef<AppState | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const toastIdRef = useRef(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [page]);

  const dismissToast = useCallback((id: number) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback(
    (kind: ToastMessage['kind'], message: string) => {
      const id = (toastIdRef.current += 1);
      setToasts((previous) => [...previous.slice(-3), { id, kind, message }]);
      window.setTimeout(() => dismissToast(id), kind === 'error' ? 8000 : 5500);
    },
    [dismissToast],
  );

  useEffect(() => {
    let alive = true;
    let offState: (() => void) | undefined;
    let offToast: (() => void) | undefined;
    let offUpdate: (() => void) | undefined;

    (async () => {
      try {
        const api = await getApi();
        if (!alive) return;
        apiRef.current = api;
        const first = await api.getState();
        if (!alive) return;
        setState(first);
        offState = api.onState((next) => {
          if (alive) setState(next);
        });
        offToast = api.onToast((toast) => {
          if (alive) pushToast(toast.kind, toast.message);
        });
        offUpdate = api.onUpdate((next) => {
          if (alive) setUpdate(next);
        });
        try {
          const firstUpdate = await api.getUpdateState();
          if (alive) setUpdate(firstUpdate);
        } catch {
          // Update status is optional. The rest of the app still works if it cannot be read.
        }
      } catch (error) {
        if (alive) setLoadError(friendlyError(error));
      }
    })();

    return () => {
      alive = false;
      offState?.();
      offToast?.();
      offUpdate?.();
    };
  }, [pushToast]);

  useEffect(() => {
    if (page === 'claimed') return;
    // Settings shows a seconds countdown too, so it keeps the 1-second tick.
    const intervalMs = page === 'overview' || page === 'settings' ? 1000 : 30_000;
    let id: number | null = null;

    const start = () => {
      if (id !== null || document.hidden) return;
      id = window.setInterval(() => setNow(Date.now()), intervalMs);
    };
    const stop = () => {
      if (id !== null) {
        window.clearInterval(id);
        id = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        setNow(Date.now());
        start();
      }
    };

    setNow(Date.now());
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [page]);

  useEffect(() => {
    if (!confirmClear) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !clearing) setConfirmClear(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmClear, clearing]);

  const updateSettings = useCallback(
    async (patch: Record<string, unknown>) => {
      const api = apiRef.current;
      if (!api) return;
      try {
        const next = await api.updateSettings(patch);
        setState(next);
      } catch (error) {
        pushToast('error', friendlyError(error));
      }
    },
    [pushToast],
  );

  const handleRun = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      await api.runNow();
    } catch (error) {
      pushToast('error', friendlyError(error));
    }
  }, [pushToast]);

  const handleSignIn = useCallback(
    async (store: StoreId, hint?: string) => {
      const api = apiRef.current;
      if (!api) return;
      const current = stateRef.current;
      if (current?.loginWindow && current.loginWindow !== store) {
        pushToast(
          'info',
          `Finish or close the ${STORE_META[current.loginWindow].shortName} sign-in window first.`,
        );
        return;
      }
      const hadWindow = Boolean(current?.loginWindow);
      try {
        await api.signIn(store);
        if (hint && !hadWindow) pushToast('info', hint);
      } catch (error) {
        pushToast('error', friendlyError(error));
      }
    },
    [pushToast],
  );

  const handleSignOut = useCallback(
    async (store: StoreId) => {
      const api = apiRef.current;
      if (!api) return;
      try {
        await api.signOut(store);
      } catch (error) {
        pushToast('error', friendlyError(error));
      }
    },
    [pushToast],
  );

  const handleClaim = useCallback(
    async (game: Game) => {
      const api = apiRef.current;
      const current = stateRef.current;
      if (!api || !current) return;
      if (!current.settings.stores[game.store]) {
        pushToast('info', `${STORE_META[game.store].shortName} is turned off. Turn it on in Stores first.`);
        return;
      }
      if (current.stores[game.store].login !== 'connected') {
        void handleSignIn(game.store, `Sign in to ${STORE_META[game.store].shortName}, then press Claim again.`);
        return;
      }
      setPendingGameId(game.id);
      try {
        const result = await api.claimGame(game.id);
        const kind: ToastMessage['kind'] = result.ok
          ? result.kind === 'already_claimed'
            ? 'info'
            : 'success'
          : result.kind === 'signed_out'
            ? 'attention'
            : 'error';
        pushToast(kind, result.message);
      } catch (error) {
        pushToast('error', friendlyError(error));
      } finally {
        setPendingGameId(null);
      }
    },
    [handleSignIn, pushToast],
  );

  const handleOpenGame = useCallback(
    async (gameId: string) => {
      const api = apiRef.current;
      if (!api) return;
      try {
        await api.openGame(gameId);
      } catch (error) {
        pushToast('error', friendlyError(error));
      }
    },
    [pushToast],
  );

  const handleExport = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    setExporting(true);
    try {
      const result = await api.exportCsv();
      if (result.ok) {
        pushToast('success', result.path ? `Saved to ${result.path}` : 'Your export is ready.');
      } else if (!result.canceled) {
        pushToast('error', result.message ?? 'The export could not be saved.');
      }
    } catch (error) {
      pushToast('error', friendlyError(error));
    } finally {
      setExporting(false);
    }
  }, [pushToast]);

  const handleOpenFolder = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      await api.openDataFolder();
    } catch (error) {
      pushToast('error', friendlyError(error));
    }
  }, [pushToast]);

  const handleOpenExternal = useCallback(async (url: string) => {
    const api = apiRef.current;
    if (!api) return;
    try {
      await api.openExternal(url);
    } catch (error) {
      pushToast('error', friendlyError(error));
    }
  }, [pushToast]);

  const handleCheckUpdates = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    try {
      const next = await api.checkForUpdates();
      setUpdate(next);
      if (next.status === 'up-to-date') {
        pushToast('success', 'You have the latest version.');
      } else if (next.status === 'error') {
        pushToast('error', next.message ?? 'Could not check for updates. Check your connection and try again.');
      } else if (next.status === 'available') {
        pushToast('info', `ClaimShelf ${next.availableVersion ?? 'update'} is available. Download the new ZIP from GitHub Releases.`);
      }
    } catch (error) {
      pushToast('error', friendlyError(error));
    }
  }, [pushToast]);

  const handleRestartToUpdate = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    setRestartingUpdate(true);
    try {
      const started = await api.restartToInstall();
      if (!started) {
        setRestartingUpdate(false);
        pushToast('error', 'The update could not start. Try again later.');
      }
    } catch (error) {
      setRestartingUpdate(false);
      pushToast('error', friendlyError(error));
    }
  }, [pushToast]);

  const handleClearConfirm = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return;
    setClearing(true);
    try {
      await api.clearAllData();
      setConfirmClear(false);
      setPage('overview');
    } catch (error) {
      pushToast('error', friendlyError(error));
    } finally {
      setClearing(false);
    }
  }, [pushToast]);

  if (!state) {
    return (
      <div className="splash">
        <div className="splash-inner">
          <LogoMark size={76} />
          <div className="splash-name">ClaimShelf</div>
          {loadError ? (
            <>
              <div className="splash-error">
                <Icon name="alert" size={18} />
                <span>{loadError}</span>
              </div>
              <p className="splash-text">
                ClaimShelf could not open its secure bridge. Restart the app. If this keeps happening,
                reinstall ClaimShelf.
              </p>
              <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
                <Icon name="refresh" size={16} />
                Try again
              </button>
            </>
          ) : (
            <>
              <p className="splash-text">Opening your shelf…</p>
              <span className="spinner spinner-amber" />
            </>
          )}
        </div>
      </div>
    );
  }

  const enabledStores = STORE_IDS.filter((store) => state.settings.stores[store]);
  const connectedCount = enabledStores.filter((store) => state.stores[store].login === 'connected').length;
  const needsSignIn = enabledStores.filter((store) => state.stores[store].login !== 'connected').length;
  const claimable = state.games.filter((game) => canClaimGame(game, state)).length;
  const loginStore = state.loginWindow;
  const pageActions = {
    onRun: handleRun,
    onClaim: handleClaim,
    onSignIn: (store: StoreId) => {
      void handleSignIn(store);
    },
    onOpenGame: handleOpenGame,
    onNavigate: setPage,
    onUpdateSettings: (patch: Record<string, unknown>) => {
      void updateSettings(patch);
    },
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <LogoMark size={40} />
          <div className="brand-text">
            <div className="brand-name">ClaimShelf</div>
            <div className="brand-tag">Free game keeper</div>
          </div>
        </div>

        <nav className="nav" aria-label="Main">
          <div className="nav-label">Library</div>
          {NAV_ITEMS.filter((item) => item.section === 'library').map((item) => (
            <NavItem
              key={item.page}
              icon={item.icon}
              label={item.label}
              active={page === item.page}
              badge={item.page === 'games' ? claimable : item.page === 'claimed' ? state.history.length : undefined}
              onClick={() => setPage(item.page)}
            />
          ))}
          <div className="nav-label nav-label-gap">Setup</div>
          {NAV_ITEMS.filter((item) => item.section === 'setup').map((item) => (
            <NavItem
              key={item.page}
              icon={item.icon}
              label={item.label}
              active={page === item.page}
              dot={item.page === 'stores' && needsSignIn > 0}
              onClick={() => setPage(item.page)}
            />
          ))}
          <div className="nav-label nav-label-gap">Community</div>
          <button
            type="button"
            className="nav-item nav-item-discord"
            onClick={() => void handleOpenExternal(DISCORD_URL)}
            title="Join our Discord"
          >
            <span className="nav-icon">
              <Icon name="discord" size={19} />
            </span>
            <span className="nav-text">Join our Discord</span>
            <span className="nav-external">
              <Icon name="external" size={13} />
            </span>
          </button>
        </nav>

        <div className="sidebar-foot">
          <button
            type="button"
            className={`vault-chip${state.security.persistent ? '' : ' is-warning'}`}
            onClick={() => setPage('settings')}
            title="Open data and privacy settings"
          >
            <span className="vault-chip-icon">
              <Icon name={state.security.persistent ? 'lock' : 'alert'} size={17} />
            </span>
            <span className="vault-chip-text">
              <strong>{state.security.persistent ? 'Vault sealed' : 'Memory only'}</strong>
              <span>{state.security.persistent ? state.security.label : 'Not saved to disk'}</span>
            </span>
            <Icon name="chevronRight" size={14} />
          </button>
          <div className="sidebar-version">
            {connectedCount} of {enabledStores.length} enabled stores signed in
          </div>
        </div>
      </aside>

      <main className="main" ref={mainRef}>
        <div className="main-inner">
          {loginStore ? (
            <div className="signin-banner" role="status">
              <span className="signin-banner-icon">
                <span className="spinner spinner-amber" />
              </span>
              <div className="signin-banner-text">
                <strong>{STORE_META[loginStore].name} sign-in window is open</strong>
                <span>
                  Finish signing in there. The window closes by itself when ClaimShelf detects your
                  account.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleSignIn(loginStore)}
              >
                <Icon name="external" size={14} />
                Show window
              </button>
            </div>
          ) : null}

          {page !== 'settings' && (state.security.saveError || state.security.loadError) ? (
            <div
              className={`alert-banner ${state.security.saveError ? 'alert-error' : 'alert-warning'} top-banner`}
            >
              <Icon name="alert" size={19} />
              <div>
                <strong>
                  {state.security.saveError
                    ? 'Your vault could not be saved.'
                    : 'Your old vault could not be read.'}
                </strong>
                <p>{state.security.saveError ?? state.security.loadError}</p>
              </div>
              <button type="button" className="link-btn" onClick={() => setPage('settings')}>
                Details
                <Icon name="chevronRight" size={14} />
              </button>
            </div>
          ) : null}

          {update && update.kind === 'installer' && update.status === 'ready' ? (
            <div className="update-banner" role="status">
              <span className="update-banner-icon">
                <Icon name="download" size={18} />
              </span>
              <div className="update-banner-text">
                <strong>Update ready - restart to install</strong>
                <span>
                  ClaimShelf {update.availableVersion ?? 'update'} was downloaded in the background.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleRestartToUpdate()}
                disabled={restartingUpdate}
              >
                {restartingUpdate ? <span className="spinner spinner-xs" /> : <Icon name="refresh" size={14} />}
                {restartingUpdate ? 'Restarting…' : 'Restart to install'}
              </button>
            </div>
          ) : null}

          {update && update.kind === 'portable' && update.status === 'available' ? (
            <div className="update-banner" role="status">
              <span className="update-banner-icon">
                <Icon name="download" size={18} />
              </span>
              <div className="update-banner-text">
                <strong>New version available</strong>
                <span>
                  ClaimShelf {update.availableVersion ?? 'update'} is ready. Download the new ZIP from GitHub Releases.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleOpenExternal(update.releaseUrl)}
              >
                <Icon name="external" size={14} />
                View release
              </button>
            </div>
          ) : null}

          {page === 'overview' ? (
            <OverviewPage {...pageActions} state={state} now={now} pendingGameId={pendingGameId} />
          ) : null}
          {page === 'games' ? (
            <FreeGamesPage {...pageActions} state={state} now={now} pendingGameId={pendingGameId} />
          ) : null}
          {page === 'claimed' ? (
            <ClaimedPage
              state={state}
              exporting={exporting}
              onExport={() => void handleExport()}
              onOpenGame={(gameId) => void handleOpenGame(gameId)}
              onNavigate={setPage}
            />
          ) : null}
          {page === 'stores' ? (
            <StoresPage
              state={state}
              now={now}
              onSignIn={(store) => void handleSignIn(store)}
              onSignOut={(store) => void handleSignOut(store)}
              onUpdateSettings={(patch) => void updateSettings(patch)}
            />
          ) : null}
          {page === 'settings' ? (
            <SettingsPage
              state={state}
              now={now}
              update={update ?? initialUpdateState('development', state.version)}
              onUpdateSettings={(patch) => void updateSettings(patch)}
              onOpenFolder={() => void handleOpenFolder()}
              onRequestClear={() => setConfirmClear(true)}
              onCheckForUpdates={() => void handleCheckUpdates()}
              onRestartToUpdate={() => void handleRestartToUpdate()}
              onOpenExternal={(url) => void handleOpenExternal(url)}
              restartingUpdate={restartingUpdate}
            />
          ) : null}
        </div>
      </main>

      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onDismiss={() => dismissToast(toast.id)} />
        ))}
      </div>

      {confirmClear ? (
        <ConfirmDialog
          clearing={clearing}
          onCancel={() => {
            if (!clearing) setConfirmClear(false);
          }}
          onConfirm={() => void handleClearConfirm()}
        />
      ) : null}
    </div>
  );
}
