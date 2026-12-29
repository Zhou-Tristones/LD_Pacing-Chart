import { clamp, roundToSecondsMs } from './format';
import {
  DEFAULT_ENEMY_PRESETS,
  ENEMY_NAME_MAX_LENGTH,
  ENEMY_NOTE_MAX_LENGTH,
  findEnemyPresetIndex,
} from './enemies';
import { newId } from './ids';
import {
  COLORS,
  DEFAULT_SNAP_MS,
  MIN_BEAT_MS,
  MIN_DURATION_MS,
  MIN_ENV_MS,
  MIN_POINT_GAP_MS,
  TENSION_STYLE_LIMITS,
  isSnapStepMs,
} from './layout';
import {
  boundaryBeatsAt,
  defaultOwnerBeatIdAt,
  isPointLocked,
  isTimeInLockedBeat,
  normalizePointOwnerForProject,
  resolvePointOwnerBeatId,
  wouldPointBeLockedAt,
} from './ownership';
import {
  DEFAULT_TENSION_LABEL,
  TENSION_MAX,
  normalizePointLabel,
  normalizeTensionLabel,
  normalizePointEvent,
  roundTensionValue,
} from './tension';
import type {
  Beat,
  DisplayOptions,
  EnemyCategory,
  EnemyTag,
  EnvSegment,
  Project,
  SnapStepMs,
  TensionPoint,
  TensionStyleKey,
} from './types';

export function cloneProject(project: Project): Project {
  return {
    ...project,
    display: { ...project.display },
    enemyPresets: [...project.enemyPresets],
    enemyCategories: project.enemyCategories.map((c) => ({ ...c })),
    enemyPresetCategories: { ...project.enemyPresetCategories },
    enemyPresetNotes: { ...project.enemyPresetNotes },
    environments: project.environments.map((e) => ({ ...e })),
    beats: project.beats.map((b) => ({ ...b, enemies: b.enemies.map((e) => ({ ...e })) })),
    tension: { ...project.tension, points: project.tension.points.map((p) => ({ ...p })) },
  };
}

export function updateProject(project: Project, mutate: (draft: Project) => void): Project {
  const next = cloneProject(project);
  mutate(next);
  normalizePointOwnerForProject(next);
  return next;
}

export function updateBeat(project: Project, beatId: string, mutate: (beat: Beat) => void): Project {
  const idx = project.beats.findIndex((b) => b.id === beatId);
  if (idx < 0) return project;
  if (project.beats[idx].locked) return project;
  const next = cloneProject(project);
  mutate(next.beats[idx]);
  normalizePointOwnerForProject(next);
  return next;
}

export function updateEnv(project: Project, envId: string, mutate: (env: EnvSegment) => void): Project {
  const idx = project.environments.findIndex((e) => e.id === envId);
  if (idx < 0) return project;
  const next = cloneProject(project);
  mutate(next.environments[idx]);
  return next;
}

/**
 * Update one tension style value. Values are clamped to the supported range and snapped
 * to the slider step, so imported and UI edits share the same invariants.
 */
export function setTensionStyle(project: Project, key: TensionStyleKey, value: number): Project {
  if (!Number.isFinite(value)) return project;
  const limits = TENSION_STYLE_LIMITS[key];
  const snapped = Math.round(value / limits.step) * limits.step;
  const nextValue = clamp(snapped, limits.min, limits.max);
  if (project.tension[key] === nextValue) return project;
  return updateProject(project, (draft) => {
    draft.tension[key] = nextValue;
  });
}

/** Change the time-grid snap step shared by every time drag gesture. */
export function setSnapMs(project: Project, snapMs: SnapStepMs): Project {
  if (!isSnapStepMs(snapMs) || project.snapMs === snapMs) return project;
  return updateProject(project, (draft) => {
    draft.snapMs = snapMs;
  });
}

/** Rename the emotion metric. Curve points and style values stay untouched. */
export function setTensionLabel(project: Project, rawLabel: string): Project {
  const label = normalizeTensionLabel(rawLabel);
  if (project.tension.label === label) return project;
  return updateProject(project, (draft) => {
    draft.tension.label = label;
  });
}

function blankUndecidedBeat(startMs: number, endMs: number): Beat {
  return {
    id: newId('beat'),
    startMs,
    endMs,
    kind: 'undecided',
    label: '',
    labelLayout: 'auto',
    enemies: [],
  };
}

/** Minimum duration for a Beat. Undecided placeholders may collapse all the way to zero. */
export function minBeatDuration(beat: Pick<Beat, 'kind'>): number {
  return beat.kind === 'undecided' ? 0 : MIN_BEAT_MS;
}

/**
 * Drop zero-length undecided Beats after a drag preview reaches its final state. A placeholder
 * shrinks out of the timeline when a neighbouring Beat covers it completely.
 */
export function removeCollapsedUndecidedBeats(project: Project): Project {
  const collapsed = (beat: Beat) => beat.kind === 'undecided' && beat.endMs <= beat.startMs;
  if (!project.beats.some(collapsed)) return project;
  const next = cloneProject(project);
  next.beats = next.beats.filter((beat) => !collapsed(beat));
  if (next.beats.length === 0) return project;
  normalizePointOwnerForProject(next);
  return next;
}

export interface PendingBeatDragResult {
  project: Project;
  pendingBeatId: string | null;
}

/**
 * Shift-dragging a decided Beat boundary creates an undecided placeholder that grows from
 * the boundary. The anchor Beat keeps its content; fully covered Beats disappear, a partly
 * covered Beat is trimmed, and the total duration / environment bands stay untouched.
 * A locked Beat on the growing side stops the placeholder at its border.
 */
export function createPendingBeatByDrag(
  project: Project,
  boundaryIndex: number,
  targetMs: number,
): PendingBeatDragResult {
  const beats = project.beats;
  if (boundaryIndex <= 0 || boundaryIndex >= beats.length) {
    return { project, pendingBeatId: null };
  }
  const leftAnchorBeat = beats[boundaryIndex - 1];
  const rightAnchorBeat = beats[boundaryIndex];
  if (leftAnchorBeat.kind === 'undecided' || rightAnchorBeat.kind === 'undecided') {
    return { project, pendingBeatId: null };
  }
  if (!Number.isFinite(targetMs)) return { project, pendingBeatId: null };
  const anchorMs = rightAnchorBeat.startMs;
  const requested = roundToSecondsMs(targetMs);
  if (requested === anchorMs) return { project, pendingBeatId: null };

  if (requested > anchorMs) {
    let maxAllowed = project.durationMs;
    for (let i = boundaryIndex; i < beats.length; i++) {
      if (beats[i].locked) {
        maxAllowed = beats[i].startMs;
        break;
      }
    }
    const t = clamp(requested, anchorMs, maxAllowed);
    if (t <= anchorMs) return { project, pendingBeatId: null };
    const next = cloneProject(project);
    let removeEnd = boundaryIndex;
    while (removeEnd < next.beats.length && next.beats[removeEnd].endMs <= t) {
      removeEnd++;
    }
    if (removeEnd < next.beats.length && next.beats[removeEnd].startMs < t) {
      next.beats[removeEnd].startMs = t;
    }
    next.beats.splice(boundaryIndex, removeEnd - boundaryIndex);
    const pending = blankUndecidedBeat(anchorMs, t);
    next.beats.splice(boundaryIndex, 0, pending);
    normalizePointOwnerForProject(next);
    return { project: next, pendingBeatId: pending.id };
  }

  let minAllowed = 0;
  for (let i = boundaryIndex - 1; i >= 0; i--) {
    if (beats[i].locked) {
      minAllowed = beats[i].endMs;
      break;
    }
  }
  const t = clamp(requested, minAllowed, anchorMs);
  if (t >= anchorMs) return { project, pendingBeatId: null };
  const next = cloneProject(project);
  const coveredLast = boundaryIndex - 1;
  let keptLast = coveredLast;
  while (keptLast >= 0 && next.beats[keptLast].startMs >= t) {
    keptLast--;
  }
  if (keptLast >= 0 && next.beats[keptLast].endMs > t) {
    next.beats[keptLast].endMs = t;
  }
  next.beats.splice(keptLast + 1, coveredLast - keptLast);
  const pending = blankUndecidedBeat(t, anchorMs);
  next.beats.splice(keptLast + 1, 0, pending);
  normalizePointOwnerForProject(next);
  return { project: next, pendingBeatId: pending.id };
}

