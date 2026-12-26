import type { Game, StoreId, StoreLogin } from '../../shared/types';
import { STORE_META } from '../../shared/stores';
import { formatEndsAt, formatStartsAt } from '../../shared/format';
import { Icon } from './Icon';
import { StoreMark } from './StoreMark';
import { GameImage } from './GameImage';

interface GameCardProps {
  game: Game;
  now: number;
  login: StoreLogin;
  storeEnabled: boolean;
  inLibrary: boolean;
  claiming: boolean;
  busy: boolean;
  variant?: 'grid' | 'compact';
  onClaim: (game: Game) => void;
  onSignIn: (store: StoreId) => void;
  onOpen: (gameId: string) => void;
}

export function GameCard({
  game,
  now,
  login,
  storeEnabled,
  inLibrary,
  claiming,
  busy,
  variant = 'grid',
  onClaim,
  onSignIn,
  onOpen,
}: GameCardProps) {
  const meta = STORE_META[game.store];
  const endMs = game.endsAt ? Date.parse(game.endsAt) : NaN;
  const remaining = endMs - now;
  const urgent =
    !game.upcoming && !inLibrary && Number.isFinite(endMs) && remaining > 0 && remaining < 86_400_000;
  const skipped = Boolean(game.skipped && game.skipReason) && !inLibrary && !game.upcoming && !game.notFree;
  const badge = inLibrary
    ? { text: 'In library', tone: 'owned' }
    : game.upcoming
      ? { text: 'Coming soon', tone: 'soon' }
      : game.unavailable
        ? { text: 'Unavailable', tone: 'muted' }
        : game.notFree
          ? { text: 'No longer free', tone: 'muted' }
          : { text: 'Free', tone: 'free' };

  const timeLabel = game.upcoming
    ? formatStartsAt(game.startAt)
    : endMs <= now && Number.isFinite(endMs)
      ? 'Ended'
      : formatEndsAt(game.endsAt, now);

  return (
    <article
      className={`game-card game-card-${variant}${inLibrary ? ' is-owned' : ''}${game.upcoming ? ' is-upcoming' : ''}${skipped ? ' is-skipped' : ''}`}
    >
      <div className="game-cover">
        <GameImage
          src={game.image}
          className="game-cover-img"
          fallback={
            <div className={`cover-fallback cover-fallback-${game.store}`}>
              <StoreMark store={game.store} size="lg" />
            </div>
          }
        />
        <div className="game-cover-shade" />
        <span className={`cover-store cover-store-${game.store}`}>
          <StoreMark store={game.store} size="xs" />
          {meta.shortName}
        </span>
        <span className={`cover-badge cover-badge-${badge.tone}`}>{badge.text}</span>
      </div>

      <div className="game-body">
        <h3 className="game-title" title={game.title}>
          {game.title}
        </h3>
        {game.description ? <p className="game-desc">{game.description}</p> : null}

        <div className="game-meta">
          <span className={`game-time${urgent ? ' is-urgent' : ''}`}>
            <Icon name={game.upcoming ? 'calendar' : 'clock'} size={14} />
            {timeLabel}
          </span>
          <span className="game-meta-right">
            {typeof game.rating === 'number' ? (
              <span className={`game-rating${game.skipped ? ' is-low' : ''}`} title="Steam review score">
                <Icon name="star" size={13} filled />
                {game.rating}%
              </span>
            ) : null}
            {skipped ? (
              <span className="game-skipped-tag" title={game.skipReason}>
                Skipped by rule
              </span>
            ) : null}
          </span>
        </div>

        {skipped && game.skipReason ? (
          <p className="skip-note">
            <Icon name="info" size={14} />
            <span>{game.skipReason}. You can still claim it by hand.</span>
          </p>
        ) : null}

        <div className="game-actions">
          {inLibrary ? (
            <span className="game-owned">
              <Icon name="checkCircle" size={16} />
              In your library
            </span>
          ) : game.upcoming ? (
            <>
              <span className="game-note">Not free yet</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(game.id)}>
                Store page
                <Icon name="external" size={14} />
              </button>
            </>
          ) : game.unavailable ? (
            <>
              <span className="game-note">Unavailable for this account</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(game.id)}>
                Store page
                <Icon name="external" size={14} />
              </button>
            </>
          ) : game.notFree ? (
            <>
              <span className="game-note">No longer free</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(game.id)}>
                Store page
                <Icon name="external" size={14} />
              </button>
            </>
          ) : !storeEnabled ? (
            <span className="game-note">{meta.shortName} is turned off</span>
          ) : login !== 'connected' ? (
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onSignIn(game.store)}
              >
                <Icon name="login" size={15} />
                Sign in to claim
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => onOpen(game.id)}
                aria-label={`Open ${game.title} store page`}
                title="Open store page"
              >
                <Icon name="external" size={16} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onClaim(game)}
                disabled={claiming || busy}
              >
                {claiming ? (
                  <>
                    <span className="spinner spinner-sm" />
                    Claiming…
                  </>
                ) : (
                  <>
                    <Icon name="download" size={15} />
                    Claim
                  </>
                )}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => onOpen(game.id)}
                aria-label={`Open ${game.title} store page`}
                title="Open store page"
              >
                <Icon name="external" size={16} />
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
