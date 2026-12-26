import type { ClaimShelfApi, ClaimGameResult, ExportResult, ToastMessage } from '../shared/api';
import { initialUpdateState, isAllowedExternalUrl, type BuildKind, type UpdateState } from '../shared/update';
import {
  defaultSettings,
  defaultStoreStatuses,
  normalizeSettings,
  type AppState,
  type ClaimRecord,
  type Game,
  type RunState,
  type StoreId,
  type StoreStatus,
} from '../shared/types';
import { STORE_META, storeName } from '../shared/stores';
import { claimsToCsv } from '../shared/csv';

/**
 * Preview-only stand-in for the desktop bridge. It is loaded only by the Vite dev server,
 * never by the packaged app. All actions stay local to the browser tab.
 */

const HOUR = 3_600_000;
const DAY = 86_400_000;

const IMAGES = {
  resist:
    'https://cdn1.epicgames.com/spt-assets/5c9efe4c33014823b7975b59edc59d5d/1000xresist-1igwe.jpg',
  mystery:
    'https://cdn1.epicgames.com/offer/d5241c76f178492ea1540fce45616757/free-games-teaser-2560x1440_2560x1440-22f2e717cf57489bb6d4ec544532dcf5',
  vampire:
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/5711280/1bf326a9ee72c6a8666133b935b5ab35cb654390/capsule_231x87.jpg?t=1797637102',
  circle:
    'https://images.gog-statics.com/669488b4dde28b7b866ba292b61a28b4c87bc8e65f26fcfcc251da26cde68b4a_giveaway_381x223_2x.jpg',
  witch:
    'https://www.indiegalacdn.com/imgs/devs/freebies/products/9303ce41-bad2-40e2-8b3f-728d85fcb2dc/prodmain/1761983673.png',
  evil: 'https://www.indiegalacdn.com/imgs/devs/freebies/products/a095a1a9-53c9-45f7-b9f0-8031ed3287f8/prodmain/1761757241.png',
  house:
    'https://www.indiegalacdn.com/imgs/devs/freebies/products/62c65ee3-66a0-4d23-92dd-1a5162208eb7/prodmain/1761410316.png',
  room: 'https://www.indiegalacdn.com/imgs/devs/freebies/products/f48e776f-acb0-4e07-b6f7-a3a43cc6c8a8/prodmain/1761152904.png',
} as const;