/** Lock or unlock one Beat without changing geometry, duration or environment segments. */
export function setBeatLocked(project: Project, beatId: string, locked: boolean): Project {
  const source = project.beats.find((b) => b.id === beatId);
  if (!source || source.kind === 'undecided') return project;
  if ((source.locked === true) === locked) return project;
  const next = cloneProject(project);
  const target = next.beats.find((b) => b.id === beatId);
  if (!target) return project;
  if (locked) target.locked = true;
  else delete target.locked;
  normalizePointOwnerForProject(next);
  return next;
}

/**
 * Translate a locked Beat as a rigid block. The leading edge may only slide into an
 * adjacent undecided Beat; the trailing edge either consumes part of that buffer or
 * leaves a fresh undecided buffer behind. A trailing locked Beat may also be dragged
 * right past the old duration, and a locked Beat followed only by a trailing undecided
 * Beat may keep moving right after consuming that buffer: the level and final
 * environment segment grow and the new space in front of the locked Beat becomes an
 * undecided Beat. Owned control points travel with the Beat.
 */
export function moveLockedBeat(project: Project, beatId: string, deltaMs: number): Project {
  const idx = project.beats.findIndex((b) => b.id === beatId);
  if (idx < 0) return project;
  const source = project.beats[idx];
  if (!source.locked || source.kind === 'undecided') return project;
  let delta = roundToSecondsMs(deltaMs);
  if (delta === 0 || !Number.isFinite(delta)) return project;
  const start = source.startMs;
  const end = source.endMs;
  const left = project.beats[idx - 1];
  const right = project.beats[idx + 1];
  const isTrailing = idx === project.beats.length - 1 && end === project.durationMs;
  const rightIsTrailingBuffer =
    right?.kind === 'undecided' &&
    idx + 1 === project.beats.length - 1 &&
    right.endMs === project.durationMs;
  if (delta > 0) {
    if (right) {
      if (right.kind !== 'undecided') return project;
      if (!rightIsTrailingBuffer) {
        delta = Math.min(delta, right.endMs - right.startMs);
      }
    } else if (!isTrailing) {
      return project;
    }
  } else {
    if (!left || left.kind !== 'undecided') return project;
    delta = Math.max(delta, -(left.endMs - left.startMs));
  }
  if (delta === 0) return project;

  const ownerByPoint = new Map(
    project.tension.points.map((point) => [point.id, resolvePointOwnerBeatId(project, point)]),
  );
  const foreign = project.tension.points.filter((point) => ownerByPoint.get(point.id) !== beatId);
  if (delta > 0) {
    for (const point of foreign) {
      if (point.t >= end) delta = Math.min(delta, Math.max(0, point.t - end - MIN_POINT_GAP_MS));
    }
  } else {
    const move = -delta;
    let maxMove = move;
    for (const point of foreign) {
      if (point.t <= start) maxMove = Math.min(maxMove, start - point.t - MIN_POINT_GAP_MS);
    }
    delta = -Math.max(0, maxMove);
  }
  if (delta === 0) return project;

  const next = cloneProject(project);
  const target = next.beats[idx];
  if (delta > 0) {
    if (right) {
      // Shrink the trailing undecided Beat from its left edge. Once a trailing
      // buffer is fully consumed, any extra movement grows the level instead.
      const buffer = right.endMs - right.startMs;
      const shrink = Math.min(delta, buffer);
      next.beats[idx + 1].startMs += shrink;
      if (delta > buffer) {
        const newDuration = project.durationMs + (delta - buffer);
        next.durationMs = newDuration;
        next.environments[next.environments.length - 1].endMs = newDuration;
      }
    } else {
      // Trailing locked Beat: extend the level and final environment segment.
      const newDuration = end + delta;
      next.durationMs = newDuration;
      next.environments[next.environments.length - 1].endMs = newDuration;
    }
    if (left && left.kind === 'undecided') {
      next.beats[idx - 1].endMs += delta;
    } else {
      next.beats.splice(idx, 0, blankUndecidedBeat(start, start + delta));
    }
  } else {
    // Shrink the leading undecided Beat from its right edge.
    next.beats[idx - 1].endMs += delta;
    if (right && right.kind === 'undecided') {
      next.beats[idx + 1].startMs += delta;
    } else {
      next.beats.splice(idx + 1, 0, blankUndecidedBeat(end + delta, end));
    }
  }
  target.startMs += delta;
  target.endMs += delta;
  for (const point of next.tension.points) {
    if (ownerByPoint.get(point.id) === beatId) point.t += delta;
  }
  next.beats = next.beats.filter((beat) => !(beat.kind === 'undecided' && beat.endMs <= beat.startMs));
  if (next.beats.length === 0) return project;
  normalizePointOwnerForProject(next);
  return next;
}

/** Move the shared boundary between beats[boundaryIndex - 1] and beats[boundaryIndex]. */
export function moveBeatBoundary(
  project: Project,
  boundaryIndex: number,
  timeMs: number,
  collapse = true,
): Project {
  const beats = project.beats;
  if (boundaryIndex <= 0 || boundaryIndex >= beats.length) return project;
  const prev = beats[boundaryIndex - 1];
  const nextBeat = beats[boundaryIndex];
  if (prev.locked || nextBeat.locked) return project;
  const min = prev.startMs + minBeatDuration(prev);
  const max = nextBeat.endMs - minBeatDuration(nextBeat);
  const t = clamp(roundToSecondsMs(timeMs), min, Math.max(min, max));
  if (t === prev.endMs && t === nextBeat.startMs) return project;
  const next = cloneProject(project);
  next.beats[boundaryIndex - 1].endMs = t;
  next.beats[boundaryIndex].startMs = t;
  if (collapse) {
    next.beats = next.beats.filter(
      (beat, index) =>
        !(
          beat.kind === 'undecided' &&
          beat.endMs <= beat.startMs &&
          (index === boundaryIndex - 1 || index === boundaryIndex)
        ),
    );
  }
  normalizePointOwnerForProject(next);
  return next;
}

export function moveEnvBoundary(project: Project, boundaryIndex: number, timeMs: number): Project {
  const envs = project.environments;
  if (boundaryIndex <= 0 || boundaryIndex >= envs.length) return project;
  const prev = envs[boundaryIndex - 1];
  const nextSeg = envs[boundaryIndex];
  const min = prev.startMs + MIN_ENV_MS;
  const max = nextSeg.endMs - MIN_ENV_MS;
  const t = clamp(roundToSecondsMs(timeMs), min, Math.max(min, max));
  if (t === prev.endMs && t === nextSeg.startMs) return project;
  const next = cloneProject(project);
  next.environments[boundaryIndex - 1].endMs = t;
  next.environments[boundaryIndex].startMs = t;
  return next;
}

