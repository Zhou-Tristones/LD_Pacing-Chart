import { useEffect, useRef, type ReactNode } from 'react';
import { tr } from '../i18n';
import {
  SNAP_STEPS,
  TENSION_STYLE_LIMITS,
  isSnapStepMs,
  snapStepLabel,
} from '../layout';
import { setSnapMs, setTensionStyle } from '../model';
import type { EditControls, Project, ProjectUpdater, TensionStyleKey } from '../types';

function formatStyleValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

interface ViewportSliderProps {
  label: string;
  title: string;
  icon: ReactNode;
  value: number;
  limits: { readonly min: number; readonly max: number; readonly step: number };
  edit: EditControls;
  onLive: (value: number) => void;
}

/**
 * Compact UE5-style viewport control: one pointer drag (or one focus→blur
 * keyboard session) is committed as a single undo step.
 */
function ViewportSlider({
  label,
  title,
  icon,
  value,
  limits,
  edit,
  onLive,
}: ViewportSliderProps) {
  const draggingRef = useRef(false);

  useEffect(() => {
    function finishDrag() {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      edit.end();
    }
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
    <label className="viewport-control viewport-slider-control" title={title}>
      <span className="viewport-control-label">
        <span className="viewport-control-icon" aria-hidden="true">
          {icon}
        </span>
        {label}
      </span>
      <input
        type="range"
        className="viewport-slider-input"
        min={limits.min}
        max={limits.max}
        step={limits.step}
        value={value}
        aria-label={label}
        aria-valuetext={formatStyleValue(value)}
        title={title}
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
      <output className="viewport-control-value">{formatStyleValue(value)}</output>
    </label>
  );
}

export interface ViewportToolbarProps {
  project: Project;
  edit: EditControls;
  onEdit: (updater: ProjectUpdater) => void;
  snapLocked: boolean;
  onToggleSnapLocked: () => void;
}

/** UE5-style strip pinned above the viewport for direct canvas display controls. */
export function ViewportToolbar({
  project,
  edit,
  onEdit,
  snapLocked,
  onToggleSnapLocked,
}: ViewportToolbarProps) {
  function liveTensionStyle(key: TensionStyleKey, value: number) {
    edit.live((cur) => setTensionStyle(cur, key, value));
  }

  function changeSnap(raw: string) {
    const value = Number(raw);
    if (!isSnapStepMs(value)) return;
    onEdit((cur) => setSnapMs(cur, value));
  }

  return (
    <div className="viewport-toolbar" role="toolbar" aria-label={tr('视口工具')}>
      <div className="viewport-controls" role="group" aria-label={tr('视口参数')}>
        <ViewportSlider
          label={tr('曲线粗细')}
          title={tr('拖动调整曲线粗细')}
          icon={
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M1.5 10.5c2.2-7 4.3 4.8 6.5-2s4.3 1.8 6.5-3.5" />
            </svg>
          }
          value={project.tension.strokeWidth}
          limits={TENSION_STYLE_LIMITS.strokeWidth}
          edit={edit}
          onLive={(value) => liveTensionStyle('strokeWidth', value)}
        />
        <ViewportSlider
          label={tr('控制点大小')}
          title={tr('拖动调整控制点大小')}
          icon={
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
              <path d="M1.5 13h13M8 2v11" />
              <circle cx="8" cy="8" r="3.1" fill="currentColor" stroke="none" />
            </svg>
          }
          value={project.tension.pointRadius}
          limits={TENSION_STYLE_LIMITS.pointRadius}
          edit={edit}
          onLive={(value) => liveTensionStyle('pointRadius', value)}
        />
        <div className="viewport-control viewport-snap-control">
          <span className="viewport-control-label" title={tr('时间与边界吸附步长')}>
            <span className="viewport-control-icon" aria-hidden="true">
              <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2.5 2.5h11v11h-11zM2.5 8h11M8 2.5v11" />
                <circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none" />
              </svg>
            </span>
            {tr('吸附步长')}
          </span>
          <span className="viewport-snap-select-wrap">
            <select
              className="viewport-snap-select"
              value={project.snapMs}
              onChange={(e) => changeSnap(e.target.value)}
              aria-label={tr('吸附步长')}
              title={tr('时间与边界吸附步长')}
            >
              {SNAP_STEPS.map((step) => (
                <option key={step} value={step}>
                  {snapStepLabel(step)}
                </option>
              ))}
            </select>
          </span>
          <button
            type="button"
            className="snap-lock-button"
            aria-pressed={snapLocked}
            aria-label={tr('锁定吸附')}
            title={
              snapLocked
                ? tr('吸附已锁定：拖动时自动吸附到固定步长与邻近目标，无需按住 Alt')
                : tr('吸附未锁定：自由拖动；按住 Alt 可临时吸附')
            }
            onClick={onToggleSnapLocked}
          >
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3.5" y="7" width="9" height="6.5" rx="1.3" />
              {snapLocked ? (
                <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
              ) : (
                <path d="M5.5 7V5.2a2.5 2.5 0 0 1 4.7-1.2" />
              )}
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
