import { FONT_FAMILY } from './layout';

let context: CanvasRenderingContext2D | null | undefined;

function ctx(): CanvasRenderingContext2D | null {
  if (context === undefined) {
    if (typeof document === 'undefined') {
      context = null;
    } else {
      context = document.createElement('canvas').getContext('2d');
    }
  }
  return context ?? null;
}

/**
 * Measure text width using the same font stack as the SVG. Works in the browser;
 * in non-DOM environments (unit tests) falls back to a width heuristic.
 */
export function measureText(
  text: string,
  fontSize: number,
  fontWeight: number | string = 500,
  letterSpacing = 0,
): number {
  if (!text) return 0;
  const c = ctx();
  let width: number;
  if (c) {
    c.font = `${fontWeight} ${fontSize}px ${FONT_FAMILY}`;
    width = c.measureText(text).width;
  } else {
    width = [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? fontSize : fontSize * 0.52), 0);
  }
  return width + Math.max(0, [...text].length - 1) * letterSpacing;
}

/** Shrink a font down from its preferred size to fit inside maxWidth. */
export function fitFontSize(
  text: string,
  preferred: number,
  maxWidth: number,
  min = 9,
  fontWeight: number | string = 500,
): number {
  if (!text || maxWidth <= 0) return preferred;
  const atPreferred = measureText(text, preferred, fontWeight);
  if (atPreferred <= maxWidth) return preferred;
  const fitted = (preferred * maxWidth) / atPreferred;
  return Math.max(min, Math.floor(fitted * 2) / 2);
}
