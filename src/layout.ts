import { clamp } from './format';
import { TENSION_MAX, roundTensionValue } from './tension';
import type { BeatKind, EnvKind, Project, SnapStepMs } from './types';

export const CHART_WIDTH = 1600;
export const BASE_CHART_HEIGHT = 840;

export const PLOT_LEFT = 94;
export const PLOT_RIGHT = 1518;
export const PLOT_WIDTH = PLOT_RIGHT - PLOT_LEFT; // 1424

/** The environment band shares the beat plot's horizontal span so equal times align vertically. */
export const ENV_X = PLOT_LEFT;
export const ENV_WIDTH = PLOT_WIDTH; // 1424
export const ENV_TOP = 82;
export const ENV_HEIGHT = 68;

export const BEAT_TOP = 238;
export const BASELINE = 590;
export const BEAT_HEIGHT = BASELINE - BEAT_TOP; // 352

/**
 * The emotion-metric scale shares the Beat plot's exact top and bottom edges so that
 * 10 sits on the top border and 0 sits on the bottom baseline. A plain 0–10 mapping
 * must not add a visual inset here; the curve style handles its own thickness.
 */
export const CURVE_TOP = BEAT_TOP;
export const CURVE_BOTTOM = BASELINE;

/** Top edge of the enemy-card row below the beat plot. */
export const ENEMY_CARD_TOP = BASELINE + 86;
/** Card padding, row height and horizontal style. */
export const ENEMY_CARD_PAD_X = 12;
export const ENEMY_CARD_PAD_Y = 8;
export const ENEMY_CARD_ROW_HEIGHT = 28;
export const ENEMY_CARD_CONTENT_GAP = 10;
export const ENEMY_CARD_RADIUS = 8;
export const ENEMY_CARD_FONT_SIZE = 16;
export const ENEMY_CARD_MIN_FONT_SIZE = 9;
export const ENEMY_CARD_MIN_WIDTH = 112;
export const ENEMY_CARD_MAX_WIDTH = 220;
/** Preferred horizontal gap between the cards of neighbouring beats. */
export const ENEMY_CARD_GAP = 10;
/** Bottom whitespace below the tallest enemy card. */
export const ENEMY_CARD_BOTTOM_GAP = 34;

export const HEADER_Y = 50;
/** Y position of the footer row (the duration label below the plot). */
export const FOOTER_Y = BASELINE + 44;

export const TITLE_FONT_SIZE = 28;
export const BEAT_COUNT_FONT_SIZE = 28;
export const ENV_FONT_SIZE = 24;
export const BEAT_LABEL_FONT_SIZE = 21;
export const DURATION_FONT_SIZE = 24;
/** Preferred font size of the rotated emotion-metric title in the left margin. */
export const TENSION_LABEL_FONT_SIZE = 18;
/** Horizontal center of the rotated emotion-metric title in the left margin. */
export const METRIC_TITLE_X = 28;
/** Font size, gap and length for the optional 0–10 numeric scale beside the plot. */
export const METRIC_TICK_FONT_SIZE = 14;
export const METRIC_TICK_LABEL_GAP = 4;
export const METRIC_TICK_LENGTH = 8;
/** Default tension curve stroke width. */
export const CURVE_STROKE = 5.5;
/** Default tension control-point radius. */
export const POINT_RADIUS = 6.5;
/** Bounds and default values for the user-adjustable tension curve style. */
export const TENSION_STYLE_LIMITS = {
  strokeWidth: { min: 2, max: 10, step: 0.5, default: CURVE_STROKE },
  pointRadius: { min: 3, max: 12, step: 0.5, default: POINT_RADIUS },
} as const;
/**
 * Style bounds that were valid in version 1 and 2 files. Those files stay readable:
 * values above the current maximum are capped on import (see validate.ts).
 */