export function splitBeat(
  project: Project,
  beatId: string,
  atMs: number,
): { project: Project; newBeatId: string } | null {
  const idx = project.beats.findIndex((b) => b.id === beatId);
  if (idx < 0) return null;
  const beat = project.beats[idx];
  if (beat.locked) return null;
  const at = roundToSecondsMs(atMs);
  // Both halves of a split must be at least one whole second, including undecided Beats.
  const minSide = MIN_BEAT_MS;
  if (at - beat.startMs < minSide || beat.endMs - at < minSide) return null;
  const next = cloneProject(project);
  const target = next.beats[idx];
  const right: Beat = {
    id: newId('beat'),
    startMs: at,
    endMs: target.endMs,
    kind: target.kind,
    label: '',
    labelLayout: target.labelLayout,
    enemies: [],
  };
  if (target.kind !== 'undecided' && target.color) right.color = target.color;
  target.endMs = at;
  next.beats.splice(idx + 1, 0, right);
  normalizePointOwnerForProject(next);
  return { project: next, newBeatId: right.id };
}

export function splitEnv(
  project: Project,
  envId: string,
  atMs: number,
): { project: Project; newEnvId: string } | null {
  const idx = project.environments.findIndex((e) => e.id === envId);
  if (idx < 0) return null;
  const env = project.environments[idx];
  const at = roundToSecondsMs(atMs);
  if (at - env.startMs < MIN_ENV_MS || env.endMs - at < MIN_ENV_MS) return null;
  const next = cloneProject(project);
  const target = next.environments[idx];
  const right: EnvSegment = {
    id: newId('env'),
    startMs: at,
    endMs: target.endMs,
    kind: target.kind,
    label: target.label,
  };
  if (target.kind !== 'undecided' && target.color) right.color = target.color;
  target.endMs = at;
  next.environments.splice(idx + 1, 0, right);
  return { project: next, newEnvId: right.id };
}

/**
 * When a placeholder Beat is merged with a decided neighbour, the surviving Beat
 * takes the decided type (and its explicit colour, if any) so a merge never turns a
 * real segment back into a placeholder. Two placeholders stay a placeholder.
 */
function inheritMergeKind(survivor: Beat, absorbed: Beat): void {
  if (survivor.kind === 'undecided' && absorbed.kind !== 'undecided') {
    survivor.kind = absorbed.kind;
    if (absorbed.color) survivor.color = absorbed.color;
    else delete survivor.color;
    return;
  }
  if (survivor.kind === 'undecided') delete survivor.color;
}

/** Merge a beat into its left neighbour (extends the left beat to the right). */
export function mergeBeatLeft(project: Project, beatId: string): Project {
  const idx = project.beats.findIndex((b) => b.id === beatId);
  if (idx <= 0) return project;
  if (project.beats[idx].locked || project.beats[idx - 1].locked) return project;
  const next = cloneProject(project);
  const beat = next.beats[idx];
  const left = next.beats[idx - 1];
  left.endMs = beat.endMs;
  inheritMergeKind(left, beat);
  next.beats.splice(idx, 1);
  normalizePointOwnerForProject(next);
  return next;
}

/** Merge a beat into its right neighbour (extends the right beat to the left). */
export function mergeBeatRight(project: Project, beatId: string): Project {
  const idx = project.beats.findIndex((b) => b.id === beatId);
  if (idx < 0 || idx >= project.beats.length - 1) return project;
  if (project.beats[idx].locked || project.beats[idx + 1].locked) return project;
  const next = cloneProject(project);
  const beat = next.beats[idx];
  const right = next.beats[idx + 1];
  right.startMs = beat.startMs;
  inheritMergeKind(right, beat);
  next.beats.splice(idx, 1);
  normalizePointOwnerForProject(next);
  return next;
}

export interface BeatDeleteResult {
  project: Project;
  /** The Beat that should stay selected after the delete/merge. */
  survivorId: string;
}

/**
 * Delete-key semantics: clear the Beat into an undecided placeholder without
 * removing its time range. When an adjacent Beat is already undecided, merge
 * into that neighbour instead (preferring the left one when both sides are
 * placeholders). Only an already blank placeholder with no placeholder
 * neighbour is a no-op.
 */
export function deleteBeat(project: Project, beatId: string): BeatDeleteResult | null {
  const idx = project.beats.findIndex((b) => b.id === beatId);
  if (idx < 0) return null;
  const current = project.beats[idx];
  if (current.locked) return null;
  const left = project.beats[idx - 1];
  const right = project.beats[idx + 1];
  const mergeLeft = left?.kind === 'undecided';
  const mergeRight = right?.kind === 'undecided';
  const alreadyBlank =
    current.kind === 'undecided' &&
    current.label === '' &&
    current.labelLayout === 'auto' &&
    current.enemies.length === 0 &&
    !current.color &&
    !current.note;
  if (alreadyBlank && !mergeLeft && !mergeRight) return null;

  const cleared = cloneProject(project);
  const target = cleared.beats[idx];
  target.kind = 'undecided';
  target.label = '';
  target.labelLayout = 'auto';
  target.enemies = [];
  delete target.color;
  delete target.note;

  if (mergeLeft && left) {
    let next = mergeBeatLeft(cleared, beatId);
    if (mergeRight && right) next = mergeBeatLeft(next, right.id);
    normalizePointOwnerForProject(next);
    return { project: next, survivorId: left.id };
  }
  if (mergeRight && right) {
    const next = mergeBeatRight(cleared, beatId);
    normalizePointOwnerForProject(next);
    return { project: next, survivorId: right.id };
  }
  normalizePointOwnerForProject(cleared);
  return { project: cleared, survivorId: beatId };
}

/**
 * When a placeholder environment band is merged with a decided neighbour, the
 * survivor takes the decided kind (and its colour, if any). Two placeholders stay
 * placeholders, mirroring Beat merges.
 */
function inheritEnvMergeKind(survivor: EnvSegment, absorbed: EnvSegment): void {
  if (survivor.kind === 'undecided' && absorbed.kind !== 'undecided') {
    survivor.kind = absorbed.kind;
    if (absorbed.color) survivor.color = absorbed.color;
    else delete survivor.color;
    return;
  }
  if (survivor.kind === 'undecided') delete survivor.color;
}

export function mergeEnvLeft(project: Project, envId: string): Project {
  const idx = project.environments.findIndex((e) => e.id === envId);
  if (idx <= 0) return project;
  const next = cloneProject(project);
  const env = next.environments[idx];
  const left = next.environments[idx - 1];
  left.endMs = env.endMs;
  inheritEnvMergeKind(left, env);
  next.environments.splice(idx, 1);
  return next;
}

export function mergeEnvRight(project: Project, envId: string): Project {
  const idx = project.environments.findIndex((e) => e.id === envId);
  if (idx < 0 || idx >= project.environments.length - 1) return project;
  const next = cloneProject(project);
  const env = next.environments[idx];
  const right = next.environments[idx + 1];
  right.startMs = env.startMs;
  inheritEnvMergeKind(right, env);
  next.environments.splice(idx, 1);
  return next;
}

export interface EnvDeleteResult {
  project: Project;
  /** The environment band that should stay selected after the delete/merge. */
  survivorId: string;
}

