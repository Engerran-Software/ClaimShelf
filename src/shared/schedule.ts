import type { Frequency, Settings } from './types';

export const FIRST_RUN_DELAY_MS = 30 * 60_000;
export const CATCH_UP_DELAY_MS = 20_000;
export const STARTUP_DELAY_MS = 30_000;

type ScheduleSettings = Pick<Settings, 'autoClaim' | 'frequency' | 'dailyHour'>;

const INTERVAL_MS: Partial<Record<Frequency, number>> = {
  hourly: 60 * 60_000,
  sixHours: 6 * 60 * 60_000,
  twelveHours: 12 * 60 * 60_000,
};

function atLocalHour(now: Date, hour: number, dayOffset: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour, 0, 0, 0);
}

/**
 * Returns the next automatic run time, or null when no automatic run is scheduled.
 *
 * - No run before: the first automatic run waits 30 minutes.
 * - A missed interval or daily slot (the PC was off): catch up in 20 seconds.
 * - A manual run counts as the run for the current interval or day.
 * - "When the app starts" runs once per launch, only while pendingStartup is true.
 */
export function computeNextRunAt(
  settings: ScheduleSettings,
  lastRunAt: string | null,
  nowMs: number,
  pendingStartup: boolean,
): number | null {
  if (!settings.autoClaim) return null;
  if (settings.frequency === 'startup') {
    return pendingStartup ? nowMs + STARTUP_DELAY_MS : null;
  }

  if (!lastRunAt) return nowMs + FIRST_RUN_DELAY_MS;
  const lastMs = Date.parse(lastRunAt);
  if (!Number.isFinite(lastMs)) return nowMs + FIRST_RUN_DELAY_MS;

  if (settings.frequency === 'daily') {
    const now = new Date(nowMs);
    const last = new Date(lastMs);
    const sameLocalDay =
      now.getFullYear() === last.getFullYear() &&
      now.getMonth() === last.getMonth() &&
      now.getDate() === last.getDate();
    if (sameLocalDay) return atLocalHour(now, settings.dailyHour, 1).getTime();

    const todayTarget = atLocalHour(now, settings.dailyHour, 0).getTime();
    if (todayTarget > nowMs) return todayTarget;
    return nowMs + CATCH_UP_DELAY_MS;
  }

  const interval = INTERVAL_MS[settings.frequency];
  if (!interval) return null;
  const due = lastMs + interval;
  return due <= nowMs ? nowMs + CATCH_UP_DELAY_MS : due;
}

export function describeFrequency(settings: ScheduleSettings): string {
  if (!settings.autoClaim) return 'Automatic claiming is off';
  switch (settings.frequency) {
    case 'startup':
      return 'Once when the app starts';
    case 'hourly':
      return 'Every hour';
    case 'sixHours':
      return 'Every 6 hours';
    case 'twelveHours':
      return 'Every 12 hours';
    case 'daily': {
      const hour = settings.dailyHour % 12 === 0 ? 12 : settings.dailyHour % 12;
      const suffix = settings.dailyHour < 12 ? 'AM' : 'PM';
      return `Every day at ${hour}:00 ${suffix}`;
    }
  }
}
