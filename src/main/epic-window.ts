import { BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ClaimOutcome, ClaimOutcomeKind, Game } from '../shared/types';
import { isStoreUrl } from '../shared/stores';
import type { StoreSessions } from './sessions';

export interface EpicClaimCallbacks {
  onProgress(message: string): void;
  onNeedsUser(message: string): void;
}

const OUTCOMES: Record<string, ClaimOutcomeKind> = {
  claimed: 'claimed',
  owned: 'already_claimed',
  signed_out: 'signed_out',
  unavailable: 'unavailable',
  not_free: 'not_free',
  failed: 'failed',
};

const DEFAULT_MESSAGES: Partial<Record<ClaimOutcomeKind, string>> = {
  already_claimed: 'Epic says this game is already in your library.',
  signed_out: 'Epic is not signed in.',
  unavailable: 'Epic says this game is not available for this account or region.',
  not_free: 'Epic is asking for payment. Nothing was ordered.',
  failed: 'Epic did not complete the claim.',
};

/**
 * Claims one Epic game in an isolated store window. The window loads only Epic pages,
 * has a sandboxed preload, and is hidden until Epic needs the user (security check or gate).
 * The preload sends only status messages; the page has no access to Electron or Node.
 */
export function claimEpicInWindow(
  game: Game,
  sessions: StoreSessions,
  callbacks: EpicClaimCallbacks,
  signal?: AbortSignal,
): Promise<ClaimOutcome> {
  if (signal?.aborted) return Promise.resolve({ kind: 'failed', message: 'The claim was cancelled.' });
  if (game.upcoming) return Promise.resolve({ kind: 'failed', message: 'This game is not free yet.' });
  if (!isStoreUrl(game.url, 'epic')) {
    return Promise.resolve({ kind: 'failed', message: 'This Epic game has no valid store address.' });
  }

  const job = { jobId: randomUUID(), store: 'epic' as const, url: game.url, title: game.title };
  const jobArg = `--claimshelf-job=${Buffer.from(JSON.stringify(job), 'utf8').toString('base64url')}`;
  const preload = path.join(__dirname, 'epic-claim-preload.cjs');

  const win = new BrowserWindow({
    width: 1140,
    height: 820,
    minWidth: 800,
    minHeight: 600,
    show: false,
    skipTaskbar: true,
    title: `Claim ${game.title} — Epic Games`,
    backgroundColor: '#111318',
    autoHideMenuBar: true,
    webPreferences: {
      partition: sessions.partitionFor('epic'),
      preload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
      spellcheck: false,
      additionalArguments: ['--claimshelf-store=epic', jobArg],
    },
  });
  win.setMenu(null);
  const webContentsId = win.webContents.id;
  sessions.registerWindow(webContentsId, 'epic');

  let settled = false;
  let timeout: NodeJS.Timeout | null = null;

  return new Promise<ClaimOutcome>((resolve) => {
    const onAbort = (): void => {
      settle({ kind: 'failed', message: 'ClaimShelf closed before the Epic claim finished.' });
    };

    const settle = (outcome: ClaimOutcome): void => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', onAbort);
      ipcMain.removeListener('claim:event', onClaimEvent);
      sessions.unregisterWindow(webContentsId);
      resolve(outcome);
      if (!win.isDestroyed()) {
        if (signal?.aborted) {
          win.destroy();
        } else {
          const closing = win;
          windowSetTimeout(() => {
            if (!closing.isDestroyed()) closing.destroy();
          }, 80);
        }
      }
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const onClaimEvent = (event: Electron.IpcMainEvent, payload: unknown): void => {
      if (settled || event.sender.id !== webContentsId) return;
      if (!payload || typeof payload !== 'object') return;
      const message = payload as Record<string, unknown>;
      if (message.jobId !== job.jobId) return;

      if (message.kind === 'progress' && typeof message.message === 'string') {
        callbacks.onProgress(message.message.slice(0, 200));
        return;
      }
      if (message.kind === 'needs_user' && typeof message.message === 'string') {
        if (!win.isDestroyed()) {
          win.setSkipTaskbar(false);
          if (!win.isVisible()) win.show();
          win.focus();
        }
        callbacks.onNeedsUser(message.message.slice(0, 240));
        return;
      }
      if (message.kind === 'outcome' && typeof message.outcome === 'string') {
        const kind = OUTCOMES[message.outcome] ?? 'failed';
        const text = typeof message.message === 'string' && message.message.trim()
          ? message.message.trim().slice(0, 300)
          : DEFAULT_MESSAGES[kind];
        settle({ kind, ...(text ? { message: text } : {}) });
      }
    };

    ipcMain.on('claim:event', onClaimEvent);

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-attach-webview', (event) => event.preventDefault());
    win.webContents.on('will-navigate', (event, url) => {
      if (!isStoreUrl(url, 'epic')) event.preventDefault();
    });
    win.on('closed', () => {
      if (!settled) settle({ kind: 'failed', message: 'The Epic window was closed before the claim finished.' });
    });

    timeout = setTimeout(() => {
      settle({ kind: 'failed', message: 'Epic did not finish the claim within 16 minutes.' });
    }, 16 * 60_000);

    let loadUrl = game.url;
    try {
      const url = new URL(game.url);
      url.searchParams.set('lang', 'en-US');
      loadUrl = url.toString();
    } catch {
      // isStoreUrl already checked the URL.
    }
    win.loadURL(loadUrl).catch(() => {
      settle({ kind: 'failed', message: 'The Epic Games page could not be loaded.' });
    });
  });
}

/** Kept separate so the timer type is clear and easy to replace in tests. */
function windowSetTimeout(callback: () => void, ms: number): NodeJS.Timeout {
  return setTimeout(callback, ms);
}