function createPreviewState(): AppState {
  const now = Date.now();
  const iso = (offset: number) => new Date(now + offset).toISOString();

  const games: Game[] = [
    {
      id: 'epic:1000xresist',
      store: 'epic',
      title: '1000xRESIST',
      description:
        'A story-driven adventure about memory, identity and what one clone will do for the people she loves.',
      image: IMAGES.resist,
      url: 'https://store.epicgames.com/en-US/p/1000xresist-5b5a95',
      endsAt: iso(6 * HOUR),
      upcoming: false,
      claimId: 'epic-resist',
      inLibrary: true,
    },
    {
      id: 'steam:5711280',
      store: 'steam',
      title: 'Vampire Party',
      description:
        'A fast, silly multiplayer party game. Free to keep when you add it to your Steam account.',
      image: IMAGES.vampire,
      url: 'https://store.steampowered.com/app/5711280/',
      endsAt: iso(2 * DAY + 5 * HOUR),
      upcoming: false,
      claimId: '2031830',
      rating: 86,
    },
    {
      id: 'gog:circle_empires',
      store: 'gog',
      title: 'Circle Empires',
      description:
        'Build a tiny kingdom, grow your army and conquer round worlds in this light-hearted strategy game.',
      image: IMAGES.circle,
      url: 'https://www.gog.com/en/game/circle_empires',
      endsAt: iso(14 * HOUR + 20 * 60_000),
      upcoming: false,
      claimId: 'circle_empires',
    },
    {
      id: 'indiegala:my-darkest-witch',
      store: 'indiegala',
      title: 'My Darkest Witch',
      description: 'A short, atmospheric tale of magic and choices. Free to keep from IndieGala.',
      image: IMAGES.witch,
      url: 'https://freebies.indiegala.com/my-darkest-witch',
      upcoming: false,
      claimId: 'my-darkest-witch',
    },
    {
      id: 'indiegala:ancient-evil',
      store: 'indiegala',
      title: 'ANCIENT EVIL',
      description: 'An old-school horror experience. Download it free while the giveaway lasts.',
      image: IMAGES.evil,
      url: 'https://freebies.indiegala.com/ancient-evil',
      upcoming: false,
      claimId: 'ancient-evil',
    },
    {
      id: 'indiegala:mysterious-house',
      store: 'indiegala',
      title: 'Mysterious House',
      description: 'Explore a quiet house with a secret. A small freebie from IndieGala.',
      image: IMAGES.house,
      url: 'https://freebies.indiegala.com/mysterious-house',
      upcoming: false,
      claimId: 'mysterious-house',
    },
    {
      id: 'indiegala:last-room',
      store: 'indiegala',
      title: 'Last Room',
      description: 'A compact puzzle escape. Free to add to your IndieGala library.',
      image: IMAGES.room,
      url: 'https://freebies.indiegala.com/last-room',
      upcoming: false,
      claimId: 'last-room',
    },
    {
      id: 'steam:holiday-express',
      store: 'steam',
      title: 'The Holiday Express',
      description:
        'A cozy winter ride through the mountains. This preview card has no cover art, so you can see the fallback.',
      url: 'https://store.steampowered.com/',
      endsAt: iso(1 * DAY + 3 * HOUR),
      upcoming: false,
      claimId: '999001',
      rating: 54,
      skipped: true,
      skipReason: 'Review score 54% is below your 60% minimum',
    },
    {
      id: 'epic:mystery-game-5',
      store: 'epic',
      title: 'Mystery Game 5 - Holiday Sale 2026',
      description:
        'Epic Games Store mystery game. The title and cover will show as soon as Epic reveals them.',
      image: IMAGES.mystery,
      url: 'https://store.epicgames.com/en-US/free-games',
      startAt: iso(4 * DAY + 2 * HOUR),
      upcoming: true,
      claimId: 'mystery-game-5',
    },
  ];

  const history: ClaimRecord[] = [
    {
      id: 'h-resist',
      gameId: 'epic:1000xresist',
      store: 'epic',
      title: '1000xRESIST',
      image: IMAGES.resist,
      url: 'https://store.epicgames.com/en-US/p/1000xresist-5b5a95',
      claimedAt: iso(-2 * HOUR),
    },
    {
      id: 'h-celeste',
      gameId: 'epic:celeste',
      store: 'epic',
      title: 'Celeste',
      url: 'https://store.epicgames.com/en-US/p/celeste',
      claimedAt: iso(-5 * DAY),
    },
    {
      id: 'h-hl2',
      gameId: 'steam:220',
      store: 'steam',
      title: 'Half-Life 2',
      url: 'https://store.steampowered.com/app/220/',
      claimedAt: iso(-11 * DAY),
    },
    {
      id: 'h-deponia',
      gameId: 'indiegala:deponia',
      store: 'indiegala',
      title: 'Deponia',
      url: 'https://freebies.indiegala.com/deponia',
      claimedAt: iso(-38 * DAY),
    },
  ];

  return {
    settings: { ...defaultSettings(), steamMinRating: 60 },
    stores: {
      epic: { login: 'connected', checkedAt: iso(-6 * 60_000) },
      steam: { login: 'connected', checkedAt: iso(-6 * 60_000) },
      gog: { login: 'connected', checkedAt: iso(-6 * 60_000) },
      indiegala: {
        login: 'signed_out',
        checkedAt: iso(-6 * 60_000),
        note: 'Sign in to claim IndieGala freebies.',
      },
    },
    games,
    history,
    claimedKeys: ['epic:1000xresist'],
    lastRunAt: iso(-42 * 60_000),
    nextRunAt: iso(7 * HOUR + 18 * 60_000),
    listFetchedAt: iso(-6 * 60_000),
    listLoading: false,
    feedErrors: {},
    run: { status: 'idle' },
    security: {
      persistent: true,
      label: 'Windows DPAPI',
      detail:
        'Settings, history and store sessions are encrypted for your Windows account before they are written to disk.',
      dataPath: 'C:\\Users\\you\\AppData\\Roaming\\ClaimShelf',
    },
    loginWindow: null,
    version: '1.1.0',
  };
}

function emptyPreviewState(): AppState {
  const base = createPreviewState();
  return {
    ...base,
    settings: defaultSettings(),
    stores: defaultStoreStatuses(),
    games: [],
    history: [],
    claimedKeys: [],
    lastRunAt: null,
    nextRunAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    listFetchedAt: null,
    feedErrors: {},
    run: { status: 'idle' },
    loginWindow: null,
  };
}

