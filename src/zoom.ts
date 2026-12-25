export const ZOOM_MIN = 50;
export const ZOOM_MAX = 200;
export const ZOOM_STEP = 25;

const WHEEL_PIXELS_PER_PERCENT = 10;

/** Clamp and round a canvas zoom percentage to the supported 50–200 range. */
export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value)));
}

/** Normalize WheelEvent deltaY across pixel, line and page delta modes. */
export function normalizeWheelDelta(deltaY: number, deltaMode: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  if (deltaMode === 1) return deltaY * 16;
  if (deltaMode === 2) return deltaY * 100;
  return deltaY;
}

/**
 * Compute the next zoom when the mouse wheel or a trackpad pinch scrolls over the canvas.
 * A standard 100px mouse notch changes zoom by 10%; small trackpad deltas change by at least 1%.
 */
export function nextWheelZoom(current: number, deltaY: number, deltaMode = 0): number {
  const delta = normalizeWheelDelta(deltaY, deltaMode);
  if (delta === 0) return clampZoom(current);
  const direction = delta < 0 ? 1 : -1;
  const amount = Math.min(ZOOM_STEP, Math.max(1, Math.round(Math.abs(delta) / WHEEL_PIXELS_PER_PERCENT)));
  return clampZoom(clampZoom(current) + direction * amount);
}
