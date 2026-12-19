export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'pacing-chart:theme';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

/**
 * A saved choice wins; with no valid saved value, follow the operating-system preference.
 */
export function resolveTheme(
  saved: string | null | undefined,
  systemPrefersDark: boolean,
): Theme {
  if (isTheme(saved)) return saved;
  return systemPrefersDark ? 'dark' : 'light';
}

export function nextTheme(theme: Theme): Theme {
  return theme === 'light' ? 'dark' : 'light';
}

export function loadTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    // Storage unavailable: fall back to the system preference.
  }
  let systemPrefersDark = false;
  try {
    systemPrefersDark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    // matchMedia unavailable: treat as light.
  }
  return resolveTheme(saved, systemPrefersDark);
}

export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function persistTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage write failure does not stop the in-memory theme switch.
  }
}