export function createMockApi(): ClaimShelfApi {
  let state = createPreviewState();
  let loginAttempt = 0;
  let claiming = false;
  const stateListeners = new Set<(next: AppState) => void>();
  const toastListeners = new Set<(toast: ToastMessage) => void>();
  const previewKind: BuildKind =
    new URLSearchParams(window.location.search).get('portable') === '1' ? 'portable' : 'installer';
  let update: UpdateState = initialUpdateState(previewKind, '1.1.0');
  const updateListeners = new Set<(next: UpdateState) => void>();

  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const clone = (): AppState => structuredClone(state);
  const emit = () => {
    const snapshot = clone();
    for (const listener of stateListeners) listener(snapshot);
  };
  const toast = (kind: ToastMessage['kind'], message: string) => {
    for (const listener of toastListeners) listener({ kind, message });
  };
  const emitUpdate = () => {
    const snapshot = structuredClone(update);
    for (const listener of updateListeners) listener(snapshot);
  };

  const reschedule = () => {
    const { autoClaim, frequency } = state.settings;
    if (!autoClaim) {
      state.nextRunAt = null;
      return;
    }
    const minutes: Record<typeof frequency, number> = {
      startup: 30,
      hourly: 60,
      sixHours: 360,
      twelveHours: 720,
      daily: 24 * 60,
    };
    state.nextRunAt = new Date(Date.now() + minutes[frequency] * 60_000).toISOString();
  };

  const addClaim = (game: Game): ClaimRecord => {
    if (!state.claimedKeys.includes(game.id)) state.claimedKeys.push(game.id);
    const existing = state.history.find((item) => item.gameId === game.id);
    if (existing) return existing;
    const record: ClaimRecord = {
      id: `h-${Date.now()}-${game.id}`,
      gameId: game.id,
      store: game.store,
      title: game.title,
      image: game.image,
      url: game.url,
      claimedAt: new Date().toISOString(),
    };
    state.history.unshift(record);
    return record;
  };

  const runCheck = async (manual: boolean) => {
    const enabled = (Object.keys(state.settings.stores) as StoreId[]).filter(
      (store) => state.settings.stores[store],
    );
    state.run = {
      status: 'running',
      kind: 'check',
      startedAt: new Date().toISOString(),
      current: 'Starting check…',
      checked: 0,
    };
    emit();
    let failed = 0;
    let claimed = 0;
    let skipped = 0;
    for (let index = 0; index < enabled.length; index += 1) {
      const store = enabled[index];
      state.run.current = `Checking ${STORE_META[store].name}…`;
      state.run.checked = index;
      emit();
      await sleep(550);
    }
    state.run.checked = enabled.length;
    state.stores.indiegala = {
      login: 'signed_out',
      checkedAt: new Date().toISOString(),
      note: 'Sign in to claim IndieGala freebies.',
    };
    state.feedErrors = {};
    state.listFetchedAt = new Date().toISOString();

    if (!state.settings.listOnly) {
      const candidates = state.games.filter(
        (game) =>
          !game.upcoming &&
          !game.unavailable &&
          state.settings.stores[game.store] &&
          state.stores[game.store].login === 'connected' &&
          !state.claimedKeys.includes(game.id) &&
          !game.inLibrary,
      );
      for (const game of candidates) {
        if (game.skipped) {
          skipped += 1;
          continue;
        }
        state.run.current = `Claiming ${game.title}…`;
        emit();
        await sleep(500);
        addClaim(game);
        claimed += 1;
        break;
      }
    }

    const nowIso = new Date().toISOString();
    state.lastRunAt = nowIso;
    const names = enabled.length === 3 ? '3 stores' : `${enabled.length} stores`;
    const parts = [`Checked ${names}.`];
    if (state.settings.listOnly) parts.push('List-only mode is on, so nothing was claimed.');
    else parts.push(claimed > 0 ? `Claimed ${claimed} game.` : 'No new games claimed.');
    if (skipped > 0) parts.push(`${skipped} skipped by your rating rule.`);
    if (state.stores.indiegala.login !== 'connected' && state.settings.stores.indiegala) {
      parts.push('IndieGala needs sign-in.');
    }
    const message = parts.join(' ');
    state.run = {
      status: failed > 0 ? 'attention' : 'success',
      kind: 'check',
      startedAt: state.run.startedAt,
      finishedAt: nowIso,
      message,
      checked: enabled.length,
      claimed,
      skipped,
      failed,
    };
    reschedule();
    emit();
    if (manual) toast('success', message);
  };

  return {
    async getState() {
      return clone();
    },
    onState(callback) {
      stateListeners.add(callback);
      return () => stateListeners.delete(callback);
    },
    onToast(callback) {
      toastListeners.add(callback);
      return () => toastListeners.delete(callback);
    },
    onUpdate(callback) {
      updateListeners.add(callback);
      return () => updateListeners.delete(callback);
    },
    async updateSettings(patch) {
      state.settings = normalizeSettings(patch, state.settings);
      if (state.nextRunAt !== null || state.settings.autoClaim) reschedule();
      emit();
      return clone();
    },
    async runNow() {
      if (state.run.status === 'running') {
        toast('info', 'A check is already running.');
        return false;
      }
      void runCheck(true);
      return true;
    },
    async claimGame(gameId): Promise<ClaimGameResult> {
      const game = state.games.find((item) => item.id === gameId);
      if (!game) return { ok: false, kind: 'not_found', message: 'That game is no longer listed.' };
      if (game.upcoming) return { ok: false, kind: 'not_available', message: 'This game is not free yet.' };
      if (state.claimedKeys.includes(game.id) || game.inLibrary) {
        return { ok: true, kind: 'already_claimed', message: `${game.title} is already in your library.` };
      }
      const status: StoreStatus = state.stores[game.store];
      if (status.login === 'signed_out') {
        return {
          ok: false,
          kind: 'signed_out',
          message: `${storeName(game.store)} needs sign-in. Use Sign in first.`,
        };
      }
      if (claiming || state.run.status === 'running') {
        return { ok: false, kind: 'busy', message: 'Wait for the current check to finish.' };
      }
      claiming = true;
      const previousRun: RunState = structuredClone(state.run);
      state.run = {
        status: 'running',
        kind: 'claim',
        startedAt: new Date().toISOString(),
        current: `Claiming ${game.title}…`,
      };
      emit();
      await sleep(900);
      addClaim(game);
      claiming = false;
      state.run = previousRun.status === 'running' ? { status: 'idle' } : previousRun;
      emit();
      return {
        ok: true,
        kind: 'claimed',
        message: `${game.title} was added to your ${storeName(game.store)} library.`,
      };
    },
    async signIn(store) {
      if (state.loginWindow && state.loginWindow !== store) {
        toast('info', 'Finish or close the open sign-in window first.');
        return;
      }
      if (state.loginWindow === store) return;
      state.loginWindow = store;
      const attempt = ++loginAttempt;
      emit();
      window.setTimeout(() => {
        if (loginAttempt !== attempt || state.loginWindow !== store) return;
        state.loginWindow = null;
        state.stores[store] = { login: 'connected', checkedAt: new Date().toISOString() };
        emit();
        toast(
          'success',
          `${STORE_META[store].shortName} connected. In the desktop app, the sign-in is saved for this PC and the window closes by itself.`,
        );
      }, 2400);
    },
    async signOut(store) {
      if (claiming || state.run.status === 'running') {
        throw new Error('Wait for the running check to finish before signing out.');
      }
      loginAttempt += 1;
      if (state.loginWindow === store) state.loginWindow = null;
      state.claimedKeys = state.claimedKeys.filter((key) => !key.startsWith(`${store}:`));
      for (const game of state.games) {
        if (game.store === store) delete game.inLibrary;
      }
      state.stores[store] = { login: 'signed_out', note: 'Signed out on this PC.' };
      emit();
      toast('info', `${STORE_META[store].shortName} signed out. Its local profile and saved sign-in were removed.`);
    },
    async openGame(gameId) {
      const game = state.games.find((item) => item.id === gameId);
      const record = state.history.find((item) => item.gameId === gameId);
      const target = game ?? record;
      if (!target) throw new Error('This game has no valid store page.');
      window.open(target.url, '_blank', 'noopener,noreferrer');
    },
    async exportCsv(): Promise<ExportResult> {
      if (state.history.length === 0) return { ok: false, message: 'There are no claims to export yet.' };
      const fileName = `ClaimShelf-claimed-${new Date().toISOString().slice(0, 10)}.csv`;
      const blob = new Blob([claimsToCsv(state.history)], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      return { ok: true, path: fileName };
    },
    async openDataFolder() {
      toast('info', 'Preview mode: the desktop app opens your vault folder here.');
    },
    async clearAllData() {
      const previousAutoStart = state.settings.startWithWindows;
      loginAttempt += 1;
      claiming = false;
      state = emptyPreviewState();
      void previousAutoStart;
      emit();
      toast('info', 'All ClaimShelf data and saved sign-ins were removed.');
    },
    async getUpdateState() {
      return structuredClone(update);
    },
    async checkForUpdates() {
      if (
        update.kind === 'development' ||
        update.status === 'checking' ||
        update.status === 'downloading' ||
        update.status === 'ready'
      ) {
        return structuredClone(update);
      }
      update = { ...update, status: 'checking', message: null, progress: null };
      emitUpdate();
      await sleep(700);
      const checkedAt = new Date().toISOString();
      if (update.kind === 'portable') {
        update = {
          ...update,
          status: 'available',
          availableVersion: '1.2.0',
          progress: null,
          lastCheckedAt: checkedAt,
        };
      } else {
        update = {
          ...update,
          status: 'ready',
          availableVersion: '1.2.0',
          progress: 100,
          lastCheckedAt: checkedAt,
        };
      }
      emitUpdate();
      return structuredClone(update);
    },
    async restartToInstall() {
      if (update.kind !== 'installer' || update.status !== 'ready') return false;
      toast('info', 'Preview mode: the desktop app closes, installs the update and restarts here.');
      return true;
    },
    async openExternal(url) {
      if (!isAllowedExternalUrl(url)) throw new Error('That link is not allowed.');
      window.open(url, '_blank', 'noopener,noreferrer');
    },
  };
}
