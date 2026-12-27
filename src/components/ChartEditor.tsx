import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { clamp, formatTime } from '../format';
import {
  COLORS,
  ENEMY_CARD_PAD_Y,
  ENEMY_CARD_ROW_HEIGHT,
  FONT_FAMILY,
  computeLayout,
  envTimeToX,
  envXToTime,
  findBeatIndexAt,
  findEnvIndexAt,
  magnetToleranceMs,
  tensionToY,
  timeToX,
  xToTime,
  yToTension,
  type Layout,
} from '../layout';
import {
  addTensionPoint,
  createPendingBeatByDrag,
  extendDurationWithPendingBeat,
  moveBeatBoundary,
  moveEnemyTagTo,
  moveEnvBoundary,
  moveLockedBeat,
  moveTensionPoint,
  removeCollapsedUndecidedBeats,
  snapEndExtensionMs,
  snapTimeMs,
} from '../model';
import { isPointLocked, isTimeInLockedBeat } from '../ownership';
import { snapEnabledForDrag } from '../snapLock';
import type { EditControls, Notify, Project, Selection, TensionPoint } from '../types';
import { ChartVisuals, enemyCardLayouts, type EnemyCardLayout } from './ChartVisuals';
import type { ChartTone } from '../chartTone';
import { translate, type Language } from '../i18n';
import {
  POINT_HOVER_DELAY_MS,
  estimateTextWidth,
  formatPointDragTip,
  formatPointEventTooltip,
  formatPointMetricTooltip,
  wrapTooltipText,
} from '../tooltip';

export interface ChartEditorProps {
  project: Project;
  selection: Selection;
  edit: EditControls;
  /** Immediate, undoable edit (used for double-click adding a control point). */
  onEdit: (updater: Project | ((current: Project) => Project)) => void;
  onSelect: (selection: Selection) => void;
  notify: Notify;
  /** A plain click (no drag) on an enemy row reveals that enemy's preset in the dock. */
  onPickEnemy?: (name: string) => void;
  /** Canvas palette, following the editor theme while exports stay light. */
  tone?: ChartTone;
  language?: Language;
  /** Sticky snapping preference; when unlocked, Alt temporarily re-enables snapping. */
  snapLocked?: boolean;
}

type DragState =
  | { kind: 'beat-boundary'; boundaryIndex: number; base: Project; pointerId: number }
  | { kind: 'env-boundary'; boundaryIndex: number; base: Project; pointerId: number }
  | {
      kind: 'duration-extend';
      base: Project;
      pointerId: number;
      pendingBeatId: string | null;
    }
  | {
      kind: 'pending-create';
      boundaryIndex: number;
      base: Project;
      pointerId: number;
      anchorMs: number;
      pendingBeatId: string | null;
    }
  | {
      kind: 'beat-move';
      beatId: string;
      base: Project;
      pointerId: number;
      anchorTimeMs: number;
    }
  | { kind: 'point'; pointId: string; base: Project; pointerId: number }
  | {
      kind: 'enemy-row';
      beatId: string;
      tagId: string;
      base: Project;
      pointerId: number;
      /** SVG y of the card's top edge; row bands are fixed while the order changes live. */
      cardTop: number;
      rowCount: number;
    };

interface Tip {
  x: number;
  y: number;
  text: string;
}

interface HoverBoundary {
  kind: 'beat' | 'env';
  timeMs: number;
}

interface HoverPoint {
  pointId: string;
}

const POINT_HIT_RADIUS = 17;
/** Extra interaction margin around a control point so small points stay easy to grab. */
const POINT_HIT_PADDING = 4;
const BOUNDARY_HIT_RADIUS = 9;
/** Pointer travel below this distance still counts as a row click rather than a reorder drag. */
const ENEMY_PICK_MOVE_TOLERANCE = 4;
const TIP_PADDING_X = 13;
const POINT_HOVER_EVENT_FONT_SIZE = 15;
const POINT_HOVER_VALUE_FONT_SIZE = 13;
const POINT_HOVER_MAX_EVENT_WIDTH = 340;
const POINT_HOVER_PADDING_X = 14;
const POINT_HOVER_PADDING_Y = 10;
const POINT_HOVER_LINE_HEIGHT = 20;
const POINT_HOVER_VALUE_LINE_HEIGHT = 18;
const POINT_HOVER_GAP = 4;

function pointHitRadius(project: Project): number {
  return Math.max(POINT_HIT_RADIUS, project.tension.pointRadius + POINT_HIT_PADDING);
}

function hitPointAt(x: number, y: number, project: Project, layout: Layout): TensionPoint | null {
  let best: TensionPoint | null = null;
  let bestDist = pointHitRadius(project);
  for (const p of project.tension.points) {
    const px = timeToX(p.t, layout, project.durationMs);
    const py = tensionToY(p.v, layout);
    const d = Math.hypot(px - x, py - y);
    if (d <= bestDist) {
      best = p;
      bestDist = d;
    }
  }
  return best;
}

function hitBeatBoundaryAt(x: number, y: number, project: Project, layout: Layout): number | null {
  if (y < layout.beatTop - 2 || y > layout.baseline + 2) return null;
  let best: number | null = null;
  let bestDist = BOUNDARY_HIT_RADIUS;
  for (let i = 1; i < project.beats.length; i++) {
    const bx = timeToX(project.beats[i].startMs, layout, project.durationMs);
    const d = Math.abs(bx - x);
    if (d <= bestDist) {
      best = i;
      bestDist = d;
    }
  }
  return best;
}

