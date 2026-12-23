export type OrderTotal = 'free' | 'paid';

export interface EpicOrderLabels {
  total: ReadonlySet<string>;
  freeOrder: ReadonlySet<string>;
  isPaidOrderLabel(label: string): boolean;
}

export type CheckoutCheck =
  | { kind: 'zero'; basis: 'total-row' | 'free-statement'; totalText?: string }
  | { kind: 'paid'; totalText?: string; buttonLabel?: string }
  | { kind: 'unverified'; reason: string; totalText?: string };

export type OrderReading =
  | { kind: 'free'; button: HTMLButtonElement; basis: 'total-row' | 'free-statement'; totalText?: string }
  | { kind: 'paid'; totalText?: string; buttonLabel?: string }
  | { kind: 'unverified'; reason: string; totalText?: string }
  | { kind: 'wait' };

export const ORDER_TOTAL_LABELS: ReadonlySet<string> = new Set(['total', 'order total', 'total:', 'order total:']);

const NOT_RENDERED = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);
const FREE_WORD = /^free$/i;
// Latin digits with their group and decimal separators: "0.00", "1 234,56", "1'234.56".
const AMOUNT = /\d+(?:[.,'’ ]\d+)*/g;
const MAX_ROW_DEPTH = 3;
const MAX_TOTAL_TEXT = 80;

export function normalizeLabel(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function hasLabel(labels: ReadonlySet<string>, text: string): boolean {
  const value = normalizeLabel(text);
  if (labels.has(value)) return true;
  for (const label of labels) {
    const placeholder = label.indexOf('{');
    if (placeholder > 0 && value.startsWith(label.slice(0, placeholder))) return true;
  }
  return false;
}

/** "Free" or a single amount of zero is free; a single other amount is paid. Anything else cannot be read. */
export function parseOrderTotal(text: string | null | undefined): OrderTotal | null {
  const shown = (text ?? '').replace(/\s+/g, ' ').trim();
  if (FREE_WORD.test(shown)) return 'free';
  const amounts = shown.match(AMOUNT) ?? [];
  if (amounts.length !== 1) return null;
  return /^0+$/.test(amounts[0].replace(/\D/g, '')) ? 'free' : 'paid';
}

function renderedText(element: HTMLElement): string {
  const doc = element.ownerDocument;
  const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const lines: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const tag = node.parentElement?.tagName ?? '';
    if (NOT_RENDERED.has(tag)) continue;
    let previous = node.previousSibling;
    while (previous?.nodeType === Node.COMMENT_NODE) previous = previous.previousSibling;
    const text = node.textContent ?? '';
    if (lines.length > 0 && previous?.nodeType === Node.TEXT_NODE) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  return lines.join('\n');
}

function readTotalRow(label: HTMLElement): { total: OrderTotal | null; text: string } {
  const labelText = normalizeLabel(label.textContent ?? '');
  let row = label.parentElement;
  for (let depth = 0; row && depth < MAX_ROW_DEPTH; depth += 1, row = row.parentElement) {
    const shown = renderedText(row).replace(/\s+/g, ' ').trim();
    const normalized = shown.toLowerCase();
    const index = normalized.indexOf(labelText);
    const rest = (index >= 0 ? `${shown.slice(0, index)} ${shown.slice(index + labelText.length)}` : shown)
      .replace(/\s+/g, ' ')
      .trim();
    if (!rest) {
      if (row.children.length <= 1) continue;
      return { total: null, text: '' };
    }
    const text = rest.length > MAX_TOTAL_TEXT ? `${rest.slice(0, MAX_TOTAL_TEXT - 1)}…` : rest;
    return { total: parseOrderTotal(rest), text };
  }
  return { total: null, text: '' };
}

export interface CheckoutTotalReading {
  state: 'zero' | 'paid' | 'unreadable' | 'missing';
  text?: string;
}

/** Reads every "Total" / "Order Total" row in the checkout documents. Any paid or unreadable row blocks the order. */
export function readCheckoutTotal(docs: readonly Document[]): CheckoutTotalReading {
  let sawZero = false;
  let unreadableText: string | undefined;
  let unreadable = false;
  for (const doc of docs) {
    const body = doc.body;
    if (!body) continue;
    const labels = Array.from(body.querySelectorAll<HTMLElement>('*')).filter((element) => {
      if (element.children.length > 0) return false;
      if (NOT_RENDERED.has(element.tagName)) return false;
      return hasLabel(ORDER_TOTAL_LABELS, element.textContent ?? '');
    });
    for (const label of labels) {
      const reading = readTotalRow(label);
      if (reading.total === 'paid') return { state: 'paid', ...(reading.text ? { text: reading.text } : {}) };
      if (reading.total === null) {
        unreadable = true;
        if (reading.text && !unreadableText) unreadableText = reading.text;
      } else {
        sawZero = true;
      }
    }
  }
  if (unreadable) return { state: 'unreadable', ...(unreadableText ? { text: unreadableText } : {}) };
  if (sawZero) return { state: 'zero' };
  return { state: 'missing' };
}

/** Epic's live free checkout has no "Total" row. It says in plain words that the order is free. */
export function hasExplicitFreeStatement(docs: readonly Document[]): boolean {
  for (const doc of docs) {
    const body = doc.body;
    if (!body) continue;
    const text = renderedText(body).replace(/\s+/g, ' ');
    if (/\bthis is free\b/i.test(text) || /\bfree\.\s*add (?:it|this) to your library\b/i.test(text)) return true;
  }
  return false;
}

function findPaidOrderButton(docs: readonly Document[], labels: EpicOrderLabels): string | undefined {
  for (const doc of docs) {
    for (const button of Array.from(doc.querySelectorAll<HTMLButtonElement>('button'))) {
      const label = normalizeLabel(button.textContent ?? '');
      if (label && labels.isPaidOrderLabel(label)) return label;
    }
  }
  return undefined;
}

/**
 * Hard gate for every Epic order: a paid button anywhere, a non-zero or unreadable "Total" row,
 * or a missing $0 total proof blocks confirmation.
 */
export function inspectCheckoutOrder(checkout: readonly Document[], labels: EpicOrderLabels): CheckoutCheck {
  const paidButton = findPaidOrderButton(checkout, labels);
  if (paidButton) return { kind: 'paid', buttonLabel: paidButton };

  const total = readCheckoutTotal(checkout);
  if (total.state === 'paid') {
    return { kind: 'paid', ...(total.text ? { totalText: total.text } : {}) };
  }
  if (total.state === 'unreadable') {
    const reason = total.text
      ? `Epic showed an order total that could not be read (${total.text}).`
      : 'Epic showed an order total that could not be read.';
    return { kind: 'unverified', reason, ...(total.text ? { totalText: total.text } : {}) };
  }
  if (total.state === 'zero') {
    return { kind: 'zero', basis: 'total-row', ...(total.text ? { totalText: total.text } : {}) };
  }
  if (hasExplicitFreeStatement(checkout)) return { kind: 'zero', basis: 'free-statement' };
  return { kind: 'unverified', reason: 'Epic has not shown a $0.00 order total.' };
}

/**
 * Reads the order and returns the free "Add to library" button only when the total is proven
 * to be $0 (or an explicit free statement is shown) and no paid button or Total row exists.
 */
export function readEpicOrder(checkout: readonly Document[], labels: EpicOrderLabels): OrderReading {
  const check = inspectCheckoutOrder(checkout, labels);
  if (check.kind === 'paid') {
    return {
      kind: 'paid',
      ...(check.totalText ? { totalText: check.totalText } : {}),
      ...(check.buttonLabel ? { buttonLabel: check.buttonLabel } : {}),
    };
  }
  if (check.kind === 'unverified') {
    return {
      kind: 'unverified',
      reason: check.reason,
      ...(check.totalText ? { totalText: check.totalText } : {}),
    };
  }
  for (const doc of checkout) {
    for (const button of Array.from(doc.querySelectorAll<HTMLButtonElement>('button'))) {
      if (button.disabled) continue;
      if (hasLabel(labels.freeOrder, button.textContent ?? '')) {
        return {
          kind: 'free',
          button,
          basis: check.basis,
          ...(check.totalText ? { totalText: check.totalText } : {}),
        };
      }
    }
  }
  return { kind: 'wait' };
}
