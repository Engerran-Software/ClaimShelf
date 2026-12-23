// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  ORDER_TOTAL_LABELS,
  hasExplicitFreeStatement,
  inspectCheckoutOrder,
  parseOrderTotal,
  readCheckoutTotal,
  readEpicOrder,
  type EpicOrderLabels,
} from '../src/preloads/epic-order';
import { storeProfilePartition } from '../src/shared/stores';

const labels: EpicOrderLabels = {
  total: ORDER_TOTAL_LABELS,
  freeOrder: new Set(['add to library']),
  isPaidOrderLabel: (label) =>
    /^(?:place (?:your )?order|complete order|pay now|buy now|checkout|purchase|confirm purchase)$/.test(label),
};

function page(body: string): Document {
  return new DOMParser().parseFromString(`<!doctype html><html><body>${body}</body></html>`, 'text/html');
}

function totalRow(label: string, amount: string): string {
  return `<div class="row"><span>${label}</span><span>${amount}</span></div>`;
}

// Trimmed from Epic's live free checkout, Dec 2026: no Total row, free wording and "Add to library".
const LIVE_FREE_CHECKOUT = `
  <h6>Checkout</h6>
  <div class="purchase-avatar"><span><span>P</span></span><p>PlayerName1234</p></div>
  <div><div><div><img alt=""></div><span>Sample Game</span><span>€<!-- -->0.00</span></div>
  <h5>This is free. Add it to your library to get started.</h5></div>
  <div><button><span class="eds-button__label">Add to library</span></button>
  <span>By selecting ‘Add to library’, you certify that you are over 18 and agree to the End User License Agreement.</span></div>`;

// Trimmed from Epic's live paid checkout: a Total row with an amount and a paid button.
const LIVE_PAID_CHECKOUT = `
  <h6>Checkout</h6>
  <div><div><span>Subtotal</span><span>€3.99</span></div><div><span>VAT included (22%)</span><span>€0.72</span></div></div>
  <div><span>Total</span><h5>€3.99</h5></div>
  <div><span>Get <span>€0.20</span> in Epic Rewards.</span></div>
  <button disabled>Pay Now</button><button>TRY AGAIN</button>`;

describe('Epic checkout total parsing', () => {
  it.each(['0', 'Free', 'FREE', '0,00 €', 'MX$0.00', '$0.00 USD', 'R$ 0,00', '¥0', '-MX$0.00'])('reads %j as free', (text) => {
    expect(parseOrderTotal(text)).toBe('free');
  });

  it.each(['MX$129.99', '129,99 €', '$5.99', 'R$ 12,00', '1 234,56 zł', '$0.01', 'MX$129.99 MXN', 'CHF 1’234.56'])('reads %j as paid', (text) => {
    expect(parseOrderTotal(text)).toBe('paid');
  });

  it.each(['', '   ', 'Total', 'Loading', 'MX$129.99 MX$0.00', '$4.99 / $0.00', '—', 'None'])('cannot read %j', (text) => {
    expect(parseOrderTotal(text)).toBeNull();
  });

  it('cannot read a missing total', () => {
    expect(parseOrderTotal(null)).toBeNull();
    expect(parseOrderTotal(undefined)).toBeNull();
  });
});

