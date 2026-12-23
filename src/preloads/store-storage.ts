import { ipcRenderer } from 'electron';

export function storeArg(argv: readonly string[] = process.argv): string | undefined {
  const prefix = '--claimshelf-store=';
  const arg = argv.find((item) => item.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

function canUseOrigin(): string | null {
  try {
    const origin = window.location.origin;
    return /^https:\/\//.test(origin) && origin !== 'null' ? origin : null;
  } catch {
    return null;
  }
}

function readLocalStorage(): Record<string, string> {
  const values: Record<string, string> = {};
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (key === null) continue;
    const value = window.localStorage.getItem(key);
    if (typeof value === 'string') values[key] = value;
  }
  return values;
}

/**
 * Runs in the isolated preload world of our own store windows, before the page's scripts.
 * It restores saved local storage for the current origin and reports changes to the main
 * process, which keeps them in the store profile and the encrypted vault.
 */
export function installStoreStorage(store: string | undefined): void {
  if (!store) return;
  const origin = canUseOrigin();
  if (!origin) return;

  try {
    const seed: unknown = ipcRenderer.sendSync('session:ls:get', { store, origin });
    if (seed && typeof seed === 'object' && !Array.isArray(seed)) {
      for (const [key, value] of Object.entries(seed as Record<string, unknown>)) {
        if (typeof value !== 'string') continue;
        try {
          if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
        } catch {
          // Storage can be full or blocked; the page still works without this key.
        }
      }
    }
  } catch {
    // A missing seed is not fatal.
  }

  let lastReport = '';
  const report = (): void => {
    try {
      const currentOrigin = canUseOrigin();
      if (!currentOrigin) return;
      const values = readLocalStorage();
      const serialized = JSON.stringify(values);
      if (serialized === lastReport) return;
      lastReport = serialized;
      ipcRenderer.send('session:ls:set', { store, origin: currentOrigin, data: values });
    } catch {
      // Access to localStorage can throw; ignore and try again later.
    }
  };

  window.addEventListener('DOMContentLoaded', report);
  window.addEventListener('pagehide', report);
  window.addEventListener('beforeunload', report);
  window.setInterval(report, 4000);
}