/**
 * Delete-key semantics for environment bands: keep the time range and turn the
 * band into a blank undecided placeholder. Adjacent undecided bands merge into the
 * survivor (left side preferred when both neighbours are placeholders).
 */
export function deleteEnv(project: Project, envId: string): EnvDeleteResult | null {
  const idx = project.environments.findIndex((e) => e.id === envId);
  if (idx < 0) return null;
  const current = project.environments[idx];
  const left = project.environments[idx - 1];
  const right = project.environments[idx + 1];
  const mergeLeft = left?.kind === 'undecided';
  const mergeRight = right?.kind === 'undecided';
  const alreadyBlank =
    current.kind === 'undecided' && current.label === '' && !current.color && !current.note;
  if (alreadyBlank && !mergeLeft && !mergeRight) return null;

  const cleared = cloneProject(project);
  const target = cleared.environments[idx];
  target.kind = 'undecided';
  target.label = '';
  delete target.color;
  delete target.note;

  if (mergeLeft && left) {
    let next = mergeEnvLeft(cleared, envId);
    if (mergeRight && right) next = mergeEnvLeft(next, right.id);
    return { project: next, survivorId: left.id };
  }
  if (mergeRight && right) {
    return { project: mergeEnvRight(cleared, envId), survivorId: right.id };
  }
  return { project: cleared, survivorId: envId };
}

function normalizeCount(count: number | undefined): number | undefined {
  if (count === undefined || !Number.isFinite(count)) return undefined;
  const rounded = Math.round(count);
  return rounded > 1 ? rounded : undefined;
}

export function addEnemyTag(project: Project, beatId: string, rawName: string, count?: number): Project {
  const name = rawName.trim();
  if (!name) return project;
  const beat = project.beats.find((b) => b.id === beatId);
  if (!beat) return project;
  if (beat.enemies.some((e) => e.name.toLowerCase() === name.toLowerCase())) return project;
  const tag: EnemyTag = { id: newId('enemy'), name };
  const n = normalizeCount(count);
  if (n !== undefined) tag.count = n;
  return updateBeat(project, beatId, (b) => {
    b.enemies.push(tag);
  });
}

/**
 * Add one enemy to a Beat, or increase the count of the matching enemy by one.
 * Matching is case-insensitive; a first addition stays at the default count of 1.
 */
export function addOrIncrementEnemyTag(project: Project, beatId: string, rawName: string): Project {
  const name = rawName.trim();
  if (!name) return project;
  const beat = project.beats.find((b) => b.id === beatId);
  if (!beat) return project;
  const existing = beat.enemies.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (!existing) return addEnemyTag(project, beatId, name);
  return updateBeat(project, beatId, (b) => {
    const tag = b.enemies.find((e) => e.id === existing.id);
    if (!tag) return;
    const normalized = normalizeCount((tag.count ?? 1) + 1);
    if (normalized === undefined) delete tag.count;
    else tag.count = normalized;
  });
}

/** Decrease one enemy count on a Beat; reaching zero removes the tag. Locked Beats are untouched. */
export function decrementEnemyTag(project: Project, beatId: string, rawName: string): Project {
  const name = rawName.trim();
  if (!name) return project;
  const beat = project.beats.find((b) => b.id === beatId);
  if (!beat || beat.locked) return project;
  const existing = beat.enemies.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (!existing) return project;
  if ((existing.count ?? 1) > 1) {
    return updateBeat(project, beatId, (b) => {
      const tag = b.enemies.find((e) => e.id === existing.id);
      if (!tag) return;
      const next = (tag.count ?? 1) - 1;
      if (next > 1) tag.count = next;
      else delete tag.count;
    });
  }
  return updateBeat(project, beatId, (b) => {
    b.enemies = b.enemies.filter((e) => e.id !== existing.id);
  });
}

export type EnemyCategoryNameProblem = 'empty' | 'reserved' | 'too-long' | 'duplicate' | null;

/** Validate a category name against the project's flat category list. */
export function enemyCategoryNameProblem(
  project: Project,
  rawName: string,
  ignoreId?: string,
): EnemyCategoryNameProblem {
  const name = rawName.trim();
  if (!name) return 'empty';
  const lower = name.toLowerCase();
  if (lower === '未分类' || lower === 'uncategorized') return 'reserved';
  if (Array.from(name).length > ENEMY_NAME_MAX_LENGTH) return 'too-long';
  if (
    project.enemyCategories.some(
      (category) => category.id !== ignoreId && category.name.toLowerCase() === lower,
    )
  ) {
    return 'duplicate';
  }
  return null;
}

/** Add a new flat enemy category. */
export function addEnemyCategory(project: Project, rawName: string, id?: string): Project {
  const name = rawName.trim();
  if (enemyCategoryNameProblem(project, name)) return project;
  let nextId = id && id.trim() ? id.trim() : newId('cat');
  while (project.enemyCategories.some((category) => category.id === nextId)) nextId = newId('cat');
  return updateProject(project, (draft) => {
    draft.enemyCategories.push({ id: nextId, name });
  });
}

/** Rename a category; duplicates, the reserved “未分类” name and overlong names are rejected. */
export function renameEnemyCategory(project: Project, categoryId: string, rawName: string): Project {
  const category = project.enemyCategories.find((c) => c.id === categoryId);
  if (!category) return project;
  const name = rawName.trim();
  if (enemyCategoryNameProblem(project, name, categoryId)) return project;
  if (category.name === name) return project;
  return updateProject(project, (draft) => {
    const target = draft.enemyCategories.find((c) => c.id === categoryId);
    if (target) target.name = name;
  });
}

export interface DeleteEnemyCategoryOptions {
  /**
   * Preset names that should be deleted everywhere instead of moving to uncategorized.
   * Names that are not currently in this category are ignored (case-insensitive, trimmed).
   */
  deletePresets?: readonly string[];
}

/**
 * Delete a category. Presets in it move to uncategorized (Beat enemy tags stay untouched)
 * unless listed in `options.deletePresets`, in which case they are removed everywhere:
 * library entry, category mapping, note, and every Beat tag with the same name.
 */
export function deleteEnemyCategory(
  project: Project,
  categoryId: string,
  options?: DeleteEnemyCategoryOptions,
): Project {
  if (!project.enemyCategories.some((category) => category.id === categoryId)) return project;
  const requestedKeys = new Set(
    (options?.deletePresets ?? []).map((name) => name.trim().toLowerCase()),
  );
  const doomedNames = new Set(
    project.enemyPresets.filter(
      (name) =>
        project.enemyPresetCategories[name] === categoryId &&
        requestedKeys.has(name.trim().toLowerCase()),
    ),
  );
  const doomedKeys = new Set(Array.from(doomedNames, (name) => name.trim().toLowerCase()));
  return updateProject(project, (draft) => {
    draft.enemyCategories = draft.enemyCategories.filter((category) => category.id !== categoryId);
    if (doomedNames.size > 0) {
      draft.enemyPresets = draft.enemyPresets.filter((name) => !doomedNames.has(name));
    }
    for (const [preset, id] of Object.entries(draft.enemyPresetCategories)) {
      if (doomedNames.has(preset) || id === categoryId) delete draft.enemyPresetCategories[preset];
    }
    for (const preset of Object.keys(draft.enemyPresetNotes)) {
      if (doomedNames.has(preset)) delete draft.enemyPresetNotes[preset];
    }
    if (doomedNames.size > 0) {
      for (const beat of draft.beats) {
        beat.enemies = beat.enemies.filter(
          (enemy) => !doomedKeys.has(enemy.name.trim().toLowerCase()),
        );
      }
    }
  });
}