/** The outer right edge of the Beat band extends the level by appending / growing a pending Beat. */
function hitBeatEndBoundaryAt(x: number, y: number, layout: Layout): boolean {
  if (y < layout.beatTop - 2 || y > layout.baseline + 2) return false;
  return Math.abs(x - layout.plotRight) <= BOUNDARY_HIT_RADIUS;
}

function hitEnvBoundaryAt(x: number, y: number, project: Project, layout: Layout): number | null {
  if (y < layout.envTop || y > layout.envTop + layout.envHeight) return null;
  let best: number | null = null;
  let bestDist = BOUNDARY_HIT_RADIUS;
  for (let i = 1; i < project.environments.length; i++) {
    const bx = envTimeToX(project.environments[i].startMs, layout, project.durationMs);
    const d = Math.abs(bx - x);
    if (d <= bestDist) {
      best = i;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Hit-test the enemy cards below the Beats. Any point inside a card selects that card's
 * Beat; points on a row return its index so the row can be dragged to reorder enemies.
 */
function hitEnemyCardAt(
  x: number,
  y: number,
  cards: EnemyCardLayout[],
): { card: EnemyCardLayout; rowIndex: number | null } | null {
  for (const card of cards) {
    if (x < card.x || x > card.x + card.width || y < card.y || y > card.y + card.height) continue;
    const rowsTop = card.y + ENEMY_CARD_PAD_Y;
    const rowsBottom = rowsTop + card.rows.length * ENEMY_CARD_ROW_HEIGHT;
    const rowIndex =
      y >= rowsTop && y < rowsBottom
        ? Math.min(card.rows.length - 1, Math.floor((y - rowsTop) / ENEMY_CARD_ROW_HEIGHT))
        : null;
    return { card, rowIndex };
  }
  return null;
}

/**
 * Hover probes include the outer edges of a band (0 and the total duration) as well as
 * the internal separators, so every visible interval boundary can report its time.
 * Internal Beat separators edit adjacent Beats; the outer Beat end extends the level.
 */
function hitBeatBoundaryTimeAt(x: number, y: number, project: Project, layout: Layout): number | null {
  if (y < layout.beatTop - 2 || y > layout.baseline + 2) return null;
  let best: number | null = null;
  let bestDist = BOUNDARY_HIT_RADIUS;
  const consider = (timeMs: number) => {
    const d = Math.abs(timeToX(timeMs, layout, project.durationMs) - x);
    if (d <= bestDist) {
      best = timeMs;
      bestDist = d;
    }
  };
  for (const beat of project.beats) consider(beat.startMs);
  consider(project.durationMs);
  return best;
}

function hitEnvBoundaryTimeAt(x: number, y: number, project: Project, layout: Layout): number | null {
  if (y < layout.envTop || y > layout.envTop + layout.envHeight) return null;
  let best: number | null = null;
  let bestDist = BOUNDARY_HIT_RADIUS;
  const consider = (timeMs: number) => {
    const d = Math.abs(envTimeToX(timeMs, layout, project.durationMs) - x);
    if (d <= bestDist) {
      best = timeMs;
      bestDist = d;
    }
  };
  for (const env of project.environments) consider(env.startMs);
  consider(project.durationMs);
  return best;
}

/**
 * Interactive chart: visuals + transparent hit zones + selection overlays + drag handling.
 * Pointer hit-testing is coordinate based, so hit zones stay generous and the visuals stay clean.
 */
export function ChartEditor({
  project,
  selection,
  edit,
  onEdit,
  onSelect,
  notify,
  onPickEnemy,
  tone = 'light',
  language = 'zh',
  snapLocked = true,
}: ChartEditorProps) {
  const t = (key: string, vars?: Record<string, string | number>) => translate(language, key, vars);
  const layout = useMemo(() => computeLayout(project), [project]);
  const enemyCards = useMemo(() => enemyCardLayouts(project, layout), [project, layout]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const enemyPickRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    enemyName: string;
    moved: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const [hoverBoundary, setHoverBoundary] = useState<HoverBoundary | null>(null);
  const [hoverPoint, setHoverPoint] = useState<HoverPoint | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const pendingHoverPointRef = useRef<string | null>(null);

  useEffect(() => {
    setHoverBoundary(null);
  }, [project]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  function clearPointHoverTimer() {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    pendingHoverPointRef.current = null;
  }

  function hidePointHover() {
    clearPointHoverTimer();
    setHoverPoint((current) => (current === null ? current : null));
  }

  function schedulePointHover(pointId: string) {
    if (hoverPoint?.pointId === pointId) return;
    if (pendingHoverPointRef.current === pointId && hoverTimerRef.current !== null) return;
    clearPointHoverTimer();
    setHoverPoint(null);
    pendingHoverPointRef.current = pointId;
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      if (pendingHoverPointRef.current !== pointId) return;
      pendingHoverPointRef.current = null;
      setHoverPoint({ pointId });
    }, POINT_HOVER_DELAY_MS);
  }

  function updateHoverBoundary(next: HoverBoundary | null) {
    setHoverBoundary((current) => {
      if (current === next) return current;
      if (current && next && current.kind === next.kind && current.timeMs === next.timeMs) return current;
      return next;
    });
  }

  function clientToSvg(clientX: number, clientY: number): { x: number; y: number } | null {
    const svg = svgRef.current;
    if (!svg) return null;
    try {
      const ctm = svg.getScreenCTM();
      if (ctm) {
        const point = svg.createSVGPoint();
        point.x = clientX;
        point.y = clientY;
        const mapped = point.matrixTransform(ctm.inverse());
        return { x: mapped.x, y: mapped.y };
      }
    } catch {
      // fall through to the bounding-rect approximation
    }
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * layout.width,
      y: ((clientY - rect.top) / rect.height) * layout.height,
    };
  }

  function beginDrag(state: DragState, e: ReactPointerEvent<SVGSVGElement>) {
    dragRef.current = state;
    setDragging(true);
    updateHoverBoundary(null);
    edit.begin();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture is best-effort (older browsers / synthetic events).
    }
  }

  function handlePointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (dragRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Selecting another element or starting a drag can unmount the focused inspector field
    // (each section is keyed by its element id). Commit that field's draft to the element it
    // belongs to before the selection changes, so an unsubmitted edit is never dropped.
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      (active as HTMLElement).blur();
    }
    const p = clientToSvg(e.clientX, e.clientY);
    if (!p) return;
    enemyPickRef.current = null;
    updateHoverBoundary(null);
    hidePointHover();

    const point = hitPointAt(p.x, p.y, project, layout);
    if (point) {
      onSelect({ type: 'point', id: point.id });
      if (!isPointLocked(project, point)) {
        beginDrag({ kind: 'point', pointId: point.id, base: project, pointerId: e.pointerId }, e);
      }
      e.preventDefault();
      return;
    }

    const beatBoundary = hitBeatBoundaryAt(p.x, p.y, project, layout);
    if (beatBoundary !== null) {
      // Grabbing a shared boundary edits the interval to its left; bring that interval's
      // properties forward so the inspector always describes the object being adjusted.
      const leftBeat = project.beats[beatBoundary - 1];
      const rightBeat = project.beats[beatBoundary];
      onSelect({ type: 'beat', id: leftBeat.id });
      if (e.shiftKey && leftBeat.kind !== 'undecided' && rightBeat.kind !== 'undecided') {
        beginDrag(
          {
            kind: 'pending-create',
            boundaryIndex: beatBoundary,
            base: project,
            pointerId: e.pointerId,
            anchorMs: rightBeat.startMs,
            pendingBeatId: null,
          },
          e,
        );
      } else if (!leftBeat.locked && !rightBeat.locked) {
        beginDrag({ kind: 'beat-boundary', boundaryIndex: beatBoundary, base: project, pointerId: e.pointerId }, e);
      }
      e.preventDefault();
      return;
    }

    if (hitBeatEndBoundaryAt(p.x, p.y, layout)) {
      const lastBeat = project.beats[project.beats.length - 1];
      if (lastBeat) {
        onSelect({ type: 'beat', id: lastBeat.id });
        beginDrag(
          { kind: 'duration-extend', base: project, pointerId: e.pointerId, pendingBeatId: null },
          e,
        );
        e.preventDefault();
        return;
      }
    }

    const envBoundary = hitEnvBoundaryAt(p.x, p.y, project, layout);
    if (envBoundary !== null) {
      onSelect({ type: 'env', id: project.environments[envBoundary - 1].id });
      beginDrag({ kind: 'env-boundary', boundaryIndex: envBoundary, base: project, pointerId: e.pointerId }, e);
      e.preventDefault();
      return;
    }

    // Click on the environment band selects an environment segment.
    if (
      p.x >= layout.envX - 4 &&
      p.x <= layout.envX + layout.envWidth + 4 &&
      p.y >= layout.envTop - 2 &&
      p.y <= layout.envTop + layout.envHeight + 2
    ) {
      const t = clamp(envXToTime(p.x, layout, project.durationMs), 0, project.durationMs);
      const idx = findEnvIndexAt(project.environments, t);
      if (idx >= 0) {
        onSelect({ type: 'env', id: project.environments[idx].id });
        return;
      }
    }

    // Enemy cards below the Beats: click selects the card's Beat, dragging a row reorders enemies.
    const cardHit = hitEnemyCardAt(p.x, p.y, enemyCards);
    if (cardHit) {
      const beat = cardHit.card.beat;
      onSelect({ type: 'beat', id: beat.id });
      if (cardHit.rowIndex !== null) {
        const row = cardHit.card.rows[cardHit.rowIndex];
        enemyPickRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          enemyName: row.enemy.name,
          moved: false,
        };
        if (!beat.locked && cardHit.card.rows.length > 1) {
          beginDrag(
            {
              kind: 'enemy-row',
              beatId: beat.id,
              tagId: row.enemy.id,
              base: project,
              pointerId: e.pointerId,
              cardTop: cardHit.card.y,
              rowCount: cardHit.card.rows.length,
            },
            e,
          );
          e.preventDefault();
        }
      }
      return;
    }

    // Beat body selects the beat under the pointer.
    if (
      p.x >= layout.plotLeft - 4 &&
      p.x <= layout.plotRight + 4 &&
      p.y >= layout.beatTop - 6 &&
      p.y <= layout.height - 18
    ) {
      const t = clamp(xToTime(p.x, layout, project.durationMs), 0, project.durationMs);
      const idx = findBeatIndexAt(project.beats, t);
      if (idx >= 0) {
        const beat = project.beats[idx];
        onSelect({ type: 'beat', id: beat.id });
        if (beat.locked) {
          beginDrag(
            {
              kind: 'beat-move',
              beatId: beat.id,
              base: project,
              pointerId: e.pointerId,
              anchorTimeMs: t,
            },
            e,
          );
        }
        return;
      }
    }

    onSelect(null);
  }

  function handlePointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const enemyPick = enemyPickRef.current;
    if (enemyPick && enemyPick.pointerId === e.pointerId && !enemyPick.moved) {
      const dx = e.clientX - enemyPick.startX;
      const dy = e.clientY - enemyPick.startY;
      if (dx * dx + dy * dy > ENEMY_PICK_MOVE_TOLERANCE * ENEMY_PICK_MOVE_TOLERANCE) {
        enemyPick.moved = true;
      }
    }
    const drag = dragRef.current;
    if (!drag) {
      if (e.pointerType === 'touch') {
        hidePointHover();
        updateHoverBoundary(null);
        return;
      }
      const p = clientToSvg(e.clientX, e.clientY);
      if (!p) {
        hidePointHover();
        updateHoverBoundary(null);
        return;
      }
      // Points win over the boundary hit zones, matching pointer-down behaviour.
      const hoveredPoint = hitPointAt(p.x, p.y, project, layout);
      if (hoveredPoint) {
        updateHoverBoundary(null);
        schedulePointHover(hoveredPoint.id);
        return;
      }
      hidePointHover();
      const beatTime = hitBeatBoundaryTimeAt(p.x, p.y, project, layout);
      if (beatTime !== null) {
        updateHoverBoundary({ kind: 'beat', timeMs: beatTime });
        return;
      }
      const envTime = hitEnvBoundaryTimeAt(p.x, p.y, project, layout);
      if (envTime !== null) {
        updateHoverBoundary({ kind: 'env', timeMs: envTime });
        return;
      }
      updateHoverBoundary(null);
      return;
    }
    if (drag.pointerId !== e.pointerId) return;
    const p = clientToSvg(e.clientX, e.clientY);
    if (!p) return;
    const { base } = drag;
    const snapping = snapEnabledForDrag(snapLocked, e.altKey);

    if (drag.kind === 'enemy-row') {
      const baseBeat = base.beats.find((b) => b.id === drag.beatId);
      const tag = baseBeat?.enemies.find((e) => e.id === drag.tagId);
      if (!baseBeat || !tag) return;
      const targetIndex = clamp(
        Math.floor((p.y - (drag.cardTop + ENEMY_CARD_PAD_Y)) / ENEMY_CARD_ROW_HEIGHT),
        0,
        drag.rowCount - 1,
      );
      edit.live(moveEnemyTagTo(base, drag.beatId, drag.tagId, targetIndex));
      setTip({ x: p.x, y: p.y, text: `${tag.name} · ${targetIndex + 1}/${drag.rowCount}` });
      return;
    }

    if (drag.kind === 'pending-create') {
      const raw = xToTime(p.x, layout, base.durationMs);
      let target: number;
      if (e.altKey) {
        const direction = raw >= drag.anchorMs ? 1 : -1;
        const steps = Math.round(Math.abs(raw - drag.anchorMs) / base.snapMs);
        target = drag.anchorMs + direction * steps * base.snapMs;
      } else if (snapping) {
        const snapped = snapTimeMs(raw, base);
        target =
          raw >= drag.anchorMs
            ? Math.max(drag.anchorMs, snapped)
            : Math.min(drag.anchorMs, snapped);
      } else {
        const rounded = Math.round(clamp(raw, 0, base.durationMs));
        target =
          raw >= drag.anchorMs
            ? Math.max(drag.anchorMs, rounded)
            : Math.min(drag.anchorMs, rounded);
      }
      const preview = createPendingBeatByDrag(base, drag.boundaryIndex, target);
      drag.pendingBeatId = preview.pendingBeatId;
      edit.live(preview.project);
      const pending = preview.pendingBeatId
        ? preview.project.beats.find((beat) => beat.id === preview.pendingBeatId) ?? null
        : null;
      if (!pending) {
        setTip(null);
        return;
      }
      const edge = pending.startMs === drag.anchorMs ? pending.endMs : pending.startMs;
      setTip({ x: timeToX(edge, layout, base.durationMs), y: p.y, text: formatTime(edge) });
      return;
    }

    if (drag.kind === 'duration-extend') {
      const raw = xToTime(p.x, layout, base.durationMs);
      const target = snapping
        ? snapEndExtensionMs(base, raw)
        : Math.max(base.durationMs, Math.round(raw));
      const preview = target > base.durationMs ? extendDurationWithPendingBeat(base, target) : base;
      edit.live(preview);
      drag.pendingBeatId =
        target > base.durationMs && preview.beats.length > 0
          ? preview.beats[preview.beats.length - 1].id
          : null;
      setTip({ x: layout.plotRight, y: p.y, text: formatTime(target) });
      return;
    }

    if (drag.kind === 'beat-move') {
      const baseBeat = base.beats.find((b) => b.id === drag.beatId);
      if (!baseBeat) return;
      const rawStart = baseBeat.startMs + (xToTime(p.x, layout, base.durationMs) - drag.anchorTimeMs);
      const snappedStart = snapping
        ? snapTimeMs(rawStart, base, {
            magnet: true,
            toleranceMs: magnetToleranceMs(base, 10),
            excludeBeatId: baseBeat.id,
            // Locked Beats may enter or continue through the trailing extension zone;
            // moveLockedBeat rejects or caps any movement that cannot be absorbed.
            maxTimeMs: Number.POSITIVE_INFINITY,
          })
        : Math.round(rawStart);
      const preview = moveLockedBeat(base, drag.beatId, snappedStart - baseBeat.startMs);
      const moved = preview.beats.find((b) => b.id === drag.beatId);
      if (!moved) return;
      edit.live(preview);
      setTip({
        // The live preview may already extend total duration; map the guide line against
        // the preview timeline so it never drifts outside the plot's right edge.
        x: timeToX(moved.startMs, layout, preview.durationMs),
        y: p.y,
        text: `${formatTime(moved.startMs)} – ${formatTime(moved.endMs)}`,
      });
      return;
    }

    if (drag.kind === 'beat-boundary') {
      const raw = xToTime(p.x, layout, base.durationMs);
      const snap = snapping
        ? snapTimeMs(raw, base, {
            magnet: true,
            toleranceMs: magnetToleranceMs(base, 10),
            excludeBeatBoundaryIndex: drag.boundaryIndex,
          })
        : Math.round(clamp(raw, 0, base.durationMs));
      const preview = moveBeatBoundary(base, drag.boundaryIndex, snap, false);
      const t = preview.beats[drag.boundaryIndex - 1].endMs;
      edit.live((cur) => moveBeatBoundary(cur, drag.boundaryIndex, snap, false));
      setTip({ x: timeToX(t, layout, base.durationMs), y: p.y, text: formatTime(t) });
      return;
    }

    if (drag.kind === 'env-boundary') {
      const raw = envXToTime(p.x, layout, base.durationMs);
      const snap = snapping
        ? snapTimeMs(raw, base, {
            magnet: true,
            toleranceMs: magnetToleranceMs(base, 10),
            excludeEnvBoundaryIndex: drag.boundaryIndex,
          })
        : Math.round(clamp(raw, 0, base.durationMs));
      const preview = moveEnvBoundary(base, drag.boundaryIndex, snap);
      const t = preview.environments[drag.boundaryIndex - 1].endMs;
      edit.live((cur) => moveEnvBoundary(cur, drag.boundaryIndex, snap));
      setTip({ x: envTimeToX(t, layout, base.durationMs), y: p.y, text: formatTime(t) });
      return;
    }

    const basePoint = base.tension.points.find((pt) => pt.id === drag.pointId);
    if (!basePoint) return;
    const raw = xToTime(p.x, layout, base.durationMs);
    const snap = snapping
      ? snapTimeMs(raw, base, {
          magnet: true,
          toleranceMs: magnetToleranceMs(base, 8),
          excludePointId: drag.pointId,
        })
      : Math.round(clamp(raw, 0, base.durationMs));
    const v = yToTension(p.y, layout);
    const preview = moveTensionPoint(base, drag.pointId, snap, v);
    const moved = preview.tension.points.find((pt) => pt.id === drag.pointId);
    if (!moved) return;
    edit.live((cur) => moveTensionPoint(cur, drag.pointId, snap, v));
    setTip({
      x: timeToX(moved.t, layout, base.durationMs),
      y: tensionToY(moved.v, layout),
      text: formatPointDragTip(moved.t, base.tension.label, basePoint.v, moved.v, language),
    });
  }

  function finishPointer(e: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) {
    const enemyPick = enemyPickRef.current;
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      // Single-row and locked cards never start a drag; resolve their row clicks here.
      if (enemyPick && enemyPick.pointerId === e.pointerId) {
        enemyPickRef.current = null;
        if (!cancelled && !enemyPick.moved) onPickEnemy?.(enemyPick.enemyName);
      }
      return;
    }
    dragRef.current = null;
    enemyPickRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (cancelled) {
      edit.cancel();
    } else {
      if (drag.kind === 'beat-boundary') {
        const left = project.beats[drag.boundaryIndex - 1];
        const right = project.beats[drag.boundaryIndex];
        const leftCollapsed = left?.kind === 'undecided' && left.endMs <= left.startMs;
        const rightCollapsed = right?.kind === 'undecided' && right.endMs <= right.startMs;
        edit.live((cur) => removeCollapsedUndecidedBeats(cur));
        if (leftCollapsed && right && !rightCollapsed) {
          onSelect({ type: 'beat', id: right.id });
        } else if (rightCollapsed && left && !leftCollapsed) {
          onSelect({ type: 'beat', id: left.id });
        }
      } else if (drag.kind === 'pending-create' && drag.pendingBeatId) {
        const pending = project.beats.find((beat) => beat.id === drag.pendingBeatId);
        if (pending) onSelect({ type: 'beat', id: pending.id });
      } else if (drag.kind === 'duration-extend' && drag.pendingBeatId) {
        const pending = project.beats.find((beat) => beat.id === drag.pendingBeatId);
        if (pending) onSelect({ type: 'beat', id: pending.id });
      }
      edit.end();
    }
    if (!cancelled && drag.kind === 'enemy-row' && enemyPick && enemyPick.pointerId === e.pointerId && !enemyPick.moved) {
      onPickEnemy?.(enemyPick.enemyName);
    }
    setDragging(false);
    setTip(null);
    if (!cancelled) {
      const p = clientToSvg(e.clientX, e.clientY);
      if (p) {
        const hoveredPoint = hitPointAt(p.x, p.y, project, layout);
        if (hoveredPoint) schedulePointHover(hoveredPoint.id);
      }
    }
  }

  function handleDoubleClick(e: ReactMouseEvent<SVGSVGElement>) {
    const p = clientToSvg(e.clientX, e.clientY);
    if (!p) return;
    if (hitPointAt(p.x, p.y, project, layout)) return;
    if (
      p.x < layout.plotLeft ||
      p.x > layout.plotRight ||
      p.y < layout.curveTop - 4 ||
      p.y > layout.curveBottom + 4
    ) {
      return;
    }
    // Accept a double-click anywhere in the tension plot: the new point lands at the
    // clicked time/value. Double-clicking on the curve likewise adds it right on the curve.
    const timeMs = xToTime(p.x, layout, project.durationMs);
    const v = yToTension(p.y, layout);
    if (isTimeInLockedBeat(project, timeMs)) {
      notify(t('该时间处于锁定区间内，不能添加控制点'), 'error');
      return;
    }
    const result = addTensionPoint(project, timeMs, v);
    if (!result) {
      notify(t('控制点太密了：与相邻点至少间隔 0.1 秒'), 'error');
      return;
    }
    onEdit(result.project);
    onSelect({ type: 'point', id: result.pointId });
  }

  const selectedBeat =
    selection?.type === 'beat' ? project.beats.find((b) => b.id === selection.id) ?? null : null;
  const selectedEnv =
    selection?.type === 'env' ? project.environments.find((env) => env.id === selection.id) ?? null : null;
  const selectedPoint =
    selection?.type === 'point' ? project.tension.points.find((pt) => pt.id === selection.id) ?? null : null;
  const drag = dragRef.current;
  const tipFontSize = 15;
  const tipTextWidth = tip ? estimateTextWidth(tip.text, tipFontSize) + TIP_PADDING_X * 2 : 0;
  const tipX = tip ? clamp(tip.x + 14, 8, layout.width - tipTextWidth - 8) : 0;
  const tipY = tip ? clamp(tip.y - 46, 8, layout.height - 36) : 0;
  const hoverText = hoverBoundary ? formatTime(hoverBoundary.timeMs) : '';
  const hoverFontSize = 15;
  const hoverTextWidth = hoverBoundary ? hoverText.length * hoverFontSize * 0.62 + 26 : 0;
  const hoverBoundaryX = hoverBoundary
    ? hoverBoundary.kind === 'env'
      ? envTimeToX(hoverBoundary.timeMs, layout, project.durationMs)
      : timeToX(hoverBoundary.timeMs, layout, project.durationMs)
    : 0;
  const hoverX = hoverBoundary ? clamp(hoverBoundaryX + 14, 8, layout.width - hoverTextWidth - 8) : 0;
  const hoverY = hoverBoundary
    ? hoverBoundary.kind === 'env'
      ? layout.envTop + layout.envHeight + 12
      : layout.beatTop - 44
    : 0;
  const hoverPointInfo = hoverPoint
    ? project.tension.points.find((pt) => pt.id === hoverPoint.pointId) ?? null
    : null;
  const hoverEventLines = hoverPointInfo
    ? wrapTooltipText(
        formatPointEventTooltip(hoverPointInfo.event, language),
        POINT_HOVER_MAX_EVENT_WIDTH,
        POINT_HOVER_EVENT_FONT_SIZE,
      )
    : [];
  const hoverMetricText = hoverPointInfo
    ? formatPointMetricTooltip(project.tension.label, hoverPointInfo.v, language)
    : '';
  const pointHoverWidth =
    Math.max(
      estimateTextWidth(hoverMetricText, POINT_HOVER_VALUE_FONT_SIZE),
      ...hoverEventLines.map((line) => estimateTextWidth(line, POINT_HOVER_EVENT_FONT_SIZE)),
    ) +
    POINT_HOVER_PADDING_X * 2;
  const pointHoverHeight =
    POINT_HOVER_PADDING_Y * 2 +
    hoverEventLines.length * POINT_HOVER_LINE_HEIGHT +
    POINT_HOVER_GAP +
    POINT_HOVER_VALUE_LINE_HEIGHT;
  const pointHoverPx = hoverPointInfo ? timeToX(hoverPointInfo.t, layout, project.durationMs) : 0;
  const pointHoverPy = hoverPointInfo ? tensionToY(hoverPointInfo.v, layout) : 0;
  const pointHoverX = hoverPointInfo
    ? clamp(pointHoverPx + 14, 8, layout.width - pointHoverWidth - 8)
    : 0;
  const pointHoverY = hoverPointInfo
    ? clamp(
        pointHoverPy - pointHoverHeight - 12 >= 8
          ? pointHoverPy - pointHoverHeight - 12
          : pointHoverPy + 16,
        8,
        layout.height - pointHoverHeight - 8,
      )
    : 0;

  return (
    <svg
      ref={svgRef}
      className={`chart-svg${dragging ? ' is-dragging' : ''}`}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width="100%"
      role="img"
      aria-label={t('{title} — 可编辑节奏图', { title: project.title || t('关卡节奏图') })}
      preserveAspectRatio="xMidYMid meet"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onPointerLeave={() => {
        if (!dragRef.current) {
          hidePointHover();
          updateHoverBoundary(null);
        }
      }}
      onLostPointerCapture={(e) => {
        const active = dragRef.current;
        if (active && active.pointerId === e.pointerId) {
          dragRef.current = null;
          enemyPickRef.current = null;
          edit.end();
          setDragging(false);
          setTip(null);
          hidePointHover();
        }
      }}
      onDoubleClick={handleDoubleClick}
    >
      <ChartVisuals project={project} layout={layout} idPrefix="chart" tone={tone} language={language} />

      {/* Enemy row drag handles (editor-only, never exported): hover tint + grab cursor per row */}
      <g data-layer="enemy-row-handles">
        {enemyCards.map((card) =>
          card.rows.map((row, rowIndex) => {
            const beat = card.beat;
            const draggable = !beat.locked && card.rows.length > 1;
            const active = drag?.kind === 'enemy-row' && drag.beatId === beat.id && drag.tagId === row.enemy.id;
            const top = card.y + ENEMY_CARD_PAD_Y + rowIndex * ENEMY_CARD_ROW_HEIGHT;
            return (
              <rect
                key={`enemy-row-handle-${beat.id}-${row.enemy.id}`}
                className={`enemy-row-handle${draggable ? ' is-draggable' : ''}${beat.locked ? ' is-locked' : ''}${active ? ' is-active' : ''}`}
                data-enemy-row-handle={beat.id}
                data-enemy-row-id={row.enemy.id}
                data-draggable={draggable ? 'true' : 'false'}
                x={card.x + 2}
                y={top + 1}
                width={Math.max(0, card.width - 4)}
                height={ENEMY_CARD_ROW_HEIGHT - 2}
                rx={4}
                fill="transparent"
              >
                {draggable ? (
                  <title>{t('拖动调整敌人顺序')}</title>
                ) : beat.locked ? (
                  <title>{t('锁定区间不可调整敌人顺序')}</title>
                ) : null}
              </rect>
            );
          }),
        )}
      </g>

      {/* Boundary hit zones */}
      <g data-layer="hit-zones">
        {project.beats
          .filter((beat) => beat.locked)
          .map((beat) => (
            <rect
              key={`lm-${beat.id}`}
              className="locked-beat-hit"
              data-locked-beat-hit={beat.id}
              x={timeToX(beat.startMs, layout, project.durationMs)}
              y={layout.beatTop}
              width={
                timeToX(beat.endMs, layout, project.durationMs) -
                timeToX(beat.startMs, layout, project.durationMs)
              }
              height={layout.beatHeight}
              fill="transparent"
            />
          ))}
        {project.beats.map((beat, i) =>
          i === 0 ? null : (
            <rect
              key={`bh-${beat.id}`}
              className={`boundary-hit${
                project.beats[i - 1].locked || beat.locked ? ' is-locked' : ''
              }`}
              x={timeToX(beat.startMs, layout, project.durationMs) - BOUNDARY_HIT_RADIUS}
              y={layout.beatTop - 2}
              width={BOUNDARY_HIT_RADIUS * 2}
              height={layout.beatHeight + 4}
              fill="transparent"
            />
          ),
        )}
        <rect
          key="beat-end-boundary"
          className="boundary-hit"
          data-boundary-zone="beat-end"
          x={layout.plotRight - BOUNDARY_HIT_RADIUS}
          y={layout.beatTop - 2}
          width={BOUNDARY_HIT_RADIUS * 2}
          height={layout.beatHeight + 4}
          fill="transparent"
        >
          <title>{t('向右拖动延长关卡总时长，新增部分为待定区间')}</title>
        </rect>
        {project.environments.map((env, i) =>
          i === 0 ? null : (
            <rect
              key={`eh-${env.id}`}
              className="boundary-hit"
              x={envTimeToX(env.startMs, layout, project.durationMs) - BOUNDARY_HIT_RADIUS}
              y={layout.envTop}
              width={BOUNDARY_HIT_RADIUS * 2}
              height={layout.envHeight}
              fill="transparent"
            />
          ),
        )}
        {project.tension.points.map((pt) => (
          <circle
            key={`ph-${pt.id}`}
            className={`point-hit${isPointLocked(project, pt) ? ' is-locked' : ''}`}
            cx={timeToX(pt.t, layout, project.durationMs)}
            cy={tensionToY(pt.v, layout)}
            r={pointHitRadius(project)}
            fill="transparent"
          />
        ))}
      </g>

      {/* Lock badges (editor-only, never exported) */}
      {project.beats.some((beat) => beat.locked) ? (
        <g data-layer="lock-badges" pointerEvents="none">
          {project.beats
            .filter((beat) => beat.locked)
            .map((beat) => {
              const startX = timeToX(beat.startMs, layout, project.durationMs);
              const endX = timeToX(beat.endMs, layout, project.durationMs);
              const x = Math.max(startX + 2, endX - 24);
              const y = layout.beatTop + 8;
              return (
                <g key={`lock-badge-${beat.id}`} data-lock-badge={beat.id} transform={`translate(${x} ${y})`}>
                  <rect width="18" height="18" rx="4" fill="#ffffff" opacity="0.92" stroke={COLORS.accent} strokeWidth="1.2" />
                  <rect x="4" y="8" width="10" height="8" rx="2" fill="none" stroke={COLORS.accent} strokeWidth="1.6" />
                  <path d="M6 8V6a3 3 0 0 1 6 0v2" fill="none" stroke={COLORS.accent} strokeWidth="1.6" strokeLinecap="round" />
                </g>
              );
            })}
        </g>
      ) : null}

      {/* Selection outlines (never exported) */}
      <g data-layer="selection" pointerEvents="none">
        {selectedBeat ? (
          <rect
            x={timeToX(selectedBeat.startMs, layout, project.durationMs)}
            y={layout.beatTop}
            width={timeToX(selectedBeat.endMs, layout, project.durationMs) - timeToX(selectedBeat.startMs, layout, project.durationMs)}
            height={layout.beatHeight}
            fill="none"
            stroke={COLORS.accent}
            strokeWidth={3}
          />
        ) : null}
        {selectedEnv ? (
          <rect
            x={envTimeToX(selectedEnv.startMs, layout, project.durationMs)}
            y={layout.envTop}
            width={envTimeToX(selectedEnv.endMs, layout, project.durationMs) - envTimeToX(selectedEnv.startMs, layout, project.durationMs)}
            height={layout.envHeight}
            fill="none"
            stroke={COLORS.accent}
            strokeWidth={3}
          />
        ) : null}
        {selectedPoint ? (
          <circle
            cx={timeToX(selectedPoint.t, layout, project.durationMs)}
            cy={tensionToY(selectedPoint.v, layout)}
            r={project.tension.pointRadius + 6.5}
            fill="none"
            stroke={COLORS.accent}
            strokeWidth={2.5}
          />
        ) : null}
      </g>

      {/* Alignment guides + floating readout while dragging */}
      {tip && drag ? (
        <g data-layer="drag-guides" pointerEvents="none">
          {drag.kind === 'env-boundary' ? (
            <line
              x1={tip.x}
              y1={layout.envTop - 8}
              x2={tip.x}
              y2={layout.envTop + layout.envHeight + 8}
              stroke={COLORS.accent}
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
          ) : drag.kind === 'enemy-row' ? null : (
            <>
              <line
                x1={tip.x}
                y1={layout.beatTop - 8}
                x2={tip.x}
                y2={layout.baseline + 8}
                stroke={COLORS.accent}
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              {drag.kind === 'point' ? (
                <line
                  x1={layout.plotLeft}
                  y1={tip.y}
                  x2={layout.plotRight}
                  y2={tip.y}
                  stroke={COLORS.accent}
                  strokeWidth={1.2}
                  strokeDasharray="5 4"
                />
              ) : null}
            </>
          )}
          <g transform={`translate(${tipX} ${tipY})`}>
            <rect width={tipTextWidth} height={30} rx={6} fill="#111827" opacity={0.95} />
            <text
              x={tipTextWidth / 2}
              y={15}
              textAnchor="middle"
              dominantBaseline="central"
              fontFamily={FONT_FAMILY}
              fontSize={tipFontSize}
              fontWeight={600}
              fill="#ffffff"
              letterSpacing={0.2}
            >
              {tip.text}
            </text>
          </g>
        </g>
      ) : null}

      {/* Boundary time readout on hover (never exported; ChartVisuals stays unchanged) */}
      {hoverBoundary && !drag ? (
        <g
          data-layer="boundary-hover"
          data-boundary-kind={hoverBoundary.kind}
          data-boundary-time={hoverBoundary.timeMs}
          pointerEvents="none"
        >
          <g transform={`translate(${hoverX} ${hoverY})`}>
            <rect width={hoverTextWidth} height={30} rx={6} fill="#111827" opacity={0.95} />
            <text
              x={hoverTextWidth / 2}
              y={15}
              textAnchor="middle"
              dominantBaseline="central"
              fontFamily={FONT_FAMILY}
              fontSize={hoverFontSize}
              fontWeight={600}
              fill="#ffffff"
              letterSpacing={0.2}
            >
              {hoverText}
            </text>
          </g>
        </g>
      ) : null}

      {/* Control point details after a short hover, replaced by the drag readout while moving */}
      {hoverPointInfo && !drag ? (
        <g
          data-layer="point-hover"
          data-point-id={hoverPointInfo.id}
          data-point-event={hoverPointInfo.event ?? ''}
          data-point-value={hoverPointInfo.v}
          pointerEvents="none"
        >
          <g transform={`translate(${pointHoverX} ${pointHoverY})`}>
            <rect width={pointHoverWidth} height={pointHoverHeight} rx={8} fill="#111827" opacity={0.96} />
            {hoverEventLines.map((line, i) => (
              <text
                key={`point-event-line-${i}`}
                x={POINT_HOVER_PADDING_X}
                y={POINT_HOVER_PADDING_Y + POINT_HOVER_LINE_HEIGHT * i + POINT_HOVER_LINE_HEIGHT / 2}
                textAnchor="start"
                dominantBaseline="central"
                fontFamily={FONT_FAMILY}
                fontSize={POINT_HOVER_EVENT_FONT_SIZE}
                fontWeight={600}
                fill="#ffffff"
                letterSpacing={0.2}
              >
                {line}
              </text>
            ))}
            <text
              x={POINT_HOVER_PADDING_X}
              y={
                POINT_HOVER_PADDING_Y +
                hoverEventLines.length * POINT_HOVER_LINE_HEIGHT +
                POINT_HOVER_GAP +
                POINT_HOVER_VALUE_LINE_HEIGHT / 2
              }
              textAnchor="start"
              dominantBaseline="central"
              fontFamily={FONT_FAMILY}
              fontSize={POINT_HOVER_VALUE_FONT_SIZE}
              fontWeight={500}
              fill="#cbd5e1"
              letterSpacing={0.2}
            >
              {hoverMetricText}
            </text>
          </g>
        </g>
      ) : null}
    </svg>
  );
}
