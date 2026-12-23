import { STORE_IDS, type AppState, type Game } from '../../shared/types';
import { STORE_META, canClaimGame, countGameState, isInLibrary } from '../../shared/stores';
import {
  formatCountdown,
  formatDateTime,
  formatRelative,
  formatStartsAt,
  greeting,
} from '../../shared/format';
import { Icon, type IconName } from '../components/Icon';
import { LogoMark } from '../components/LogoMark';
import { StoreMark } from '../components/StoreMark';
import { GameImage } from '../components/GameImage';
import { Toggle } from '../components/Toggle';
import { GameCard } from '../components/GameCard';
import { GameGridSkeleton } from '../components/Skeletons';
import type { PageActions } from './page-actions';

interface OverviewPageProps extends PageActions {
  state: AppState;
  now: number;
  pendingGameId: string | null;
}

function startTile(iso: string | undefined): { month: string; day: number } | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return {
    month: new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date).toUpperCase(),
    day: date.getDate(),
  };
}

export function OverviewPage({
  state,
  now,
  pendingGameId,
  onRun,
  onClaim,
  onSignIn,
  onOpenGame,
  onNavigate,
  onUpdateSettings,
}: OverviewPageProps) {
  const running = state.run.status === 'running';
  const enabledStores = STORE_IDS.filter((store) => state.settings.stores[store]);
  const enabledCount = enabledStores.length;
  const counts = countGameState(state.games, state);
  const current = state.games.filter((game) => !game.upcoming);
  const upcoming = state.games.filter((game) => game.upcoming);
  const claimable = current.filter((game) => canClaimGame(game, state)).length;
  const connectedCount = enabledStores.filter(
    (store) => state.stores[store].login === 'connected',
  ).length;
  const needsSignIn = enabledStores.filter((store) => state.stores[store].login !== 'connected');
  const errorStores = STORE_IDS.filter((store) => state.feedErrors[store]);
  const initialLoading = state.listLoading && state.games.length === 0;

  const nextMs = state.nextRunAt ? Date.parse(state.nextRunAt) : null;
  const nextLabel = state.nextRunAt ? formatCountdown(nextMs, now) : 'Not scheduled';

  const rank = (game: Game) => (isInLibrary(game, state) ? 3 : game.unavailable ? 2 : game.skipped ? 1 : 0);
  const featured = [...current].sort((a, b) => rank(a) - rank(b)).slice(0, 4);
  const artSource = current.filter((game) => game.image && !isInLibrary(game, state));
  const artGames = (artSource.length > 0 ? artSource : current.filter((game) => game.image)).slice(0, 3);

  const headline =
    claimable > 0 ? (
      <>
        You have <span className="accent">{claimable} free {claimable === 1 ? 'game' : 'games'}</span> ready to claim.
      </>
    ) : initialLoading ? (
      <>
        Checking your stores for <span className="accent">free games</span>…
      </>
    ) : current.length > 0 ? (
      <>
        Everything free is <span className="accent">already on your shelf.</span>
      </>
    ) : (
      <>
        Your shelf is <span className="accent">ready for the next find.</span>
      </>
    );

  const intro =
    claimable > 0
      ? `Free across ${enabledCount} enabled ${enabledCount === 1 ? 'store' : 'stores'}. `
      : state.lastRunAt
        ? ''
        : 'ClaimShelf has not checked your stores yet. ';
  const autoLine = state.settings.listOnly
    ? 'List-only mode is on. ClaimShelf lists the games and leaves the claiming to you.'
    : state.settings.autoClaim
      ? `Auto-claim is on. The next check runs ${nextLabel}${state.lastRunAt ? ` · last check ${formatRelative(state.lastRunAt, now)}` : ''}.`
      : `Auto-claim is off. Run a check by hand whenever you like${state.lastRunAt ? ` · last check ${formatRelative(state.lastRunAt, now)}` : ''}.`;

  const runProgress =
    running && state.run.kind !== 'claim' && enabledCount > 0 && typeof state.run.checked === 'number'
      ? Math.min(100, Math.max(6, Math.round((state.run.checked / enabledCount) * 100)))
      : null;

  const stats: { icon: IconName; tone: string; label: string; value: number; suffix?: string; hint: string }[] = [
    {
      icon: 'gift',
      tone: 'amber',
      label: 'Free right now',
      value: claimable,
      hint:
        enabledCount === 0
          ? 'Turn on a store to begin'
          : claimable === 0
            ? 'None waiting right now'
            : 'ready to claim',
    },
    {
      icon: 'checkCircle',
      tone: 'teal',
      label: 'In your library',
      value: counts.inLibrary,
      hint: 'free games you own',
    },
    {
      icon: 'sparkles',
      tone: 'coral',
      label: 'Claimed by ClaimShelf',
      value: state.history.length,
      hint: 'all time',
    },
    {
      icon: 'shield',
      tone: 'blue',
      label: 'Stores connected',
      value: connectedCount,
      suffix: `/ ${enabledCount}`,
      hint:
        enabledCount === 0
          ? 'All stores are turned off'
          : needsSignIn.length === 0
            ? 'All enabled stores signed in'
            : `${needsSignIn.length} ${needsSignIn.length === 1 ? 'store needs' : 'stores need'} sign-in`,
    },
  ];

  return (
    <div className="page overview-page">
      <section className="hero">
        <div className="hero-inner">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            {greeting(new Date(now).getHours())}
          </div>
          <h1 className="hero-title">{headline}</h1>
          <p className="hero-copy">
            {intro}
            {autoLine}
          </p>

          <div className="hero-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onRun} disabled={running}>
              {running ? (
                <>
                  <span className="spinner spinner-sm" />
                  Working…
                </>
              ) : (
                <>
                  <Icon name="bolt" size={18} filled />
                  {state.settings.listOnly ? 'Check now' : 'Claim now'}
                </>
              )}
            </button>
            <div className={`hero-auto${state.settings.autoClaim ? ' is-on' : ''}`}>
              <Toggle
                checked={state.settings.autoClaim}
                onChange={(next) => onUpdateSettings({ autoClaim: next })}
                label="Auto-claim"
              />
              <div className="hero-auto-text">
                <span className="hero-auto-label">Auto-claim</span>
                <span className="hero-auto-state">{state.settings.autoClaim ? 'On' : 'Off'}</span>
              </div>
            </div>
          </div>

          {running ? (
            <div className="hero-progress" role="status" aria-live="polite">
              <div className="progress-track">
                <div
                  className={`progress-fill${runProgress === null ? ' is-indeterminate' : ''}`}
                  style={runProgress === null ? undefined : { width: `${runProgress}%` }}
                />
              </div>
              <span className="progress-label">
                <span className="spinner spinner-xs spinner-amber" />
                {state.run.current ?? 'Working…'}
              </span>
            </div>
          ) : state.run.status !== 'idle' && state.run.message ? (
            <div className={`hero-result hero-result-${state.run.status}`}>
              <Icon
                name={
                  state.run.status === 'success'
                    ? 'checkCircle'
                    : state.run.status === 'error'
                      ? 'alert'
                      : 'info'
                }
                size={16}
              />
              <span>{state.run.message}</span>
            </div>
          ) : null}

          <div className="hero-meta">
            <span>
              <Icon name="clock" size={14} />
              {state.settings.autoClaim ? (
                <>
                  Next check <strong>{nextLabel}</strong>
                </>
              ) : (
                'Automatic checks are off'
              )}
            </span>
            <span className="meta-dot" />
            <span>
              <Icon name="refresh" size={14} />
              List updated {formatRelative(state.listFetchedAt, now)}
            </span>
          </div>
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="hero-art-glow" />
          <div className="hero-art-ring" />
          {artGames.length > 0 ? (
            artGames.map((game, index) => (
              <div className={`hero-cover hero-cover-${index}`} key={game.id}>
                <GameImage
                  src={game.image}
                  className="hero-cover-img"
                  fallback={
                    <div className={`cover-fallback cover-fallback-${game.store}`}>
                      <StoreMark store={game.store} size="lg" />
                    </div>
                  }
                />
                <span className="hero-cover-shade" />
                <span className="hero-cover-name">{STORE_META[game.store].shortName}</span>
                {index === 0 ? (
                  <span className="hero-sticker">
                    <Icon name="sparkles" size={13} />
                    Free
                  </span>
                ) : null}
              </div>
            ))
          ) : (
            <div className="hero-art-empty">
              <LogoMark size={112} />
            </div>
          )}
          {claimable > 0 && artGames.length > 0 ? (
            <div className="hero-float">
              <span className="hero-float-icon">
                <Icon name="check" size={14} />
              </span>
              <span>
                <strong>{claimable}</strong> ready to claim
              </span>
            </div>
          ) : null}
        </div>
      </section>

      <section className="stats-row" aria-label="Shelf summary">
        {stats.map((stat) => (
          <div className="stat-card" key={stat.label}>
            <div className={`stat-icon tone-${stat.tone}`}>
              <Icon name={stat.icon} size={19} />
            </div>
            <div className="stat-body">
              <div className="stat-label">{stat.label}</div>
              <div className="stat-value">
                {stat.value}
                {stat.suffix ? <span className="stat-suffix">{stat.suffix}</span> : null}
              </div>
              <div className="stat-hint">{stat.hint}</div>
            </div>
          </div>
        ))}
      </section>

      {errorStores.length > 0 ? (
        <div className="feed-alert">
          <Icon name="alert" size={18} />
          <div className="feed-alert-text">
            <strong>Some stores could not be checked.</strong>
            <span>
              {errorStores.map((store) => `${STORE_META[store].shortName}: ${state.feedErrors[store]}`).join(' · ')}
            </span>
          </div>
          <button type="button" className="link-btn" onClick={() => onNavigate('stores')}>
            Details
            <Icon name="chevronRight" size={14} />
          </button>
        </div>
      ) : null}

      <div className="overview-grid">
        <div className="overview-main">
          <section className="section">
            <div className="section-head">
              <div>
                <h2>Free right now</h2>
                <p>
                  {claimable > 0
                    ? 'The best picks waiting on your stores.'
                    : state.lastRunAt
                      ? 'No new freebies at the moment. The next check will look again.'
                      : 'Run a check to fill your shelf.'}
                </p>
              </div>
              <button type="button" className="link-btn" onClick={() => onNavigate('games')}>
                See all
                <Icon name="arrowRight" size={15} />
              </button>
            </div>

            {initialLoading ? (
              <GameGridSkeleton count={4} />
            ) : featured.length > 0 ? (
              <div className="game-grid featured-grid">
                {featured.map((game) => (
                  <GameCard
                    key={game.id}
                    game={game}
                    now={now}
                    variant="compact"
                    login={state.stores[game.store].login}
                    storeEnabled={state.settings.stores[game.store]}
                    inLibrary={isInLibrary(game, state)}
                    claiming={pendingGameId === game.id}
                    busy={running || (pendingGameId !== null && pendingGameId !== game.id)}
                    onClaim={onClaim}
                    onSignIn={onSignIn}
                    onOpen={onOpenGame}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-inline">
                <div className="empty-inline-icon">
                  <Icon name="gift" size={22} />
                </div>
                <div className="empty-inline-text">
                  <strong>{state.lastRunAt ? 'No free games listed right now.' : 'Your shelf is waiting.'}</strong>
                  <p>
                    {state.lastRunAt
                      ? 'New giveaways will show up on the next check.'
                      : 'Load current giveaways from your enabled stores.'}
                  </p>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onRun} disabled={running}>
                  <Icon name="refresh" size={15} />
                  Check stores
                </button>
              </div>
            )}
          </section>

          {state.history.length > 0 ? (
            <section className="section">
              <div className="section-head">
                <div>
                  <h2>Recent claims</h2>
                  <p>Games ClaimShelf added to your accounts.</p>
                </div>
                <button type="button" className="link-btn" onClick={() => onNavigate('claimed')}>
                  View all
                  <Icon name="arrowRight" size={15} />
                </button>
              </div>
              <div className="recent-list">
                {state.history.slice(0, 3).map((record) => (
                  <button
                    type="button"
                    className="recent-row"
                    key={record.id}
                    onClick={() => onOpenGame(record.gameId)}
                    title="Open the store page"
                  >
                    <div className="recent-thumb">
                      <GameImage
                        src={record.image}
                        fallback={
                          <div className={`thumb-fallback thumb-fallback-${record.store}`}>
                            <StoreMark store={record.store} size="sm" />
                          </div>
                        }
                      />
                    </div>
                    <div className="recent-text">
                      <span className="recent-title">{record.title}</span>
                      <span className="recent-sub">
                        <StoreMark store={record.store} size="xs" />
                        {STORE_META[record.store].shortName} · {formatDateTime(record.claimedAt)}
                      </span>
                    </div>
                    <Icon name="external" size={15} />
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="overview-side">
          <section className="panel side-panel">
            <div className="side-head">
              <h3>Store connections</h3>
              <button type="button" className="link-btn" onClick={() => onNavigate('stores')}>
                Manage
                <Icon name="chevronRight" size={14} />
              </button>
            </div>
            <div className="store-rows">
              {STORE_IDS.map((store) => {
                const meta = STORE_META[store];
                const status = state.stores[store];
                const enabled = state.settings.stores[store];
                const rowState = !enabled
                  ? 'off'
                  : status.login === 'connected'
                    ? 'connected'
                    : status.login === 'signed_out'
                      ? 'needs'
                      : 'unknown';
                const label =
                  rowState === 'off'
                    ? 'Turned off'
                    : rowState === 'connected'
                      ? 'Connected'
                      : rowState === 'needs'
                        ? 'Sign in needed'
                        : 'Not signed in';
                return (
                  <div className="store-row" key={store}>
                    <StoreMark store={store} size="md" />
                    <div className="store-row-text">
                      <div className="store-row-name">{meta.shortName}</div>
                      <div className={`store-row-status status-${rowState}`}>
                        <span className="status-dot" />
                        {state.loginWindow === store ? 'Sign-in window open' : label}
                      </div>
                    </div>
                    {rowState === 'connected' ? (
                      <span className="store-ok" title="Signed in">
                        <Icon name="check" size={14} />
                      </span>
                    ) : rowState === 'off' ? (
                      <span className="store-off-label">Off</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-soft btn-xs"
                        onClick={() => onSignIn(store)}
                        disabled={Boolean(state.loginWindow) && state.loginWindow !== store}
                      >
                        {state.loginWindow === store ? 'Show' : 'Sign in'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {upcoming.length > 0 ? (
            <section className="panel side-panel">
              <div className="side-head">
                <h3>Coming next</h3>
                <button type="button" className="link-btn" onClick={() => onNavigate('games')}>
                  See
                  <Icon name="chevronRight" size={14} />
                </button>
              </div>
              <div className="upcoming-list">
                {upcoming.slice(0, 2).map((game) => {
                  const tile = startTile(game.startAt);
                  return (
                    <div className="upcoming-row" key={game.id}>
                      <div className="upcoming-date">
                        {tile ? (
                          <>
                            <span>{tile.month}</span>
                            <strong>{tile.day}</strong>
                          </>
                        ) : (
                          <Icon name="gift" size={18} />
                        )}
                      </div>
                      <div className="upcoming-body">
                        <div className="upcoming-title" title={game.title}>
                          {game.title}
                        </div>
                        <div className="upcoming-sub">
                          <StoreMark store={game.store} size="xs" />
                          {STORE_META[game.store].shortName} · {formatStartsAt(game.startAt)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="panel side-panel vault-note">
            <div className="vault-note-icon">
              <Icon name="lock" size={21} />
            </div>
            <div>
              <h3>A shelf that stays yours</h3>
              <p>Sign-ins, history and settings live in an encrypted vault on this PC. Nothing is sent to us.</p>
              <button type="button" className="link-btn" onClick={() => onNavigate('settings')}>
                Data &amp; privacy
                <Icon name="arrowRight" size={14} />
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
