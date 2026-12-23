import { STORE_IDS, type AppState, type StoreId } from '../../shared/types';
import { STORE_META } from '../../shared/stores';
import { formatRelative } from '../../shared/format';
import { Icon, type IconName } from '../components/Icon';
import { StoreMark } from '../components/StoreMark';
import { Toggle } from '../components/Toggle';

interface StoresPageProps {
  state: AppState;
  now: number;
  onSignIn: (store: StoreId) => void;
  onSignOut: (store: StoreId) => void;
  onUpdateSettings: (patch: Record<string, unknown>) => void;
}

const STEPS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'login',
    title: 'Sign in once',
    text: 'A separate store window opens. You type your password only on the store’s own page.',
  },
  {
    icon: 'lock',
    title: 'ClaimShelf keeps a local profile',
    text: 'The sign-in stays in a private profile for this store inside ClaimShelf, not in your normal browser.',
  },
  {
    icon: 'gift',
    title: 'Claims go to your account',
    text: 'Checks use that saved session. Nothing is shared with anyone else.',
  },
];

export function StoresPage({ state, now, onSignIn, onSignOut, onUpdateSettings }: StoresPageProps) {
  const busy = state.run.status === 'running';
  const activeStore = state.loginWindow;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            Connections
          </div>
          <h1 className="page-title">Stores</h1>
          <p className="page-sub">
            Connect each store once. ClaimShelf keeps a private local profile for each store and uses it
            for checks and claims.
          </p>
        </div>
      </header>

      <div className="how-strip panel">
        {STEPS.map((step, index) => (
          <div className="how-step" key={step.title}>
            <div className="how-step-top">
              <span className="how-num">0{index + 1}</span>
              <span className="how-icon">
                <Icon name={step.icon} size={18} />
              </span>
            </div>
            <strong>{step.title}</strong>
            <p>{step.text}</p>
          </div>
        ))}
      </div>

      <div className="store-grid">
        {STORE_IDS.map((store) => {
          const meta = STORE_META[store];
          const status = state.stores[store];
          const enabled = state.settings.stores[store];
          const activeWindow = activeStore === store;
          const connected = status.login === 'connected';
          const feedError = enabled ? state.feedErrors[store] : undefined;
          const otherWindowOpen = Boolean(activeStore) && activeStore !== store;

          const pillState = !enabled
            ? 'off'
            : activeWindow
              ? 'pending'
              : connected
                ? 'connected'
                : status.login === 'signed_out'
                  ? 'needs'
                  : 'unknown';
          const pillLabel = !enabled
            ? 'Turned off'
            : activeWindow
              ? 'Sign-in window open'
              : connected
                ? 'Connected'
                : status.login === 'signed_out'
                  ? 'Sign in needed'
                  : 'Not signed in';

          const statusText = !enabled
            ? 'This store is off. Its games are hidden and nothing is claimed.'
            : activeWindow
              ? 'Finish signing in in the store window. It closes by itself when ClaimShelf detects your account.'
              : connected
                ? status.note ?? 'Signed in and ready to claim.'
                : status.note ??
                  (status.login === 'signed_out'
                    ? 'Your session has ended. Sign in again to keep claiming from this store.'
                    : 'Sign in to check your library and claim free games from this store.');

          return (
            <section
              className={`panel store-card${enabled ? '' : ' is-off'}${activeWindow ? ' is-active-window' : ''}`}
              key={store}
            >
              <div className="store-card-top">
                <div className="store-identity">
                  <StoreMark store={store} size="lg" />
                  <div className="store-identity-text">
                    <h2>{meta.name}</h2>
                    <span className={`login-pill login-pill-${pillState}`}>
                      {activeWindow ? <span className="spinner spinner-xs" /> : <span className="login-dot" />}
                      {pillLabel}
                    </span>
                  </div>
                </div>
                <div className="store-toggle">
                  <span className="store-toggle-label">{enabled ? 'On' : 'Off'}</span>
                  <Toggle
                    checked={enabled}
                    onChange={(next) => onUpdateSettings({ stores: { [store]: next } })}
                    label={`Use ${meta.name}`}
                    disabled={activeWindow}
                  />
                </div>
              </div>

              <p className="store-about">{meta.about}</p>

              <div className={`store-status-box store-status-${pillState}`}>
                <span className="store-status-icon">
                  {activeWindow ? (
                    <span className="spinner spinner-sm spinner-amber" />
                  ) : (
                    <Icon
                      name={pillState === 'connected' ? 'checkCircle' : pillState === 'off' ? 'info' : 'info'}
                      size={17}
                    />
                  )}
                </span>
                <span className="store-status-copy">
                  <span>{statusText}</span>
                  {enabled && !activeWindow && status.checkedAt ? (
                    <small>Last checked {formatRelative(status.checkedAt, now)}</small>
                  ) : null}
                </span>
              </div>

              {feedError ? (
                <div className="store-error">
                  <Icon name="alert" size={16} />
                  <span>
                    <strong>Last check failed.</strong> {feedError}
                  </span>
                </div>
              ) : null}

              <div className="store-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onSignIn(store)}
                  disabled={!enabled || otherWindowOpen}
                >
                  <Icon name="login" size={15} />
                  {activeWindow ? 'Show sign-in window' : connected ? 'Reconnect' : 'Sign in'}
                </button>
                {connected ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onSignOut(store)}
                    disabled={busy || activeWindow}
                    title={busy ? 'Wait for the current check to finish.' : undefined}
                  >
                    <Icon name="logout" size={15} />
                    Sign out
                  </button>
                ) : null}
                {connected && enabled ? (
                  <span className="store-saved">
                    <Icon name="lock" size={13} />
                    Session saved in your local profile
                  </span>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>

      <div className="store-foot-note">
        <div className="store-foot-icon">
          <Icon name="shield" size={20} />
        </div>
        <p>
          <strong>Your passwords never reach ClaimShelf.</strong> You sign in on the store&rsquo;s own page in a
          separate, sandboxed window. That store&rsquo;s local profile and an encrypted vault snapshot are
          kept on this PC. Signing out clears both.
        </p>
      </div>
    </div>
  );
}
