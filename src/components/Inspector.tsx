import { useEffect, useRef, useState } from 'react';
import type {
  FocusEvent as ReactFocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ENEMY_NAME_MAX_LENGTH } from '../enemies';
import { formatTime, parseTime } from '../format';
import { displayMetricLabel, getActiveLanguage, tr, type Language } from '../i18n';
import {
  BEAT_PRESETS,
  DEFAULT_BEAT_COLOR,
  ENV_PRESETS,
  MIN_BEAT_MS,
  MIN_ENV_MS,
  SNAP_STEPS,
  TENSION_STYLE_LIMITS,
  envFill,
  isSnapStepMs,
  snapStepLabel,
} from '../layout';
import {
  addEnemyPreset,
  addEnemyTag,
  mergeBeatLeft,
  mergeBeatRight,
  mergeEnvLeft,
  mergeEnvRight,
  minBeatDuration,
  moveBeatBoundary,
  moveEnvBoundary,
  moveEnemyTag,
  moveTensionPoint,
  deleteBeat,
  deleteEnv,
  removeEnemyPreset,
  removeEnemyTag,
  removeTensionPoint,
  setBeatLocked,
  setSnapMs,
  setPointOwner,
  setTensionEvent,
  setTensionPointLabel,
  setTensionStyle,
  setTensionLabel,
  setDuration,
  splitBeat,
  splitEnv,
  updateBeat,
  updateEnemyTag,
  updateEnv,
  updateProject,
  type DurationMode,
} from '../model';
import {
  boundaryBeatsAt,
  isPointLocked,
  ownerBeatForPoint,
  resolvePointOwnerBeatId,
} from '../ownership';
import type {
  Beat,
  BeatKind,
  EditControls,
  EnvKind,
  EnvSegment,
  LabelLayout,
  Notify,
  Project,
  ProjectUpdater,
  Selection,
  TensionPoint,
  TensionStyleKey,
} from '../types';
import {
  DEFAULT_TENSION_LABEL,
  POINT_EVENT_MAX_LENGTH,
  POINT_LABEL_MAX_LENGTH,
  TENSION_LABEL_MAX_LENGTH,
  TENSION_LABEL_PRESETS,
  TENSION_MAX,
  formatTensionValue,
} from '../tension';

const KIND_LABELS: Record<BeatKind, string> = {
  traversal: '移动区间',
  combat: '战斗区间',
  custom: '自定义区间',
  undecided: '待定区间',
};

export interface InspectorProps {
  project: Project;
  selection: Selection;
  edit: EditControls;
  /** Immediate, single-history-step edit (checkboxes, buttons, swatches). */
  onEdit: (updater: ProjectUpdater) => void;
  onSelect: (selection: Selection) => void;
  notify: Notify;
  language?: Language;
}

type InspectorTab = 'element' | 'project';

interface BaseProps {
  project: Project;
  edit: EditControls;
  onEdit: (updater: ProjectUpdater) => void;
  onSelect: (selection: Selection) => void;
  notify: Notify;
}

function normalizeHexColor(color: string): string {
  const c = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c;
  if (/^#[0-9a-fA-F]{3}$/.test(c)) {
    return `#${c
      .slice(1)
      .split('')
      .map((ch) => ch + ch)
      .join('')}`;
  }
  return '#ffffff';
}

interface DraftInputProps {
  value: string;
  onCommit: (raw: string) => boolean;
  onBegin: () => void;
  onEnd: () => void;
  ariaLabel: string;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  title?: string;
  maxLength?: number;
  inputMode?: 'text' | 'decimal' | 'numeric';
  selectOnFocus?: boolean;
  multiline?: boolean;
  rows?: number;
}

/**
 * A text field that edits a local draft and commits once, when it loses focus or Enter is pressed.
 * One focus→blur session is wrapped in one undo transaction (via onBegin / onEnd).
 */
function DraftInput({
  value,
  onCommit,
  onBegin,
  onEnd,
  ariaLabel,
  className,
  placeholder,
  disabled,
  title,
  maxLength,
  inputMode,
  selectOnFocus,
  multiline,
  rows = 2,
}: DraftInputProps) {
  const [draft, setDraft] = useState(value);
  const focusedRef = useRef(false);
  const skipCommitRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(value);
  }, [value]);

  function handleFocus(e: ReactFocusEvent<HTMLInputElement | HTMLTextAreaElement>) {
    focusedRef.current = true;
    onBegin();
    if (selectOnFocus) e.currentTarget.select();
  }

  function handleBlur() {
    if (!focusedRef.current) return;
    focusedRef.current = false;
    if (skipCommitRef.current) {
      skipCommitRef.current = false;
      setDraft(value);
      onEnd();
      return;
    }
    if (draft === value) {
      onEnd();
      return;
    }
    const accepted = onCommit(draft);
    if (!accepted) setDraft(value);
    onEnd();
  }

  function handleKeyDown(e: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !multiline) {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      skipCommitRef.current = true;
      setDraft(value);
      e.currentTarget.blur();
    }
  }

  const sharedProps = {
    className: `field-input${className ? ` ${className}` : ''}`,
    value: draft,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onFocus: handleFocus,
    onBlur: handleBlur,
    onKeyDown: handleKeyDown,
    'aria-label': ariaLabel,
    placeholder,
    disabled,
    title,
    maxLength,
    inputMode,
    spellCheck: false,
    autoComplete: 'off',
  } as const;

  if (multiline) {
    return <textarea {...sharedProps} rows={rows} />;
  }
  return <input {...sharedProps} type="text" />;
}

interface ColorFieldProps {
  value: string;
  presets: readonly string[];
  allowDefault?: boolean;
  isDefault?: boolean;
  onPick: (color: string) => void;
  onReset?: () => void;
  onLiveBegin: () => void;
  onLiveColor: (color: string) => void;
  onLiveEnd: () => void;
  label: string;
}

