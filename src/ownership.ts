import type { Beat, Project, TensionPoint } from './types';

/**
 * Return the two Beat intervals sharing the exact time `t` (if `t` is an internal boundary).
 */
export function boundaryBeatsAt(project: Project, t: number): [Beat, Beat] | null {
  for (let i = 1; i < project.beats.length; i++) {
    if (project.beats[i].startMs === t) return [project.beats[i - 1], project.beats[i]];
  }
  return null;
}

/**
 * Default ownership rule for a control point at time `t`:
 * - interior points belong to the containing Beat;
 * - the two endpoints belong to the first / last Beat;
 * - at an internal boundary a determined Beat wins over an undecided one;
 * - with two determined or two undecided neighbours, the left Beat wins.
 */
export function defaultOwnerBeatIdAt(project: Project, t: number): string | null {
  const beats = project.beats;
  if (beats.length === 0) return null;
  if (t <= beats[0].startMs) return beats[0].id;
  if (t >= beats[beats.length - 1].endMs) return beats[beats.length - 1].id;
  const pair = boundaryBeatsAt(project, t);
  if (pair) {
    const [left, right] = pair;
    if (left.kind === 'undecided' && right.kind !== 'undecided') return right.id;
    return left.id;
  }
  const containing = beats.find((beat) => t > beat.startMs && t < beat.endMs);
  return containing?.id ?? null;
}

/**
 * Resolve which Beat owns a control point. A stored ownerBeatId only counts while the point
 * still sits on a boundary shared by that Beat; otherwise the default rule applies.
 */
export function resolvePointOwnerBeatId(project: Project, point: TensionPoint): string | null {
  const pair = boundaryBeatsAt(project, point.t);
  if (pair && point.ownerBeatId && (point.ownerBeatId === pair[0].id || point.ownerBeatId === pair[1].id)) {
    return point.ownerBeatId;
  }
  return defaultOwnerBeatIdAt(project, point.t);
}

export function ownerBeatForPoint(project: Project, point: TensionPoint): Beat | null {
  const ownerId = resolvePointOwnerBeatId(project, point);
  return ownerId ? project.beats.find((beat) => beat.id === ownerId) ?? null : null;
}

export function isPointLocked(project: Project, point: TensionPoint): boolean {
  return ownerBeatForPoint(project, point)?.locked === true;
}

/**
 * True while adding a control point at `t` would belong to a locked Beat, or fall inside
 * one (closed interval, so shared locked boundaries cannot be turned into locked points).
 */
export function isTimeInLockedBeat(project: Project, t: number): boolean {
  const pair = boundaryBeatsAt(project, t);
  if (pair) {
    if (pair.some((beat) => beat.locked)) return true;
    return false;
  }
  if (t <= project.beats[0].startMs) return project.beats[0].locked === true;
  if (t >= project.durationMs) return project.beats[project.beats.length - 1].locked === true;
  const containing = project.beats.find((beat) => t > beat.startMs && t < beat.endMs);
  return containing?.locked === true;
}

/**
 * Would a point placed at `t` (keeping its explicit boundary owner if still applicable)
 * become owned by a locked Beat?
 */
export function wouldPointBeLockedAt(project: Project, point: TensionPoint, t: number): boolean {
  const pair = boundaryBeatsAt(project, t);
  let ownerId: string | null;
  if (pair && point.ownerBeatId && (point.ownerBeatId === pair[0].id || point.ownerBeatId === pair[1].id)) {
    ownerId = point.ownerBeatId;
  } else {
    ownerId = defaultOwnerBeatIdAt(project, t);
  }
  return ownerId ? project.beats.find((beat) => beat.id === ownerId)?.locked === true : false;
}

/**
 * Drop stale or redundant manual ownership fields after Beats move / split / merge:
 * only a boundary point owned explicitly against the default rule keeps `ownerBeatId`.
 */
export function normalizePointOwnerForProject(project: Project): void {
  for (const point of project.tension.points) {
    if (!point.ownerBeatId) continue;
    const pair = boundaryBeatsAt(project, point.t);
    if (!pair || (pair[0].id !== point.ownerBeatId && pair[1].id !== point.ownerBeatId)) {
      delete point.ownerBeatId;
      continue;
    }
    if (defaultOwnerBeatIdAt(project, point.t) === point.ownerBeatId) delete point.ownerBeatId;
  }
}
