export const UI_SCALE_STORAGE_KEY = 'pacing-chart:ui-scale';

/** Discrete UI scale presets keep text and controls crisp while preserving the layout breakpoints. */
export const UI_SCALE_OPTIONS = [80, 90, 100, 110, 125, 150] as const;
export type UiScale = (typeof UI_SCALE_OPTIONS)[number];
export const DEFAULT_UI_SCALE: UiScale = 100;

export function normalizeUiScale(value: unknown): UiScale {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  return UI_SCALE_OPTIONS.find((option) => option === numeric) ?? DEFAULT_UI_SCALE;
}

export function nextUiScale(current: UiScale, direction: -1 | 1): UiScale {
  const index = UI_SCALE_OPTIONS.indexOf(current);
  const base = index < 0 ? UI_SCALE_OPTIONS.indexOf(DEFAULT_UI_SCALE) : index;
  const next = Math.min(UI_SCALE_OPTIONS.length - 1, Math.max(0, base + direction));
  return UI_SCALE_OPTIONS[next];
}

export function loadUiScale(): UiScale {
  if (typeof window === 'undefined') return DEFAULT_UI_SCALE;
  try {
    return normalizeUiScale(window.localStorage.getItem(UI_SCALE_STORAGE_KEY));
  } catch {
    return DEFAULT_UI_SCALE;
  }
}

export function persistUiScale(scale: UiScale): void {
  try {
    window.localStorage.setItem(UI_SCALE_STORAGE_KEY, String(scale));
  } catch {
    // Storage failure does not stop the in-memory UI scale switch.
  }
}

/**
 * Apply UI scaling through a CSS zoom plus inverse viewport units on .app-shell.
 * Using zoom instead of browser page zoom keeps media-query breakpoints and the
 * three-pane layout unchanged at every scale step.
 */
export function applyUiScale(scale: UiScale): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--ui-scale', String(scale / 100));
  root.style.setProperty('--ui-w', `${Number((10000 / scale).toFixed(4))}vw`);
  root.style.setProperty('--ui-h', `${Number((10000 / scale).toFixed(4))}vh`);
  root.dataset.uiScale = String(scale);
}