function ColorField({
  value,
  presets,
  allowDefault,
  isDefault,
  onPick,
  onReset,
  onLiveBegin,
  onLiveColor,
  onLiveEnd,
  label,
}: ColorFieldProps) {
  const hasPresetMatch = presets.some((color) => value.toLowerCase() === color.toLowerCase());

  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="color-row">
        {presets.map((color) => {
          const active = value.toLowerCase() === color.toLowerCase();
          return (
            <button
              key={color}
              type="button"
              className={`swatch${active ? ' is-active' : ''}`}
              style={{ backgroundColor: color }}
              onClick={() => onPick(color)}
              aria-label={tr("{label}预设 {color}", { label, color })}
              title={color}
            >
              {active ? <span className="swatch-check">✓</span> : null}
            </button>
          );
        })}
        <span className={`color-picker-wrap${hasPresetMatch ? '' : ' is-active'}`}>
          <input
            type="color"
            className="color-picker"
            value={normalizeHexColor(value)}
            onFocus={onLiveBegin}
            onChange={(e) => onLiveColor(e.target.value)}
            onBlur={onLiveEnd}
            aria-label={tr("{label}自定义颜色", { label })}
            title={tr("自定义颜色")}
          />
        </span>
        {allowDefault && !isDefault && onReset ? (
          <button type="button" className="btn btn-small btn-ghost" onClick={onReset}>
            {tr("默认")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function formatStyleValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

interface StyleSliderProps {
  label: string;
  value: number;
  limits: { readonly min: number; readonly max: number; readonly step: number };
  edit: EditControls;
  onLive: (value: number) => void;
}

/**
 * A range input that participates in the shared edit session: one pointer drag
 * (or one focus→blur keyboard session) becomes a single undo step.
 */
function StyleSlider({ label, value, limits, edit, onLive }: StyleSliderProps) {
  const draggingRef = useRef(false);

  useEffect(() => {
    function finishDrag() {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      edit.end();
    }
    // Release can happen outside the narrow input; end the transaction on the window.
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      if (draggingRef.current) {
        draggingRef.current = false;
        edit.end();
      }
    };
  }, [edit]);

  return (
    <label className="style-slider">
      <span className="style-slider-label">{label}</span>
      <input
        type="range"
        className="style-slider-input"
        min={limits.min}
        max={limits.max}
        step={limits.step}
        value={value}
        aria-label={label}
        aria-valuetext={formatStyleValue(value)}
        onFocus={() => edit.begin()}
        onPointerDown={() => {
          draggingRef.current = true;
          edit.begin();
        }}
        onChange={(e) => onLive(Number(e.target.value))}
        onBlur={() => {
          draggingRef.current = false;
          edit.end();
        }}
      />
      <output className="style-slider-value">{formatStyleValue(value)}</output>
    </label>
  );
}

function CollapseButton({
  collapsed,
  onToggle,
  label,
}: {
  collapsed: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="insp-collapse-btn"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-label={collapsed ? tr("展开{label}", { label }) : tr("收起{label}", { label })}
      title={collapsed ? tr("展开{label}", { label }) : tr("收起{label}", { label })}
    >
      <svg
        viewBox="0 0 16 16"
        width="13"
        height="13"
        fill="none"
        aria-hidden="true"
        style={{ transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
      >
        <path
          d="m4 6 4 4 4-4"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function ProjectSection({ project, edit, onEdit, notify }: Omit<BaseProps, 'onSelect'>) {
  const [durationMode, setDurationMode] = useState<DurationMode>('extend');
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const presetMenuRef = useRef<HTMLDivElement>(null);
  const presetToggleRef = useRef<HTMLButtonElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (!presetMenuOpen) return;
    function handleOutsidePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (presetMenuRef.current?.contains(target) || presetToggleRef.current?.contains(target)) return;
      setPresetMenuOpen(false);
    }
    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
  }, [presetMenuOpen]);

  function commitTitle(raw: string): boolean {
    edit.live((cur) =>
      updateProject(cur, (p) => {
        p.title = raw.trim();
      }),
    );
    return true;
  }

  function commitDuration(raw: string): boolean {
    const ms = parseTime(raw);
    if (ms === null) {
      notify(tr("时间格式无效，例如 8'48\""), 'error');
      return false;
    }
    try {
      const next = setDuration(project, ms, durationMode);
      edit.live(() => next);
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : tr("修改总时长失败"), 'error');
      return false;
    }
  }

  function toggleDisplay(key: keyof Project['display'], checked: boolean) {
    onEdit((cur) =>
      updateProject(cur, (p) => {
        p.display[key] = checked;
      }),
    );
  }

  function liveTensionStyle(key: TensionStyleKey, value: number) {
    edit.live((cur) => setTensionStyle(cur, key, value));
  }

  function changeSnap(raw: string) {
    const value = Number(raw);
    if (!isSnapStepMs(value)) return;
    onEdit((cur) => setSnapMs(cur, value));
  }

  function commitTensionLabel(raw: string): boolean {
    const label = raw.trim().replace(/\s+/g, ' ');
    if (!label) {
      notify(tr("情绪指标名称不能为空"), 'error');
      return false;
    }
    if (Array.from(label).length > TENSION_LABEL_MAX_LENGTH) {
      notify(tr("情绪指标名称不能超过 {max} 个字符", { max: TENSION_LABEL_MAX_LENGTH }), 'error');
      return false;
    }
    edit.live((cur) => setTensionLabel(cur, label));
    return true;
  }

  function applyTensionLabelPreset(label: string) {
    onEdit((cur) => setTensionLabel(cur, label));
  }

  function selectTensionPreset(label: string) {
    applyTensionLabelPreset(label);
    setPresetMenuOpen(false);
    presetToggleRef.current?.focus();
  }

  function handlePresetMenuKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (!presetMenuOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setPresetMenuOpen(false);
      presetToggleRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const options = Array.from(
        presetMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [],
      );
      if (!options.length) return;
      e.preventDefault();
      const current = options.indexOf(document.activeElement as HTMLButtonElement);
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIndex =
        current < 0 ? (delta > 0 ? 0 : options.length - 1) : (current + delta + options.length) % options.length;
      options[nextIndex]?.focus();
    }
  }

  const activePreset = TENSION_LABEL_PRESETS.find((preset) => preset.label === project.tension.label);
  const undecidedCount =
    project.beats.filter((beat) => beat.kind === 'undecided').length +
    project.environments.filter((env) => env.kind === 'undecided').length;

  return (
    <section className={`insp-card${collapsed ? ' is-collapsed' : ''}`} aria-label={tr("项目设置")}>
      <div className="insp-card-head">
        <h3>{tr("项目设置")}</h3>
        <div className="insp-card-head-actions">
          <CollapseButton
            collapsed={collapsed}
            onToggle={() => setCollapsed((value) => !value)}
            label={tr("项目设置")}
          />
        </div>
      </div>

      <p
        className={`pending-beats${undecidedCount > 0 ? ' has-pending' : ''}`}
        role="status"
        aria-live="polite"
        data-undecided-count={undecidedCount}
      >
        <span className="pending-beats-label">{tr("待定区间")}</span>
        <strong className="pending-beats-count">{undecidedCount} {tr("个")}</strong>
        <span className="pending-beats-hint">
          {undecidedCount > 0
            ? tr("可在元素属性中把待定区间确定为移动、战斗、自定义区间或环境段。")
            : tr("所有区间类型已确定。")}
        </span>
      </p>

      <label className="field">
        <span className="field-label">{tr("标题")}</span>
        <DraftInput
          value={project.title}
          onCommit={commitTitle}
          onBegin={() => edit.begin()}
          onEnd={() => edit.end()}
          ariaLabel={tr("项目标题")}
          placeholder={tr("关卡名称")}
          maxLength={80}
        />
      </label>

      <div className="field-grid">
        <label className="field">
          <span className="field-label">{tr("总时长")}</span>
          <DraftInput
            value={formatTime(project.durationMs)}
            onCommit={commitDuration}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("项目总时长")}
            inputMode="text"
            selectOnFocus
            placeholder="8'48&quot;"
          />
        </label>
        <label className="field">
          <span className="field-label">{tr("修改方式")}</span>
          <select
            className="field-input"
            value={durationMode}
            onChange={(e) => setDurationMode(e.target.value as DurationMode)}
            aria-label={tr("修改总时长的方式")}
          >
            <option value="extend">{tr("仅延长/缩短最后一段")}</option>
            <option value="scale">{tr("等比缩放全部分段")}</option>
          </select>
        </label>
      </div>
      <p className="field-hint">
        {tr("时间格式为")} <code>m'ss"</code>{tr("（例如")} <code>8'48"</code>{tr("）；只输入数字时按分钟解析（")}<code>2</code> = <code>2'00"</code>，<code>1.5</code> = <code>1'30"</code>{tr("），秒数请用双引号或双撇号（")}<code>50"</code> / <code>50''</code> {tr("= 50 秒）；所有时间按整秒显示。")}
      </p>

      <label className="field">
        <span className="field-label">{tr("吸附步长")}</span>
        <select
          className="field-input"
          value={project.snapMs}
          onChange={(e) => changeSnap(e.target.value)}
          aria-label={tr("吸附步长")}
        >
          {SNAP_STEPS.map((step) => (
            <option key={step} value={step}>
              {snapStepLabel(step)}
            </option>
          ))}
        </select>
      </label>
      <p className="field-hint">
        {tr("拖动时间、Beat / 环境段边界与锁定 Beat 平移时按此步长吸附（默认 1s）；按住 Alt 会优先磁吸到边界、控制点或环境边界，未命中时仍按此步长。Shift+Alt+拖动按此步长扩展待定 Beat；控制点情绪值始终按 0.1 变化。")}
      </p>

      <div className="field metric-name-field" onKeyDown={handlePresetMenuKeyDown}>
        <span className="field-label">{tr("情绪指标名称")}</span>
        <div className="metric-name-combo">
          <DraftInput
            value={project.tension.label}
            onCommit={commitTensionLabel}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("情绪指标名称")}
            placeholder={displayMetricLabel(getActiveLanguage(), DEFAULT_TENSION_LABEL)}
            maxLength={TENSION_LABEL_MAX_LENGTH}
            selectOnFocus
          />
          <button
            ref={presetToggleRef}
            type="button"
            className="metric-name-toggle"
            aria-label={tr("选择游戏类型预设")}
            aria-haspopup="listbox"
            aria-expanded={presetMenuOpen}
            aria-controls={presetMenuOpen ? 'metric-preset-menu' : undefined}
            title={tr("选择游戏类型预设")}
            onClick={() => setPresetMenuOpen((open) => !open)}
          >
            <svg className="metric-name-chevron" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M3.5 6 8 10.5 12.5 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
        {presetMenuOpen && (
          <div
            ref={presetMenuRef}
            id="metric-preset-menu"
            className="metric-preset-menu"
            role="listbox"
            aria-label={tr("游戏类型预设")}
          >
            {TENSION_LABEL_PRESETS.map((preset) => {
              const active = activePreset?.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`metric-preset-option${active ? ' is-active' : ''}`}
                  onClick={() => selectTensionPreset(preset.label)}
                  title={tr("{gameType} · {label}：0 表示{low}，10 表示{high}", {
                    gameType: tr(preset.gameType),
                    label: displayMetricLabel(getActiveLanguage(), preset.label),
                    low: tr(preset.low),
                    high: tr(preset.high),
                  })}
                >
                  <span className="metric-preset-option-main">
                    <span className="metric-preset-type">{tr(preset.gameType)}</span>
                    <span className="metric-preset-option-label">
                      {displayMetricLabel(getActiveLanguage(), preset.label)}
                    </span>
                  </span>
                  {active && (
                    <svg className="metric-preset-check" viewBox="0 0 16 16" aria-hidden="true">
                      <path
                        d="M3.2 8.3 6.4 11.4 12.8 4.8"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <p className="field-hint">
        {activePreset
          ? tr("当前预设「{gameType}」：0 表示“{low}”，10 表示“{high}”。预设只更改名称，不会改动曲线数据。", {
              gameType: tr(activePreset.gameType),
              low: tr(activePreset.low),
              high: tr(activePreset.high),
            })
          : tr("从右侧下拉箭头选择游戏类型预设，或直接输入自定义名称；预设只更改名称，不会改动曲线数据。纵轴为 0–10：数值越高，代表的情绪越强。")}
      </p>

      <div className="field">
        <span className="field-label">{tr("曲线与圆点")}</span>
        <div className="style-sliders">
          <StyleSlider
            label={tr("曲线粗细")}
            value={project.tension.strokeWidth}
            limits={TENSION_STYLE_LIMITS.strokeWidth}
            edit={edit}
            onLive={(value) => liveTensionStyle('strokeWidth', value)}
          />
          <StyleSlider
            label={tr("控制点大小")}
            value={project.tension.pointRadius}
            limits={TENSION_STYLE_LIMITS.pointRadius}
            edit={edit}
            onLive={(value) => liveTensionStyle('pointRadius', value)}
          />
        </div>
      </div>
      <p className="field-hint">
        {tr("拖动滑块即时调整曲线线宽和控制点圆点大小；设置随项目保存，并同步到 SVG / PNG 导出。")}
      </p>

      <div className="field">
        <span className="field-label">{tr("显示选项")}</span>
        <div className="checkbox-grid">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={project.display.showTitle}
              onChange={(e) => toggleDisplay('showTitle', e.target.checked)}
            />
            <span>{tr("显示标题")}</span>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={project.display.showBeatCount}
              onChange={(e) => toggleDisplay('showBeatCount', e.target.checked)}
            />
            <span>{tr("显示 BEAT 数量")}</span>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={project.display.showDuration}
              onChange={(e) => toggleDisplay('showDuration', e.target.checked)}
            />
            <span>{tr("显示总时长")}</span>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={project.display.showMinuteGrid}
              onChange={(e) => toggleDisplay('showMinuteGrid', e.target.checked)}
            />
            <span>{tr("显示分钟网格")}</span>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={project.display.showMetricScale}
              onChange={(e) => toggleDisplay('showMetricScale', e.target.checked)}
            />
            <span>{tr("显示情绪指标刻度")}</span>
          </label>
        </div>
        <p className="field-hint">
          {tr("分钟网格：每 1 分钟一条灰色虚线；情绪指标刻度：左侧 0–10 数值。开关与导出内容同步。")}
        </p>
      </div>
    </section>
  );
}

interface BeatSectionProps extends BaseProps {
  beat: Beat;
  index: number;
}

function BeatSection({ project, beat, index, edit, onEdit, onSelect, notify }: BeatSectionProps) {
  const total = project.beats.length;
  const locked = beat.locked === true;
  const nextBeat = index < total - 1 ? project.beats[index + 1] : null;
  const effectiveColor = beat.color ?? DEFAULT_BEAT_COLOR[beat.kind];
  const [newEnemy, setNewEnemy] = useState('');
  const [collapsed, setCollapsed] = useState(false);

  function handleToggleLock() {
    if (beat.kind === 'undecided') return;
    const next = setBeatLocked(project, beat.id, !locked);
    if (next === project) return;
    onEdit(() => next);
  }

  function commitStart(raw: string): boolean {
    if (index === 0) return false;
    const ms = parseTime(raw);
    if (ms === null) {
      notify(tr("时间格式无效，例如 0'43\""), 'error');
      return false;
    }
    edit.live((cur) => moveBeatBoundary(cur, index, ms));
    return true;
  }

  function commitEnd(raw: string): boolean {
    const ms = parseTime(raw);
    if (ms === null) {
      notify(tr("时间格式无效，例如 0'43\""), 'error');
      return false;
    }
    if (index < total - 1) {
      edit.live((cur) => moveBeatBoundary(cur, index + 1, ms));
      return true;
    }
    try {
      const next = setDuration(project, ms, 'extend');
      edit.live(() => next);
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : tr("修改结束时间失败"), 'error');
      return false;
    }
  }

  function commitDuration(raw: string): boolean {
    const ms = parseTime(raw);
    if (ms === null) {
      notify(tr("持续时间格式无效，例如 0'27\""), 'error');
      return false;
    }
    const minDuration = minBeatDuration(beat);
    if (ms < minDuration) {
      notify(
        beat.kind === 'undecided'
          ? tr("持续时间过短：待定区间最短为 0 秒")
          : tr("持续时间过短：每个区间至少 0.25 秒"),
        'error',
      );
      return false;
    }
    if (nextBeat) {
      const targetEnd = beat.startMs + ms;
      if (targetEnd > nextBeat.endMs - minBeatDuration(nextBeat)) {
        notify(
          nextBeat.kind === 'undecided'
            ? tr("持续时间过长：下一待定区间最短为 0 秒")
            : tr("持续时间过长：下一区间至少需要保留 0.25 秒"),
          'error',
        );
        return false;
      }
      edit.live((cur) => moveBeatBoundary(cur, index + 1, targetEnd));
      return true;
    }
    try {
      const next = setDuration(project, beat.startMs + ms, 'extend');
      edit.live(() => next);
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : tr("修改持续时间失败"), 'error');
      return false;
    }
  }

  function commitLabel(raw: string): boolean {
    const label = raw.trim();
    edit.live((cur) =>
      updateBeat(cur, beat.id, (b) => {
        b.label = label;
      }),
    );
    return true;
  }

  function commitNote(raw: string): boolean {
    const note = raw.trim();
    edit.live((cur) =>
      updateBeat(cur, beat.id, (b) => {
        if (note) b.note = note;
        else delete b.note;
      }),
    );
    return true;
  }

  function setKind(kind: BeatKind) {
    onEdit((cur) =>
      updateBeat(cur, beat.id, (b) => {
        b.kind = kind;
        delete b.color;
      }),
    );
  }

  function setLabelLayout(layout: LabelLayout) {
    onEdit((cur) =>
      updateBeat(cur, beat.id, (b) => {
        b.labelLayout = layout;
      }),
    );
  }

  function setBeatColor(color: string) {
    onEdit((cur) =>
      updateBeat(cur, beat.id, (b) => {
        if (color.toLowerCase() === DEFAULT_BEAT_COLOR[b.kind].toLowerCase()) delete b.color;
        else b.color = color;
      }),
    );
  }

  function liveBeatColor(color: string) {
    edit.live((cur) =>
      updateBeat(cur, beat.id, (b) => {
        if (color.toLowerCase() === DEFAULT_BEAT_COLOR[b.kind].toLowerCase()) delete b.color;
        else b.color = color;
      }),
    );
  }

  function resetBeatColor() {
    onEdit((cur) =>
      updateBeat(cur, beat.id, (b) => {
        delete b.color;
      }),
    );
  }

  const hasEnemy = (name: string) =>
    beat.enemies.some((tag) => tag.name.toLowerCase() === name.toLowerCase());

  function addCustomEnemy() {
    const name = newEnemy.trim();
    if (!name) {
      notify(tr("请输入敌人标签名称"), 'error');
      return;
    }
    if (hasEnemy(name)) {
      notify(tr("同一区间内已存在同名敌人标签"), 'error');
      return;
    }
    onEdit((cur) => addEnemyPreset(addEnemyTag(cur, beat.id, name), name));
    setNewEnemy('');
  }

  function addPresetEnemy(name: string) {
    if (hasEnemy(name)) return;
    onEdit((cur) => addEnemyTag(cur, beat.id, name));
  }

  function removePresetEnemy(name: string) {
    onEdit((cur) => removeEnemyPreset(cur, name));
  }

  function commitEnemyName(tagId: string, raw: string): boolean {
    const name = raw.trim();
    if (!name) {
      notify(tr("敌人标签名称不能为空"), 'error');
      return false;
    }
    if (beat.enemies.some((tag) => tag.id !== tagId && tag.name.toLowerCase() === name.toLowerCase())) {
      notify(tr("同一区间内已存在同名敌人标签"), 'error');
      return false;
    }
    edit.live((cur) => updateEnemyTag(cur, beat.id, tagId, { name }));
    return true;
  }

  function commitEnemyCount(tagId: string, raw: string): boolean {
    const trimmed = raw.trim();
    if (trimmed === '') {
      edit.live((cur) => updateEnemyTag(cur, beat.id, tagId, { count: undefined }));
      return true;
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
      notify(tr("数量必须是大于 0 的整数"), 'error');
      return false;
    }
    edit.live((cur) => updateEnemyTag(cur, beat.id, tagId, { count: value >= 2 ? value : undefined }));
    return true;
  }

  function handleSplit() {
    const at = Math.round((beat.startMs + beat.endMs) / 2);
    const result = splitBeat(project, beat.id, at);
    if (!result) {
      notify(
        beat.kind === 'undecided'
          ? tr("区间太短，无法在中点拆分（每段至少 1 毫秒）")
          : tr("区间太短，无法在中点拆分（每段至少 0.25 秒）"),
        'error',
      );
      return;
    }
    onEdit(() => result.project);
    onSelect({ type: 'beat', id: result.newBeatId });
  }

  function handleMergeLeft() {
    if (index === 0) return;
    const next = mergeBeatLeft(project, beat.id);
    if (next === project) return;
    const survivorId = project.beats[index - 1].id;
    onEdit(() => next);
    onSelect({ type: 'beat', id: survivorId });
  }

  function handleMergeRight() {
    if (index >= total - 1) return;
    const next = mergeBeatRight(project, beat.id);
    if (next === project) return;
    const survivorId = project.beats[index + 1].id;
    onEdit(() => next);
    onSelect({ type: 'beat', id: survivorId });
  }

  function handleDelete() {
    const result = deleteBeat(project, beat.id);
    if (!result) return;
    onEdit(() => result.project);
    onSelect({ type: 'beat', id: result.survivorId });
  }

  return (
    <section className={`insp-card${collapsed ? ' is-collapsed' : ''}`} aria-label={tr("区间属性")}>
      <div className="insp-card-head">
              <h3>{tr(KIND_LABELS[beat.kind])}</h3>
        <div className="insp-card-head-actions">
          <button
            type="button"
            className={`lock-toggle${locked ? ' is-locked' : ''}`}
            onClick={handleToggleLock}
            disabled={beat.kind === 'undecided'}
            aria-pressed={locked}
            aria-label={locked ? tr("解锁区间") : tr("锁定区间")}
            title={
              beat.kind === 'undecided'
                ? tr("待定区间不能锁定")
                : locked
                  ? tr("解锁后恢复编辑")
                  : tr("锁定后区间内容不可编辑，可拖动画布中的区间整体平移")
            }
          >
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <rect x="3" y="7" width="10" height="7" rx="1.5" />
              <path
                d={locked ? 'M5 7V5a3 3 0 0 1 6 0v2' : 'M5 7V5a3 3 0 0 1 5.6-1.4'}
                strokeLinecap="round"
              />
            </svg>
            <span>{locked ? tr("解锁") : tr("锁定")}</span>
          </button>
          <span className="chip-index">
            BEAT {index + 1} / {total}
          </span>
          <CollapseButton
            collapsed={collapsed}
            onToggle={() => setCollapsed((value) => !value)}
            label={tr("区间属性")}
          />
        </div>
      </div>

      {locked ? (
        <p className="lock-banner" role="status">
          {tr("已锁定：区间内容不可编辑；拖动画布中的区间主体可整体平移，长度保持不变。拖动末尾锁定区间向右时，总时长自动延长并在其前方补出待定区间。")}
        </p>
      ) : null}

      <fieldset className="insp-lockable" disabled={locked}>
      {beat.kind === 'undecided' ? null : (
        <label className="field">
          <span className="field-label">{tr("区间标签")}</span>
          <DraftInput
            value={beat.label}
            onCommit={commitLabel}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("区间标签")}
            placeholder={tr("如 RIDE / PLATFORMING / BOSS ARENA")}
            maxLength={40}
          />
        </label>
      )}

      <p className="field-hint">
        {tr("起止时间与相邻分段共用边界，修改会联动相邻分段；持续时间可直接输入（如 0'27\"；纯数字按分钟解析，27'' 表示 27 秒）。")}
      </p>

      <div className="field-grid">
        <label className="field">
          <span className="field-label">{tr("开始时间")}</span>
          <DraftInput
            value={formatTime(beat.startMs)}
            onCommit={commitStart}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("区间开始时间")}
            inputMode="text"
            selectOnFocus
            disabled={index === 0}
            title={index === 0 ? tr("第一段固定从 0'00\" 开始") : tr("修改后会自动调整前一段的结束时间")}
          />
        </label>
        <label className="field">
          <span className="field-label">{tr("结束时间")}</span>
          <DraftInput
            value={formatTime(beat.endMs)}
            onCommit={commitEnd}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("区间结束时间")}
            inputMode="text"
            selectOnFocus
            title={
              index < total - 1
                ? tr("修改后会自动调整后一段的开始时间")
                : tr("最后一段的结束时间等于总时长；修改会只延长或缩短最后一段")
            }
          />
        </label>
      </div>

      <div className="duration-field">
        <span className="field-label">{tr("持续时间")}</span>
        <DraftInput
          value={formatTime(beat.endMs - beat.startMs)}
          onCommit={commitDuration}
          onBegin={() => edit.begin()}
          onEnd={() => edit.end()}
          ariaLabel={tr("区间持续时间")}
          className="duration-input"
          inputMode="text"
          selectOnFocus
          title={
            index < total - 1
              ? nextBeat?.kind === 'undecided'
                ? tr("输入本区间持续时间（如 0'27\"）；修改会移动结束边界，下一待定区间可被压缩到 0 秒并自动移除")
                : tr("输入本区间持续时间（如 0'27\"）；修改会移动结束边界，下一区间至少保留 0.25 秒")
              : tr("输入本区间持续时间（如 0'18\"）；最后一段会同步改变总时长")
          }
        />
      </div>

      <div className="field-grid">
        <label className="field">
          <span className="field-label">{tr("类型")}</span>
          <select
            className="field-input"
            value={beat.kind}
            onChange={(e) => setKind(e.target.value as BeatKind)}
            aria-label={tr("区间类型")}
          >
            <option value="traversal">{tr("移动区间")}</option>
            <option value="combat">{tr("战斗区间")}</option>
            <option value="custom">{tr("自定义区间")}</option>
            <option value="undecided">{tr("待定区间")}</option>
          </select>
        </label>
        {beat.kind === 'undecided' ? null : (
          <label className="field">
            <span className="field-label">{tr("标签方向")}</span>
            <select
              className="field-input"
              value={beat.labelLayout}
              onChange={(e) => setLabelLayout(e.target.value as LabelLayout)}
              aria-label={tr("标签方向")}
            >
              <option value="auto">{tr("自动")}</option>
              <option value="horizontal">{tr("水平")}</option>
              <option value="vertical">{tr("竖排")}</option>
            </select>
          </label>
        )}
      </div>

      {beat.kind === 'undecided' ? (
        <p className="field-hint undecided-hint">
          {tr("待定区间使用斜线占位样式，可先填写时间与备注，记下后续构想；确定后请在「类型」中改为移动、战斗或自定义区间。")}
        </p>
      ) : (
        <>
          <ColorField
            label={tr("填充颜色")}
            value={effectiveColor}
            presets={BEAT_PRESETS}
            allowDefault
            isDefault={beat.color === undefined}
            onPick={setBeatColor}
            onReset={resetBeatColor}
            onLiveBegin={() => edit.begin()}
            onLiveColor={liveBeatColor}
            onLiveEnd={() => edit.end()}
          />
          {beat.kind === 'combat' && beat.color === undefined ? (
            <p className="field-hint">{tr("切换类型会恢复该类型的默认颜色。")}</p>
          ) : null}
        </>
      )}

      {beat.kind === 'undecided' ? null : (
        <>
          <div className="field">
            <span className="field-label">{tr("敌人标签")}</span>
            {beat.enemies.length === 0 ? (
              <p className="empty-text">{tr("还没有敌人标签。点击预设或输入自定义名称添加。")}</p>
            ) : (
              <ul className="enemy-list">
                {beat.enemies.map((tag, tagIndex) => (
                  <li key={tag.id} className="enemy-row">
                    <DraftInput
                      value={tag.name}
                      onCommit={(raw) => commitEnemyName(tag.id, raw)}
                      onBegin={() => edit.begin()}
                      onEnd={() => edit.end()}
                      ariaLabel={tr("敌人标签名称 {name}", { name: tag.name })}
                      className="enemy-name-input"
                      maxLength={24}
                      selectOnFocus
                    />
                    <span className="count-prefix" aria-hidden="true">
                      ×
                    </span>
                    <DraftInput
                      value={tag.count !== undefined ? String(tag.count) : ''}
                      onCommit={(raw) => commitEnemyCount(tag.id, raw)}
                      onBegin={() => edit.begin()}
                      onEnd={() => edit.end()}
                      ariaLabel={tr("{name} 的数量，留空表示 1", { name: tag.name })}
                      className="enemy-count-input"
                      placeholder="1"
                      inputMode="numeric"
                      maxLength={4}
                      selectOnFocus
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={tagIndex === 0}
                      onClick={() => onEdit((cur) => moveEnemyTag(cur, beat.id, tag.id, -1))}
                      aria-label={tr("上移 {name}", { name: tag.name })}
                      title={tr("上移")}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={tagIndex === beat.enemies.length - 1}
                      onClick={() => onEdit((cur) => moveEnemyTag(cur, beat.id, tag.id, 1))}
                      aria-label={tr("下移 {name}", { name: tag.name })}
                      title={tr("下移")}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      onClick={() => onEdit((cur) => removeEnemyTag(cur, beat.id, tag.id))}
                      aria-label={tr("移除 {name}", { name: tag.name })}
                      title={tr("移除")}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="field">
            <span className="field-label">{tr("添加敌人")}</span>
            <div className="preset-row">
              {project.enemyPresets.length === 0 ? (
                <span className="preset-empty">{tr("预设库为空，添加敌人时会自动收集到这里。")}</span>
              ) : (
                project.enemyPresets.map((name) => (
                  <span key={name} className="enemy-preset">
                    <button
                      type="button"
                      className="btn btn-small btn-preset"
                      disabled={hasEnemy(name)}
                      onClick={() => addPresetEnemy(name)}
                      title={hasEnemy(name) ? tr("已添加") : tr("添加 {name}", { name })}
                    >
                      {name}
                    </button>
                    <button
                      type="button"
                      className="enemy-preset-delete"
                      onClick={() => removePresetEnemy(name)}
                      aria-label={tr("删除预设 {name}", { name })}
                      title={tr("从预设库删除 {name}", { name })}
                    >
                      <svg
                        className="enemy-preset-delete-icon"
                        viewBox="0 0 12 12"
                        width="8"
                        height="8"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path
                          d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </span>
                ))
              )}
            </div>
            <div className="add-row">
              <input
                type="text"
                className="field-input"
                value={newEnemy}
                onChange={(e) => setNewEnemy(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomEnemy();
                  }
                }}
                placeholder={tr("自定义标签…")}
                aria-label={tr("自定义敌人标签名称")}
                maxLength={ENEMY_NAME_MAX_LENGTH}
                autoComplete="off"
              />
              <button type="button" className="btn btn-small" onClick={addCustomEnemy}>
                {tr("添加")}
              </button>
            </div>
            <p className="field-hint">
              {tr("每个战斗 Beat 下方会显示一张敌人卡片：左列名称、右列数量（统一为 ×N，数量为 1 时也显示 ×1）。自定义添加的敌人会收入预设库，预设右上角的 × 只删除预设。")}
            </p>
          </div>

        </>
      )}

      <label className="field">
        <span className="field-label">{tr("备注")}</span>
        <DraftInput
          value={beat.note ?? ''}
          onCommit={commitNote}
          onBegin={() => edit.begin()}
          onEnd={() => edit.end()}
          ariaLabel={tr("区间备注")}
          placeholder={tr("可选的设计备注，不会显示在导出图中")}
          multiline
          rows={2}
          maxLength={240}
        />
      </label>

      <div className="action-row">
        <button type="button" className="btn btn-small" onClick={handleSplit} title={tr("在中点拆分（快捷键 S）")}>
          {tr("拆分")}
        </button>
        <button
          type="button"
          className="btn btn-small"
          onClick={handleMergeLeft}
          disabled={index === 0}
          title={tr("并入左侧相邻区间")}
        >
          {tr("并入左侧")}
        </button>
        <button
          type="button"
          className="btn btn-small"
          onClick={handleMergeRight}
          disabled={index >= total - 1}
          title={tr("并入右侧相邻区间")}
        >
          {tr("并入右侧")}
        </button>
        <button
          type="button"
          className="btn btn-small btn-danger"
          onClick={handleDelete}
          title={tr("清空内容并设为待定区间；相邻待定区间会自动合并（快捷键 Delete）")}
        >
          {tr("删除")}
        </button>
      </div>
      <p className="field-hint">
        {tr("拆分会在时间中点新建一个分段，右侧留空；删除会保留时间边界并把该区间清空为待定区间，相邻的待定区间会自动合并。这些操作都可以撤销。")}
      </p>
      </fieldset>
    </section>
  );
}

interface EnvSectionProps extends BaseProps {
  env: EnvSegment;
  index: number;
}

function EnvSection({ project, env, index, edit, onEdit, onSelect, notify }: EnvSectionProps) {
  const total = project.environments.length;
  const [collapsed, setCollapsed] = useState(false);

  function setKind(kind: EnvKind) {
    if (kind === env.kind) return;
    onEdit((cur) =>
      updateEnv(cur, env.id, (e) => {
        e.kind = kind;
        if (kind === 'undecided') delete e.color;
      }),
    );
  }

  function commitStart(raw: string): boolean {
    if (index === 0) return false;
    const ms = parseTime(raw);
    if (ms === null) {
      notify(tr("时间格式无效，例如 1'03\""), 'error');
      return false;
    }
    edit.live((cur) => moveEnvBoundary(cur, index, ms));
    return true;
  }

  function commitEnd(raw: string): boolean {
    const ms = parseTime(raw);
    if (ms === null) {
      notify(tr("时间格式无效，例如 1'03\""), 'error');
      return false;
    }
    if (index < total - 1) {
      edit.live((cur) => moveEnvBoundary(cur, index + 1, ms));
      return true;
    }
    try {
      const next = setDuration(project, ms, 'extend');
      edit.live(() => next);
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : tr("修改结束时间失败"), 'error');
      return false;
    }
  }

  function commitDuration(raw: string): boolean {
    const ms = parseTime(raw);
    if (ms === null) {
      notify(tr("持续时间格式无效，例如 0'49\""), 'error');
      return false;
    }
    if (ms < MIN_ENV_MS) {
      notify(tr("持续时间过短：每个环境段至少 0.25 秒"), 'error');
      return false;
    }
    const targetEnd = env.startMs + ms;
    if (index < total - 1) {
      const nextEnv = project.environments[index + 1];
      if (targetEnd > nextEnv.endMs - MIN_ENV_MS) {
        notify(tr("持续时间过长：下一环境段至少需要保留 0.25 秒"), 'error');
        return false;
      }
      edit.live((cur) => moveEnvBoundary(cur, index + 1, targetEnd));
      return true;
    }
    try {
      const next = setDuration(project, targetEnd, 'extend');
      edit.live(() => next);
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : tr("修改持续时间失败"), 'error');
      return false;
    }
  }

  function commitLabel(raw: string): boolean {
    const label = raw.trim();
    edit.live((cur) =>
      updateEnv(cur, env.id, (e) => {
        e.label = label;
      }),
    );
    return true;
  }

  function commitNote(raw: string): boolean {
    const note = raw.trim();
    edit.live((cur) =>
      updateEnv(cur, env.id, (e) => {
        if (note) e.note = note;
        else delete e.note;
      }),
    );
    return true;
  }

  function setEnvColor(color: string) {
    onEdit((cur) =>
      updateEnv(cur, env.id, (e) => {
        e.color = color;
      }),
    );
  }

  function liveEnvColor(color: string) {
    edit.live((cur) =>
      updateEnv(cur, env.id, (e) => {
        e.color = color;
      }),
    );
  }

  function handleSplit() {
    const at = Math.round((env.startMs + env.endMs) / 2);
    const result = splitEnv(project, env.id, at);
    if (!result) {
      notify(tr("环境段太短，无法在中点拆分（每段至少 0.25 秒）"), 'error');
      return;
    }
    onEdit(() => result.project);
    onSelect({ type: 'env', id: result.newEnvId });
  }

  function handleMergeLeft() {
    if (index === 0) return;
    const next = mergeEnvLeft(project, env.id);
    if (next === project) return;
    const survivorId = project.environments[index - 1].id;
    onEdit(() => next);
    onSelect({ type: 'env', id: survivorId });
  }

  function handleMergeRight() {
    if (index >= total - 1) return;
    const next = mergeEnvRight(project, env.id);
    if (next === project) return;
    const survivorId = project.environments[index + 1].id;
    onEdit(() => next);
    onSelect({ type: 'env', id: survivorId });
  }

  function handleDelete() {
    const result = deleteEnv(project, env.id);
    if (!result) return;
    onEdit(() => result.project);
    onSelect({ type: 'env', id: result.survivorId });
  }

  return (
    <section className={`insp-card${collapsed ? ' is-collapsed' : ''}`} aria-label={tr("环境段属性")}>
      <div className="insp-card-head">
        <h3>{env.kind === 'undecided' ? tr("待定区间") : tr("环境带")}</h3>
        <div className="insp-card-head-actions">
          <span className="chip-index">
            ENV {index + 1} / {total}
          </span>
          <CollapseButton
            collapsed={collapsed}
            onToggle={() => setCollapsed((value) => !value)}
            label={tr("环境段属性")}
          />
        </div>
      </div>
      <p className="field-hint">
        {tr("环境带独立于 BEAT 分段：环境边界不必与 BEAT 边界对齐。起止时间与相邻环境段共用边界，蓝色短虚线会标出边界在下方 Beat 区间上的对齐位置；持续时间可直接输入（如 0'49\"；纯数字按分钟解析，49'' 表示 49 秒）。")}
      </p>

      <div className="field-grid">
        <label className="field">
          <span className="field-label">{tr("开始时间")}</span>
          <DraftInput
            value={formatTime(env.startMs)}
            onCommit={commitStart}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("环境段开始时间")}
            inputMode="text"
            selectOnFocus
            disabled={index === 0}
            title={index === 0 ? tr("第一段固定从 0'00\" 开始") : tr("修改后会自动调整前一段的结束时间")}
          />
        </label>
        <label className="field">
          <span className="field-label">{tr("结束时间")}</span>
          <DraftInput
            value={formatTime(env.endMs)}
            onCommit={commitEnd}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("环境段结束时间")}
            inputMode="text"
            selectOnFocus
            title={
              index < total - 1
                ? tr("修改后会自动调整后一段的开始时间")
                : tr("最后一段的结束时间等于总时长；修改会只延长或缩短最后一段")
            }
          />
        </label>
      </div>

      <div className="duration-field">
        <span className="field-label">{tr("持续时间")}</span>
        <DraftInput
          value={formatTime(env.endMs - env.startMs)}
          onCommit={commitDuration}
          onBegin={() => edit.begin()}
          onEnd={() => edit.end()}
          ariaLabel={tr("环境段持续时间")}
          inputMode="text"
          className="duration-input"
          selectOnFocus
          title={
            index < total - 1
              ? tr("输入后保持开始时间不变，并自动调整下一环境段的开始时间")
              : tr("输入后保持开始时间不变，并自动调整总时长与最后一段 Beat")
          }
        />
      </div>

      <label className="field">
        <span className="field-label">{tr("类型")}</span>
        <select
          className="field-input"
          value={env.kind}
          onChange={(e) => setKind(e.target.value as EnvKind)}
          aria-label={tr("环境段类型")}
        >
          <option value="environment">{tr("环境段")}</option>
          <option value="undecided">{tr("待定区间")}</option>
        </select>
      </label>

      <label className="field">
        <span className="field-label">{tr("环境名称")}</span>
        <DraftInput
          value={env.label}
          onCommit={commitLabel}
          onBegin={() => edit.begin()}
          onEnd={() => edit.end()}
          ariaLabel={tr("环境名称")}
          placeholder={tr("如 OUTDOOR / CAVE")}
          maxLength={24}
        />
      </label>

      {env.kind === 'undecided' ? (
        <p className="field-hint undecided-hint">
          {tr("待定区间使用斜线占位样式，可先填写时间、环境名称与备注，记下后续构想；确定后请在「类型」中改为环境段。")}
        </p>
      ) : (
        <ColorField
          label={tr("环境颜色")}
          value={envFill(env)}
          presets={ENV_PRESETS}
          onPick={setEnvColor}
          onLiveBegin={() => edit.begin()}
          onLiveColor={liveEnvColor}
          onLiveEnd={() => edit.end()}
        />
      )}

      <label className="field">
        <span className="field-label">{tr("备注")}</span>
        <DraftInput
          value={env.note ?? ''}
          onCommit={commitNote}
          onBegin={() => edit.begin()}
          onEnd={() => edit.end()}
          ariaLabel={tr("环境段备注")}
          placeholder={tr("可选的设计备注，不会显示在导出图中")}
          multiline
          rows={2}
          maxLength={240}
        />
      </label>

      <div className="action-row">
        <button type="button" className="btn btn-small" onClick={handleSplit} title={tr("在中点拆成两个环境段")}>
          {tr("拆分")}
        </button>
        <button
          type="button"
          className="btn btn-small"
          onClick={handleMergeLeft}
          disabled={index === 0}
          title={tr("并入左侧相邻环境段")}
        >
          {tr("并入左侧")}
        </button>
        <button
          type="button"
          className="btn btn-small"
          onClick={handleMergeRight}
          disabled={index >= total - 1}
          title={tr("并入右侧相邻环境段")}
        >
          {tr("并入右侧")}
        </button>
        <button
          type="button"
          className="btn btn-small btn-danger"
          onClick={handleDelete}
          title={tr("清空内容并设为待定区间；相邻待定区间会自动合并（快捷键 Delete）")}
        >
          {tr("删除")}
        </button>
      </div>
      <p className="field-hint">
        {tr("拆分会在时间中点新建一个环境段；删除会保留时间边界并把该环境段清空为待定区间，相邻的待定区间会自动合并。这些操作都可以撤销。")}
      </p>
    </section>
  );
}

interface PointSectionProps extends BaseProps {
  point: TensionPoint;
  index: number;
  total: number;
}

function PointSection({ project, point, index, total, edit, onEdit, onSelect, notify }: PointSectionProps) {
  const metricLabel = displayMetricLabel(getActiveLanguage(), project.tension.label);
  const pointLocked = isPointLocked(project, point);
  const [collapsed, setCollapsed] = useState(false);
  const pair = boundaryBeatsAt(project, point.t);
  const ownerId = resolvePointOwnerBeatId(project, point);
  const ownerBeat = ownerBeatForPoint(project, point);
  const ownerIndex = ownerBeat ? project.beats.findIndex((beat) => beat.id === ownerBeat.id) : -1;
  const ownerLabel = ownerBeat
    ? tr("BEAT {index} · {kind}{locked}", {
        index: ownerIndex + 1,
        kind: tr(KIND_LABELS[ownerBeat.kind]),
        locked: ownerBeat.locked ? tr("（已锁定）") : '',
      })
    : '—';
  const pairOptions =
    pair?.map((beat) => {
      const pairIndex = project.beats.findIndex((item) => item.id === beat.id);
      return {
        id: beat.id,
      label: tr("BEAT {index} · {kind}{locked}", {
        index: pairIndex + 1,
        kind: tr(KIND_LABELS[beat.kind]),
        locked: beat.locked ? tr("（已锁定）") : '',
      }),
      };
    }) ?? [];
  const ownerChangeDisabled = pair?.some((beat) => beat.locked) ?? false;

  function commitOwner(beatId: string) {
    if (!beatId || beatId === ownerId) return;
    const next = setPointOwner(project, point.id, beatId);
    if (next === project) return;
    onEdit(() => next);
  }

  function commitTime(raw: string): boolean {
    const ms = parseTime(raw);
    if (ms === null) {
      notify(tr("时间格式无效，例如 1'03\""), 'error');
      return false;
    }
    edit.live((cur) => {
      const current = cur.tension.points.find((pt) => pt.id === point.id);
      if (!current) return cur;
      return moveTensionPoint(cur, point.id, ms, current.v);
    });
    return true;
  }

  function commitValue(raw: string): boolean {
    const trimmed = raw.trim();
    const value = Number(trimmed);
    if (trimmed === '' || !Number.isFinite(value) || value < 0 || value > TENSION_MAX) {
      notify(tr("{metric}需为 0–10 的数字", { metric: metricLabel }), 'error');
      return false;
    }
    edit.live((cur) => {
      const current = cur.tension.points.find((pt) => pt.id === point.id);
      if (!current) return cur;
      return moveTensionPoint(cur, point.id, current.t, value);
    });
    return true;
  }

  function commitEvent(raw: string): boolean {
    edit.live((cur) => setTensionEvent(cur, point.id, raw));
    return true;
  }

  function commitLabel(raw: string): boolean {
    edit.live((cur) => setTensionPointLabel(cur, point.id, raw));
    return true;
  }

  function handleDelete() {
    const next = removeTensionPoint(project, point.id);
    if (next === project) return;
    onEdit(() => next);
    onSelect(null);
  }

  return (
    <section
      className={`insp-card${collapsed ? ' is-collapsed' : ''}`}
      aria-label={tr("{metric}控制点属性", { metric: metricLabel })}
    >
      <div className="insp-card-head">
        <h3>{metricLabel}{tr("控制点")}</h3>
        <div className="insp-card-head-actions">
          <span className="chip-index">
            {tr("点")} {index + 1} / {total}
          </span>
          <CollapseButton
            collapsed={collapsed}
            onToggle={() => setCollapsed((value) => !value)}
            label={tr("{metric}控制点属性", { metric: metricLabel })}
          />
        </div>
      </div>
      <p className="field-hint">
        {tr("曲线使用单调三次插值（PCHIP）：经过所有控制点，不会在两个点之间凭空过冲。纵轴为 0–10 的“")}{metricLabel}{tr("”，数值越高表示该情绪越强。")}
      </p>

      {pointLocked ? (
        <p className="lock-banner" role="status">
          {tr("该控制点归属于已锁定的 Beat，不能修改标签、时间、{metric}、事件，也不能删除。", { metric: metricLabel })}
        </p>
      ) : null}

      <fieldset className="insp-lockable" disabled={pointLocked}>
        <div className="field">
          <span className="field-label">{tr("控制点标签")}</span>
          <DraftInput
            value={point.label ?? ''}
            onCommit={commitLabel}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("控制点标签")}
            placeholder={tr("如：BOSS 登场 / 存档点 / 拐点")}
            maxLength={POINT_LABEL_MAX_LENGTH}
          />
          <p className="field-hint">
            {tr("标签只用于在关卡大纲和搜索中区分控制点，不会绘制到画布或导出图中。")}
          </p>
        </div>

        <div className="field">
          <span className="field-label">{tr("归属区间")}</span>
          {pair ? (
            <select
              className="field-input"
              value={ownerId ?? ''}
              onChange={(e) => commitOwner(e.target.value)}
              aria-label={tr("控制点归属区间")}
              disabled={ownerChangeDisabled}
              title={
                ownerChangeDisabled
                  ? tr("相邻区间中存在已锁定区间，归属不可切换")
                  : tr("控制点仅被归属区间锁定；改归属会让它跟随新的区间")
              }
            >
              {pairOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : (
            <p className="owner-readonly" data-owner-beat={ownerId ?? ''}>
              {ownerLabel}
            </p>
          )}
          <p className="field-hint">
            {pair
              ? tr("边界控制点可手动归属左侧或右侧 Beat；默认优先归属已确定的 Beat，其次归属左侧。所在 Beat 锁定后该点会被冻结。")
              : tr("只有处于两个 Beat 共享边界上的控制点才能切换归属；其余控制点归属所在时间段的 Beat。")}
          </p>
        </div>

      <div className="field-grid">
        <label className="field">
          <span className="field-label">{tr("时间")}</span>
          <DraftInput
            value={formatTime(point.t)}
            onCommit={commitTime}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("控制点时间")}
            inputMode="text"
            selectOnFocus
          />
        </label>
        <label className="field">
          <span className="field-label">{metricLabel} (0–10)</span>
          <DraftInput
            value={formatTensionValue(point.v)}
            onCommit={commitValue}
            onBegin={() => edit.begin()}
            onEnd={() => edit.end()}
            ariaLabel={tr("控制点{metric}", { metric: metricLabel })}
            inputMode="decimal"
            selectOnFocus
          />
        </label>
      </div>

      <label className="field">
        <span className="field-label">{tr("发生的事件（可选）")}</span>
        <DraftInput
          value={point.event ?? ''}
          onCommit={commitEvent}
          onBegin={() => edit.begin()}
          onEnd={() => edit.end()}
          ariaLabel={tr("控制点事件")}
          placeholder={tr("如：首次遭遇精英敌人 / 取得关键道具")}
          maxLength={POINT_EVENT_MAX_LENGTH}
        />
      </label>

      <div className="action-row">
        <button type="button" className="btn btn-small btn-danger" onClick={handleDelete} title={tr("删除该控制点")}>
          {tr("删除控制点")}
        </button>
      </div>
      <p className="field-hint">
        {tr("事件是可选的文字记录，随项目保存与导出，不参与图表绘制。直接双击曲线区的空白处或曲线上即可添加新控制点；拖动圆点可调整位置；按住 Alt 暂时关闭吸附。")}
      </p>
      </fieldset>
    </section>
  );
}

export function Inspector({ project, selection, edit, onEdit, onSelect, notify }: InspectorProps) {
  const selectedBeat =
    selection?.type === 'beat' ? project.beats.find((b) => b.id === selection.id) : undefined;
  const selectedEnv =
    selection?.type === 'env' ? project.environments.find((e) => e.id === selection.id) : undefined;
  const selectedPoint =
    selection?.type === 'point'
      ? project.tension.points.find((p) => p.id === selection.id)
      : undefined;
  const [tab, setTab] = useState<InspectorTab>(selection ? 'element' : 'project');
  const [search, setSearch] = useState('');
  const [noMatches, setNoMatches] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Selecting an element always brings its own properties forward; with nothing selected the
  // project settings are the useful default. The user can still open the other tab manually.
  useEffect(() => {
    setTab(selection ? 'element' : 'project');
  }, [selection]);

  // Search filters fields inside the active Details tab; empty fields are hidden, whole cards
  // stay visible while any child matches. Collapsed cards are temporarily expanded during search.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const query = search.trim().toLowerCase();
    const cards = Array.from(root.querySelectorAll<HTMLElement>('.insp-card:not(.insp-empty)'));
    root.querySelectorAll<HTMLElement>('.insp-search-hidden').forEach((el) => {
      el.classList.remove('insp-search-hidden');
    });
    root.querySelectorAll<HTMLElement>('.insp-card.is-search-open').forEach((el) => {
      el.classList.remove('is-search-open');
    });
    if (!query) {
      setNoMatches(false);
      root.querySelectorAll<HTMLElement>('.insp-empty').forEach((el) => {
        el.classList.remove('insp-search-hidden');
      });
      return;
    }
    let anyVisible = false;
    for (const card of cards) {
      if (card.closest('[hidden]')) continue;
      card.classList.add('is-search-open');
      const head = card.querySelector<HTMLElement>('.insp-card-head');
      const headerMatches = (head?.textContent ?? '').toLowerCase().includes(query);
      const units = Array.from(
        card.querySelectorAll<HTMLElement>(
          'label.field, div.field, div.duration-field, p.field-hint, p.lock-banner, div.action-row, p.pending-beats',
        ),
      );
      let anyUnit = false;
      for (const unit of units) {
        if (unit.closest('.insp-empty')) continue;
        const meta = Array.from(
          unit.querySelectorAll<HTMLElement>('[aria-label],[placeholder],[title]'),
        )
          .map(
            (el) =>
              `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('title') ?? ''}`,
          )
          .join(' ');
        const text = `${unit.textContent ?? ''} ${meta}`.toLowerCase();
        const match = headerMatches || text.includes(query);
        unit.classList.toggle('insp-search-hidden', !match);
        if (match) anyUnit = true;
      }
      card.querySelectorAll<HTMLElement>('.field-grid').forEach((grid) => {
        const children = Array.from(grid.querySelectorAll<HTMLElement>(':scope > *'));
        const anyChildVisible = children.some(
          (child) =>
            !child.classList.contains('insp-search-hidden') &&
            !child.classList.contains('is-search-open') &&
            !child.closest('.insp-search-hidden'),
        );
        grid.classList.toggle('insp-search-hidden', !anyChildVisible && !headerMatches);
      });
      const showCard = headerMatches || anyUnit;
      card.classList.toggle('insp-search-hidden', !showCard);
      if (showCard) anyVisible = true;
    }
    root.querySelectorAll<HTMLElement>('.insp-empty').forEach((el) => {
      el.classList.add('insp-search-hidden');
    });
    setNoMatches(!anyVisible);
  }, [search, tab, selection, project]);

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next: InspectorTab =
      event.key === 'Home'
        ? 'element'
        : event.key === 'End'
          ? 'project'
          : tab === 'element'
            ? 'project'
            : 'element';
    setTab(next);
    window.requestAnimationFrame(() => {
      document.getElementById(next === 'element' ? 'insp-tab-element' : 'insp-tab-project')?.focus();
    });
  }

  return (
    <aside className="inspector" aria-label={tr("属性面板")}>
      <div className="inspector-head">
        <div className="inspector-title-row">
          <h2>{tr("属性")}</h2>
          <span className="inspector-sub">{tr("实时生效 · Ctrl+Z 撤销")}</span>
        </div>
        <div className="insp-search">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="4.2" stroke="currentColor" strokeWidth="1.4" />
            <path d="m10.2 10.2 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={tr("搜索属性")}
            placeholder={tr("搜索属性…")}
            spellCheck={false}
          />
          {search ? (
            <button
              type="button"
              className="insp-search-clear"
              onClick={() => setSearch('')}
              aria-label={tr("清除属性搜索")}
              title={tr("清除搜索")}
            >
              ×
            </button>
          ) : null}
        </div>
        <div className="insp-tabs" role="tablist" aria-label={tr("属性面板标签页")}>
          <button
            id="insp-tab-element"
            type="button"
            role="tab"
            className={`insp-tab${tab === 'element' ? ' is-active' : ''}`}
            aria-selected={tab === 'element'}
            aria-controls="insp-panel-element"
            tabIndex={tab === 'element' ? 0 : -1}
            onClick={() => setTab('element')}
            onKeyDown={handleTabKeyDown}
          >
            {tr("元素属性")}
          </button>
          <button
            id="insp-tab-project"
            type="button"
            role="tab"
            className={`insp-tab${tab === 'project' ? ' is-active' : ''}`}
            aria-selected={tab === 'project'}
            aria-controls="insp-panel-project"
            tabIndex={tab === 'project' ? 0 : -1}
            onClick={() => setTab('project')}
            onKeyDown={handleTabKeyDown}
          >
            {tr("项目设置")}
          </button>
        </div>
      </div>
      <div className="inspector-scroll" ref={scrollRef}>
        <div
          id="insp-panel-project"
          role="tabpanel"
          aria-labelledby="insp-tab-project"
          hidden={tab !== 'project'}
        >
          <ProjectSection
            project={project}
            edit={edit}
            onEdit={onEdit}
            notify={notify}
          />
        </div>

        <div
          id="insp-panel-element"
          role="tabpanel"
          aria-labelledby="insp-tab-element"
          hidden={tab !== 'element'}
        >
          {selectedBeat ? (
            <BeatSection
              key={selectedBeat.id}
              project={project}
              beat={selectedBeat}
              index={project.beats.findIndex((b) => b.id === selectedBeat.id)}
              edit={edit}
              onEdit={onEdit}
              onSelect={onSelect}
              notify={notify}
            />
          ) : null}

          {selectedEnv ? (
            <EnvSection
              key={selectedEnv.id}
              project={project}
              env={selectedEnv}
              index={project.environments.findIndex((e) => e.id === selectedEnv.id)}
              edit={edit}
              onEdit={onEdit}
              onSelect={onSelect}
              notify={notify}
            />
          ) : null}

          {selectedPoint ? (
            <PointSection
              key={selectedPoint.id}
              project={project}
              point={selectedPoint}
              index={project.tension.points.findIndex((p) => p.id === selectedPoint.id)}
              total={project.tension.points.length}
              edit={edit}
              onEdit={onEdit}
              onSelect={onSelect}
              notify={notify}
            />
          ) : null}

          {!selectedBeat && !selectedEnv && !selectedPoint ? (
            <section className="insp-card insp-empty" aria-label={tr("操作提示")}>
              <h3>{tr("从画布开始设计")}</h3>
              <ul className="tips">
                <li>
                  <strong>{tr("选")}</strong>{tr("：点击 BEAT、环境带或曲线圆点。")}
                </li>
                <li>
                  <strong>{tr("拖")}</strong>{tr("：拖分段边界改时长，拖圆点改时间与")}{displayMetricLabel(getActiveLanguage(), project.tension.label)}。
                </li>
                <li>
                  <strong>{tr("加")}</strong>{tr("：在曲线区双击添加控制点；选中 BEAT 后按")} <kbd>S</kbd> {tr("在中点拆分。")}
                </li>
                <li>
                  <strong>{tr("吸附")}</strong>{tr("：靠近分段边界、其它控制点或网格时自动吸附，按住")} <kbd>Alt</kbd> {tr("临时关闭。")}
                </li>
                <li>
                  <strong>{tr("修改")}</strong>{tr("：右侧面板可直接输入起止时间与数值；一次拖动或一次输入只占一步撤销。")}
                </li>
              </ul>
            </section>
          ) : null}
        </div>
        <p className="insp-no-results" role="status" hidden={!noMatches}>
          {tr("没有匹配的属性。")}
        </p>
      </div>
    </aside>
  );
}