describe('Epic order reading', () => {
  it('reads the live free checkout from its explicit free statement and Add to library button', () => {
    const doc = page(LIVE_FREE_CHECKOUT);
    const reading = readEpicOrder([doc], labels);
    expect(reading.kind).toBe('free');
    if (reading.kind === 'free') {
      expect(reading.basis).toBe('free-statement');
      expect(reading.button.textContent).toContain('Add to library');
    }
    expect(readCheckoutTotal([doc]).state).toBe('missing');
    expect(hasExplicitFreeStatement([doc])).toBe(true);
  });

  it('reads the live paid checkout as paid with its total', () => {
    const doc = page(LIVE_PAID_CHECKOUT);
    const total = readCheckoutTotal([doc]);
    expect(total).toEqual({ state: 'paid', text: '€3.99' });
    expect(readEpicOrder([doc], labels)).toMatchObject({ kind: 'paid', buttonLabel: 'pay now' });
  });

  it('does not click Add to library when no $0 total or free statement is shown', () => {
    const doc = page('<div class="checkout"><button>Add to library</button></div>');
    expect(inspectCheckoutOrder([doc], labels)).toMatchObject({ kind: 'unverified' });
    expect(readEpicOrder([doc], labels)).toMatchObject({ kind: 'unverified' });
  });

  it('allows Add to library only after a Total row shows $0.00 or Free', () => {
    for (const amount of ['$0.00', '0,00 €', 'Free']) {
      const doc = page(`${totalRow('Total', amount)}<button>Add to library</button>`);
      const reading = readEpicOrder([doc], labels);
      expect(reading).toMatchObject({ kind: 'free', basis: 'total-row' });
      if (reading.kind === 'free') expect(reading.button.isConnected).toBe(true);
    }
  });

  it('blocks Add to library when a Total row costs something', () => {
    const doc = page(`${totalRow('Total', 'MX$129.99')}<button>Add to library</button>`);
    expect(inspectCheckoutOrder([doc], labels)).toMatchObject({ kind: 'paid', totalText: 'MX$129.99' });
    expect(readEpicOrder([doc], labels)).toMatchObject({ kind: 'paid', totalText: 'MX$129.99' });
  });

  it('blocks Add to library when a Total row cannot be read or holds more than one amount', () => {
    for (const amount of ['—', 'Loading', '$4.99 $0.00']) {
      const doc = page(`${totalRow('Total', amount)}<button>Add to library</button>`);
      expect(readEpicOrder([doc], labels)).toMatchObject({ kind: 'unverified' });
    }
    // A number inside other text is never taken as free. It blocks the order.
    const noise = page(`${totalRow('Total', 'Level 99')}<button>Add to library</button>`);
    expect(readEpicOrder([noise], labels).kind).not.toBe('free');
  });

  it('blocks when any paid button exists anywhere in the checkout, even disabled', () => {
    const doc = page(`<h5>This is free. Add it to your library to get started.</h5>
      <button>Add to library</button><button disabled>Pay Now</button>`);
    expect(inspectCheckoutOrder([doc], labels)).toMatchObject({ kind: 'paid', buttonLabel: 'pay now' });
  });

  it('blocks when a second checkout document shows a paid total or paid button', () => {
    const free = page(`${totalRow('Total', '$0.00')}<button>Add to library</button>`);
    const zero = page(`${totalRow('Order Total', '€0.00')}<button>Add to library</button>`);
    const paid = page(totalRow('Total', '€3.99'));
    expect(readEpicOrder([free, zero], labels).kind).toBe('free');
    expect(readEpicOrder([free, paid], labels)).toMatchObject({ kind: 'paid', totalText: '€3.99' });
  });

  it('reads Order Total, Total: and nested Total rows', () => {
    expect(readEpicOrder([page(`${totalRow('Order Total:', '129,99 €')}<button>Add to library</button>`)], labels))
      .toMatchObject({ kind: 'paid', totalText: '129,99 €' });
    const nested = page('<div><div><span><span>Total</span></span></div><div><strong>$0.00</strong></div></div><button>Add to library</button>');
    expect(readEpicOrder([nested], labels)).toMatchObject({ kind: 'free', basis: 'total-row' });
  });

  it('ignores a Total label inside script, style or template content', () => {
    const doc = page(`<script>const label = "Total"; const amount = "$5.99";</script>
      <template><span>Total</span><span>$5.99</span></template>
      <h5>This is free. Add it to your library to get started.</h5><button>Add to library</button>`);
    expect(readEpicOrder([doc], labels)).toMatchObject({ kind: 'free', basis: 'free-statement' });
  });

  it('does not treat a subtotal or rewards line as the order total', () => {
    const doc = page(`<div class="row"><span>Subtotal</span><span>$5.99</span></div>
      <span>Get $0.20 in Epic Rewards.</span>
      <h5>This is free. Add it to your library to get started.</h5><button>Add to library</button>`);
    expect(readEpicOrder([doc], labels)).toMatchObject({ kind: 'free', basis: 'free-statement' });
  });

  it('waits when the total is $0 but the Add to library button is missing or disabled', () => {
    expect(readEpicOrder([page(totalRow('Total', '$0.00'))], labels)).toEqual({ kind: 'wait' });
    expect(readEpicOrder([page(`${totalRow('Total', '$0.00')}<button disabled>Add to library</button>`)], labels))
      .toEqual({ kind: 'wait' });
  });

  it('checks the order again before consent: a later paid total or paid button blocks it', () => {
    const zero = page(`${totalRow('Total', '$0.00')}<button>Add to library</button><button>I accept</button>`);
    expect(inspectCheckoutOrder([zero], labels).kind).toBe('zero');
    const laterPaid = page(`${totalRow('Total', '$5.99')}<button>I accept</button>`);
    expect(inspectCheckoutOrder([laterPaid], labels).kind).toBe('paid');
    const laterUnreadable = page(`${totalRow('Total', '—')}<button>I accept</button>`);
    expect(inspectCheckoutOrder([laterUnreadable], labels).kind).toBe('unverified');
  });
});

describe('Store profile partitions', () => {
  it('uses a persistent local profile for each store when secure storage is available', () => {
    expect(storeProfilePartition('epic')).toBe('persist:claimshelf-epic');
    expect(storeProfilePartition('steam')).toBe('persist:claimshelf-steam');
    expect(storeProfilePartition('gog')).toBe('persist:claimshelf-gog');
    expect(storeProfilePartition('indiegala')).toBe('persist:claimshelf-indiegala');
  });

  it('falls back to an in-memory session when secure storage is unavailable', () => {
    expect(storeProfilePartition('epic', false)).toBe('claimshelf-epic');
  });
});
