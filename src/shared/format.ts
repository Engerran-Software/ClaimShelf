import type { ClaimRecord, Game, StoreId } from './types';

const DAY = 86_400_000;
const HOUR = 3_600_000;

export function formatEndsAt(endsAt: string | undefined, now: number): string {
  if (!endsAt) return 'Limited time';
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end)) return 'Limited time';
  const left = end - now;
  if (left <= 0) return 'Ended';
  if (left < HOUR) {
    const minutes = Math.max(1, Math.round(left / 60_000));
    return `Ends in ${minutes} min`;
  }
  if (left < DAY) return `Ends in ${Math.round(left / HOUR)} h`;
  const days = Math.floor(left / DAY);
  const hours = Math.floor((left % DAY) / HOUR);
  return hours > 0 ? `Ends in ${days}d ${hours}h` : `Ends in ${days}d`;
}

export function formatStartsAt(startsAt: string | undefined): string {
  if (!startsAt) return 'Coming soon';
  const start = Date.parse(startsAt);
  if (!Number.isFinite(start)) return 'Coming soon';
  return `Starts ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(start)}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not yet';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return 'Not yet';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(time);
}

export function formatMonth(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return 'Earlier';
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(time);
}

export function formatDay(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(time);
}

export function formatCountdown(targetMs: number | null, now: number): string {
  if (targetMs === null) return 'Not scheduled';
  const left = targetMs - now;
  if (left <= 0) return 'Due now';
  // Pick the unit from the rounded value so a value that rounds up to the next
  // unit (59.6 s, 59.6 min) is shown in that unit instead of "60 s" or "60 min".
  const seconds = Math.max(1, Math.round(left / 1000));
  if (seconds < 60) return `in ${seconds} s`;
  const totalMinutes = Math.round(left / 60_000);
  if (totalMinutes < 60) return `in ${totalMinutes} min`;
  let days = Math.floor(left / DAY);
  let hours = Math.floor((left % DAY) / HOUR);
  if (days > 0) return hours > 0 ? `in ${days}d ${hours}h` : `in ${days}d`;
  let minutes = Math.round((left % HOUR) / 60_000);
  if (minutes === 60) {
    minutes = 0;
    hours += 1;
    if (hours === 24) {
      hours = 0;
      days += 1;
      return `in ${days}d`;
    }
  }
  return minutes > 0 ? `in ${hours}h ${minutes}m` : `in ${hours}h`;
}

export function formatRelative(iso: string | null | undefined, now: number): string {
  if (!iso) return 'Never';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return 'Never';
  const left = now - time;
  if (left < 60_000) return 'Just now';
  if (left < HOUR) return `${Math.round(left / 60_000)} min ago`;
  if (left < DAY) return `${Math.round(left / HOUR)} h ago`;
  return formatDateTime(iso);
}

export function greeting(hour: number): string {
  if (hour < 5) return 'Still up?';
  if (hour < 12) return 'Good morning.';
  if (hour < 18) return 'Good afternoon.';
  return 'Good evening.';
}

export function friendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/abort|timeout|timed out/i.test(raw)) return 'The store did not answer in time.';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|network/i.test(raw)) return 'The network is not reachable.';
  if (/HTTP 403|403/.test(raw)) return 'The store refused the request for now (403). Try again later.';
  if (/HTTP 429|429/.test(raw)) return 'The store is limiting requests (429). Try again later.';
  return raw || 'Something went wrong.';
}

export interface StoreCount {
  store: StoreId;
  count: number;
}

export function countByStore(games: readonly Game[]): StoreCount[] {
  const counts = new Map<StoreId, number>();
  for (const game of games) counts.set(game.store, (counts.get(game.store) ?? 0) + 1);
  return [...counts.entries()].map(([store, count]) => ({ store, count }));
}

export function groupClaimsByMonth(records: readonly ClaimRecord[]): { month: string; records: ClaimRecord[] }[] {
  const sorted = [...records].sort((a, b) => Date.parse(b.claimedAt) - Date.parse(a.claimedAt));
  const groups: { month: string; records: ClaimRecord[] }[] = [];
  for (const record of sorted) {
    const month = formatMonth(record.claimedAt);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.records.push(record);
    else groups.push({ month, records: [record] });
  }
  return groups;
}
