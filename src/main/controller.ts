import { app, BrowserWindow, dialog, shell, type WebContents } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  STORE_IDS,
  isStoreId,
  normalizeSettings,
  type AppState,
  type ClaimOutcome,
  type Game,
  type RunState,
  type SecurityInfo,
  type Settings,
  type StoreId,
  type StoreLogin,
} from '../shared/types';
import type { ClaimGameResult, ExportResult, ToastMessage } from '../shared/api';
import { STORE_META, hostMatches, isHttpUrl, isInLibrary, isStoreUrl } from '../shared/stores';
import { computeNextRunAt } from '../shared/schedule';
import { claimsToCsv } from '../shared/csv';
import { friendlyError } from '../shared/format';
import { STORE_ADAPTERS } from './stores';
import { claimEpicInWindow } from './epic-window';
import { StoreSessions } from './sessions';
import { defaultVaultData, type Vault, type VaultCipher, type VaultData } from './vault';

type RunKind = 'auto' | 'manual';

export interface ControllerOptions {
  vault: Vault;
  cipher: VaultCipher;
  initialData: VaultData;
  loadError?: string;
  version: string;
  emitState: (state: AppState) => void;
  emitToast: (toast: ToastMessage) => void;
  emitNotification: (title: string, body: string) => void;
  showMainWindow: () => void;
  getMainWindow: () => BrowserWindow | null;
}

interface ClaimCallbacks {
  onProgress(message: string): void;
  onNeedsUser(message: string): void;
}

interface FeedResult {
  succeeded: StoreId[];
  failed: Partial<Record<StoreId, string>>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function listStores(stores: readonly StoreId[]): string {
  const names = stores.map((store) => STORE_META[store].shortName);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function linesWithMore(lines: readonly string[]): string {
  const shown = lines.slice(0, 5);
  const extra = lines.length - shown.length;
  return `${shown.join('\n')}${extra > 0 ? `\nand ${extra} more` : ''}`;
}

export class AppController {
  private data: VaultData;
  private readonly sessions: StoreSessions;

  private run: RunState = { status: 'idle' };
  private listLoading = false;
  private feedErrors: Partial<Record<StoreId, string>> = {};

  private loginWindow: BrowserWindow | null = null;
  private loginWindowStore: StoreId | null = null;
  private loginPoll: NodeJS.Timeout | null = null;
  private loginProbeBusy = false;
  private loginDetected = false;
  private lastProbeAt = 0;

  private nextAtMs: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private pendingStartup = true;

  private runPromise: Promise<void> | null = null;
  private manualPromise: Promise<ClaimGameResult> | null = null;
  private listingPromise: Promise<void> | null = null;
  private readonly sessionVersions: Record<StoreId, number> = {
    epic: 0,
    steam: 0,
    gog: 0,
    indiegala: 0,
  };
  private activeClaimAbort: AbortController | null = null;

  private saveTimer: NodeJS.Timeout | null = null;
  private saveError: string | undefined;
  private loadError: string | undefined;
  private started = false;
  private shuttingDown = false;

  constructor(private readonly options: ControllerOptions) {
    this.data = options.initialData;
    this.loadError = options.loadError;
    this.sessions = new StoreSessions(() => this.data, () => this.markDirty(), options.cipher.persistent);
  }

  // ---------------------------------------------------------------- state

  getState(): AppState {
    const enabledGames = this.data.games.filter((game) => this.data.settings.stores[game.store]);
    const feedErrors: Partial<Record<StoreId, string>> = {};
    for (const store of STORE_IDS) {
      if (this.data.settings.stores[store] && this.feedErrors[store]) feedErrors[store] = this.feedErrors[store];
    }
    return {
      settings: this.data.settings,
      stores: this.data.storeStatuses,
      games: enabledGames,
      history: [...this.data.history].sort((a, b) => Date.parse(b.claimedAt) - Date.parse(a.claimedAt)),
      claimedKeys: [...this.data.claimedKeys],
      lastRunAt: this.data.lastRunAt,
      nextRunAt: this.nextAtMs !== null ? new Date(this.nextAtMs).toISOString() : null,
      listFetchedAt: this.data.listFetchedAt,
      listLoading: this.listLoading,
      feedErrors,
      run: this.run,
      security: this.securityInfo(),
      loginWindow: this.loginWindow && !this.loginWindow.isDestroyed() ? this.loginWindowStore : null,
      version: this.options.version,
    };
  }

  private securityInfo(): SecurityInfo {
    const base = this.options.cipher;
    const detailParts = [base.detail];
    if (this.loadError) detailParts.push(this.loadError);
    return {
      persistent: base.persistent,
      label: base.label,
      detail: detailParts.join(' '),
      dataPath: app.getPath('userData'),
      ...(this.saveError ? { saveError: this.saveError } : {}),
      ...(this.loadError ? { loadError: this.loadError } : {}),
    };
  }

  private push(): void {
    this.options.emitState(this.getState());
  }

  private toast(kind: ToastMessage['kind'], message: string): void {
    this.options.emitToast({ kind, message });
  }

  private markDirty(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.persistNow();
    }, 700);
  }

