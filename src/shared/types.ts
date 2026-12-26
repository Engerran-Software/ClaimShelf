export const STORE_IDS = ['epic', 'steam', 'gog', 'indiegala'] as const;

export type StoreId = (typeof STORE_IDS)[number];

export type StoreLogin = 'connected' | 'signed_out' | 'unknown';

export type Frequency = 'startup' | 'hourly' | 'sixHours' | 'twelveHours' | 'daily';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface Game {
  /** Stable key, for example "steam:5711280". */
  id: string;
  store: StoreId;
  title: string;
  description?: string;
  image?: string;
  url: string;
  startAt?: string;
  endsAt?: string;
  upcoming: boolean;
  /** Package or product id used by the store's claim request. */
  claimId?: string;
  /** Steam review score, 0 to 100. Null means the game has no reviews yet. */
  rating?: number | null;
  /** The store says this account already has the game. */
  inLibrary?: boolean;
  /** The store says this giveaway is unavailable for this account or region. */
  unavailable?: boolean;
  /** A skip rule matched this game. It stays visible and can still be claimed by hand. */
  skipped?: boolean;
  skipReason?: string;
}

export interface ClaimRecord {
  id: string;
  gameId: string;
  store: StoreId;
  title: string;
  image?: string;
  url: string;
  claimedAt: string;
}

export interface Settings {
  autoClaim: boolean;
  frequency: Frequency;
  dailyHour: number;
  listOnly: boolean;
  notifyNewGames: boolean;
  startWithWindows: boolean;
  closeToTray: boolean;
  theme: ThemeMode;
  steamMinRating: number | null;
  stores: Record<StoreId, boolean>;
}

export interface StoreStatus {
  login: StoreLogin;
  checkedAt?: string;
  note?: string;
}

export type RunStatus = 'idle' | 'running' | 'success' | 'attention' | 'error';

export interface RunState {
  status: RunStatus;
  kind?: 'check' | 'claim';
  startedAt?: string;
  finishedAt?: string;
  message?: string;
  /** The step shown under the progress bar while a run is active. */
  current?: string;
  checked?: number;
  claimed?: number;
  skipped?: number;
  failed?: number;
}

export interface SecurityInfo {
  /** True when settings, history and sessions can be encrypted and saved. */
  persistent: boolean;
  /** Short label for the protection in use, for example "Windows DPAPI". */
  label: string;
  detail: string;
  dataPath: string;
  saveError?: string;
  loadError?: string;
}

export interface AppState {
  settings: Settings;
  stores: Record<StoreId, StoreStatus>;
  games: Game[];
  history: ClaimRecord[];
  claimedKeys: string[];
  lastRunAt: string | null;
  nextRunAt: string | null;
  listFetchedAt: string | null;
  listLoading: boolean;
  feedErrors: Partial<Record<StoreId, string>>;
  run: RunState;
  security: SecurityInfo;
  loginWindow: StoreId | null;
  version: string;
}

export type ClaimOutcomeKind =
  | 'claimed'
  | 'already_claimed'
  | 'signed_out'
  | 'unavailable'
  | 'not_free'
  | 'failed';

export interface ClaimOutcome {
  kind: ClaimOutcomeKind;
  message?: string;
}

export interface StoreFeed {
  games: Game[];
  login?: StoreLogin;
  note?: string;
}

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  startup: 'When the app starts',
  hourly: 'Every hour',
  sixHours: 'Every 6 hours',
  twelveHours: 'Every 12 hours',
  daily: 'Once a day',
};

export const FREQUENCY_VALUES: Frequency[] = ['startup', 'hourly', 'sixHours', 'twelveHours', 'daily'];

export const THEME_VALUES: ThemeMode[] = ['system', 'light', 'dark'];

export const THEME_LABELS: Record<ThemeMode, string> = {
  system: 'System',
  light: 'Day',
  dark: 'Night',
};

export const STEAM_RATING_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'Any review score' },
  { value: 40, label: '40% positive or higher' },
  { value: 50, label: '50% positive or higher' },
  { value: 60, label: '60% positive or higher' },
  { value: 70, label: '70% positive or higher' },
  { value: 80, label: '80% positive or higher' },
  { value: 90, label: '90% positive or higher' },
];

export function defaultSettings(): Settings {
  return {
    autoClaim: true,
    frequency: 'daily',
    dailyHour: 18,
    listOnly: false,
    notifyNewGames: true,
    startWithWindows: false,
    closeToTray: true,
    theme: 'system',
    steamMinRating: null,
    stores: { epic: true, steam: true, gog: true, indiegala: true },
  };
}

export function defaultStoreStatuses(): Record<StoreId, StoreStatus> {
  return {
    epic: { login: 'unknown' },
    steam: { login: 'unknown' },
    gog: { login: 'unknown' },
    indiegala: { login: 'unknown' },
  };
}

export function isStoreId(value: unknown): value is StoreId {
  return typeof value === 'string' && (STORE_IDS as readonly string[]).includes(value);
}

export function isFrequency(value: unknown): value is Frequency {
  return typeof value === 'string' && (FREQUENCY_VALUES as readonly string[]).includes(value);
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_VALUES as readonly string[]).includes(value);
}

/**
 * Accept only known setting names and valid values. Unknown input is ignored.
 */
export function normalizeSettings(value: unknown, base: Settings = defaultSettings()): Settings {
  const next: Settings = { ...base, stores: { ...base.stores } };
  if (!value || typeof value !== 'object') return next;
  const patch = value as Record<string, unknown>;

  if (typeof patch.autoClaim === 'boolean') next.autoClaim = patch.autoClaim;
  if (isFrequency(patch.frequency)) next.frequency = patch.frequency;
  if (typeof patch.dailyHour === 'number' && Number.isInteger(patch.dailyHour) && patch.dailyHour >= 0 && patch.dailyHour <= 23) {
    next.dailyHour = patch.dailyHour;
  }
  if (typeof patch.listOnly === 'boolean') next.listOnly = patch.listOnly;
  if (typeof patch.notifyNewGames === 'boolean') next.notifyNewGames = patch.notifyNewGames;
  if (typeof patch.startWithWindows === 'boolean') next.startWithWindows = patch.startWithWindows;
  if (typeof patch.closeToTray === 'boolean') next.closeToTray = patch.closeToTray;
  if (isThemeMode(patch.theme)) next.theme = patch.theme;
  if (patch.steamMinRating === null) next.steamMinRating = null;
  else if (typeof patch.steamMinRating === 'number' && STEAM_RATING_OPTIONS.some((option) => option.value === patch.steamMinRating)) {
    next.steamMinRating = patch.steamMinRating;
  }
  if (patch.stores && typeof patch.stores === 'object') {
    const stores = patch.stores as Record<string, unknown>;
    for (const store of STORE_IDS) {
      if (typeof stores[store] === 'boolean') next.stores[store] = stores[store];
    }
  }
  return next;
}
