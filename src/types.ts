export type BeatKind = 'traversal' | 'combat' | 'custom' | 'undecided';
export type EnvKind = 'environment' | 'undecided';
export type LabelLayout = 'auto' | 'horizontal' | 'vertical';
export type SnapStepMs = 1000 | 5000 | 10000 | 30000 | 60000;

export interface EnemyTag {
  id: string;
  name: string;
  /** Optional wave/multiplier label, e.g. ×3. Rendered only when > 1. */
  count?: number;
}

/** User-defined enemy category. Flat list; preset membership is stored separately. */
export interface EnemyCategory {
  id: string;
  name: string;
}

export interface Beat {
  id: string;
  startMs: number;
  endMs: number;
  kind: BeatKind;
  label: string;
  labelLayout: LabelLayout;
  /** Optional fill override. When omitted, the kind default is used. */
  color?: string;
  enemies: EnemyTag[];
  note?: string;
  /** Locked Beats freeze all of their contents; omitted means unlocked. */
  locked?: boolean;
}

export interface EnvSegment {
  id: string;
  startMs: number;
  endMs: number;
  kind: EnvKind;
  label: string;
  /** Optional fill override. Omitted by undecided placeholders. */
  color?: string;
  note?: string;
}

export interface TensionPoint {
  id: string;
  /** Time in milliseconds from the start of the level. */
  t: number;
  /** Emotion-metric value on the 0..10 scale. */
  v: number;
  /** Optional short label used to distinguish this point in editors. */
  label?: string;
  /** Optional description of the event happening at this control point. */
  event?: string;
  /**
   * Explicit owner for a control point sitting on a shared Beat boundary. Only stored
   * when the choice differs from the default ownership rule.
   */
  ownerBeatId?: string;
}

/** Adjustable visual style of the tension curve, in SVG user units. */
export type TensionStyleKey = 'strokeWidth' | 'pointRadius';

export interface DisplayOptions {
  showTitle: boolean;
  showBeatCount: boolean;
  showDuration: boolean;
  /** Show a dashed vertical grid line every minute inside the plot area. */
  showMinuteGrid: boolean;
  /** Show the 0–10 numeric scale ticks in the left margin beside the beat plot. */
  showMetricScale: boolean;
}

export interface Project {
  /** v16 stores every time in whole seconds (1000 ms grid); v15 and earlier files are migrated. */
  version: 16;
  title: string;
  durationMs: number;
  /** Time-grid step used by snapping during drags, in milliseconds. */
  snapMs: SnapStepMs;
  /** Labels offered as shortcuts in the “add enemy” area. Existing Beat tags are independent. */
  enemyPresets: string[];
  /** Ordered flat category list; “未分类” is implicit and not stored here. */
  enemyCategories: EnemyCategory[];
  /** Preset name (exact, canonical) -> category id. Missing key means uncategorized. */
  enemyPresetCategories: Record<string, string>;
  /** Preset name (exact, canonical) -> optional design note (editor-only metadata). */
  enemyPresetNotes: Record<string, string>;
  environments: EnvSegment[];
  beats: Beat[];
  tension: {
    /** Player-facing name of the metric, e.g. 紧张度 / 惊吓度 / 兴奋度. */
    label: string;
    points: TensionPoint[];
    /** Tension curve stroke width; defaults to 5.5 when missing in older files. */
    strokeWidth: number;
    /** Tension control-point radius; defaults to 6.5 when missing in older files. */
    pointRadius: number;
  };
  display: DisplayOptions;
}

export type Selection =
  | { type: 'beat'; id: string }
  | { type: 'env'; id: string }
  | { type: 'point'; id: string }
  | null;

export type NotifyKind = 'info' | 'error';
export type Notify = (message: string, kind?: NotifyKind) => void;

export type ProjectUpdater = Project | ((current: Project) => Project);

/** Transaction controls for a continuous interaction (dragging or typing). */
export interface EditControls {
  begin(): void;
  live(updater: ProjectUpdater): void;
  end(): void;
  cancel(): void;
}
