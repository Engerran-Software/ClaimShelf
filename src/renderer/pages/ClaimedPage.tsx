import { useState } from 'react';
import { STORE_IDS, type AppState } from '../../shared/types';
import { STORE_META } from '../../shared/stores';
import { formatDateTime, groupClaimsByMonth } from '../../shared/format';
import { Icon } from '../components/Icon';
import { StoreMark } from '../components/StoreMark';
import { GameImage } from '../components/GameImage';
import type { PageId } from '../nav';

interface ClaimedPageProps {
  state: AppState;
  exporting: boolean;
  onExport: () => void;
  onOpenGame: (gameId: string) => void;
  onNavigate: (page: PageId) => void;
}

export function ClaimedPage({ state, exporting, onExport, onOpenGame, onNavigate }: ClaimedPageProps) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const total = state.history.length;
  const filtered = state.history.filter((record) => {
    if (!needle) return true;
    return (
      record.title.toLowerCase().includes(needle) ||
      STORE_META[record.store].shortName.toLowerCase().includes(needle)
    );
  });
  const groups = groupClaimsByMonth(filtered);

  const countStore = (store: string) =>
    state.history.filter((record) => record.store === store).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            Your collection
          </div>
          <h1 className="page-title">Claimed games</h1>
          <p className="page-sub">A record of every game ClaimShelf has added to your accounts.</p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onExport}
            disabled={total === 0 || exporting}
          >
            {exporting ? <span className="spinner spinner-sm" /> : <Icon name="download" size={16} />}
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
      </header>

      {total === 0 ? (
        <div className="empty-state panel">
          <div className="empty-state-art">
            <Icon name="sparkles" size={34} />
          </div>
          <h2>Your shelf is still empty</h2>
          <p>
            When ClaimShelf claims a free game, it lands here with the date and the store. You can also
            export the list as a CSV file.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('games')}>
            <Icon name="gift" size={16} />
            Browse free games
          </button>
        </div>
      ) : (
        <>
          <div className="claim-stats">
            {STORE_IDS.map((store) => (
              <div className={`claim-stat tone-${store}`} key={store}>
                <StoreMark store={store} size="md" />
                <div>
                  <div className="claim-stat-count">{countStore(store)}</div>
                  <div className="claim-stat-label">{STORE_META[store].shortName}</div>
                </div>
              </div>
            ))}
            <div className="claim-stat claim-stat-total">
              <div className="claim-total-icon">
                <Icon name="checkCircle" size={21} />
              </div>
              <div>
                <div className="claim-stat-count">{total}</div>
                <div className="claim-stat-label">Total claims</div>
              </div>
            </div>
          </div>

          <div className="claims-toolbar">
            <label className="search-field">
              <Icon name="search" size={17} />
              <input
                type="search"
                placeholder="Search claimed games or stores"
                aria-label="Search claimed games"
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
            <span className="claims-count">
              {filtered.length} of {total} {total === 1 ? 'claim' : 'claims'}
            </span>
          </div>

          {groups.length === 0 ? (
            <div className="empty-state panel">
              <div className="empty-state-art empty-state-art-cool">
                <Icon name="search" size={32} />
              </div>
              <h2>No claims match “{query.trim()}”</h2>
              <p>Try a different title, or search for a store name like Steam or GOG.</p>
              <button type="button" className="btn btn-secondary" onClick={() => setQuery('')}>
                <Icon name="x" size={15} />
                Clear search
              </button>
            </div>
          ) : (
            <div className="claims-groups">
              {groups.map((group) => (
                <section className="month-group" key={group.month}>
                  <div className="month-head">
                    <h2>{group.month}</h2>
                    <span className="month-count">
                      {group.records.length} {group.records.length === 1 ? 'claim' : 'claims'}
                    </span>
                    <span className="month-line" />
                  </div>
                  <div className="claim-list panel">
                    {group.records.map((record) => (
                      <div className="claim-row" key={record.id}>
                        <div className="claim-thumb">
                          <GameImage
                            src={record.image}
                            fallback={
                              <div className={`thumb-fallback thumb-fallback-${record.store}`}>
                                <StoreMark store={record.store} size="sm" />
                              </div>
                            }
                          />
                        </div>
                        <div className="claim-main">
                          <div className="claim-title">{record.title}</div>
                          <div className="claim-sub">
                            <span className="claim-store">
                              <StoreMark store={record.store} size="xs" />
                              {STORE_META[record.store].shortName}
                            </span>
                            <span className="claim-dot">·</span>
                            <span>{formatDateTime(record.claimedAt)}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => onOpenGame(record.gameId)}
                          title="Open store page"
                          aria-label={`Open ${record.title} in the store`}
                        >
                          <Icon name="external" size={17} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