/**
 * Add a custom enemy label to the reusable preset library (case-insensitive, no duplicates).
 * An optional category puts the preset in that flat category; omitted means uncategorized.
 */
export function addEnemyPreset(
  project: Project,
  rawName: string,
  categoryId?: string | null,
): Project {
  const name = rawName.trim();
  if (!name || Array.from(name).length > ENEMY_NAME_MAX_LENGTH) return project;
  if (findEnemyPresetIndex(project.enemyPresets, name) >= 0) return project;
  return updateProject(project, (draft) => {
    draft.enemyPresets.push(name);
    if (
      categoryId &&
      draft.enemyCategories.some((category) => category.id === categoryId)
    ) {
      draft.enemyPresetCategories[name] = categoryId;
    }
  });
}

/** Remove a preset everywhere: the library entry and every Beat tag with the same name. */
export function removeEnemyPreset(project: Project, rawName: string): Project {
  const idx = findEnemyPresetIndex(project.enemyPresets, rawName);
  if (idx < 0) return project;
  const canonical = project.enemyPresets[idx];
  const key = canonical.trim().toLowerCase();
  return updateProject(project, (draft) => {
    draft.enemyPresets.splice(idx, 1);
    delete draft.enemyPresetCategories[canonical];
    delete draft.enemyPresetNotes[canonical];
    for (const beat of draft.beats) {
      beat.enemies = beat.enemies.filter((enemy) => enemy.name.trim().toLowerCase() !== key);
    }
  });
}

export type EnemyPresetNameProblem = 'empty' | 'too-long' | 'duplicate' | null;

/** Validate a preset enemy name against the preset library and existing Beat tags. */
export function enemyPresetNameProblem(
  project: Project,
  rawName: string,
  ignoreName?: string,
): EnemyPresetNameProblem {
  const name = rawName.trim();
  const lower = name.toLowerCase();
  const ignored = (ignoreName ?? '').trim().toLowerCase();
  if (!name) return 'empty';
  if (Array.from(name).length > ENEMY_NAME_MAX_LENGTH) return 'too-long';
  if (
    project.enemyPresets.some(
      (preset) => preset.toLowerCase() !== ignored && preset.toLowerCase() === lower,
    )
  ) {
    return 'duplicate';
  }
  if (
    project.beats.some((beat) =>
      beat.enemies.some((enemy) => {
        const enemyLower = enemy.name.trim().toLowerCase();
        return enemyLower !== ignored && enemyLower === lower;
      }),
    )
  ) {
    return 'duplicate';
  }
  return null;
}

/** Rename a preset everywhere: library entry, category/note keys and every Beat tag. */
export function renameEnemyPreset(
  project: Project,
  rawName: string,
  rawNewName: string,
): Project {
  const idx = findEnemyPresetIndex(project.enemyPresets, rawName);
  if (idx < 0) return project;
  const canonical = project.enemyPresets[idx];
  const name = rawNewName.trim();
  if (enemyPresetNameProblem(project, name, canonical)) return project;
  if (canonical === name) return project;
  const key = canonical.trim().toLowerCase();
  return updateProject(project, (draft) => {
    draft.enemyPresets[idx] = name;
    const category = draft.enemyPresetCategories[canonical];
    delete draft.enemyPresetCategories[canonical];
    if (category) draft.enemyPresetCategories[name] = category;
    const note = draft.enemyPresetNotes[canonical];
    delete draft.enemyPresetNotes[canonical];
    if (note) draft.enemyPresetNotes[name] = note;
    for (const beat of draft.beats) {
      for (const enemy of beat.enemies) {
        if (enemy.name.trim().toLowerCase() === key) enemy.name = name;
      }
    }
  });
}

/** Set or clear a preset enemy's optional note. Notes live on the preset, not on Beats. */
export function setEnemyPresetNote(project: Project, rawName: string, rawNote: string): Project {
  const idx = findEnemyPresetIndex(project.enemyPresets, rawName);
  if (idx < 0) return project;
  const canonical = project.enemyPresets[idx];
  const note = Array.from(rawNote.trim()).slice(0, ENEMY_NOTE_MAX_LENGTH).join('');
  const current = project.enemyPresetNotes[canonical] ?? '';
  if (current === note) return project;
  return updateProject(project, (draft) => {
    if (note) draft.enemyPresetNotes[canonical] = note;
    else delete draft.enemyPresetNotes[canonical];
  });
}

/** Move an existing preset between flat categories (or to uncategorized). Beat tags are untouched. */
export function moveEnemyPresetToCategory(
  project: Project,
  rawName: string,
  categoryId: string | null,
): Project {
  const idx = findEnemyPresetIndex(project.enemyPresets, rawName);
  if (idx < 0) return project;
  const canonical = project.enemyPresets[idx];
  const target =
    categoryId && project.enemyCategories.some((category) => category.id === categoryId)
      ? categoryId
      : null;
  const current = project.enemyPresetCategories[canonical] ?? null;
  if (current === target) return project;
  return updateProject(project, (draft) => {
    if (target) draft.enemyPresetCategories[canonical] = target;
    else delete draft.enemyPresetCategories[canonical];
  });
}

export type EnemyPresetPlacement = 'before' | 'after';

/**
 * Move a preset relative to another preset in the shared library order.
 * When the target lives in another category, the moved preset joins that category too.
 * Beat tags, notes and category ids stay unchanged.
 */
export function reorderEnemyPreset(
  project: Project,
  rawName: string,
  rawTargetName: string,
  placement: EnemyPresetPlacement,
): Project {
  const sourceIdx = findEnemyPresetIndex(project.enemyPresets, rawName);
  const targetIdx = findEnemyPresetIndex(project.enemyPresets, rawTargetName);
  if (sourceIdx < 0 || targetIdx < 0 || sourceIdx === targetIdx) return project;
  const source = project.enemyPresets[sourceIdx];
  const target = project.enemyPresets[targetIdx];
  const sourceCategory = project.enemyPresetCategories[source] ?? null;
  const targetCategory = project.enemyPresetCategories[target] ?? null;
  const nextOrder = project.enemyPresets.filter((name) => name !== source);
  const nextTargetIdx = nextOrder.indexOf(target);
  nextOrder.splice(nextTargetIdx + (placement === 'after' ? 1 : 0), 0, source);
  const sameOrder = nextOrder.every((name, index) => name === project.enemyPresets[index]);
  if (sameOrder && sourceCategory === targetCategory) return project;
  return updateProject(project, (draft) => {
    draft.enemyPresets = nextOrder;
    if (targetCategory) draft.enemyPresetCategories[source] = targetCategory;
    else delete draft.enemyPresetCategories[source];
  });
}

export function updateEnemyTag(
  project: Project,
  beatId: string,
  tagId: string,
  patch: { name?: string; count?: number | undefined },
): Project {
  return updateBeat(project, beatId, (b) => {
    const tag = b.enemies.find((e) => e.id === tagId);
    if (!tag) return;
    if (patch.name !== undefined) tag.name = patch.name;
    if ('count' in patch) {
      const n = normalizeCount(patch.count);
      if (n === undefined) delete tag.count;
      else tag.count = n;
    }
  });
}

export function removeEnemyTag(project: Project, beatId: string, tagId: string): Project {
  return updateBeat(project, beatId, (b) => {
    b.enemies = b.enemies.filter((e) => e.id !== tagId);
  });
}