export const LEGACY_TENSION_STYLE_LIMITS = {
  strokeWidth: { min: 2, max: 16, step: 0.5, default: 6.5 },
  pointRadius: { min: 3, max: 20, step: 0.5, default: 8.5 },
} as const;
export const BEAT_STROKE = 1.5;
export const ENV_STROKE = 1.5;
/** Neutral hatch used to mark a Beat or environment band whose type has not been decided yet. */
export const UNDECIDED_HATCH_SPACING = 9;
export const UNDECIDED_HATCH_STROKE = 1.5;
export const UNDECIDED_BORDER_DASH = '6 4';
export const MINUTE_GRID_STROKE = 1.4;
export const MINUTE_GRID_DASH = '4 4';
export const MINUTE_GRID_OPACITY = 0.85;
export const ENV_PROJECTION_STROKE = 1.5;
export const ENV_PROJECTION_DASH = '3 4';
export const ENV_PROJECTION_OPACITY = 0.85;
export const ENV_PROJECTION_MARKER_HALF_WIDTH = 4;
export const ENV_PROJECTION_MARKER_HEIGHT = 7;
export const ENV_PROJECTION_MARKER_OPACITY = 0.9;

/** Smallest time unit is one second: every stored timestamp lives on this grid. */
export const MIN_BEAT_MS = 1000;
export const MIN_ENV_MS = 1000;
export const MIN_POINT_GAP_MS = 1000;
export const MIN_DURATION_MS = 1000;
export const MINUTE_MS = 60_000;

export const FONT_FAMILY =
  "'Barlow Semi Condensed', 'Arial Narrow', 'Microsoft YaHei', 'PingFang SC', Arial, sans-serif";

export const COLORS = {
  outdoor: '#c1dafc',
  cave: '#bfc3c7',
  combat: '#f0c231',
  traversal: '#ffffff',
  custom: '#dbe2ea',
  undecided: '#f8fafc',
  undecidedHatch: '#94a3b8',
  enemy: '#bf0000',
  enemyCard: '#fff7f7',
  enemyCardInk: '#3f0d12',
  enemyCardRule: '#efcaca',
  ink: '#000000',
  white: '#ffffff',
  accent: '#2563eb',
  grid: '#64748b',
  envProjection: '#2563eb',
  scale: '#475569',
} as const;

export const DEFAULT_BEAT_COLOR: Record<BeatKind, string> = {
  traversal: COLORS.traversal,
  combat: COLORS.combat,
  custom: COLORS.custom,
  undecided: COLORS.undecided,
};

export const ENV_PRESETS = ['#c1dafc', '#bfc3c7', '#f0c231', '#dbe2ea', '#ffffff'];
export const BEAT_PRESETS = ['#ffffff', '#f0c231', '#dbe2ea', '#f4a261', '#93c5fd'];

export interface Layout {
  width: number;
  height: number;
  plotLeft: number;
  plotRight: number;
  plotWidth: number;
  envX: number;
  envWidth: number;
  envTop: number;
  envHeight: number;
  beatTop: number;
  baseline: number;
  beatHeight: number;
  curveTop: number;
  curveBottom: number;
  enemyCardTop: number;
}

export function computeLayout(project: Project): Layout {
  let maxRows = 0;
  for (const beat of project.beats) {
    if (beat.enemies.length > maxRows) maxRows = beat.enemies.length;
  }
  const cardHeight = maxRows > 0 ? maxRows * ENEMY_CARD_ROW_HEIGHT + 2 * ENEMY_CARD_PAD_Y : 0;
  const contentBottom = ENEMY_CARD_TOP + cardHeight + ENEMY_CARD_BOTTOM_GAP;
  const height = Math.max(BASE_CHART_HEIGHT, contentBottom);
  return {
    width: CHART_WIDTH,
    height,
    plotLeft: PLOT_LEFT,
    plotRight: PLOT_RIGHT,
    plotWidth: PLOT_WIDTH,
    envX: ENV_X,
    envWidth: ENV_WIDTH,
    envTop: ENV_TOP,
    envHeight: ENV_HEIGHT,
    beatTop: BEAT_TOP,
    baseline: BASELINE,
    beatHeight: BEAT_HEIGHT,
    curveTop: CURVE_TOP,
    curveBottom: CURVE_BOTTOM,
    enemyCardTop: ENEMY_CARD_TOP,
  };
}

