export const GITHUB_RELEASES_URL = 'https://github.com/Engerran-Software/ClaimShelf/releases/latest';
export const DISCORD_URL = 'https://discord.gg/JHrJy6KCzk';
export const LATEST_YML_URL = 'https://github.com/Engerran-Software/ClaimShelf/releases/latest/download/latest.yml';

/** Only these links may be opened in the user's default browser. */
export const ALLOWED_EXTERNAL_URLS = [DISCORD_URL, GITHUB_RELEASES_URL] as const;

export type BuildKind = 'installer' | 'portable' | 'development';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'ready'
  | 'up-to-date'
  | 'available'
  | 'error';

export interface UpdateState {
  kind: BuildKind;
  status: UpdateStatus;
  currentVersion: string;
  availableVersion: string | null;
  progress: number | null;
  message: string | null;
  lastCheckedAt: string | null;
  releaseUrl: string;
}

export function initialUpdateState(kind: BuildKind, currentVersion: string): UpdateState {
  return {
    kind,
    status: 'idle',
    currentVersion,
    availableVersion: null,
    progress: null,
    message: null,
    lastCheckedAt: null,
    releaseUrl: GITHUB_RELEASES_URL,
  };
}

export function isAllowedExternalUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && (ALLOWED_EXTERNAL_URLS as readonly string[]).includes(raw);
}

interface ParsedVersion {
  numbers: [number, number, number];
  prerelease: string[] | null;
}

function parseVersion(raw: unknown): ParsedVersion | null {
  if (typeof raw !== 'string') return null;
  const match = /^\s*v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?\s*$/.exec(raw);
  if (!match) return null;
  return {
    numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split('.') : null,
  };
}

function comparePrerelease(left: string[] | null, right: string[] | null): number {
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;

  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (a === b) continue;

    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) return Number(a) < Number(b) ? -1 : 1;
    if (aNumeric) return -1;
    if (bNumeric) return 1;
    return a < b ? -1 : 1;
  }
  return 0;
}

/** Returns 1 when a is newer, -1 when b is newer, 0 when equal, or null for invalid input. */
export function compareVersions(a: unknown, b: unknown): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;

  for (let index = 0; index < 3; index += 1) {
    if (left.numbers[index] !== right.numbers[index]) {
      return left.numbers[index] > right.numbers[index] ? 1 : -1;
    }
  }
  return comparePrerelease(left.prerelease, right.prerelease);
}

export function isNewerVersion(candidate: unknown, current: unknown): boolean {
  const result = compareVersions(candidate, current);
  return result !== null && result > 0;
}

/** Reads the top-level version value from an electron-builder latest.yml file. */
export function parseLatestYmlVersion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = /^version:\s*['"]?([^\s'"]+)['"]?\s*$/m.exec(raw);
  const version = match?.[1]?.trim();
  return version && parseVersion(version) ? version : null;
}