export function moveEnemyTag(project: Project, beatId: string, tagId: string, direction: -1 | 1): Project {
  return updateBeat(project, beatId, (b) => {
    const idx = b.enemies.findIndex((e) => e.id === tagId);
    const swap = idx + direction;
    if (idx < 0 || swap < 0 || swap >= b.enemies.length) return;
    const tmp = b.enemies[idx];
    b.enemies[idx] = b.enemies[swap];
    b.enemies[swap] = tmp;
  });
}

/**
 * Move an enemy tag to an absolute position within its Beat's list.
 * Locked Beats, unknown tags and no-op moves return the input project unchanged so
 * callers (e.g. drag previews) can skip history bookkeeping; out-of-range indexes clamp.
 */
export function moveEnemyTagTo(project: Project, beatId: string, tagId: string, targetIndex: number): Project {
  const beat = project.beats.find((b) => b.id === beatId);
  if (!beat || beat.locked) return project;
  const from = beat.enemies.findIndex((e) => e.id === tagId);
  if (from < 0) return project;
  const to = clamp(Math.round(targetIndex), 0, beat.enemies.length - 1);
  if (to === from) return project;
  return updateBeat(project, beatId, (b) => {
    const idx = b.enemies.findIndex((e) => e.id === tagId);
    if (idx < 0) return;
    const [moved] = b.enemies.splice(idx, 1);
    b.enemies.splice(to, 0, moved);
  });
}

/**
 * Clamp tension control points into the timeline and enforce the whole-second grid
 * with at least a one-second gap between neighbours. Points stay sorted by time;
 * values are untouched. If more points are supplied than the timeline has whole-second
 * slots for, the first and last survive and the rest are evenly sampled.
 */
export function normalizePointTimes(points: TensionPoint[], durationMs: number): TensionPoint[] {
  if (points.length === 0) return [];
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const gapSec = MIN_POINT_GAP_MS / 1000;
  const maxSec = Math.floor(durationMs / 1000);
  const maxPoints = Math.floor(maxSec / gapSec) + 1;
  let kept = sorted;
  if (sorted.length > maxPoints) {
    kept = [];
    for (let i = 0; i < maxPoints; i++) {
      const idx = Math.round((i * (sorted.length - 1)) / Math.max(1, maxPoints - 1));
      kept.push(sorted[idx]);
    }
  }
  const n = kept.length;
  const secs: number[] = [];
  let prev = -1;
  for (const p of kept) {
    let sec = Math.max(0, Math.round(p.t / 1000));
    if (sec <= prev) sec = prev + gapSec;
    secs.push(sec);
    prev = sec;
  }
  for (let i = n - 1; i >= 0; i--) {
    const maxAllowed = maxSec - (n - 1 - i) * gapSec;
    if (secs[i] > maxAllowed) secs[i] = maxAllowed;
    if (i > 0 && secs[i - 1] > secs[i] - gapSec) secs[i - 1] = secs[i] - gapSec;
  }
  return kept.map((p, i) => {
    return { ...p, t: secs[i] * 1000 };
  });
}

export function moveTensionPoint(project: Project, pointId: string, tMs: number, v: number): Project {
  const idx = project.tension.points.findIndex((p) => p.id === pointId);
  if (idx < 0) return project;
  const pts = project.tension.points;
  if (isPointLocked(project, pts[idx])) return project;
  const lower = idx === 0 ? 0 : pts[idx - 1].t + MIN_POINT_GAP_MS;
  const upper = idx === pts.length - 1 ? project.durationMs : pts[idx + 1].t - MIN_POINT_GAP_MS;
  let t: number;
  if (lower <= upper) {
    t = clamp(roundToSecondsMs(tMs), lower, upper);
  } else {
    const fallbackLower = idx === 0 ? 0 : pts[idx - 1].t;
    const fallbackUpper = idx === pts.length - 1 ? project.durationMs : pts[idx + 1].t;
    t = clamp(roundToSecondsMs(tMs), fallbackLower, fallbackUpper);
  }
  if (wouldPointBeLockedAt(project, pts[idx], t)) return project;
  const nextV = roundTensionValue(clamp(v, 0, TENSION_MAX));
  if (t === pts[idx].t && nextV === pts[idx].v) return project;
  const next = cloneProject(project);
  next.tension.points[idx].t = t;
  next.tension.points[idx].v = nextV;
  normalizePointOwnerForProject(next);
  return next;
}

export function addTensionPoint(
  project: Project,
  tMs: number,
  v: number,
): { project: Project; pointId: string } | null {
  const t = clamp(roundToSecondsMs(tMs), 0, project.durationMs);
  if (isTimeInLockedBeat(project, t)) return null;
  const existing = project.tension.points;
  if (existing.some((p) => Math.abs(p.t - t) < MIN_POINT_GAP_MS)) return null;
  const point: TensionPoint = { id: newId('pt'), t, v: roundTensionValue(clamp(v, 0, TENSION_MAX)) };
  const next = cloneProject(project);
  const points = next.tension.points;
  let insertAt = points.findIndex((p) => p.t > t);
  if (insertAt < 0) insertAt = points.length;
  points.splice(insertAt, 0, point);
  return { project: next, pointId: point.id };
}

export function removeTensionPoint(project: Project, pointId: string): Project {
  const target = project.tension.points.find((p) => p.id === pointId);
  if (!target || isPointLocked(project, target)) return project;
  const next = cloneProject(project);
  next.tension.points = next.tension.points.filter((p) => p.id !== pointId);
  return next;
}

/** Set or clear the optional event note attached to one control point. */
export function setTensionEvent(project: Project, pointId: string, rawEvent: string): Project {
  const point = project.tension.points.find((p) => p.id === pointId);
  if (!point) return project;
  if (isPointLocked(project, point)) return project;
  const event = normalizePointEvent(rawEvent);
  if (event === (point.event ?? '')) return project;
  return updateProject(project, (draft) => {
    const target = draft.tension.points.find((p) => p.id === pointId);
    if (!target) return;
    if (event) target.event = event;
    else delete target.event;
  });
}

/** Set or clear the optional short label attached to one control point. */
export function setTensionPointLabel(project: Project, pointId: string, rawLabel: string): Project {
  const point = project.tension.points.find((p) => p.id === pointId);
  if (!point) return project;
  if (isPointLocked(project, point)) return project;
  const label = normalizePointLabel(rawLabel);
  if (label === (point.label ?? '')) return project;
  return updateProject(project, (draft) => {
    const target = draft.tension.points.find((p) => p.id === pointId);
    if (!target) return;
    if (label) target.label = label;
    else delete target.label;
  });
}

/**
 * Manually assign a boundary control point to one of its two adjacent Beats.
 * Points on the outer endpoints or inside a Beat cannot be re-assigned.
 * A locked owner or a locked target blocks ownership changes.
 */
export function setPointOwner(project: Project, pointId: string, beatId: string): Project {
  const point = project.tension.points.find((p) => p.id === pointId);
  if (!point) return project;
  const pair = boundaryBeatsAt(project, point.t);
  if (!pair || (pair[0].id !== beatId && pair[1].id !== beatId)) return project;
  const currentOwner = resolvePointOwnerBeatId(project, point);
  if (currentOwner && project.beats.find((b) => b.id === currentOwner)?.locked) return project;
  if (project.beats.find((b) => b.id === beatId)?.locked) return project;
  const defaultId = defaultOwnerBeatIdAt(project, point.t);
  const storedOwner = beatId === defaultId ? undefined : beatId;
  if ((point.ownerBeatId ?? undefined) === storedOwner) return project;
  return updateProject(project, (draft) => {
    const target = draft.tension.points.find((p) => p.id === pointId);
    if (!target) return;
    if (storedOwner) target.ownerBeatId = storedOwner;
    else delete target.ownerBeatId;
  });
}

