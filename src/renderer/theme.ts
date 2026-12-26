import { isThemeMode, type ThemeMode } from '../shared/types';

const STORAGE_KEY = 'claimshelf-theme';

export function readStoredTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isThemeMode(raw) ? raw : 'system';
  } catch {
    return 'system';
  }
}

export function systemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return true;
  }
}

export function resolveTheme(mode: ThemeMode, osDark: boolean = systemPrefersDark()): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  return osDark ? 'dark' : 'light';
}

/**
 * Apply the selected theme via <meta name="color-scheme"> and persist explicit overrides
 * in localStorage for instant startup theming. Returning to "system" removes the stored key.
 */
export function applyTheme(mode: ThemeMode): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const content = mode === 'system' ? 'light dark' : mode;
  if (meta) meta.content = content;
  try {
    if (mode === 'system') window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Theme still applies to the current page even if localStorage is blocked.
  }
}

/**
 * Two-state toggle following system-default semantics:
 * picks the opposite of the currently rendered theme, unpinning back to "system"
 * if that target matches the current OS preference.
 */
export function nextToggledTheme(currentMode: ThemeMode, osDark: boolean = systemPrefersDark()): ThemeMode {
  const rendered = resolveTheme(currentMode, osDark);
  const target: 'light' | 'dark' = rendered === 'dark' ? 'light' : 'dark';
  const osTheme: 'light' | 'dark' = osDark ? 'dark' : 'light';
  return target === osTheme ? 'system' : target;
}
