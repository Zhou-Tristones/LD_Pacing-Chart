import { describe, expect, it } from 'vitest';
import { addTensionPoint, makeBlankProject, makeSampleProject, setBeatLocked, setPointOwner } from './model';
import {
  boundaryBeatsAt,
  defaultOwnerBeatIdAt,
  isPointLocked,
  isTimeInLockedBeat,
  normalizePointOwnerForProject,
  ownerBeatForPoint,
  resolvePointOwnerBeatId,
  wouldPointBeLockedAt,
} from './ownership';
import type { BeatKind, Project } from './types';

function must<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('expected a non-null value');
  return value;
}

function withBeatKind(project: Project, index: number, kind: BeatKind): Project {
  return {
    ...project,
    beats: project.beats.map((beat, i) => (i === index ? { ...beat, kind } : beat)),
  };
}

describe('control point ownership', () => {
  it('resolves the default owner for endpoints, interiors and boundaries', () => {
    const p = makeBlankProject();
    const sample = makeSampleProject();
    expect(boundaryBeatsAt(p, 0)).toBeNull();
    expect(boundaryBeatsAt(p, 10000)).toBeNull();
    expect(boundaryBeatsAt(p, 60000)?.map((beat) => beat.id)).toEqual([
      p.beats[1].id,
      p.beats[2].id,
    ]);

    expect(defaultOwnerBeatIdAt(p, 0)).toBe(p.beats[0].id);
    expect(defaultOwnerBeatIdAt(p, 10000)).toBe(p.beats[0].id);
    expect(defaultOwnerBeatIdAt(p, 60000)).toBe(p.beats[1].id);
    expect(defaultOwnerBeatIdAt(p, p.durationMs)).toBe(p.beats[3].id);
    expect(defaultOwnerBeatIdAt(sample, 0)).toBe(sample.beats[0].id);
    expect(defaultOwnerBeatIdAt(sample, sample.durationMs)).toBe(sample.beats[12].id);

    const pendingLeft = withBeatKind(p, 1, 'undecided');
    expect(defaultOwnerBeatIdAt(pendingLeft, 60000)).toBe(p.beats[2].id);

    const bothPending = withBeatKind(pendingLeft, 2, 'undecided');
    expect(defaultOwnerBeatIdAt(bothPending, 60000)).toBe(p.beats[1].id);
  });

  it('honours a stored owner only on its current shared boundary', () => {
    const p = makeBlankProject();
    const boundary = p.tension.points.find((point) => point.t === 60000)!;
    expect(resolvePointOwnerBeatId(p, boundary)).toBe(p.beats[1].id);
    expect(resolvePointOwnerBeatId(p, { ...boundary, ownerBeatId: p.beats[2].id })).toBe(p.beats[2].id);
    expect(resolvePointOwnerBeatId(p, { ...boundary, ownerBeatId: p.beats[0].id })).toBe(p.beats[1].id);
    expect(ownerBeatForPoint(p, { ...boundary, ownerBeatId: p.beats[2].id })?.id).toBe(p.beats[2].id);

    const interior = { id: 'interior', t: 10000, v: 1 };
    expect(resolvePointOwnerBeatId(p, { ...interior, ownerBeatId: p.beats[2].id })).toBe(p.beats[0].id);

    const endpoint = p.tension.points.find((point) => point.t === p.durationMs)!;
    expect(resolvePointOwnerBeatId(p, { ...endpoint, ownerBeatId: p.beats[0].id })).toBe(p.beats[3].id);
  });

  it('normalises redundant and stale manual owners out of a project', () => {
    let p = makeBlankProject();
    p = must(addTensionPoint(p, 30000, 2)).project;
    p = must(addTensionPoint(p, 90000, 2)).project;
    const next: Project = {
      ...p,
      tension: {
        ...p.tension,
        points: p.tension.points.map((point) => ({ ...point })),
      },
    };
    const pointAt = (t: number) => next.tension.points.find((point) => point.t === t)!;
    pointAt(60000).ownerBeatId = p.beats[1].id;
    pointAt(30000).ownerBeatId = p.beats[1].id;
    pointAt(90000).ownerBeatId = p.beats[0].id;
    pointAt(0).ownerBeatId = p.beats[2].id;

    normalizePointOwnerForProject(next);

    expect(pointAt(60000).ownerBeatId).toBeUndefined();
    expect(pointAt(30000).ownerBeatId).toBe(p.beats[1].id);
    expect(pointAt(90000).ownerBeatId).toBeUndefined();
    expect(pointAt(0).ownerBeatId).toBeUndefined();
  });
});