export type DurationMode = 'scale' | 'extend';

/**
 * Change the total duration.
 * - scale: every layer is scaled proportionally.
 * - extend: only the last beat / last environment segment changes; tension
 *   points beyond the new end collapse into the new endpoint.
 */
export function setDuration(project: Project, newDurationMs: number, mode: DurationMode): Project {
  const old = project.durationMs;
  if (!Number.isFinite(newDurationMs)) throw new Error('总时长无效');
  const newDuration = roundToSecondsMs(newDurationMs);
  if (newDuration === old) return project;
  if (newDuration < MIN_DURATION_MS) throw new Error('总时长不能小于 1 秒');

  if (mode === 'scale') {
    if (project.beats.some((b) => b.locked)) {
      throw new Error('存在已锁定的 Beat，无法等比缩放总时长；请先解锁');
    }
    let minDuration = MIN_DURATION_MS;
    const ceilToSeconds = (ms: number) => Math.ceil(ms / 1000) * 1000;
    for (const b of project.beats) {
      if (b.kind === 'undecided') continue;
      const len = b.endMs - b.startMs;
      if (len > 0) minDuration = Math.max(minDuration, ceilToSeconds((MIN_BEAT_MS / len) * old));
    }
    for (const e of project.environments) {
      const len = e.endMs - e.startMs;
      if (len > 0) minDuration = Math.max(minDuration, ceilToSeconds((MIN_ENV_MS / len) * old));
    }
    const nPts = project.tension.points.length;
    if (nPts > 1) minDuration = Math.max(minDuration, (nPts - 1) * MIN_POINT_GAP_MS);
    if (newDuration < minDuration) {
      throw new Error('时长过短：等比缩放后会有分段小于最小长度，请先合并分段或减少时长跨度');
    }
    const next = cloneProject(project);
    const factor = newDuration / old;
    const scale = (t: number) => roundToSecondsMs(t * factor);
    next.durationMs = newDuration;
    for (const b of next.beats) {
      b.startMs = scale(b.startMs);
      b.endMs = scale(b.endMs);
    }
    next.beats[0].startMs = 0;
    next.beats[next.beats.length - 1].endMs = newDuration;
    next.beats = next.beats.filter((beat) => !(beat.kind === 'undecided' && beat.endMs <= beat.startMs));
    if (next.beats.length === 0) throw new Error('时长过短：缩放后没有可用的 Beat');
    for (const e of next.environments) {
      e.startMs = scale(e.startMs);
      e.endMs = scale(e.endMs);
    }
    next.environments[0].startMs = 0;
    next.environments[next.environments.length - 1].endMs = newDuration;
    for (let i = 0; i < next.beats.length; i++) {
      if (next.beats[i].kind !== 'undecided' && next.beats[i].endMs - next.beats[i].startMs < MIN_BEAT_MS) {
        throw new Error('时长过短：缩放后有 beat 小于最小长度，请先合并分段');
      }
    }
    for (let i = 0; i < next.environments.length; i++) {
      if (next.environments[i].endMs - next.environments[i].startMs < MIN_ENV_MS) {
        throw new Error('时长过短：缩放后有环境段小于最小长度，请先合并分段');
      }
    }
    next.tension.points = normalizePointTimes(
      next.tension.points.map((p) => ({ ...p, t: clamp(scale(p.t), 0, newDuration) })),
      newDuration,
    );
    normalizePointOwnerForProject(next);
    return next;
  }

  // extend / shrink: only the final beat and final environment segment change.
  const lastBeat = project.beats[project.beats.length - 1];
  const lastEnv = project.environments[project.environments.length - 1];
  if (lastBeat.locked) {
    throw new Error('最后一个 Beat 已锁定，无法修改总时长；请先解锁');
  }
  const minEnd = Math.max(
    MIN_DURATION_MS,
    lastBeat.startMs + minBeatDuration(lastBeat),
    lastEnv.startMs + MIN_ENV_MS,
  );
  if (newDuration < minEnd) {
    throw new Error('时长过短：最后一段 beat 或环境段不能小于最小长度');
  }
  const next = cloneProject(project);
  next.durationMs = newDuration;
  next.beats[next.beats.length - 1].endMs = newDuration;
  next.environments[next.environments.length - 1].endMs = newDuration;
  if (lastBeat.kind === 'undecided' && newDuration === lastBeat.startMs && next.beats.length > 1) {
    next.beats.pop();
  }

  const oldPts = next.tension.points;
  if (newDuration < old) {
    const kept = oldPts.filter((p) => p.t < newDuration);
    const beyond = oldPts.filter((p) => p.t >= newDuration);
    if (beyond.length > 0) {
      const last = beyond[beyond.length - 1];
      kept.push({ ...last, t: newDuration });
    }
    next.tension.points = normalizePointTimes(kept, newDuration);
  }
  normalizePointOwnerForProject(next);
  return next;
}

/**
 * Extend the level by stretching a trailing undecided Beat, or by appending a new undecided
 * Beat after the final Beat. Existing Beats and control points stay in place; the last
 * environment segment grows so both bands keep covering the full timeline.
 */
export function extendDurationWithPendingBeat(project: Project, newDurationMs: number): Project {
  if (!Number.isFinite(newDurationMs)) return project;
  const newDuration = roundToSecondsMs(newDurationMs);
  if (newDuration <= project.durationMs) return project;
  const next = cloneProject(project);
  const oldDuration = project.durationMs;
  const lastBeat = next.beats[next.beats.length - 1];
  if (lastBeat && lastBeat.kind === 'undecided' && !lastBeat.locked) {
    lastBeat.endMs = newDuration;
  } else {
    next.beats.push(blankUndecidedBeat(oldDuration, newDuration));
  }
  next.durationMs = newDuration;
  next.environments[next.environments.length - 1].endMs = newDuration;
  normalizePointOwnerForProject(next);
  return next;
}

export interface SnapOptions {
  magnet?: boolean;
  toleranceMs?: number;
  excludeBeatBoundaryIndex?: number;
  excludeEnvBoundaryIndex?: number;
  excludePointId?: string;
  excludeBeatId?: string;
  /** Upper bound for the grid result; defaults to the project duration. */
  maxTimeMs?: number;
}

/**
 * Quantize a dragged end boundary to the project grid. End-boundary drags only grow the level,
 * so targets at or below the current end are ignored.
 */
export function snapEndExtensionMs(project: Project, rawMs: number): number {
  if (!Number.isFinite(rawMs) || rawMs <= project.durationMs) return project.durationMs;
  const snapped = Math.round(rawMs / project.snapMs) * project.snapMs;
  return snapped > project.durationMs ? snapped : project.durationMs;
}

/**
 * Quantize a time to the project's snap grid. With `magnet` enabled by the caller (the editor
 * always enables it for time drags), a nearby timeline boundary or tension point within the
 * magnet tolerance wins over the grid.
 */
