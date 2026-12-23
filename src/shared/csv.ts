import { STORE_META } from './stores';
import type { ClaimRecord } from './types';

const FORMULA_START = /^[\s]*[=+\-@\t\r]/;

function textCell(value: string): string {
  const guarded = FORMULA_START.test(value) ? `'${value}` : value;
  return `"${guarded.replace(/"/g, '""')}"`;
}

/**
 * CSV for spreadsheet apps. Titles that start like a formula are prefixed with a quote
 * so a game title cannot run as a spreadsheet command.
 */
export function claimsToCsv(records: readonly ClaimRecord[]): string {
  const header = ['Title', 'Store', 'Claimed at', 'Store page'];
  const rows = records.map((record) => [
    textCell(record.title),
    textCell(STORE_META[record.store].shortName),
    textCell(record.claimedAt),
    textCell(record.url),
  ]);
  return [header.map(textCell).join(','), ...rows.map((row) => row.join(','))].join('\r\n') + '\r\n';
}
