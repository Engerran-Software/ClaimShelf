import { useState } from 'react';
import { STORE_IDS, type AppState, type Game, type StoreId } from '../../shared/types';
import { STORE_META, isInLibrary } from '../../shared/stores';
import { formatRelative } from '../../shared/format';
import { Icon } from '../components/Icon';
import { StoreMark } from '../components/StoreMark';
import { GameCard } from '../components/GameCard';
import { GameGridSkeleton } from '../components/Skeletons';
import type { PageActions } from './page-actions';

type StoreFilter = StoreId | 'all';
type ViewFilter = 'all' | 'current' | 'upcoming';

interface FreeGamesPageProps extends PageActions {
  state: AppState;
  now: number;
  pendingGameId: string | null;
}

const VIEWS: { id: ViewFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'current', label: 'Free now' },
  { id: 'upcoming', label: 'Coming next' },
];

export function FreeGamesPage({
  state,
  now,
  pendingGameId,
  onRun,
  onClaim,
  onSignIn,
  onOpenGame,
  onNavigate,
}: FreeGamesPageProps) {
  const [storeFilter, setStoreFilter] = useState<StoreFilter>('all');
  const [view, setView] = useState<ViewFilter>('all');
  const [query, setQuery] = useState('');

  const running = state.run.status === 'running';
  const initialLoading = state.listLoading && state.games.length === 0;
  const needle = query.trim().toLowerCase();

  const inView = (game: Game) =>
    view === 'all' || (view === 'current' ? !game.upcoming : game.upcoming);

  const matchesQuery = (game: Game) => {
    if (!needle) return true;
    return (
      game.title.toLowerCase().includes(needle) ||
      (game.description ?? '').toLowerCase().includes(needle) ||
      STORE_META[game.store].shortName.toLowerCase().includes(needle)
    );
  };

  const enabledGames = state.games.filter((game) => state.settings.stores[game.store]);

  const countFor = (store: StoreFilter) =>
    enabledGames.filter(
      (game) => inView(game) && matchesQuery(game) && (store === 'all' || game.store === store),
    ).length;

  const matchesFilters = (game: Game) =>
    (storeFilter === 'all' || game.store === storeFilter) && matchesQuery(game);

  const current = enabledGames.filter((game) => !game.upcoming && matchesFilters(game));
  const upcoming = enabledGames.filter((game) => game.upcoming && matchesFilters(game));
  const total = (view !== 'upcoming' ? current.length : 0) + (view !== 'current' ? upcoming.length : 0);
  const anyUpcoming = enabledGames.some((game) => game.upcoming);
  const filtersActive = storeFilter !== 'all' || needle !== '' || view !== 'all';
  const errorStores = STORE_IDS.filter((store) => state.feedErrors[store]);

  const clearFilters = () => {
    setStoreFilter('all');
    setView('all');
    setQuery('');
  };

  const cardProps = {
    now,
    onClaim,
    onSignIn,
    onOpen: onOpenGame,
  };

  const renderCards = (list: Game[]) => (
    <div className="game-grid">
      {list.map((game) => (
        <GameCard
          key={game.id}
          game={game}
          {...cardProps}
          login={state.stores[game.store].login}
          storeEnabled={state.settings.stores[game.store]}
          inLibrary={isInLibrary(game, state)}
          claiming={pendingGameId === game.id}
          busy={running || (pendingGameId !== null && pendingGameId !== game.id)}
        />
      ))}
    </div>
  );

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            Discover
          </div>
          <h1 className="page-title">Free games</h1>
          <p className="page-sub">
            Every live and upcoming giveaway from the stores you have turned on.
          </p>
        </div>
        <div className="freshness">
          <span className={`freshness-dot${state.listLoading ? ' is-busy' : ''}`} />
          {state.listLoading ? 'Updating list…' : `List updated ${formatRelative(state.listFetchedAt, now)}`}
        </div>
      </header>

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

      {initialLoading ? (
        <section className="section">
          <div className="section-title-row">
            <h2>Free now</h2>
            <span className="updating">
              <span className="spinner spinner-xs spinner-amber" />
              Gathering games from your stores…
            </span>
          </div>
          <GameGridSkeleton count={6} />
        </section>
      ) : state.games.length === 0 ? (
        <div className="empty-state panel">
          <div className="empty-state-art">
            <Icon name="gift" size={34} />
          </div>
          <h2>{state.lastRunAt ? 'No free games listed right now' : 'No free games loaded yet'}</h2>
          <p>
            {state.lastRunAt
              ? 'None of your enabled stores have a live freebie at the moment. ClaimShelf will look again on its next check.'
              : 'Check your stores to load the current giveaways. It only takes a moment.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={onRun} disabled={running}>
            {running ? (
              <>
                <span className="spinner spinner-sm" />
                Checking…
              </>
            ) : (
              <>
                <Icon name="refresh" size={16} />
                Check stores now
              </>
            )}
          </button>
        </div>
      ) : (
        <>
          <div className="games-toolbar">
            <div className="filter-row">
              <div className="chip-group" role="group" aria-label="Filter by store">
                <button
                  type="button"
                  className={`chip${storeFilter === 'all' ? ' is-active' : ''}`}
                  aria-pressed={storeFilter === 'all'}
                  onClick={() => setStoreFilter('all')}
                >
                  All stores
                  <span className="chip-count">{countFor('all')}</span>
                </button>
                {STORE_IDS.filter((store) => state.settings.stores[store]).map((store) => (
                  <button
                    key={store}
                    type="button"
                    className={`chip${storeFilter === store ? ' is-active' : ''}`}
                    aria-pressed={storeFilter === store}
                    onClick={() => setStoreFilter(store)}
                  >
                    <StoreMark store={store} size="xs" />
                    {STORE_META[store].shortName}
                    <span className="chip-count">{countFor(store)}</span>
                  </button>
                ))}
              </div>
              <label className="search-field">
                <Icon name="search" size={17} />
                <input
                  type="search"
                  placeholder="Search games"
                  aria-label="Search games"
                  value={query}
                  maxLength={80}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query ? (
                  <button
                    type="button"
                    className="search-clear"
                    aria-label="Clear search"
                    onClick={() => setQuery('')}
                  >
                    <Icon name="x" size={14} />
                  </button>
                ) : null}
              </label>
            </div>

            <div className="filter-row filter-row-bottom">
              <div className="segmented" role="group" aria-label="Filter by release window">
                {VIEWS.map((item) => {
                  const count =
                    item.id === 'all'
                      ? current.length + upcoming.length
                      : item.id === 'current'
                        ? current.length
                        : upcoming.length;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`seg${view === item.id ? ' is-active' : ''}`}
                      aria-pressed={view === item.id}
                      onClick={() => setView(item.id)}
                    >
                      {item.label}
                      <span className="seg-count">{count}</span>
                    </button>
                  );
                })}
              </div>
              <span className="result-count">
                {total} {total === 1 ? 'game' : 'games'}
                {state.listLoading ? (
                  <span className="updating">
                    <span className="spinner spinner-xs" />
                    Updating
                  </span>
                ) : null}
              </span>
            </div>
          </div>

          {total === 0 && view === 'upcoming' && !anyUpcoming && !filtersActive ? (
            <div className="empty-state panel">
              <div className="empty-state-art empty-state-art-cool">
                <Icon name="calendar" size={32} />
              </div>
              <h2>No upcoming giveaways right now</h2>
              <p>Epic usually reveals its next free game a week ahead. It will appear here when it does.</p>
              <button type="button" className="btn btn-secondary" onClick={() => setView('current')}>
                View free games
              </button>
            </div>
          ) : total === 0 ? (
            <div className="empty-state panel">
              <div className="empty-state-art empty-state-art-cool">
                <Icon name="search" size={32} />
              </div>
              <h2>No games match this view</h2>
              <p>Try another store, another release window, or clear your search.</p>
              <button type="button" className="btn btn-secondary" onClick={clearFilters}>
                <Icon name="x" size={15} />
                Clear filters
              </button>
            </div>
          ) : (
            <>
              {view !== 'upcoming' && current.length > 0 ? (
                <section className="section">
                  <div className="section-title-row">
                    <h2>Free now</h2>
                    <span className="count-pill">{current.length}</span>
                    <span className="section-note">End times are shown in your local time.</span>
                  </div>
                  {renderCards(current)}
                </section>
              ) : null}

              {view === 'current' && current.length === 0 && anyUpcoming ? (
                <div className="empty-inline">
                  <div className="empty-inline-icon">
                    <Icon name="clock" size={22} />
                  </div>
                  <div className="empty-inline-text">
                    <strong>Nothing free right now in this view.</strong>
                    <p>Upcoming giveaways are listed under Coming next.</p>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setView('upcoming')}>
                    View coming next
                  </button>
                </div>
              ) : null}

              {view !== 'current' && upcoming.length > 0 ? (
                <section className="section">
                  <div className="section-title-row">
                    <h2>Coming next</h2>
                    <span className="count-pill count-pill-cool">{upcoming.length}</span>
                    <span className="section-note">Not free yet. ClaimShelf will pick these up when they go live.</span>
                  </div>
                  {renderCards(upcoming)}
                </section>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
