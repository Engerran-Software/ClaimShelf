import { ipcRenderer } from 'electron';
import { installStoreStorage, storeArg } from './store-storage';
import { ORDER_TOTAL_LABELS, inspectCheckoutOrder, readEpicOrder, type EpicOrderLabels } from './epic-order';

interface ClaimJob {
  jobId: string;
  store: 'epic';
  url: string;
  title: string;
}

function readJob(): ClaimJob | null {
  const prefix = '--claimshelf-job=';
  const arg = process.argv.find((item) => item.startsWith(prefix));
  if (!arg) return null;
  try {
    const base64 = arg.slice(prefix.length).replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);
    const job = JSON.parse(decoded) as ClaimJob;
    if (!job || typeof job.jobId !== 'string' || job.store !== 'epic') return null;
    return job;
  } catch {
    return null;
  }
}

const job = readJob();
if (job) {
  installStoreStorage(storeArg() ?? job.store);
  wireClaim(job);
}

function wireClaim(job: ClaimJob): void {
  const CAPTCHA_WAIT_MS = 10 * 60_000;
  const BUY_BUTTON_WAIT_MS = 35_000;
  const CHECKOUT_WAIT_MS = 150_000;
  const RELOAD_MARK = '__claimshelf_reload_once';

  let finished = false;

  type Outcome = 'claimed' | 'owned' | 'signed_out' | 'unavailable' | 'not_free' | 'failed';
  type PageState =
    | { kind: 'get'; button: HTMLButtonElement }
    | { kind: 'owned' }
    | { kind: 'signedOut' }
    | { kind: 'gate' }
    | { kind: 'unavailable' }
    | { kind: 'pageError' }
    | { kind: 'notFound' }
    | { kind: 'security' }
    | { kind: 'loading' }
    | { kind: 'priced' }
    | { kind: 'unknown' };

  function send(payload: Record<string, unknown>): void {
    try {
      ipcRenderer.send('claim:event', { jobId: job.jobId, ...payload });
    } catch {
      // The window may already be closing.
    }
  }

  function finish(outcome: Outcome, message?: string): void {
    if (finished) return;
    finished = true;
    send({ kind: 'outcome', outcome, ...(message ? { message } : {}) });
  }

  function progress(message: string): void {
    if (!finished) send({ kind: 'progress', message });
  }

  function askUser(message: string): void {
    if (!finished) send({ kind: 'needs_user', message });
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function norm(text: string): string {
    return text.replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function labelSet(labels: readonly string[]): ReadonlySet<string> {
    return new Set(labels.map(norm));
  }

  function hasLabel(labels: ReadonlySet<string>, text: string): boolean {
    const value = norm(text);
    if (labels.has(value)) return true;
    for (const label of labels) {
      const placeholder = label.indexOf('{');
      if (placeholder > 0 && value.startsWith(label.slice(0, placeholder))) return true;
    }
    return false;
  }

  // Epic labels in its store languages. Only these exact labels are clicked.
  const GET = labelSet([
    'Get', 'اقتناء', 'Holen', 'Obtener', 'Obtenir', 'Ottieni', '入手', '받기', 'Zdobądź', 'Obter',
    'Получить', 'ดาวน์โหลด', 'Al', '获取', '獲取',
  ]);
  const OWNED = labelSet([
    'In Library', 'في المكتبة', 'In der Bibliothek', 'In Bibliothek', 'En la biblioteca', 'En biblioteca',
    'Dans la bibliothèque', 'Nella libreria', 'ライブラリに所有', '라이브러리에 있음', 'W bibliotece', 'Na Biblioteca',
    'В библиотеке', 'ในไลบรารี', 'Kütüphanede', '已在库中', '在收藏庫中',
  ]);
  const LOADING = labelSet([
    'Loading', 'جارٍ التحميل', 'Wird geladen', 'Cargando', 'Chargement', 'Caricamento in corso', 'ロード中',
    '불러오는 중', 'Ładowanie', 'Carregando', 'Загрузка', 'กำลังโหลด', 'Yükleniyor', '正在载入', '正在載入',
  ]);
  const BUY_NOW = labelSet([
    'Buy Now', 'اشترِ الآن', 'Jetzt kaufen', 'Comprar ahora', 'Cómpralo ya', 'Acheter', 'Compra ora', '今すぐ購入',
    '지금 구매', 'Kup teraz', 'Compre agora', 'Купить сейчас', 'ซื้อเลยตอนนี้', 'Hemen Kap', '立即购买', '立即購買',
  ]);
  const FREE_ORDER = labelSet([
    'Add to Library', 'أضف إلى المكتبة', 'Zur Bibliothek hinzufügen', 'Añadir a la biblioteca', 'Agregar a la biblioteca',
    'Ajouter à la bibliothèque', 'Aggiungi alla libreria', 'ライブラリに追加', '라이브러리에 추가', 'Dodaj do biblioteki',
    'Adicionar à Biblioteca', 'Добавить в библиотеку', 'เพิ่มไปยังไลบรารี', 'Kütüphaneye Ekle', '添加到库', '新增至收藏庫',
  ]);
  const PAID_ORDER = labelSet([
    'place order', 'place your order', 'complete order', 'pay now', 'buy now', 'buy', 'checkout',
    'continue to payment', 'purchase', 'complete purchase', 'confirm purchase',
  ]);
  const PAID_PATTERN = /^(?:place (?:your )?order|complete order|buy(?: now)?|checkout|continue to payment|pay(?: now| .*\d)?|(?:complete |confirm )?purchase)$/;
  const ORDER_LABELS: EpicOrderLabels = {
    total: ORDER_TOTAL_LABELS,
    freeOrder: FREE_ORDER,
    isPaidOrderLabel: (label) => PAID_ORDER.has(label) || PAID_PATTERN.test(label),
  };
  const CONSENT = labelSet(['i accept']);
  const CONTINUE = labelSet([
    'Continue', 'متابعة', 'Weiter', 'Continuar', 'Continuer', 'Continua', '続ける', '계속', 'Kontynuuj',
    'Продолжить', 'ดำเนินการต่อ', 'Devam Et', '继续', '繼續',
  ]);
  const DEVICE_PHRASES = [
    'not supported', 'not compatible',
    'gerät wird nicht unterstützt', 'nicht kompatibel',
    'dispositivo no compatible', 'no es compatible',
    'appareil non compatible', "n'est pas compatible",
    'dispositivo non supportato', 'non è compatibile',
    'urządzenie nie jest obsługiwane', 'nie jest kompatybilny',
    'dispositivo incompatível', 'não é compatível',
    'устройство не поддерживается', 'несовместим',
    'cihaz desteklenmiyor', 'uyumlu değil',
    '设备不受支持', '不兼容', '裝置不支援', '不相容',
  ];
  const DONE_PHRASES = [
    "thanks for your order", "it's all yours", 'it’s all yours', 'has been added to your library',
  ];
  const REGION_PHRASES = [
    'unavailable in your platform or region', 'unavailable in your region',
    'nicht verfügbar', 'no disponible', 'non disponible', 'indisponible', 'недоступен', '不可用', '無法使用',
  ];
  const ERROR_GATE_PHRASES = [
    'this content is currently unavailable.', 'derselbe inhalt ist derzeit nicht verfügbar',
    'este contenido no está disponible en este momento', 'este contenido no se encuentra actualmente disponible',
    'ce contenu est actuellement indisponible', 'questo contenuto non è attualmente disponibile',
  ];
  const LAUNCHER_PROMPT_SELECTOR = [
    '#launcher-onboard-install-prompt-title',
    '#launcher-onboard-rewards-intro-title',
    '#launcher-onboard-install-retry-title',
  ].join(', ');
  const BUY_BUTTON_SELECTOR = '[data-testid="purchase-cta-button"], button[class*="_sidebarBuyButton_"]';

  function collectDocuments(): Document[] {
    const docs: Document[] = [];
    const visit = (doc: Document, depth: number): void => {
      docs.push(doc);
      if (depth >= 2) return;
      let frames: NodeListOf<HTMLIFrameElement>;
      try {
        frames = doc.querySelectorAll<HTMLIFrameElement>('iframe');
      } catch {
        return;
      }
      for (const frame of Array.from(frames)) {
        try {
          const child = frame.contentDocument;
          if (child && child.location && /^https?:/.test(child.location.protocol)) visit(child, depth + 1);
        } catch {
          // A cross-origin frame cannot be read, so it is never clicked.
        }
      }
    };
    visit(document, 0);
    return docs;
  }

  function isSecurityCheck(doc: Document): boolean {
    if (/^just a moment/i.test(doc.title.trim())) return true;
    return doc.querySelector('.cf_challenge_container, #challenge-form, #challenge-running') !== null;
  }

  function isCaptchaShown(doc: Document): boolean {
    const frames = doc.querySelectorAll<HTMLIFrameElement>('iframe[src*="hcaptcha.com"], iframe[src*="recaptcha"]');
    return Array.from(frames).some((frame) => {
      try {
        const rect = frame.getBoundingClientRect();
        const view = frame.ownerDocument.defaultView;
        const style = view?.getComputedStyle(frame);
        return rect.width > 0 && rect.height > 0 && style?.visibility !== 'hidden' && style?.display !== 'none';
      } catch {
        return false;
      }
    });
  }

  function buyButtons(root: ParentNode): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll<HTMLButtonElement>(BUY_BUTTON_SELECTOR));
  }

  function countOwnedButtons(): number {
    return buyButtons(document).filter((button) => hasLabel(OWNED, button.textContent ?? '')).length;
  }

  function readPage(): PageState {
    if (isSecurityCheck(document)) return { kind: 'security' };
    if (!location.hostname.startsWith('store.') && /\/(id|login)(\/|$)/.test(location.pathname)) return { kind: 'signedOut' };
    if (/^\/site\//.test(location.pathname)) return { kind: 'notFound' };
    const nav = document.querySelector('egs-navigation');
    if (nav?.getAttribute('isloggedin') === 'false') return { kind: 'signedOut' };

    const gate = document.querySelector<HTMLElement>('section[data-testid="content-gate"]');
    if (gate) {
      const text = norm(`${gate.getAttribute('aria-label') ?? ''} ${gate.textContent ?? ''}`);
      if (REGION_PHRASES.some((phrase) => text.includes(phrase))) return { kind: 'unavailable' };
      if (ERROR_GATE_PHRASES.some((phrase) => text.includes(phrase))) return { kind: 'pageError' };
      return { kind: 'gate' };
    }
    if (document.querySelector('[data-testid="content-gate-loading"]')) return { kind: 'loading' };

    const buttons = buyButtons(document);
    for (const button of buttons) {
      if (hasLabel(GET, button.textContent ?? '')) return { kind: 'get', button };
    }
    if (buttons.some((button) => hasLabel(OWNED, button.textContent ?? ''))) return { kind: 'owned' };
    if (buttons.length === 0) return { kind: 'unknown' };
    const firstLabel = norm(buttons[0].textContent ?? '');
    if (hasLabel(LOADING, firstLabel)) return { kind: 'loading' };
    if (hasLabel(BUY_NOW, firstLabel)) return { kind: 'priced' };
    return { kind: 'unknown' };
  }

  function click(element: HTMLElement): void {
    try {
      element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      element.click();
    } catch {
      // The checkout loop reports a timeout if a click did not land.
    }
  }

  function checkoutDocuments(docs: readonly Document[]): Document[] {
    const isTopCheckout = /^\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/)?(?:checkout|purchase)(?:\/|$)/.test(location.pathname);
    const frames = docs.filter((doc) => {
      if (doc === document) return false;
      try {
        return doc.location?.protocol === 'https:' || doc.location?.protocol === 'http:';
      } catch {
        return false;
      }
    });
    const atCheckout = frames.filter((doc) => {
      try {
        return /^\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/)?(?:checkout|purchase)(?:\/|$)/.test(doc.location?.pathname ?? '');
      } catch {
        return false;
      }
    });
    const selected = atCheckout.length > 0 ? atCheckout : frames;
    return isTopCheckout ? [document, ...selected] : selected;
  }

  function readOrder(docs: readonly Document[]) {
    return readEpicOrder(docs, ORDER_LABELS);
  }

  function findDeviceContinue(docs: readonly Document[]): HTMLButtonElement | null {
    for (const doc of docs) {
      for (const dialog of Array.from(doc.querySelectorAll<HTMLElement>('[role="dialog"]'))) {
        const text = norm(dialog.textContent ?? '');
        if (!DEVICE_PHRASES.some((phrase) => text.includes(phrase))) continue;
        for (const button of Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))) {
          if (hasLabel(CONTINUE, button.textContent ?? '')) return button;
        }
      }
    }
    return null;
  }

  function findConsent(docs: readonly Document[]): HTMLButtonElement | null {
    for (const doc of docs) {
      for (const button of Array.from(doc.querySelectorAll<HTMLButtonElement>('button'))) {
        if (!button.disabled && hasLabel(CONSENT, button.textContent ?? '')) return button;
      }
    }
    return null;
  }

  function purchaseDone(docs: readonly Document[], ownedAtGet: number): boolean {
    for (const doc of docs) {
      const text = norm(doc.body?.innerText ?? '');
      if (DONE_PHRASES.some((phrase) => text.includes(phrase))) return true;
      if (doc.querySelector(LAUNCHER_PROMPT_SELECTOR)) return true;
    }
    return countOwnedButtons() > ownedAtGet;
  }

  function canUseStorage(): Storage | null {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  }

  function wasReloaded(): boolean {
    try {
      return canUseStorage()?.getItem(RELOAD_MARK) !== null;
    } catch {
      return true;
    }
  }

  function markReload(): boolean {
    const storage = canUseStorage();
    if (!storage) return false;
    try {
      if (storage.getItem(RELOAD_MARK) !== null) return false;
      storage.setItem(RELOAD_MARK, '1');
      return true;
    } catch {
      return false;
    }
  }

  async function waitForDomReady(): Promise<void> {
    if (document.readyState === 'complete' || document.readyState === 'interactive') return;
    await new Promise<void>((resolve) => {
      document.addEventListener('DOMContentLoaded', () => resolve(), { once: true });
      window.setTimeout(resolve, 15_000);
    });
  }

  async function waitForSettledPage(maxMs: number): Promise<PageState> {
    const deadline = Date.now() + maxMs;
    let state = readPage();
    while (!finished && Date.now() < deadline) {
      state = readPage();
      if (state.kind !== 'loading' && state.kind !== 'unknown') return state;
      await sleep(300);
    }
    return state;
  }

  async function waitForUserToClear(state: PageState): Promise<PageState> {
    askUser(state.kind === 'security'
      ? 'Finish Epic’s security check in this window. The claim continues by itself.'
      : 'Finish the check on Epic’s page. The claim continues by itself.');
    const deadline = Date.now() + CAPTCHA_WAIT_MS;
    while (!finished) {
      const current = readPage();
      if (
        current.kind === 'get' || current.kind === 'owned' || current.kind === 'signedOut' ||
        current.kind === 'unavailable' || current.kind === 'pageError' || current.kind === 'notFound' ||
        current.kind === 'priced'
      ) {
        return current;
      }
      if (Date.now() >= deadline) return current;
      await sleep(1000);
    }
    return { kind: 'unknown' };
  }

  async function completePurchase(ownedAtGet: number): Promise<void> {
    let deadline = Date.now() + CHECKOUT_WAIT_MS;
    let orderClicked = false;
    let consentClicked = false;
    let captchaPending = false;
    let securityNotified = false;
    let gateNotified = false;
    let deviceClicked = false;
    let orderLabelSeen = '';
    let unverifiedReason: string | null = null;
    let sawPaid = false;

    while (!finished) {
      if (Date.now() > deadline) {
        if (captchaPending) {
          finish('failed', 'Epic is still waiting for you to finish a security check.');
        } else if (!orderClicked && sawPaid) {
          finish('not_free', 'Epic’s checkout total is not $0. Nothing was ordered.');
        } else if (!orderClicked && unverifiedReason) {
          finish('failed', 'Epic did not confirm a $0 checkout total. Nothing was ordered.');
        } else {
          finish('failed', 'Epic did not finish the checkout in time.');
        }
        return;
      }

      const docs = collectDocuments();
      if (purchaseDone(docs, ownedAtGet)) {
        finish('claimed');
        return;
      }

      if (docs.some(isSecurityCheck)) {
        if (!securityNotified) {
          securityNotified = true;
          askUser('Finish Epic’s security check in this window.');
        }
        await sleep(1000);
        continue;
      }

      const hasGate = docs.some((doc) => doc.querySelector('section[data-testid="content-gate"]') !== null);
      if (hasGate) {
        if (!gateNotified) {
          gateNotified = true;
          askUser('Epic wants one more check on its page. Finish it in this window.');
        }
        await sleep(1000);
        continue;
      }
      if (gateNotified) {
        gateNotified = false;
        deadline = Math.max(deadline, Date.now() + 45_000);
      }

      if (docs.some(isCaptchaShown)) {
        if (!captchaPending) {
          captchaPending = true;
          deadline = Math.max(deadline, Date.now() + CAPTCHA_WAIT_MS);
          askUser('Finish Epic’s security check in this window. The claim continues by itself.');
        }
        await sleep(1000);
        continue;
      }
      if (captchaPending) {
        captchaPending = false;
        deviceClicked = false;
        deadline = Math.max(deadline, Date.now() + 60_000);
        progress('Security check passed. Continuing the claim…');
        await sleep(2000);
        continue;
      }

      if (!deviceClicked) {
        const continueButton = findDeviceContinue(docs);
        if (continueButton) {
          deviceClicked = true;
          progress('Dismissing Epic’s device notice…');
          click(continueButton);
          await sleep(800);
          continue;
        }
      }

      const checkout = checkoutDocuments(docs);
      const order = readOrder(checkout);

      if (order.kind === 'paid') {
        sawPaid = true;
        unverifiedReason = null;
        if (orderClicked) {
          // A paid button or total after the free-order click is unexpected. Never click it.
          finish('not_free', 'Epic asked for payment after the free order click. Nothing was charged.');
          return;
        }
        // Epic shows "Pay Now" until its pricing answer arrives. Wait for a $0 total and the free label.
        await sleep(400);
        continue;
      }

      if (order.kind === 'unverified') {
        // No $0 total proof yet. Never click the free-order button until the total is known.
        unverifiedReason = order.reason;
        await sleep(400);
        continue;
      }

      if (order.kind === 'free') {
        sawPaid = false;
        unverifiedReason = null;
        if (!orderClicked) {
          // Read the order and its $0 total again right before clicking, after a short settle.
          await sleep(250);
          if (finished) return;
          const freshDocs = collectDocuments();
          const freshCheckout = checkoutDocuments(freshDocs);
          const freshOrder = readOrder(freshCheckout);
          if (freshOrder.kind === 'paid') {
            sawPaid = true;
            finish('not_free', 'Epic is asking for payment for this game. Nothing was ordered.');
            return;
          }
          if (freshOrder.kind === 'unverified') {
            unverifiedReason = freshOrder.reason;
            await sleep(300);
            continue;
          }
          if (freshOrder.kind === 'free' && freshOrder.button.isConnected && !freshOrder.button.disabled && freshCheckout.includes(freshOrder.button.ownerDocument)) {
            orderLabelSeen = norm(freshOrder.button.textContent ?? '') || 'add to library';
            const proof = freshOrder.basis === 'total-row' ? 'Checkout total is $0.00' : 'Checkout confirms this is free';
            progress(`${proof}. Confirming the free order (${orderLabelSeen})…`);
            click(freshOrder.button);
            orderClicked = true;
            deadline = Math.max(deadline, Date.now() + 45_000);
            await sleep(900);
            continue;
          }
        }
      }

      if (orderClicked && !consentClicked) {
        const consent = findConsent(docs);
        if (consent) {
          const freshDocs = collectDocuments();
          const freshCheckout = checkoutDocuments(freshDocs);
          const freshCheck = inspectCheckoutOrder(freshCheckout, ORDER_LABELS);
          if (freshCheck.kind === 'paid') {
            finish('not_free', 'Epic asked for payment before the order was confirmed. Nothing was charged.');
            return;
          }
          if (
            freshCheck.kind === 'zero' &&
            freshDocs.includes(consent.ownerDocument) &&
            consent.isConnected &&
            !consent.disabled
          ) {
            consentClicked = true;
            progress('Checkout total is $0.00. Accepting the checkout terms…');
            click(consent);
            deadline = Math.max(deadline, Date.now() + 45_000);
            await sleep(800);
            continue;
          }
        }
      }

      await sleep(300);
    }
  }

  async function run(): Promise<void> {
    await waitForDomReady();
    progress('Opening the Epic Games page…');

    let state = await waitForSettledPage(BUY_BUTTON_WAIT_MS);
    if (state.kind === 'unknown' || state.kind === 'loading') {
      if (markReload()) {
        progress('Reloading the Epic Games page once…');
        location.reload();
        return;
      }
      finish('failed', 'Epic did not show a Get button. The page may have changed.');
      return;
    }

    if (state.kind === 'security' || state.kind === 'gate') {
      state = await waitForUserToClear(state);
    }

    switch (state.kind) {
      case 'signedOut':
        finish('signed_out', 'Epic is not signed in.');
        return;
      case 'owned':
        finish('owned');
        return;
      case 'unavailable':
        finish('unavailable', 'Epic says this game is not available for this account or region.');
        return;
      case 'pageError':
        finish('failed', 'Epic showed a content error page. Try again later.');
        return;
      case 'notFound':
        finish('failed', 'Epic did not show this product page.');
        return;
      case 'priced':
        finish('not_free', 'Epic lists this game at a paid price now.');
        return;
      case 'get':
        break;
      default:
        finish('failed', 'Epic needs a check on its page before the claim can go on. Open the store page and try again.');
        return;
    }

    const ownedAtGet = countOwnedButtons();
    progress('Clicking Get…');
    click(state.button);
    progress('Completing the free order…');
    await completePurchase(ownedAtGet);
  }

  window.setTimeout(() => {
    run().catch(() => {
      finish('failed', 'The Epic claim script stopped unexpectedly. Nothing was ordered.');
    });
  }, 400);
}
