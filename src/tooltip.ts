import { formatTime } from './format';
import { formatTensionValue } from './tension';
import { displayMetricLabel, translate, type Language } from './i18n';

/** How long the pointer must rest on a control point before its details appear. */
export const POINT_HOVER_DELAY_MS = 300;

/**
 * Rough rendered width of a tooltip string in SVG user units. The chart uses a
 * condensed Latin font with a full-width CJK fallback, so CJK glyphs count as one em
 * and Latin glyphs are estimated narrower.
 */
export function estimateTextWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === ' ') width += 0.3;
    else if (code >= 0x2e80 || '→←↑↓·'.includes(ch)) width += 1;
    else if ("ilI1.,:;'|!".includes(ch)) width += 0.32;
    else if ('mwMW@'.includes(ch)) width += 0.82;
    else width += 0.58;
  }
  return width * fontSize;
}

/** Break tooltip text into lines that fit within maxWidth, preserving every character. */
export function wrapTooltipText(text: string, maxWidth: number, fontSize: number): string[] {
  const max = Math.max(maxWidth, fontSize);
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const ch of paragraph) {
      if (!line && ch === ' ') continue;
      const candidate = line + ch;
      if (line && estimateTextWidth(candidate, fontSize) > max) {
        lines.push(line);
        line = ch === ' ' ? '' : ch;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [''];
}

export function formatPointEventTooltip(event: string | undefined, language: Language = 'zh'): string {
  const trimmed = event?.trim();
  return translate(language, '事件：{event}', { event: trimmed || translate(language, '未设置') });
}

export function formatPointMetricTooltip(label: string, value: number, language: Language = 'zh'): string {
  const shownLabel = displayMetricLabel(language, label);
  return language === 'en'
    ? `${shownLabel}: ${formatTensionValue(value)}`
    : `${shownLabel}：${formatTensionValue(value)}`;
}

/** Drag readout: current time plus the metric value before → after, with delta when it changed. */
export function formatPointDragTip(
  timeMs: number,
  label: string,
  beforeValue: number,
  afterValue: number,
  language: Language = 'zh',
): string {
  const before = formatTensionValue(beforeValue);
  const after = formatTensionValue(afterValue);
  const delta = Math.abs(afterValue - beforeValue);
  const sign = afterValue >= beforeValue ? '+' : '-';
  const change = delta >= 0.05 ? ` (${sign}${formatTensionValue(delta)})` : '';
  return `${formatTime(timeMs)} · ${displayMetricLabel(language, label)} ${before} → ${after}${change}`;
}