export function beatFill(beat: { kind: BeatKind; color?: string }): string {
  // Undecided placeholders keep a neutral base colour; any custom colour is ignored
  // so the hatched pattern always marks them as not yet decided.
  if (beat.kind === 'undecided') return COLORS.undecided;
  return beat.color || DEFAULT_BEAT_COLOR[beat.kind];
}

export function envFill(env: { kind: EnvKind; color?: string }): string {
  if (env.kind === 'undecided') return COLORS.undecided;
  return env.color || COLORS.custom;
}

export function timeToX(ms: number, layout: Layout, durationMs: number): number {
  return layout.plotLeft + (ms / durationMs) * layout.plotWidth;
}

export function xToTime(x: number, layout: Layout, durationMs: number): number {
  return ((x - layout.plotLeft) / layout.plotWidth) * durationMs;
}

export function envXToTime(x: number, layout: Layout, durationMs: number): number {
  return ((x - layout.envX) / layout.envWidth) * durationMs;
}

export function envTimeToX(ms: number, layout: Layout, durationMs: number): number {
  return layout.envX + (ms / durationMs) * layout.envWidth;
}

export function tensionToY(value: number, layout: Layout): number {
  const v = clamp(value, 0, TENSION_MAX) / TENSION_MAX;
  return layout.curveBottom - v * (layout.curveBottom - layout.curveTop);
}

export function yToTension(y: number, layout: Layout): number {
  const raw = ((layout.curveBottom - y) / (layout.curveBottom - layout.curveTop)) * TENSION_MAX;
  return roundTensionValue(clamp(raw, 0, TENSION_MAX));
}

export function findBeatIndexAt(beats: Project['beats'], t: number): number {
  if (beats.length === 0) return -1;
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (t >= b.startMs && t < b.endMs) return i;
  }
  if (t >= beats[beats.length - 1].endMs) return beats.length - 1;
  return -1;
}

export function findEnvIndexAt(envs: Project['environments'], t: number): number {
  if (envs.length === 0) return -1;
  for (let i = 0; i < envs.length; i++) {
    const e = envs[i];
    if (t >= e.startMs && t < e.endMs) return i;
  }
  if (t >= envs[envs.length - 1].endMs) return envs.length - 1;
  return -1;
}

/** Snap tolerance in time units for a pixel distance at the current chart scale. */
export function snapToleranceMs(project: Project, px = 10): number {
  return (px / PLOT_WIDTH) * project.durationMs;
}

/**
 * Effective radius for magnetic snapping to existing targets (Beat/env boundaries, control
 * points). It must never exceed one project snap step: with a 1s step, a target more than one
 * second away is out of range, otherwise dragging near an off-grid boundary could jump several
 * seconds backwards and feel like the drag ignored the chosen step.
 */
export function magnetToleranceMs(project: Project, px = 10): number {
  return Math.min(snapToleranceMs(project, px), project.snapMs);
}

export const SNAP_STEPS: ReadonlyArray<SnapStepMs> = [1000, 5000, 10000, 30000, 60000];
export const DEFAULT_SNAP_MS: SnapStepMs = 1000;

export function isSnapStepMs(value: unknown): value is SnapStepMs {
  return typeof value === 'number' && (SNAP_STEPS as readonly number[]).includes(value);
}

export function snapStepLabel(step: SnapStepMs): string {
  if (step % 60000 === 0) return `${step / 60000}m`;
  return `${step / 1000}s`;
}

/**
 * Whole-minute marks strictly inside the level (the 0 and end lines are already chart borders).
 * Every whole minute is returned, regardless of environment boundaries: projections stop at
 * the top rim of the beat plot and minute grids live inside the beat plot, so an aligned or
 * nearby environment boundary must never make a minute grid line disappear.
 */
export function minuteGridTimes(durationMs: number): number[] {
  const times: number[] = [];
  for (let t = MINUTE_MS; t < durationMs; t += MINUTE_MS) times.push(t);
  return times;
}

/** Every unique environment boundary in time order, including the level start and end. */
export function environmentBoundaryTimes(environments: Project['environments']): number[] {
  const times = new Set<number>();
  for (const env of environments) {
    times.add(env.startMs);
    times.add(env.endMs);
  }
  return [...times].sort((a, b) => a - b);
}
