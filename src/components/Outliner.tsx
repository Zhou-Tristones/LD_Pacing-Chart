import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime } from '../format';
import { displayMetricLabel, translate, type Language, type Translate } from '../i18n';
import { beatFill, envFill } from '../layout';
import { isPointLocked } from '../ownership';
import { formatTensionValue } from '../tension';
import type { BeatKind, Project, Selection } from '../types';

interface OutlinerProps {
  project: Project;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  language?: Language;
}

const BEAT_KIND_LABELS: Record<BeatKind, string> = {
  traversal: '移动区间',
  combat: '战斗区间',
  custom: '自定义区间',
  undecided: '待定区间',
};

function matches(query: string, values: Array<string | number | undefined>): boolean {
  if (!query) return true;
  return values.some((value) => String(value ?? '').toLowerCase().includes(query));
}

/**
 * UE5-inspired outliner: one compact, searchable tree for environments, beats and control
 * points. Selection is shared with the canvas and the details panel.
 */
export function Outliner({ project, selection, onSelect, language = 'zh' }: OutlinerProps) {
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const normalized = query.trim().toLowerCase();
  const t: Translate = (key, vars) => translate(language, key, vars);
  const beatKindLabel = (kind: BeatKind) => t(BEAT_KIND_LABELS[kind]);

  const environments = useMemo(
    () =>
      project.environments
        .map((env, index) => ({ env, index }))
        .filter(({ env, index }) =>
          matches(normalized, [
            t('环境带 ENV {i}', { i: index + 1 }),
            env.kind === 'undecided' ? t('待定区间') : t('环境带'),
            env.label,
            formatTime(env.startMs),
            formatTime(env.endMs),
          ]),
        ),
    [project.environments, normalized, language],
  );
  const beats = useMemo(
    () =>
      project.beats
        .map((beat, index) => ({ beat, index }))
        .filter(({ beat, index }) =>
          matches(normalized, [
            `BEAT ${index + 1}`,
            BEAT_KIND_LABELS[beat.kind],
            beatKindLabel(beat.kind),
            beat.label,
            beat.locked ? `${t('已锁定')} ${t('锁定')}` : t('未锁定'),
            formatTime(beat.startMs),
            formatTime(beat.endMs),
          ]),
        ),
    [project.beats, normalized, language],
  );
  const points = useMemo(
    () =>
      project.tension.points
        .map((point, index) => ({ point, index }))
        .filter(({ point, index }) =>
          matches(normalized, [
            `控制点 ${index + 1}`,
            t('控制点 {i}', { i: index + 1 }),
            t('控制点 {i}', { i: String(index + 1).padStart(2, '0') }),
            point.label,
            formatTime(point.t),
            formatTensionValue(point.v),
            point.event,
          ]),
        ),
    [project.tension.points, normalized, language],
  );
  const totalShown = environments.length + beats.length + points.length;

  useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const selected = root.querySelector<HTMLElement>('[data-outliner-selected="true"]');
    selected?.scrollIntoView({ block: 'nearest' });
  }, [selection, project]);

  return (
    <aside className="outliner" aria-label={t('关卡大纲')} ref={listRef}>
      <div className="panel-head outliner-head">
        <div>
          <span className="panel-kicker">OUTLINER</span>
          <h2>{t('关卡大纲')}</h2>
        </div>
        <span className="outliner-total" title={t('环境带、BEAT 与控制点总数')}>
          {project.environments.length + project.beats.length + project.tension.points.length}
        </span>
      </div>

      <div className="outliner-search">
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
          <circle cx="7" cy="7" r="4.2" stroke="currentColor" strokeWidth="1.4" />
          <path d="m10.2 10.2 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t('搜索大纲')}
          placeholder={t('搜索大纲…')}
          spellCheck={false}
        />
        {query ? (
          <button
            type="button"
            className="outliner-search-clear"
            onClick={() => setQuery('')}
            aria-label={t('清除大纲搜索')}
            title={t('清除搜索')}
          >
            ×
          </button>
        ) : null}
      </div>

      <div className="outliner-scroll">
        {totalShown === 0 ? <p className="outliner-empty">{t('没有匹配的大纲项。')}</p> : null}

        <details className="outliner-group" open>
          <summary>
            <span className="outliner-group-name">
              <span className="outliner-group-mark is-env" aria-hidden="true" />
              {t('环境带')}
            </span>
            <span className="outliner-group-count">{environments.length}</span>
          </summary>
          <ul className="outliner-list">
            {environments.map(({ env, index }) => {
              const active = selection?.type === 'env' && selection.id === env.id;
              const undecided = env.kind === 'undecided';
              const hasLabel = Boolean(env.label?.trim());
              return (
                <li key={env.id}>
                  <button
                    type="button"
                    className={`outliner-row${active ? ' is-selected' : ''}`}
                    data-outliner-type="env"
                    data-outliner-id={env.id}
                    data-outliner-selected={active ? 'true' : 'false'}
                    aria-pressed={active}
                    onClick={() => onSelect({ type: 'env', id: env.id })}
                    title={`${env.label || t('未命名')} · ${formatTime(env.startMs)} – ${formatTime(env.endMs)}`}
                  >
                    <span
                      className={`outliner-swatch${undecided ? ' is-hatch' : ''}`}
                      style={undecided ? undefined : { background: envFill(env) }}
                      aria-hidden="true"
                    />
                    <span className="outliner-row-main">
                      <span className="outliner-row-title">
                        <span className="outliner-index">{String(index + 1).padStart(2, '0')}</span>
                        <span className={`outliner-row-name${hasLabel ? ' is-labeled' : ''}`}>
                          {env.label || t('未命名')}
                        </span>
                        {undecided ? <span className="outliner-badge">{t('待定')}</span> : null}
                      </span>
                      <span className="outliner-row-meta">
                        {formatTime(env.startMs)} – {formatTime(env.endMs)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>

        <details className="outliner-group" open>
          <summary>
            <span className="outliner-group-name">
              <span className="outliner-group-mark is-beat" aria-hidden="true" />
              {t('BEAT 区间')}
            </span>
            <span className="outliner-group-count">{beats.length}</span>
          </summary>
          <ul className="outliner-list">
            {beats.map(({ beat, index }) => {
              const active = selection?.type === 'beat' && selection.id === beat.id;
              const undecided = beat.kind === 'undecided';
              const hasLabel = Boolean(beat.label?.trim());
              return (
                <li key={beat.id}>
                  <button
                    type="button"
                    className={`outliner-row${active ? ' is-selected' : ''}`}
                    data-outliner-type="beat"
                    data-outliner-id={beat.id}
                    data-outliner-selected={active ? 'true' : 'false'}
                    aria-pressed={active}
                    onClick={() => onSelect({ type: 'beat', id: beat.id })}
                    title={`${beat.label || beatKindLabel(beat.kind)} · ${formatTime(beat.startMs)} – ${formatTime(beat.endMs)}`}
                  >
                    <span
                      className={`outliner-swatch${undecided ? ' is-hatch' : ''}`}
                      style={undecided ? undefined : { background: beatFill(beat) }}
                      aria-hidden="true"
                    />
                    <span className="outliner-row-main">
                      <span className="outliner-row-title">
                        <span className="outliner-index">{String(index + 1).padStart(2, '0')}</span>
                        <span className={`outliner-row-name${hasLabel ? ' is-labeled' : ''}`}>
                          {beat.label || beatKindLabel(beat.kind)}
                        </span>
                        {beat.locked ? (
                          <span className="outliner-lock" title={t('已锁定')} aria-label={t('已锁定')}>
                            <svg viewBox="0 0 16 16" width="11" height="11" fill="none" aria-hidden="true">
                              <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
                              <path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          </span>
                        ) : null}
                      </span>
                      <span className="outliner-row-meta">
                        {formatTime(beat.startMs)} – {formatTime(beat.endMs)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>

        <details className="outliner-group" open>
          <summary>
            <span className="outliner-group-name">
              <span className="outliner-group-mark is-point" aria-hidden="true" />
              {t('控制点')}
            </span>
            <span className="outliner-group-count">{points.length}</span>
          </summary>
          <ul className="outliner-list">
            {points.map(({ point, index }) => {
              const active = selection?.type === 'point' && selection.id === point.id;
              const pointIndex = String(index + 1).padStart(2, '0');
              const hasLabel = Boolean(point.label?.trim());
              const pointName = point.label || t('控制点 {i}', { i: pointIndex });
              const metricName = displayMetricLabel(language, project.tension.label);
              const pointTitle = [
                hasLabel ? pointIndex : null,
                pointName,
                formatTime(point.t),
                `${metricName} ${formatTensionValue(point.v)}`,
                point.event,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <li key={point.id}>
                  <button
                    type="button"
                    className={`outliner-row outliner-row-point${active ? ' is-selected' : ''}`}
                    data-outliner-type="point"
                    data-outliner-id={point.id}
                    data-outliner-selected={active ? 'true' : 'false'}
                    aria-pressed={active}
                    onClick={() => onSelect({ type: 'point', id: point.id })}
                    title={pointTitle}
                  >
                    <span className="outliner-point-mark" aria-hidden="true">
                      <i />
                    </span>
                    <span className="outliner-row-main">
                      <span className="outliner-row-title">
                        <span className={`outliner-row-name${hasLabel ? ' is-labeled' : ''}`}>
                          {pointName}
                        </span>
                        {isPointLocked(project, point) ? (
                          <span className="outliner-lock" title={t('所属区间已锁定')} aria-label={t('所属区间已锁定')}>
                            <svg viewBox="0 0 16 16" width="11" height="11" fill="none" aria-hidden="true">
                              <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
                              <path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          </span>
                        ) : null}
                      </span>
                      <span className="outliner-row-meta">
                        {formatTime(point.t)} · {displayMetricLabel(language, project.tension.label)} {formatTensionValue(point.v)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      </div>
    </aside>
  );
}