  async persistNow(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const snapshot = structuredClone(this.data);
    const result = await this.options.vault.save(snapshot);
    const previous = this.saveError;
    if (result.ok) this.saveError = undefined;
    else if (result.error) this.saveError = result.error;
    if (previous !== this.saveError) this.push();
  }

  // ---------------------------------------------------------------- lifecycle

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.sessions.restoreAll();
    this.reschedule(Date.now(), true);
    void this.refreshLogins();
    this.refreshListings();
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    this.clearTimer();
    if (this.loginPoll) {
      clearInterval(this.loginPoll);
      this.loginPoll = null;
    }
    if (this.loginWindow && !this.loginWindow.isDestroyed()) this.loginWindow.destroy();
    this.loginWindow = null;
    this.loginWindowStore = null;
    if (this.activeClaimAbort) {
      this.activeClaimAbort.abort();
      this.activeClaimAbort = null;
    }
    try {
      await this.sessions.snapshotAll();
    } catch {
      // Sign-in data that could not be snapshotted is left as the last saved snapshot.
    }
    await this.persistNow();
  }

  // ---------------------------------------------------------------- schedule

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private reschedule(nowMs: number = Date.now(), pushState = true): void {
    this.clearTimer();
    const next = computeNextRunAt(this.data.settings, this.data.lastRunAt, nowMs, this.pendingStartup);
    this.nextAtMs = next;
    if (next !== null) {
      const delay = Math.max(0, Math.min(next - nowMs, 2_147_000_000));
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.onTimer();
      }, delay);
    }
    if (pushState) this.push();
  }

  private postpone(ms: number): void {
    this.clearTimer();
    this.nextAtMs = Date.now() + ms;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.onTimer();
    }, ms);
    this.push();
  }

  private async onTimer(): Promise<void> {
    if (this.shuttingDown) return;
    if (!this.data.settings.autoClaim) {
      this.nextAtMs = null;
      this.push();
      return;
    }
    if (this.nextAtMs !== null && this.nextAtMs > Date.now() + 1500) {
      this.reschedule();
      return;
    }
    if (this.runPromise || this.manualPromise || this.loginWindow) {
      this.postpone(15_000);
      return;
    }
    this.nextAtMs = null;
    this.requestRun('auto');
  }

  requestRun(kind: RunKind): boolean {
    if (this.runPromise || this.manualPromise || this.shuttingDown) {
      if (kind === 'manual') this.toast('info', 'A check is already running. Give it a moment.');
      return false;
    }
    const startedAt = new Date().toISOString();
    const task = this.doRun(kind)
      .catch((error: unknown) => {
        const finishedAt = new Date().toISOString();
        this.run = {
          status: 'error',
          kind: 'check',
          startedAt,
          finishedAt,
          message: friendlyError(error),
        };
        this.data.lastRunAt = finishedAt;
        this.pendingStartup = false;
        this.markDirty();
      })
      .finally(() => {
        this.runPromise = null;
        if (this.shuttingDown) this.push();
        else this.reschedule();
      });
    this.runPromise = task;
    return true;
  }

  // ---------------------------------------------------------------- feeds

  private ctxFor(store: StoreId) {
    return {
      fetch: this.sessions.fetch(store),
      now: new Date(),
      steamMinRating: this.data.settings.steamMinRating,
    };
  }

  private cleanGames(store: StoreId, games: readonly Game[]): Game[] {
    const result: Game[] = [];
    const seen = new Set<string>();
    for (const game of games) {
      if (result.length >= 120) break;
      if (!game || typeof game.id !== 'string' || !game.id || seen.has(game.id)) continue;
      if (typeof game.title !== 'string' || !game.title || !isStoreUrl(game.url, store)) continue;
      seen.add(game.id);
      const clean: Game = {
        id: game.id.slice(0, 200),
        store,
        title: game.title.slice(0, 300),
        url: game.url,
        upcoming: game.upcoming === true,
      };
      if (game.description) clean.description = game.description.slice(0, 600);
      if (game.image && /^https:\/\//.test(game.image)) clean.image = game.image;
      if (game.startAt) clean.startAt = game.startAt;
      if (game.endsAt) clean.endsAt = game.endsAt;
      if (game.claimId) clean.claimId = String(game.claimId).slice(0, 100);
      if (typeof game.rating === 'number' || game.rating === null) clean.rating = game.rating;
      if (game.inLibrary === true) clean.inLibrary = true;
      if (game.unavailable === true) clean.unavailable = true;
      if (game.notFree === true) clean.notFree = true;
      if (game.skipped === true) clean.skipped = true;
      if (game.skipReason) clean.skipReason = game.skipReason.slice(0, 120);
      result.push(clean);
    }
    return result;
  }

  private applyLogin(store: StoreId, login: StoreLogin, note?: string): void {
    if (!isStoreId(store) || login === 'unknown') return;
    this.data.storeStatuses[store] = {
      login,
      checkedAt: new Date().toISOString(),
      ...(note ? { note } : {}),
    };
  }

  private async fetchFeeds(): Promise<FeedResult> {
    const enabled = STORE_IDS.filter((store) => this.data.settings.stores[store]);
    const fetched = new Map<StoreId, Game[]>();
    const failed: Partial<Record<StoreId, string>> = {};
    const logins: Partial<Record<StoreId, StoreLogin>> = {};
    const versions = { ...this.sessionVersions };

    await Promise.all(enabled.map(async (store) => {
      try {
        const feed = await STORE_ADAPTERS[store].fetchFeed(this.ctxFor(store));
        if (this.sessionVersions[store] !== versions[store]) return;
        fetched.set(store, this.cleanGames(store, feed.games));
        if (feed.login && feed.login !== 'unknown') logins[store] = feed.login;
      } catch (error) {
        if (this.sessionVersions[store] !== versions[store]) return;
        failed[store] = friendlyError(error);
      } finally {
        if (this.sessionVersions[store] === versions[store]) {
          await this.sessions.snapshot(store).catch(() => undefined);
        }
      }
    }));

    const merged: Game[] = [];
    for (const store of STORE_IDS) {
      if (!this.data.settings.stores[store]) continue;
      if (this.sessionVersions[store] !== versions[store]) {
        merged.push(...this.data.games.filter((game) => game.store === store));
        continue;
      }
      if (fetched.has(store)) merged.push(...(fetched.get(store) ?? []));
      else merged.push(...this.data.games.filter((game) => game.store === store));
    }
    this.data.games = merged.slice(0, 300);
    this.feedErrors = failed;
    for (const [store, login] of Object.entries(logins) as [StoreId, StoreLogin][]) {
      this.applyLogin(store, login);
    }
    if (fetched.size > 0) this.data.listFetchedAt = new Date().toISOString();
    return { succeeded: [...fetched.keys()], failed };
  }

  private refreshListings(): void {
    if (this.listingPromise || this.runPromise || this.manualPromise || this.shuttingDown) return;
    this.listLoading = true;
    this.push();
    const promise = (async () => {
      try {
        await this.fetchFeeds();
      } catch {
        // Per-store errors are recorded in feedErrors.
      } finally {
        this.listLoading = false;
        this.listingPromise = null;
        this.markDirty();
        this.push();
      }
    })();
    this.listingPromise = promise;
  }

  private async refreshLogins(): Promise<void> {
    if (this.shuttingDown) return;
    const enabled = STORE_IDS.filter((store) => this.data.settings.stores[store]);
    await Promise.all(enabled.map(async (store) => {
      try {
        const result = await STORE_ADAPTERS[store].checkLogin(this.ctxFor(store));
        if (result.login !== 'unknown') this.applyLogin(store, result.login, result.note);
      } catch {
        // Unknown stays unknown; the next claim or feed will tell more.
      } finally {
        await this.sessions.snapshot(store).catch(() => undefined);
      }
    }));
    this.markDirty();
    this.push();
  }

  // ---------------------------------------------------------------- claims

  private recordClaim(game: Game, at: string): void {
    if (!this.data.history.some((record) => record.gameId === game.id)) {
      this.data.history.unshift({
        id: randomUUID(),
        gameId: game.id,
        store: game.store,
        title: game.title,
        ...(game.image ? { image: game.image } : {}),
        url: game.url,
        claimedAt: at,
      });
      this.data.history = this.data.history.slice(0, 5000);
    }
    this.markClaimed(game);
  }

  private markClaimed(game: Game): void {
    if (!this.data.claimedKeys.includes(game.id)) this.data.claimedKeys.unshift(game.id);
    this.data.claimedKeys = this.data.claimedKeys.slice(0, 2000);
    game.inLibrary = true;
    const listed = this.data.games.find((item) => item.id === game.id);
    if (listed) listed.inLibrary = true;
  }

  private applyOutcome(game: Game, outcome: ClaimOutcome, at: string): void {
    switch (outcome.kind) {
      case 'claimed':
        this.recordClaim(game, at);
        if (game.store === 'epic') this.applyLogin('epic', 'connected');
        break;
      case 'already_claimed':
        this.markClaimed(game);
        if (game.store === 'epic') this.applyLogin('epic', 'connected');
        break;
      case 'signed_out':
        this.applyLogin(game.store, 'signed_out', `Sign in to ${STORE_META[game.store].shortName} to keep claiming.`);
        break;
      case 'unavailable':
        game.unavailable = true;
        if (game.store === 'epic') this.applyLogin('epic', 'connected');
        break;
      case 'not_free':
        game.notFree = true;
        if (game.store === 'epic') this.applyLogin('epic', 'connected');
        break;
      case 'failed':
        break;
    }
  }

  private async executeClaim(game: Game, callbacks: ClaimCallbacks): Promise<ClaimOutcome> {
    let outcome: ClaimOutcome;
    const abort = game.store === 'epic' ? new AbortController() : null;
    if (abort) this.activeClaimAbort = abort;
    try {
      if (game.store === 'epic') outcome = await claimEpicInWindow(game, this.sessions, callbacks, abort?.signal);
      else outcome = await STORE_ADAPTERS[game.store].claim(game, this.ctxFor(game.store));
    } catch (error) {
      outcome = { kind: 'failed', message: friendlyError(error) };
    } finally {
      if (abort && this.activeClaimAbort === abort) this.activeClaimAbort = null;
    }
    await this.sessions.snapshot(game.store).catch(() => undefined);
    return outcome;
  }

  private async doRun(kind: RunKind): Promise<void> {
    const pendingListing = this.listingPromise;
    if (pendingListing) await pendingListing.catch(() => undefined);
    if (this.shuttingDown) return;

    const startedAt = new Date().toISOString();
    const enabledAtStart = STORE_IDS.filter((store) => this.data.settings.stores[store]);
    const manual = kind === 'manual';
    const willClaim = manual
      ? !this.data.settings.listOnly
      : this.data.settings.autoClaim && !this.data.settings.listOnly;

    if (enabledAtStart.length === 0) {
      this.run = {
        status: 'attention',
        kind: 'check',
        startedAt,
        finishedAt: startedAt,
        message: 'Turn on at least one store in Settings to start.',
      };
      this.data.lastRunAt = startedAt;
      this.pendingStartup = false;
      this.markDirty();
      return;
    }

    this.nextAtMs = null;
    this.run = {
      status: 'running',
      kind: willClaim ? 'claim' : 'check',
      startedAt,
      current: 'Checking stores for free games…',
      checked: 0,
      claimed: 0,
      skipped: 0,
      failed: 0,
    };
    this.push();

    const feeds = await this.fetchFeeds();
    const enabled = STORE_IDS.filter((store) => this.data.settings.stores[store]);
    const current = this.data.games.filter((game) =>
      !game.upcoming &&
      !game.unavailable &&
      !game.notFree &&
      !game.skipped &&
      this.data.settings.stores[game.store] &&
      !isInLibrary(game, this.data),
    );
    this.run.checked = current.length;
    this.run.current = willClaim
      ? `Found ${current.length} free game${current.length === 1 ? '' : 's'} to check.`
      : 'Free games updated.';
    this.push();

    const knownBefore = new Set(this.data.knownGameIds);
    const visible = this.data.games.filter((game) => !game.upcoming && !game.skipped && this.data.settings.stores[game.store]);
    const newVisible = visible.filter((game) => !knownBefore.has(game.id));
    this.data.knownGameIds = visible.map((game) => game.id).slice(0, 2000);

    const blockedStores = new Set<StoreId>();
    const signedOut = new Set<StoreId>();
    for (const store of enabled) {
      if (this.data.storeStatuses[store].login === 'signed_out') blockedStores.add(store);
    }
    // Mention a signed-out store only when it has a free game that could not be claimed.
    for (const game of current) if (blockedStores.has(game.store)) signedOut.add(game.store);

    const claimedTitles: string[] = [];
    let stoppedByListOnly = false;

    if (willClaim && feeds.succeeded.length > 0) {
      for (let index = 0; index < current.length; index += 1) {
        if (this.shuttingDown) break;
        if (this.data.settings.listOnly) {
          stoppedByListOnly = true;
          break;
        }
        const game = current[index];
        if (!this.data.settings.stores[game.store]) continue;
        if (isInLibrary(game, this.data)) continue;
        if (blockedStores.has(game.store)) {
          signedOut.add(game.store);
          continue;
        }

        this.run.current = `Claiming ${game.title}…`;
        this.push();
        const outcome = await this.executeClaim(game, {
          onProgress: (message) => {
            this.run.current = message;
            this.push();
          },
          onNeedsUser: (message) => {
            this.run.current = message;
            this.push();
            this.toast('attention', message);
          },
        });
        this.applyOutcome(game, outcome, new Date().toISOString());

        if (outcome.kind === 'claimed') {
          this.run.claimed = (this.run.claimed ?? 0) + 1;
          claimedTitles.push(`${game.title} (${STORE_META[game.store].shortName})`);
          this.toast('success', `Claimed ${game.title} on ${STORE_META[game.store].shortName}.`);
        } else if (outcome.kind === 'already_claimed') {
          this.run.skipped = (this.run.skipped ?? 0) + 1;
        } else if (outcome.kind === 'signed_out') {
          blockedStores.add(game.store);
          signedOut.add(game.store);
        } else if (outcome.kind === 'unavailable') {
          this.run.skipped = (this.run.skipped ?? 0) + 1;
        } else {
          this.run.failed = (this.run.failed ?? 0) + 1;
          if (outcome.kind === 'not_free') {
            // The game is marked "No longer free" and stays in the list until the next refresh.
          } else if (kind === 'manual') {
            this.toast('error', `${game.title}: ${outcome.message ?? 'The claim did not finish.'}`);
          }
        }

        if (outcome.kind === 'claimed' || outcome.kind === 'already_claimed') {
          await this.persistNow();
        }
        if (this.shuttingDown) break;

        const hasMore = current.slice(index + 1).some((next) =>
          !blockedStores.has(next.store) &&
          this.data.settings.stores[next.store] &&
          !isInLibrary(next, this.data),
        );
        if (hasMore) {
          const pause = outcome.kind === 'claimed' ? (game.store === 'epic' ? 8000 : 4000) : 1500;
          await sleep(pause);
        }
      }
    } else if (this.data.settings.listOnly) {
      this.run.current = 'List-only mode is on.';
    }

    await this.sessions.snapshotAll().catch(() => undefined);

    const finishedAt = new Date().toISOString();
    const failedStores = enabled.filter((store) => feeds.failed[store]);
    const parts: string[] = [];
    parts.push(feeds.succeeded.length > 0
      ? `Checked ${feeds.succeeded.length} store${feeds.succeeded.length === 1 ? '' : 's'}.`
      : 'Could not reach any store.');
    if (willClaim) {
      if (stoppedByListOnly) parts.push('Stopped because list-only mode was turned on.');
      if ((this.run.claimed ?? 0) > 0) parts.push(`Claimed ${this.run.claimed} game${this.run.claimed === 1 ? '' : 's'}.`);
      if ((this.run.skipped ?? 0) > 0) parts.push(`${this.run.skipped} already owned or skipped.`);
      if ((this.run.failed ?? 0) > 0) parts.push(`${this.run.failed} could not be claimed.`);
      if (signedOut.size > 0) parts.push(`${listStores([...signedOut])} need${signedOut.size === 1 ? 's' : ''} sign-in.`);
      if (
        !(this.run.claimed) && !(this.run.skipped) && !(this.run.failed) &&
        signedOut.size === 0 && !stoppedByListOnly
      ) {
        parts.push('No new games to claim.');
      }
    } else {
      parts.push('List-only mode is on, so nothing was claimed.');
      if (visible.length > 0) parts.push(`${visible.length} free game${visible.length === 1 ? '' : 's'} listed.`);
    }
    if (failedStores.length > 0) parts.push(`${listStores(failedStores)} could not be read.`);

    const noStoreReached = feeds.succeeded.length === 0;
    const status: RunState['status'] = noStoreReached
      ? 'error'
      : (
          feeds.succeeded.length < enabled.length ||
          (this.run.failed ?? 0) > 0 ||
          signedOut.size > 0 ||
          stoppedByListOnly
            ? 'attention'
            : 'success'
        );

    this.run = { ...this.run, status, finishedAt, current: undefined, message: parts.join(' ') };
    this.data.lastRunAt = finishedAt;
    this.pendingStartup = false;
    this.markDirty();
    await this.persistNow();

    if (kind === 'auto' && this.data.settings.notifyNewGames) {
      if (newVisible.length > 0) {
        const title = `${newVisible.length} new free game${newVisible.length === 1 ? '' : 's'} available`;
        const body = linesWithMore(newVisible.map((game) => `${game.title} (${STORE_META[game.store].shortName})`));
        this.options.emitNotification(title, body);
      } else if (claimedTitles.length > 0) {
        const title = `Claimed ${claimedTitles.length} free game${claimedTitles.length === 1 ? '' : 's'}`;
        this.options.emitNotification(title, linesWithMore(claimedTitles));
      }
    }

    if (signedOut.size > 0) {
      this.toast('attention', `${listStores([...signedOut])} need${signedOut.size === 1 ? 's' : ''} sign-in. Open Stores to connect.`);
    } else if (noStoreReached) {
      this.toast('error', 'Could not reach any store. Check your connection and try again.');
    } else if (kind === 'manual') {
      if ((this.run.claimed ?? 0) > 0) {
        this.toast('success', `Claimed ${this.run.claimed} game${this.run.claimed === 1 ? '' : 's'}.`);
      } else if ((this.run.failed ?? 0) > 0) {
        this.toast('error', `${this.run.failed} game${this.run.failed === 1 ? '' : 's'} could not be claimed.`);
      } else if (!stoppedByListOnly && willClaim) {
        this.toast('info', 'No new games to claim.');
      }
    }
  }

  async claimGame(gameId: unknown): Promise<ClaimGameResult> {
    if (typeof gameId !== 'string' || !gameId) return { ok: false, kind: 'not_found', message: 'That game is no longer listed.' };
    if (this.runPromise || this.manualPromise) {
      return { ok: false, kind: 'busy', message: 'A check is already running. Try again when it finishes.' };
    }
    const game = this.data.games.find((item) => item.id === gameId);
    if (!game) return { ok: false, kind: 'not_found', message: 'That game is no longer listed. Refresh the list and try again.' };
    if (!this.data.settings.stores[game.store]) {
      return { ok: false, kind: 'not_available', message: `${STORE_META[game.store].shortName} is turned off in Settings.` };
    }
    if (game.upcoming) return { ok: false, kind: 'not_available', message: 'This game is not free yet.' };
    if (game.unavailable) {
      return { ok: false, kind: 'unavailable', message: 'Epic says this game is not available for this account or region.' };
    }
    if (game.notFree) {
      return { ok: false, kind: 'not_free', message: 'This game is no longer free. Nothing was ordered.' };
    }
    if (isInLibrary(game, this.data)) {
      return { ok: true, kind: 'already_claimed', message: `${game.title} is already in your library.` };
    }
    if (this.data.storeStatuses[game.store].login === 'signed_out') {
      return {
        ok: false,
        kind: 'signed_out',
        message: `${STORE_META[game.store].shortName} needs sign-in. Use Sign in first.`,
      };
    }

    const task = this.doManualClaim(game).finally(() => {
      this.manualPromise = null;
      if (this.shuttingDown) this.push();
      else this.reschedule();
    });
    this.manualPromise = task;
    return task;
  }

  private async doManualClaim(game: Game): Promise<ClaimGameResult> {
    const previousRun = this.run;
    const startedAt = new Date().toISOString();
    this.run = {
      status: 'running',
      kind: 'claim',
      startedAt,
      current: `Claiming ${game.title}…`,
    };
    this.push();

    try {
      const outcome = await this.executeClaim(game, {
        onProgress: (message) => {
          this.run.current = message;
          this.push();
        },
        onNeedsUser: (message) => {
          this.run.current = message;
          this.push();
          this.toast('attention', message);
        },
      });
      this.applyOutcome(game, outcome, new Date().toISOString());
      this.markDirty();
      await this.persistNow();

      const name = STORE_META[game.store].shortName;
      let message: string;
      if (outcome.kind === 'claimed') message = `Claimed ${game.title} on ${name}.`;
      else if (outcome.kind === 'already_claimed') message = outcome.message ?? `${game.title} is already in your ${name} library.`;
      else if (outcome.kind === 'signed_out') message = `${name} needs sign-in. Use Sign in on the Stores page.`;
      else if (outcome.kind === 'unavailable') message = outcome.message ?? 'This game is not available for this account or region.';
      else if (outcome.kind === 'not_free') message = outcome.message ?? 'This game is no longer free. Nothing was ordered.';
      else message = outcome.message ?? 'The claim did not finish. Try again later.';

      const ok = outcome.kind === 'claimed' || outcome.kind === 'already_claimed';
      return { ok, kind: outcome.kind, message };
    } catch (error) {
      return { ok: false, kind: 'failed', message: friendlyError(error) };
    } finally {
      this.run = previousRun.status === 'running' ? { status: 'idle' } : previousRun;
      this.push();
    }
  }

  // ---------------------------------------------------------------- settings

  private applyAutoStart(enabled: boolean): void {
    if (process.platform !== 'win32' || !app.isPackaged) return;
    try {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        args: ['--hidden'],
      });
    } catch {
      this.toast('error', 'Windows startup could not be changed for this app.');
    }
  }

  async updateSettings(patch: unknown): Promise<AppState> {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid settings.');
    const previous: Settings = this.data.settings;
    const next = normalizeSettings(patch, previous);
    if (JSON.stringify(previous) === JSON.stringify(next)) {
      this.push();
      return this.getState();
    }
    this.data.settings = next;

    for (const store of STORE_IDS) {
      if (previous.stores[store] && !next.stores[store]) {
        this.data.games = this.data.games.filter((game) => game.store !== store);
        delete this.feedErrors[store];
        if (this.loginWindowStore === store) this.closeLoginWindow();
      }
    }

    if (previous.startWithWindows !== next.startWithWindows) this.applyAutoStart(next.startWithWindows);

    const startupScheduleTurnedOn =
      next.frequency === 'startup' && next.autoClaim && (previous.frequency !== 'startup' || !previous.autoClaim);
    if (startupScheduleTurnedOn) this.pendingStartup = true;

    const scheduleChanged =
      previous.autoClaim !== next.autoClaim ||
      previous.frequency !== next.frequency ||
      previous.dailyHour !== next.dailyHour;
    const storeTurnedOn = STORE_IDS.some((store) => next.stores[store] && !previous.stores[store]);
    const steamRatingChanged = previous.steamMinRating !== next.steamMinRating && next.stores.steam;

    this.markDirty();
    if (storeTurnedOn || steamRatingChanged) this.refreshListings();
    if (scheduleChanged) this.reschedule();
    else this.push();
    await this.persistNow();
    return this.getState();
  }

  // ---------------------------------------------------------------- session preload bridge

  sessionSeedForWindow(webContentsId: number, store: StoreId, origin: string): Record<string, string> {
    return this.sessions.localStorageSeedForWindow(webContentsId, store, origin);
  }

  sessionUpdateFromWindow(webContentsId: number, store: StoreId, origin: string, raw: unknown): boolean {
    return this.sessions.updateLocalStorageFromWindow(webContentsId, store, origin, raw);
  }

  // ---------------------------------------------------------------- sign-in

  async signIn(store: unknown): Promise<void> {
    if (!isStoreId(store)) throw new Error('Unknown store.');
    if (this.shuttingDown) return;
    if (!this.data.settings.stores[store]) {
      this.toast('info', `Turn on ${STORE_META[store].shortName} in Settings first.`);
      return;
    }
    if (this.loginWindow && !this.loginWindow.isDestroyed()) {
      this.showLoginWindow();
      if (this.loginWindowStore !== store) {
        this.toast('info', 'Finish or close the open sign-in window first.');
      }
      return;
    }

    this.options.showMainWindow();
    const parent = this.options.getMainWindow();
    const partition = this.sessions.partitionFor(store);
    const preload = path.join(__dirname, 'store-preload.cjs');

    const win = new BrowserWindow({
      width: 1040,
      height: 800,
      minWidth: 760,
      minHeight: 560,
      title: `Sign in to ${STORE_META[store].name}`,
      ...(parent && !parent.isDestroyed() ? { parent } : {}),
      backgroundColor: '#101216',
      autoHideMenuBar: true,
      webPreferences: {
        partition,
        preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        additionalArguments: [`--claimshelf-store=${store}`],
      },
    });
    win.setMenu(null);
    const winId = win.webContents.id;
    this.sessions.registerWindow(winId, store);
    this.loginWindow = win;
    this.loginWindowStore = store;
    this.loginDetected = false;
    this.loginProbeBusy = false;
    this.lastProbeAt = 0;

    const configure = (contents: WebContents, owner: BrowserWindow, depth: number): void => {
      contents.setWindowOpenHandler(({ url }) => {
        if (!isHttpUrl(url) || depth >= 2) return { action: 'deny' };
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 920,
            height: 720,
            minWidth: 640,
            minHeight: 520,
            parent: owner,
            backgroundColor: '#101216',
            autoHideMenuBar: true,
            webPreferences: {
              partition,
              preload,
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              webSecurity: true,
              spellcheck: false,
              additionalArguments: [`--claimshelf-store=${store}`],
            },
          },
        };
      });
      contents.on('will-navigate', (event, url) => {
        if (url === 'about:blank') return;
        if (!/^https:\/\//.test(url)) event.preventDefault();
      });
      contents.on('will-attach-webview', (event) => event.preventDefault());
      contents.on('did-create-window', (child) => {
        const childId = child.webContents.id;
        this.sessions.registerWindow(childId, store);
        child.setMenu(null);
        configure(child.webContents, child, depth + 1);
        child.on('closed', () => this.sessions.unregisterWindow(childId));
      });
    };
    configure(win.webContents, win, 0);

    win.on('closed', () => {
      this.sessions.unregisterWindow(winId);
      if (this.loginWindow !== win) return;
      if (this.loginPoll) {
        clearInterval(this.loginPoll);
        this.loginPoll = null;
      }
      const wasDetected = this.loginDetected;
      this.loginWindow = null;
      this.loginWindowStore = null;
      this.loginDetected = false;
      if (!this.shuttingDown) void this.afterLoginWindowClosed(store, wasDetected);
      this.push();
    });

    this.loginPoll = setInterval(() => {
      void this.checkLoginWindow();
    }, 2000);
    this.push();
    win.loadURL(STORE_META[store].loginUrl).catch(() => undefined);
  }

  private showLoginWindow(): void {
    if (!this.loginWindow || this.loginWindow.isDestroyed()) return;
    if (this.loginWindow.isMinimized()) this.loginWindow.restore();
    this.loginWindow.show();
    this.loginWindow.focus();
  }

  private closeLoginWindow(): void {
    if (this.loginPoll) {
      clearInterval(this.loginPoll);
      this.loginPoll = null;
    }
    const win = this.loginWindow;
    this.loginWindow = null;
    this.loginWindowStore = null;
    this.loginDetected = false;
    if (win && !win.isDestroyed()) win.close();
    this.push();
  }

  private async checkLoginWindow(): Promise<void> {
    const win = this.loginWindow;
    const store = this.loginWindowStore;
    if (!win || win.isDestroyed() || !store || this.loginDetected || this.loginProbeBusy || this.shuttingDown) return;
    if ((store === 'gog' || store === 'indiegala') && Date.now() - this.lastProbeAt < 2500) return;
    this.loginProbeBusy = true;
    this.lastProbeAt = Date.now();
    try {
      const connected = await this.detectLoginInWindow(store, win);
      if (connected && this.loginWindow === win && !this.loginDetected) {
        this.loginDetected = true;
        if (this.loginPoll) {
          clearInterval(this.loginPoll);
          this.loginPoll = null;
        }
        await this.finishLogin(store, win);
      }
    } catch {
      // The page may be between navigations; the next poll tries again.
    } finally {
      this.loginProbeBusy = false;
    }
  }

  private async detectLoginInWindow(store: StoreId, win: BrowserWindow): Promise<boolean> {
    let parsed: URL;
    try {
      parsed = new URL(win.webContents.getURL());
    } catch {
      return false;
    }
    if (parsed.protocol !== 'https:' || !hostMatches(parsed.hostname, STORE_META[store].hosts)) return false;

    if (store === 'epic') {
      if (!parsed.hostname.startsWith('store.') || /\/(id|login)(\/|$)/.test(parsed.pathname)) return false;
      try {
        return await win.webContents.executeJavaScript(
          "document.querySelector('egs-navigation')?.getAttribute('isloggedin') === 'true'",
          true,
        ) === true;
      } catch {
        return false;
      }
    }
    if (store === 'steam') {
      if (/\/(login|join)(\/|$)/.test(parsed.pathname)) return false;
      try {
        return await win.webContents.executeJavaScript(
          "document.querySelectorAll('#account_pulldown').length > 0",
          true,
        ) === true;
      } catch {
        return false;
      }
    }
    const result = await STORE_ADAPTERS[store].checkLogin(this.ctxFor(store));
    return result.login === 'connected';
  }

  private async finishLogin(store: StoreId, win: BrowserWindow): Promise<void> {
    await this.sessions.snapshot(store).catch(() => undefined);
    this.applyLogin(store, 'connected');
    this.markDirty();
    await this.persistNow();
    this.toast('success', `${STORE_META[store].shortName} connected. Sign-in is saved for this PC.`);
    this.push();
    setTimeout(() => {
      if (!win.isDestroyed()) win.close();
    }, 600);
  }

  private async afterLoginWindowClosed(store: StoreId, wasDetected: boolean): Promise<void> {
    if (this.shuttingDown || !this.data.settings.stores[store]) return;
    await this.sessions.snapshot(store).catch(() => undefined);
    if (!wasDetected) {
      // The window was closed by hand. Check once in case the sign-in worked anyway.
      try {
        const result = await STORE_ADAPTERS[store].checkLogin(this.ctxFor(store));
        if (result.login === 'connected' && this.loginWindowStore === null) {
          this.applyLogin(store, 'connected');
          await this.persistNow();
          this.toast('success', `${STORE_META[store].shortName} connected. Sign-in is saved for this PC.`);
        } else if (result.login === 'signed_out' && this.loginWindowStore === null && this.data.storeStatuses[store].login !== 'connected') {
          this.applyLogin(store, 'signed_out');
        }
      } catch {
        // Keep the last known state when the check fails.
      }
    }
    this.markDirty();
    this.push();
  }

  async signOut(store: unknown): Promise<void> {
    if (!isStoreId(store)) throw new Error('Unknown store.');
    if (this.runPromise || this.manualPromise) throw new Error('Wait for the running check to finish before signing out.');
    if (this.loginWindowStore === store) this.closeLoginWindow();
    this.sessionVersions[store] += 1;
    await this.sessions.clear(store);
    this.data.claimedKeys = this.data.claimedKeys.filter((key) => !key.startsWith(`${store}:`));
    for (const game of this.data.games) {
      if (game.store === store) delete game.inLibrary;
    }
    this.applyLogin(store, 'signed_out', 'Signed out on this PC.');
    this.markDirty();
    await this.persistNow();
    this.push();
    this.toast('info', `${STORE_META[store].shortName} signed out. Its local profile and saved sign-in were removed.`);
  }

  // ---------------------------------------------------------------- data tools

  async clearAllData(): Promise<void> {
    if (this.runPromise || this.manualPromise) throw new Error('Wait for the current check to finish before clearing data.');
    const pendingListing = this.listingPromise;
    if (pendingListing) await pendingListing.catch(() => undefined);
    this.closeLoginWindow();
    for (const store of STORE_IDS) this.sessionVersions[store] += 1;
    this.clearTimer();
    this.nextAtMs = null;
    this.pendingStartup = true;
    await this.sessions.clearAll();
    await this.options.vault.clearBackups();
    const previousAutoStart = this.data.settings.startWithWindows;
    this.data = defaultVaultData();
    this.run = { status: 'idle' };
    this.feedErrors = {};
    this.listLoading = false;
    this.listingPromise = null;
    this.saveError = undefined;
    this.loadError = undefined;
    if (previousAutoStart) this.applyAutoStart(false);
    await this.persistNow();
    this.reschedule();
    this.toast('info', 'All ClaimShelf data and saved sign-ins were removed.');
    void this.refreshLogins();
    this.refreshListings();
  }

  async openGame(gameId: unknown): Promise<void> {
    if (typeof gameId !== 'string') throw new Error('Invalid game.');
    const game = this.data.games.find((item) => item.id === gameId);
    const record = this.data.history.find((item) => item.gameId === gameId);
    const target = game ?? record;
    if (!target || !isStoreUrl(target.url, target.store)) throw new Error('This game has no valid store page.');
    await shell.openExternal(target.url);
  }

  async exportCsv(): Promise<ExportResult> {
    const records = [...this.data.history].sort((a, b) => Date.parse(b.claimedAt) - Date.parse(a.claimedAt));
    const fileName = `ClaimShelf-claimed-${new Date().toISOString().slice(0, 10)}.csv`;
    let defaultPath = fileName;
    try {
      defaultPath = path.join(app.getPath('documents'), fileName);
    } catch {
      defaultPath = fileName;
    }
    const options: Electron.SaveDialogOptions = {
      title: 'Export claimed games',
      defaultPath,
      filters: [{ name: 'CSV file', extensions: ['csv'] }],
    };
    const parent = this.options.getMainWindow();
    const result = parent && !parent.isDestroyed()
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      await fs.writeFile(result.filePath, claimsToCsv(records), 'utf8');
      return { ok: true, path: result.filePath };
    } catch (error) {
      return { ok: false, message: friendlyError(error) };
    }
  }

  async openDataFolder(): Promise<void> {
    await shell.openPath(app.getPath('userData'));
  }
}