describe('locked ownership', () => {
  it('locks exactly the points owned by a locked Beat', () => {
    const p = makeBlankProject();
    const boundary = p.tension.points.find((point) => point.t === 60000)!;

    const lockedLeft = setBeatLocked(p, p.beats[1].id, true);
    expect(isPointLocked(lockedLeft, boundary)).toBe(true);
    expect(isPointLocked(lockedLeft, { ...boundary, ownerBeatId: p.beats[2].id })).toBe(false);

    const lockedRight = setBeatLocked(p, p.beats[2].id, true);
    expect(isPointLocked(lockedRight, boundary)).toBe(false);

    const explicit = setPointOwner(p, boundary.id, p.beats[2].id);
    const explicitLocked = setBeatLocked(explicit, p.beats[2].id, true);
    const explicitPoint = explicitLocked.tension.points.find((point) => point.id === boundary.id)!;
    expect(isPointLocked(explicitLocked, explicitPoint)).toBe(true);
  });

  it('blocks changing ownership away from or into a locked Beat', () => {
    const p = makeBlankProject();
    const boundary = p.tension.points.find((point) => point.t === 60000)!;

    const lockedLeft = setBeatLocked(p, p.beats[1].id, true);
    expect(setPointOwner(lockedLeft, boundary.id, p.beats[2].id)).toBe(lockedLeft);

    const lockedRight = setBeatLocked(p, p.beats[2].id, true);
    const rightPoint = lockedRight.tension.points.find((point) => point.id === boundary.id)!;
    expect(setPointOwner(lockedRight, rightPoint.id, p.beats[2].id)).toBe(lockedRight);

    const explicit = setPointOwner(p, boundary.id, p.beats[2].id);
    const explicitLocked = setBeatLocked(explicit, p.beats[2].id, true);
    expect(setPointOwner(explicitLocked, boundary.id, p.beats[1].id)).toBe(explicitLocked);

    expect(setPointOwner(p, boundary.id, p.beats[1].id)).toBe(p);
    expect(setPointOwner(p, p.tension.points.find((point) => point.t === 0)!.id, p.beats[2].id)).toBe(p);
    expect(setPointOwner(p, boundary.id, p.beats[0].id)).toBe(p);
  });

  it('detects times that fall inside or on the edge of a locked Beat', () => {
    const p = makeBlankProject();
    const lockedFirst = setBeatLocked(p, p.beats[0].id, true);
    expect(isTimeInLockedBeat(lockedFirst, 0)).toBe(true);
    expect(isTimeInLockedBeat(lockedFirst, 10000)).toBe(true);
    expect(isTimeInLockedBeat(lockedFirst, 30000)).toBe(true);
    expect(isTimeInLockedBeat(lockedFirst, 30001)).toBe(false);

    const lockedSecond = setBeatLocked(p, p.beats[1].id, true);
    expect(isTimeInLockedBeat(lockedSecond, 0)).toBe(false);
    expect(isTimeInLockedBeat(lockedSecond, 30000)).toBe(true);
    expect(isTimeInLockedBeat(lockedSecond, 45000)).toBe(true);
    expect(isTimeInLockedBeat(lockedSecond, 60000)).toBe(true);
    expect(isTimeInLockedBeat(lockedSecond, 60001)).toBe(false);
  });

  it('predicts whether a moved point would become locked', () => {
    const p = makeBlankProject();
    const lockedSecond = setBeatLocked(p, p.beats[1].id, true);
    const point = p.tension.points.find((candidate) => candidate.t === 0)!;

    expect(wouldPointBeLockedAt(lockedSecond, point, 45000)).toBe(true);
    expect(wouldPointBeLockedAt(lockedSecond, point, 30000)).toBe(false);
    expect(wouldPointBeLockedAt(lockedSecond, point, 60001)).toBe(false);

    const explicit = { ...point, ownerBeatId: p.beats[1].id };
    expect(wouldPointBeLockedAt(lockedSecond, explicit, 30000)).toBe(true);
    expect(wouldPointBeLockedAt(lockedSecond, explicit, 45000)).toBe(true);
    expect(wouldPointBeLockedAt(lockedSecond, explicit, 0)).toBe(false);
  });
});
