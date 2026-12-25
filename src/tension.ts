/**
 * Domain constants for the emotion/tension metric.
 * Values use a 0–10 scale with one decimal of stored precision.
 */
export const TENSION_MAX = 10;
export const TENSION_STEP = 0.1;

export const TENSION_LABEL_MAX_LENGTH = 20;
export const POINT_EVENT_MAX_LENGTH = 80;
export const POINT_LABEL_MAX_LENGTH = 40;
export const DEFAULT_TENSION_LABEL = '紧张度';

export interface TensionLabelPreset {
  id: string;
  /** Game type this name fits best. */
  gameType: string;
  /** The metric name applied to the project. */
  label: string;
  /** What a 0 value means for this metric. */
  low: string;
  /** What a 10 value means for this metric. */
  high: string;
}

/**
 * Name suggestions only: picking a preset renames the metric without touching the curve data.
 * Every metric is oriented the same way — larger values mean "more of this feeling".
 */
export const TENSION_LABEL_PRESETS: readonly TensionLabelPreset[] = [
  { id: 'general', gameType: '通用', label: '紧张度', low: '从容放松', high: '高度紧绷' },
  { id: 'horror', gameType: '恐怖生存', label: '惊吓度', low: '安心平静', high: '极度惊恐' },
  { id: 'party', gameType: '合家欢 / 派对', label: '兴奋度', low: '平静放松', high: '非常兴奋' },
  { id: 'action', gameType: '动作 / 射击', label: '肾上腺素', low: '冷静沉着', high: '肾上腺素飙升' },
  { id: 'platformer', gameType: '平台跳跃 / 跑酷', label: '刺激度', low: '平稳舒缓', high: '惊险刺激' },
  { id: 'puzzle', gameType: '解谜 / 探索', label: '好奇度', low: '兴致平平', high: '强烈好奇' },
  { id: 'narrative', gameType: '叙事 / 角色扮演', label: '沉浸度', low: '抽离出戏', high: '完全沉浸' },
  { id: 'cozy', gameType: '休闲 / 治愈', label: '愉悦度', low: '平淡低落', high: '愉悦治愈' },
];

/** Trim, collapse whitespace, and enforce the maximum length. Empty input falls back to the default. */
export function normalizeTensionLabel(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return DEFAULT_TENSION_LABEL;
  return Array.from(cleaned).slice(0, TENSION_LABEL_MAX_LENGTH).join('');
}

/** Trim, collapse whitespace and cap the optional event note. Empty input means "no event". */
export function normalizePointEvent(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  return Array.from(cleaned).slice(0, POINT_EVENT_MAX_LENGTH).join('');
}

/** Trim, collapse whitespace and cap the optional control-point label. Empty input means "unlabeled". */
export function normalizePointLabel(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  return Array.from(cleaned).slice(0, POINT_LABEL_MAX_LENGTH).join('');
}

export function roundTensionValue(value: number): number {
  return Math.round(value * 10) / 10;
}

/** User-facing number: at most one decimal, no trailing ".0". */
export function formatTensionValue(value: number): string {
  const rounded = roundTensionValue(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