export function snapTimeMs(rawMs: number, project: Project, opts: SnapOptions = {}): number {
  const d = project.durationMs;
  const upper = opts.maxTimeMs ?? d;
  const clampedRaw = clamp(rawMs, 0, upper);
  const step = project.snapMs;
  const gridTime = clamp(Math.round(clampedRaw / step) * step, 0, upper);
  if (!opts.magnet || !(opts.toleranceMs && opts.toleranceMs > 0)) return gridTime;
  let best: number | null = null;
  let bestDist = Infinity;
  const consider = (time: number) => {
    if (!Number.isFinite(time)) return;
    const t = clamp(time, 0, d);
    const dist = Math.abs(t - clampedRaw);
    if (dist < bestDist) {
      best = t;
      bestDist = dist;
    }
  };
  const excludedBeat = opts.excludeBeatId
    ? project.beats.find((beat) => beat.id === opts.excludeBeatId)
    : null;
  for (let i = 0; i < project.beats.length; i++) {
    if (opts.excludeBeatBoundaryIndex === i) continue;
    const time = project.beats[i].startMs;
    if (excludedBeat && (time === excludedBeat.startMs || time === excludedBeat.endMs)) continue;
    consider(time);
  }
  if (!(excludedBeat && excludedBeat.endMs === d)) consider(d);
  for (let i = 0; i < project.environments.length; i++) {
    if (opts.excludeEnvBoundaryIndex === i) continue;
    consider(project.environments[i].startMs);
  }
  for (const p of project.tension.points) {
    if (opts.excludePointId === p.id) continue;
    consider(p.t);
  }
  if (best !== null && bestDist <= opts.toleranceMs + 1e-6) return best;
  return gridTime;
}

const SAMPLE_BOUNDARIES = [
  0, 43000, 70000, 83000, 108000, 128000, 163000, 188000, 225000, 243000, 341000, 358000, 510000,
  528000,
];

const SAMPLE_BEATS: Array<{
  kind: Beat['kind'];
  label: string;
  enemies: string[];
}> = [
  { kind: 'traversal', label: 'RIDE', enemies: [] },
  { kind: 'combat', label: '', enemies: ['MELEE', 'RANGE', 'MID-BOSS'] },
  { kind: 'traversal', label: 'RUN', enemies: [] },
  { kind: 'combat', label: '', enemies: ['MELEE', 'RANGE'] },
  { kind: 'traversal', label: 'PLATFORMING', enemies: [] },
  { kind: 'combat', label: '', enemies: ['MELEE', 'RANGE'] },
  { kind: 'traversal', label: 'PLATFORMING', enemies: [] },
  { kind: 'combat', label: '', enemies: ['MELEE', 'RANGE', 'MID-BOSS'] },
  { kind: 'traversal', label: 'RUN', enemies: [] },
  { kind: 'combat', label: 'WAVE DEFENCE', enemies: ['MELEE', 'RANGE', 'SNIPER'] },
  { kind: 'traversal', label: 'RUN', enemies: [] },
  { kind: 'combat', label: 'BOSS ARENA', enemies: ['BOSS'] },
  { kind: 'traversal', label: 'EPILOGUE', enemies: [] },
];

/** Reconstructed from the reference pacing chart: 13 beats, 8'48", four environments. */
export function makeSampleProject(): Project {
  const beats: Beat[] = SAMPLE_BEATS.map((spec, i) => ({
    id: `beat-${i + 1}`,
    startMs: SAMPLE_BOUNDARIES[i],
    endMs: SAMPLE_BOUNDARIES[i + 1],
    kind: spec.kind,
    label: spec.label,
    labelLayout: 'auto',
    enemies: spec.enemies.map((name, j) => ({ id: `enemy-${i + 1}-${j + 1}`, name })),
  }));
  const environments: EnvSegment[] = [
    { id: 'env-1', startMs: 0, endMs: 49000, kind: 'environment', label: 'OUTDOOR', color: COLORS.outdoor },
    { id: 'env-2', startMs: 49000, endMs: 163000, kind: 'environment', label: 'CAVE', color: COLORS.cave },
    { id: 'env-3', startMs: 163000, endMs: 358000, kind: 'environment', label: 'OUTDOOR', color: COLORS.outdoor },
    { id: 'env-4', startMs: 358000, endMs: 528000, kind: 'environment', label: 'CAVE', color: COLORS.cave },
  ];
  const curve: Array<[number, number]> = [
    [0, 0.1],
    [5000, 0.1],
    [48000, 0.4],
    [59000, 1.5],
    [82000, 0.4],
    [102000, 2.4],
    [128000, 0.4],
    [161000, 2.8],
    [184000, 1.6],
    [219000, 3.3],
    [276000, 0.7],
    [333000, 4.1],
    [367000, 0.7],
    [436000, 4.1],
    [458000, 6.3],
    [504000, 9.3],
    [528000, 0],
  ];
  const display: DisplayOptions = {
    showTitle: false,
    showBeatCount: true,
    showDuration: true,
    showMinuteGrid: true,
    showMetricScale: true,
  };
  return {
    version: 16,
    title: '关卡节奏示例',
    durationMs: 528000,
    snapMs: DEFAULT_SNAP_MS,
    enemyPresets: [...DEFAULT_ENEMY_PRESETS],
    enemyCategories: [],
    enemyPresetCategories: {},
    enemyPresetNotes: {},
    environments,
    beats,
    tension: {
      label: DEFAULT_TENSION_LABEL,
      points: curve.map(([t, v], i) => ({ id: `pt-${i + 1}`, t, v })),
      strokeWidth: TENSION_STYLE_LIMITS.strokeWidth.default,
      pointRadius: TENSION_STYLE_LIMITS.pointRadius.default,
    },
    display,
  };
}

/** A clean starting point: 2 minutes, 4 alternating beats, one environment, a gentle curve. */
export function makeBlankProject(): Project {
  const ids = [newId('beat'), newId('beat'), newId('beat'), newId('beat')];
  const envId = newId('env');
  const p0 = newId('pt');
  const p1 = newId('pt');
  const p2 = newId('pt');
  return {
    version: 16,
    title: '未命名关卡',
    durationMs: 120000,
    snapMs: DEFAULT_SNAP_MS,
    enemyPresets: [...DEFAULT_ENEMY_PRESETS],
    enemyCategories: [],
    enemyPresetCategories: {},
    enemyPresetNotes: {},
    environments: [{ id: envId, startMs: 0, endMs: 120000, kind: 'environment', label: 'OUTDOOR', color: COLORS.outdoor }],
    beats: [
      { id: ids[0], startMs: 0, endMs: 30000, kind: 'traversal', label: '', labelLayout: 'auto', enemies: [] },
      { id: ids[1], startMs: 30000, endMs: 60000, kind: 'combat', label: '', labelLayout: 'auto', enemies: [] },
      { id: ids[2], startMs: 60000, endMs: 90000, kind: 'traversal', label: '', labelLayout: 'auto', enemies: [] },
      { id: ids[3], startMs: 90000, endMs: 120000, kind: 'combat', label: '', labelLayout: 'auto', enemies: [] },
    ],
    tension: {
      label: DEFAULT_TENSION_LABEL,
      points: [
        { id: p0, t: 0, v: 0.8 },
        { id: p1, t: 60000, v: 3.5 },
        { id: p2, t: 120000, v: 0.8 },
      ],
      strokeWidth: TENSION_STYLE_LIMITS.strokeWidth.default,
      pointRadius: TENSION_STYLE_LIMITS.pointRadius.default,
    },
    display: {
      showTitle: false,
      showBeatCount: true,
      showDuration: true,
      showMinuteGrid: true,
      showMetricScale: true,
    },
  };
}
