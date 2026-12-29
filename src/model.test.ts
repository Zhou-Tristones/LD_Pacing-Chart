import { describe, expect, it } from 'vitest';
import {
  addEnemyCategory,
  addEnemyPreset,
  addOrIncrementEnemyTag,
  addEnemyTag,
  addTensionPoint,
  createPendingBeatByDrag,
  deleteBeat,
  deleteEnv,
  decrementEnemyTag,
  deleteEnemyCategory,
  enemyCategoryNameProblem,
  enemyPresetNameProblem,
  extendDurationWithPendingBeat,
  mergeBeatLeft,
  mergeBeatRight,
  mergeEnvLeft,
  mergeEnvRight,
  moveBeatBoundary,
  moveEnvBoundary,
  moveEnemyPresetToCategory,
  moveEnemyTag,
  moveEnemyTagTo,
  moveLockedBeat,
  moveTensionPoint,
  normalizePointTimes,
  removeEnemyPreset,
  removeEnemyTag,
  removeTensionPoint,
  renameEnemyCategory,
  renameEnemyPreset,
  reorderEnemyPreset,
  setBeatLocked,
  setDuration,
  setEnemyPresetNote,
  setPointOwner,
  setSnapMs,
  setTensionEvent,
  setTensionLabel,
  setTensionPointLabel,
  setTensionStyle,
  snapEndExtensionMs,
  snapTimeMs,
  splitBeat,
  splitEnv,
  updateBeat,
  updateEnemyTag,
  updateProject,
  makeBlankProject,
  makeSampleProject,
} from './model';
import { TENSION_STYLE_LIMITS, magnetToleranceMs } from './layout';
import { DEFAULT_ENEMY_PRESETS } from './enemies';
import { isPointLocked } from './ownership';

function must<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('expected a non-null value');
  return value;
}

describe('project factories', () => {
  it('builds the 13-beat reference sample', () => {
    const p = makeSampleProject();
    expect(p.version).toBe(16);
    expect(p.durationMs).toBe(528000);
    expect(p.beats).toHaveLength(13);
    expect(p.environments).toHaveLength(4);
    expect(p.tension.points).toHaveLength(17);
    expect(p.beats[0].startMs).toBe(0);
    expect(p.beats[12].endMs).toBe(528000);
    expect(p.tension.strokeWidth).toBe(5.5);
    expect(p.tension.pointRadius).toBe(6.5);
    expect(p.tension.label).toBe('紧张度');
    expect(p.enemyPresets).toEqual([...DEFAULT_ENEMY_PRESETS]);
    expect(p.display.showMetricScale).toBe(true);
    for (let i = 1; i < p.beats.length; i++) {
      expect(p.beats[i].startMs).toBe(p.beats[i - 1].endMs);
    }
    expect(p.beats[1].enemies.map((e) => e.name)).toEqual(['MELEE', 'RANGE', 'MID-BOSS']);
    expect(p.beats[11].enemies.map((e) => e.name)).toEqual(['BOSS']);
    expect(p.tension.points[0]).toMatchObject({ t: 0, v: 0.1 });
    expect(p.tension.points[16]).toMatchObject({ t: 528000, v: 0 });
  });

  it('builds the blank template', () => {
    const p = makeBlankProject();
    expect(p.version).toBe(16);
    expect(p.durationMs).toBe(120000);
    expect(p.beats.map((b) => [b.startMs, b.endMs])).toEqual([
      [0, 30000],
      [30000, 60000],
      [60000, 90000],
      [90000, 120000],
    ]);
    expect(p.environments).toHaveLength(1);
    expect(p.tension.points.map((pt) => pt.t)).toEqual([0, 60000, 120000]);
    expect(p.tension.points.map((pt) => pt.v)).toEqual([0.8, 3.5, 0.8]);
    expect(p.tension.label).toBe('紧张度');
    expect(p.enemyPresets).toEqual([...DEFAULT_ENEMY_PRESETS]);
    expect(p.display.showMetricScale).toBe(true);
    expect(p.beats[0].kind).toBe('traversal');
    expect(p.beats[1].kind).toBe('combat');
    expect(p.tension.strokeWidth).toBe(5.5);
    expect(p.tension.pointRadius).toBe(6.5);
  });
});

describe('tension curve style', () => {
  it('snaps and clamps style edits without mutating the input project', () => {
    expect(TENSION_STYLE_LIMITS.strokeWidth.max).toBe(10);
    expect(TENSION_STYLE_LIMITS.pointRadius.max).toBe(12);
    const p = makeSampleProject();
    expect(TENSION_STYLE_LIMITS.strokeWidth.default).toBe(5.5);
    expect(TENSION_STYLE_LIMITS.pointRadius.default).toBe(6.5);
    const thicker = setTensionStyle(p, 'strokeWidth', 8.26);
    expect(thicker.tension.strokeWidth).toBe(8.5);
    expect(thicker.tension.pointRadius).toBe(p.tension.pointRadius);
    expect(thicker.tension.points).toEqual(p.tension.points);
    expect(setTensionStyle(p, 'strokeWidth', 999).tension.strokeWidth).toBe(
      TENSION_STYLE_LIMITS.strokeWidth.max,
    );
    expect(setTensionStyle(p, 'pointRadius', 999).tension.pointRadius).toBe(
      TENSION_STYLE_LIMITS.pointRadius.max,
    );
    expect(setTensionStyle(p, 'pointRadius', 0).tension.pointRadius).toBe(
      TENSION_STYLE_LIMITS.pointRadius.min,
    );
    expect(setTensionStyle(p, 'strokeWidth', Number.NaN)).toBe(p);
    expect(setTensionStyle(p, 'strokeWidth', p.tension.strokeWidth)).toBe(p);
    expect(p.tension.strokeWidth).toBe(5.5);
  });
});

describe('emotion metric label', () => {
  it('normalizes custom labels without mutating the input project', () => {
    const p = makeSampleProject();
    const next = setTensionLabel(p, '  惊吓   峰值 ');
    expect(next.tension.label).toBe('惊吓 峰值');
    expect(p.tension.label).toBe('紧张度');
    expect(next.tension.points).toEqual(p.tension.points);
    expect(setTensionLabel(makeBlankProject(), '兴奋度').tension.label).toBe('兴奋度');
    expect(setTensionLabel(p, '   ').tension.label).toBe('紧张度');
    expect(setTensionLabel(p, '紧张度')).toBe(p);
    const long = setTensionLabel(p, '一'.repeat(30));
    expect(Array.from(long.tension.label)).toHaveLength(20);
  });
});

describe('beat and environment boundaries', () => {
  it('moves a shared beat boundary without mutating the input', () => {
    const p = makeSampleProject();
    const next = moveBeatBoundary(p, 1, 60000);
    expect(next.beats[0].endMs).toBe(60000);
    expect(next.beats[1].startMs).toBe(60000);
    expect(p.beats[0].endMs).toBe(43000);
    expect(next).not.toBe(p);
  });

  it('clamps beat boundaries to the minimum beat length', () => {
    const p = makeSampleProject();
    expect(moveBeatBoundary(p, 1, 0).beats[1].startMs).toBe(1000);
    expect(moveBeatBoundary(p, 1, 999999).beats[1].startMs).toBe(70000 - 1000);
    expect(moveBeatBoundary(p, 0, 1000)).toBe(p);
    expect(moveBeatBoundary(p, 13, 1000)).toBe(p);
  });

  it('lets a neighbouring Beat collapse an undecided Beat to zero and remove it', () => {
    const rightPending = updateProject(makeSampleProject(), (draft) => {
      draft.beats[2].kind = 'undecided';
      draft.beats[2].label = '';
      draft.beats[2].enemies = [];
    });
    const rightCollapsed = moveBeatBoundary(rightPending, 2, 83000);
    expect(rightCollapsed.beats.some((b) => b.id === 'beat-3')).toBe(false);
    expect(rightCollapsed.beats.find((b) => b.id === 'beat-2')).toMatchObject({
      startMs: 43000,
      endMs: 83000,
    });
    expect(rightCollapsed.beats.find((b) => b.id === 'beat-4')?.startMs).toBe(83000);

    const leftPending = updateProject(makeSampleProject(), (draft) => {
      draft.beats[1].kind = 'undecided';
      draft.beats[1].label = '';
      draft.beats[1].enemies = [];
    });
    const leftCollapsed = moveBeatBoundary(leftPending, 1, 70000);
    expect(leftCollapsed.beats.some((b) => b.id === 'beat-2')).toBe(false);
    expect(leftCollapsed.beats.find((b) => b.id === 'beat-1')?.endMs).toBe(70000);
    expect(leftCollapsed.beats.find((b) => b.id === 'beat-3')?.startMs).toBe(70000);
  });

  it('keeps a zero-length undecided placeholder during a drag preview', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.beats[2].kind = 'undecided';
      draft.beats[2].label = '';
      draft.beats[2].enemies = [];
    });
    const preview = moveBeatBoundary(p, 2, 83000, false);
    expect(preview.beats.find((b) => b.id === 'beat-3')).toMatchObject({
      startMs: 83000,
      endMs: 83000,
      kind: 'undecided',
    });
    expect(preview.beats.find((b) => b.id === 'beat-2')?.endMs).toBe(83000);
  });

  it('moves and clamps environment boundaries', () => {
    const p = makeSampleProject();
    const next = moveEnvBoundary(p, 1, 60000);
    expect(next.environments[0].endMs).toBe(60000);
    expect(next.environments[1].startMs).toBe(60000);
    expect(p.environments[0].endMs).toBe(49000);
    expect(moveEnvBoundary(p, 1, -10).environments[1].startMs).toBe(1000);
    expect(moveEnvBoundary(p, 1, 1e9).environments[1].startMs).toBe(163000 - 1000);
    expect(moveEnvBoundary(p, 0, 1000)).toBe(p);
    expect(moveEnvBoundary(p, 4, 1000)).toBe(p);
  });
});

describe('split and merge operations', () => {
  it('splits a beat at the given time and leaves the right side empty', () => {
    const p = makeSampleProject();
    const res = must(splitBeat(p, 'beat-1', 30000));
    expect(res.project.beats).toHaveLength(14);
    const left = res.project.beats[0];
    const right = res.project.beats[1];
    expect(left.endMs).toBe(30000);
    expect(left.label).toBe('RIDE');
    expect(right.id).toBe(res.newBeatId);
    expect(right).toMatchObject({ startMs: 30000, endMs: 43000, kind: 'traversal', label: '', enemies: [] });
    expect(p.beats).toHaveLength(13);
  });

  it('splits a combat beat and copies layout and explicit color', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.beats[1].color = '#ff0000';
    });
    const res = must(splitBeat(p, 'beat-2', 57000));
    const right = res.project.beats[2];
    expect(res.project.beats[1].endMs).toBe(57000);
    expect(right.kind).toBe('combat');
    expect(right.color).toBe('#ff0000');
    expect(right.enemies).toEqual([]);
    expect(res.project.beats[1].enemies).toHaveLength(3);
  });

  it('keeps undecided beats as placeholders when splitting', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.beats[0].kind = 'undecided';
      delete draft.beats[0].color;
    });
    const res = must(splitBeat(p, 'beat-1', 30000));
    expect(res.project.beats[0].kind).toBe('undecided');
    expect(res.project.beats[1].kind).toBe('undecided');
    expect('color' in res.project.beats[1]).toBe(false);
  });

  it('splits a tiny undecided Beat down to one second per side', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.beats[1].kind = 'undecided';
      draft.beats[1].label = '';
      draft.beats[1].enemies = [];
      draft.beats[1].endMs = 45000;
      draft.beats[2].startMs = 45000;
    });
    const res = must(splitBeat(p, 'beat-2', 44000));
    expect(res.project.beats[1]).toMatchObject({ startMs: 43000, endMs: 44000, kind: 'undecided' });
    expect(res.project.beats[2]).toMatchObject({ startMs: 44000, endMs: 45000, kind: 'undecided' });
    expect(splitBeat(p, 'beat-2', 43000)).toBeNull();
    expect(splitBeat(p, 'beat-2', 44500)).toBeNull();
    expect(splitBeat(p, 'beat-2', 45000)).toBeNull();
  });

  it('prefers a decided kind when merging an undecided beat with a decided one', () => {
    const coloredCombat = updateProject(makeSampleProject(), (draft) => {
      draft.beats[0].kind = 'undecided';
      delete draft.beats[0].color;
      draft.beats[1].color = '#123456';
    });
    const mergedLeft = mergeBeatLeft(coloredCombat, 'beat-2');
    expect(mergedLeft.beats[0]).toMatchObject({ id: 'beat-1', kind: 'combat', endMs: 70000 });
    expect(mergedLeft.beats[0].color).toBe('#123456');

    const undecidedRight = updateProject(makeSampleProject(), (draft) => {
      draft.beats[0].color = '#222222';
      draft.beats[1].kind = 'undecided';
      delete draft.beats[1].color;
    });
    const mergedRight = mergeBeatRight(undecidedRight, 'beat-1');
    expect(mergedRight.beats[0]).toMatchObject({ id: 'beat-2', kind: 'traversal', startMs: 0 });
    expect(mergedRight.beats[0].color).toBe('#222222');

    const twoPlaceholders = updateProject(makeSampleProject(), (draft) => {
      draft.beats[0].kind = 'undecided';
      draft.beats[1].kind = 'undecided';
      draft.beats[0].color = '#111111';
      delete draft.beats[1].color;
    });
    const mergedPlaceholders = mergeBeatLeft(twoPlaceholders, 'beat-2');
    expect(mergedPlaceholders.beats[0].kind).toBe('undecided');
    expect('color' in mergedPlaceholders.beats[0]).toBe(false);
  });

  it('refuses to split when either side would be too short', () => {
    const p = makeSampleProject();
    expect(splitBeat(p, 'beat-2', 43000 + 100)).toBeNull();
    expect(splitBeat(p, 'beat-2', 70000 - 100)).toBeNull();
    expect(splitBeat(p, 'missing', 50000)).toBeNull();
  });

  it('splits an environment segment and copies label and color', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.environments[0].note = '原始环境备注';
    });
    const res = must(splitEnv(p, 'env-1', 20000));
    expect(res.project.environments).toHaveLength(5);
    expect(res.project.environments[0].endMs).toBe(20000);
    expect(res.project.environments[1]).toMatchObject({
      id: res.newEnvId,
      startMs: 20000,
      endMs: 49000,
      label: 'OUTDOOR',
      color: '#c1dafc',
    });
    expect(res.project.environments[0].note).toBe('原始环境备注');
    expect(res.project.environments[1].note).toBeUndefined();
    expect(splitEnv(p, 'env-1', 100)).toBeNull();
    expect(splitEnv(p, 'nope', 1000)).toBeNull();
  });

  it('merges beats left and right; deleteBeat turns the beat into a blank placeholder', () => {
    const p = makeSampleProject();
    const left = mergeBeatLeft(p, 'beat-2');
    expect(left.beats).toHaveLength(12);
    expect(left.beats[0].endMs).toBe(70000);
    expect(left.beats.some((b) => b.id === 'beat-2')).toBe(false);
    const right = mergeBeatRight(p, 'beat-2');
    expect(right.beats).toHaveLength(12);
    expect(right.beats[1].startMs).toBe(43000);
    expect(right.beats.some((b) => b.id === 'beat-2')).toBe(false);
    expect(mergeBeatLeft(p, 'beat-1')).toBe(p);
    expect(mergeBeatRight(p, 'beat-13')).toBe(p);

    const decorated = updateBeat(p, 'beat-2', (beat) => {
      beat.kind = 'custom';
      beat.label = '疾跑';
      beat.labelLayout = 'vertical';
      beat.color = '#123456';
      beat.note = '测试备注';
    });
    const result = deleteBeat(decorated, 'beat-2');
    expect(result).not.toBeNull();
    const cleared = result!.project;
    expect(result!.survivorId).toBe('beat-2');
    expect(cleared.beats).toHaveLength(13);
    expect(cleared.beats.map((b) => b.id)).toEqual(p.beats.map((b) => b.id));
    expect(cleared.beats[1]).toMatchObject({
      id: 'beat-2',
      startMs: p.beats[1].startMs,
      endMs: p.beats[1].endMs,
      kind: 'undecided',
      label: '',
      labelLayout: 'auto',
      enemies: [],
    });
    expect('color' in cleared.beats[1]).toBe(false);
    expect(cleared.beats[1].note).toBeUndefined();
    expect(cleared.environments).toEqual(p.environments);
    expect(cleared.tension).toEqual(p.tension);
    expect(cleared.enemyPresets).toEqual(p.enemyPresets);
    expect(p.beats[1].kind).toBe('combat');
    expect(deleteBeat(cleared, 'beat-2')).toBeNull();
    expect(deleteBeat(p, 'missing')).toBeNull();
  });

  it('merges into a left undecided neighbour and keeps that placeholder content', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      const left = draft.beats[0];
      left.kind = 'undecided';
      delete left.color;
      left.label = '左侧待定';
      left.labelLayout = 'vertical';
      left.note = '保留左侧备注';
      left.enemies = [{ id: 'left-enemy', name: 'LEFT', count: 2 }];
      draft.beats[1].kind = 'custom';
      draft.beats[1].label = '将被清空';
    });
    const result = deleteBeat(p, 'beat-2');
    expect(result).not.toBeNull();
    expect(result!.survivorId).toBe('beat-1');
    expect(result!.project.beats).toHaveLength(12);
    expect(result!.project.beats[0]).toMatchObject({
      id: 'beat-1',
      startMs: 0,
      endMs: 70000,
      kind: 'undecided',
      label: '左侧待定',
      labelLayout: 'vertical',
      note: '保留左侧备注',
      enemies: [{ id: 'left-enemy', name: 'LEFT', count: 2 }],
    });
    expect('color' in result!.project.beats[0]).toBe(false);
    expect(result!.project.beats.some((beat) => beat.id === 'beat-2')).toBe(false);
    expect(result!.project.beats[1]).toMatchObject({ id: 'beat-3', startMs: 70000 });
    expect(result!.project.durationMs).toBe(p.durationMs);
    expect(result!.project.environments).toEqual(p.environments);
    expect(result!.project.tension).toEqual(p.tension);
    expect(result!.project.enemyPresets).toEqual(p.enemyPresets);
  });

  it('merges into a right undecided neighbour when the left side is decided', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      const right = draft.beats[2];
      right.kind = 'undecided';
      delete right.color;
      right.label = '右侧待定';
      right.labelLayout = 'vertical';
      right.note = '保留右侧备注';
      right.enemies = [{ id: 'right-enemy', name: 'RIGHT', count: 3 }];
      draft.beats[1].kind = 'custom';
      draft.beats[1].label = '将被清空';
    });
    const result = deleteBeat(p, 'beat-2');
    expect(result).not.toBeNull();
    expect(result!.survivorId).toBe('beat-3');
    expect(result!.project.beats).toHaveLength(12);
    expect(result!.project.beats[0]).toMatchObject({ id: 'beat-1', endMs: 43000, kind: 'traversal' });
    expect(result!.project.beats[1]).toMatchObject({
      id: 'beat-3',
      startMs: 43000,
      endMs: 83000,
      kind: 'undecided',
      label: '右侧待定',
      labelLayout: 'vertical',
      note: '保留右侧备注',
      enemies: [{ id: 'right-enemy', name: 'RIGHT', count: 3 }],
    });
    expect('color' in result!.project.beats[1]).toBe(false);
    expect(result!.project.beats.some((beat) => beat.id === 'beat-2')).toBe(false);
    expect(result!.project.durationMs).toBe(p.durationMs);
  });

  it('merges both undecided neighbours into one placeholder, preferring the left content', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.beats[0].kind = 'undecided';
      delete draft.beats[0].color;
      draft.beats[0].label = '左待定';
      draft.beats[0].note = '左备注';
      draft.beats[1].kind = 'undecided';
      delete draft.beats[1].color;
      draft.beats[1].label = '将删除';
      draft.beats[1].note = '将被清空';
      draft.beats[2].kind = 'undecided';
      delete draft.beats[2].color;
      draft.beats[2].label = '右待定';
      draft.beats[2].note = '右备注';
    });
    const result = deleteBeat(p, 'beat-2');
    expect(result).not.toBeNull();
    expect(result!.survivorId).toBe('beat-1');
    expect(result!.project.beats).toHaveLength(11);
    expect(result!.project.beats[0]).toMatchObject({
      id: 'beat-1',
      startMs: 0,
      endMs: 83000,
      kind: 'undecided',
      label: '左待定',
      note: '左备注',
      enemies: [],
    });
    expect('color' in result!.project.beats[0]).toBe(false);
    expect(result!.project.beats.some((beat) => beat.id === 'beat-2' || beat.id === 'beat-3')).toBe(false);
    expect(result!.project.beats[1]).toMatchObject({ id: 'beat-4', startMs: 83000 });
    expect(result!.project.durationMs).toBe(p.durationMs);
  });

  it('merges an already blank placeholder when it touches another placeholder', () => {
    const blanked = deleteBeat(makeSampleProject(), 'beat-2')!.project;
    const withLeft = updateBeat(blanked, 'beat-1', (beat) => {
      beat.kind = 'undecided';
      delete beat.color;
      beat.label = '左占位';
    });
    const result = deleteBeat(withLeft, 'beat-2');
    expect(result).not.toBeNull();
    expect(result!.survivorId).toBe('beat-1');
    expect(result!.project.beats).toHaveLength(12);
    expect(result!.project.beats[0]).toMatchObject({
      id: 'beat-1',
      startMs: 0,
      endMs: 70000,
      kind: 'undecided',
      label: '左占位',
    });
    expect(result!.project.beats.some((beat) => beat.id === 'beat-2')).toBe(false);
    expect(result!.project.durationMs).toBe(withLeft.durationMs);
  });

  it('turns a single beat and a single environment into placeholders', () => {
    const single = updateProject(makeSampleProject(), (p) => {
      p.beats = [{ ...p.beats[0], endMs: p.durationMs }];
      p.environments = [{ ...p.environments[0], endMs: p.durationMs }];
    });
    const result = deleteBeat(single, single.beats[0].id);
    expect(result).not.toBeNull();
    const cleared = result!.project;
    expect(cleared.beats).toHaveLength(1);
    expect(cleared.beats[0]).toMatchObject({
      id: single.beats[0].id,
      startMs: 0,
      endMs: single.durationMs,
      kind: 'undecided',
      label: '',
      enemies: [],
    });
    const envResult = deleteEnv(single, single.environments[0].id);
    expect(envResult).not.toBeNull();
    expect(envResult!.survivorId).toBe(single.environments[0].id);
    expect(envResult!.project.environments).toHaveLength(1);
    expect(envResult!.project.environments[0]).toMatchObject({
      id: single.environments[0].id,
      startMs: 0,
      endMs: single.durationMs,
      kind: 'undecided',
      label: '',
    });
    expect('color' in envResult!.project.environments[0]).toBe(false);
  });

  it('merges environments left and right', () => {
    const p = makeSampleProject();
    const left = mergeEnvLeft(p, 'env-2');
    expect(left.environments).toHaveLength(3);
    expect(left.environments[0].endMs).toBe(163000);
    const right = mergeEnvRight(p, 'env-2');
    expect(right.environments).toHaveLength(3);
    expect(right.environments[1].startMs).toBe(49000);
    expect(right.environments[1].label).toBe('OUTDOOR');
    expect(mergeEnvLeft(p, 'env-1')).toBe(p);
    expect(mergeEnvRight(p, 'env-4')).toBe(p);

    const noted = updateProject(p, (draft) => {
      draft.environments[0].note = '左侧备注';
      draft.environments[1].note = '被并入左段的备注';
      draft.environments[2].note = '被并入右段的备注';
      draft.environments[3].note = '右侧备注';
    });
    expect(mergeEnvLeft(noted, 'env-2').environments[0].note).toBe('左侧备注');
    expect(mergeEnvRight(noted, 'env-3').environments[2].note).toBe('右侧备注');
  });

  it('splits an undecided environment without copying a color', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      const env = draft.environments[0];
      env.kind = 'undecided';
      delete env.color;
      env.label = '待定环境';
    });
    const res = must(splitEnv(p, 'env-1', 20000));
    expect(res.project.environments[0]).toMatchObject({
      id: 'env-1',
      startMs: 0,
      endMs: 20000,
      kind: 'undecided',
      label: '待定环境',
    });
    expect(res.project.environments[1]).toMatchObject({
      id: res.newEnvId,
      startMs: 20000,
      endMs: 49000,
      kind: 'undecided',
      label: '待定环境',
    });
    expect('color' in res.project.environments[0]).toBe(false);
    expect('color' in res.project.environments[1]).toBe(false);
  });

  it('deleteEnv clears an environment to a blank undecided placeholder', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.environments[1].label = '洞穴';
      draft.environments[1].color = '#123456';
      draft.environments[1].note = '待定备注';
    });
    const result = deleteEnv(p, 'env-2');
    expect(result).not.toBeNull();
    expect(result!.survivorId).toBe('env-2');
    const cleared = result!.project;
    expect(cleared.environments).toHaveLength(4);
    expect(cleared.environments[1]).toMatchObject({
      id: 'env-2',
      startMs: 49000,
      endMs: 163000,
      kind: 'undecided',
      label: '',
    });
    expect('color' in cleared.environments[1]).toBe(false);
    expect('note' in cleared.environments[1]).toBe(false);
    expect(cleared.beats).toEqual(p.beats);
    expect(cleared.tension).toEqual(p.tension);
    expect(p.environments[1]).toMatchObject({ kind: 'environment', label: '洞穴', color: '#123456' });
    expect(deleteEnv(cleared, 'env-2')).toBeNull();
    expect(deleteEnv(p, 'missing')).toBeNull();

    const notedPlaceholder = updateProject(cleared, (draft) => {
      draft.environments[1].note = '只有备注';
    });
    const clearedNote = deleteEnv(notedPlaceholder, 'env-2');
    expect(clearedNote).not.toBeNull();
    expect(clearedNote!.survivorId).toBe('env-2');
    expect('note' in clearedNote!.project.environments[1]).toBe(false);
  });

  it('deleteEnv merges into a left undecided environment and keeps its content', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      const left = draft.environments[0];
      left.kind = 'undecided';
      delete left.color;
      left.label = '左侧待定';
      draft.environments[1].label = '将被清空';
    });
    const result = deleteEnv(p, 'env-2');
    expect(result).not.toBeNull();
    expect(result!.survivorId).toBe('env-1');
    expect(result!.project.environments).toHaveLength(3);
    expect(result!.project.environments[0]).toMatchObject({
      id: 'env-1',
      startMs: 0,
      endMs: 163000,
      kind: 'undecided',
      label: '左侧待定',
    });
    expect('color' in result!.project.environments[0]).toBe(false);
    expect(result!.project.environments.some((env) => env.id === 'env-2')).toBe(false);
    expect(result!.project.environments[1]).toMatchObject({ id: 'env-3', startMs: 163000 });
    expect(result!.project.beats).toEqual(p.beats);
  });

  it('deleteEnv merges into a right undecided environment when the left is decided', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      const right = draft.environments[3];
      right.kind = 'undecided';
      delete right.color;
      right.label = '右侧待定';
      draft.environments[2].label = '将被清空';
    });
    const result = deleteEnv(p, 'env-3');
    expect(result).not.toBeNull();
    expect(result!.survivorId).toBe('env-4');
    expect(result!.project.environments).toHaveLength(3);
    expect(result!.project.environments[2]).toMatchObject({
      id: 'env-4',
      startMs: 163000,
      endMs: 528000,
      kind: 'undecided',
      label: '右侧待定',
    });
    expect('color' in result!.project.environments[2]).toBe(false);
    expect(result!.project.environments.some((env) => env.id === 'env-3')).toBe(false);
  });

  it('merges both undecided environments into one placeholder, preferring the left', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      for (const index of [0, 1, 2]) {
        draft.environments[index].kind = 'undecided';
        delete draft.environments[index].color;
      }
      draft.environments[0].label = '左待定';
      draft.environments[1].label = '将删除';
      draft.environments[2].label = '右待定';
    });
    const result = deleteEnv(p, 'env-2');
    expect(result).not.toBeNull();
    expect(result!.survivorId).toBe('env-1');
    expect(result!.project.environments).toHaveLength(2);
    expect(result!.project.environments[0]).toMatchObject({
      id: 'env-1',
      startMs: 0,
      endMs: 358000,
      kind: 'undecided',
      label: '左待定',
    });
    expect('color' in result!.project.environments[0]).toBe(false);
    expect(result!.project.environments[1]).toMatchObject({ id: 'env-4', startMs: 358000 });
  });

  it('merging environments preserves a decided neighbour kind and explicit color', () => {
    const left = updateProject(makeSampleProject(), (draft) => {
      draft.environments[0].kind = 'undecided';
      delete draft.environments[0].color;
      draft.environments[0].label = '左待定';
      draft.environments[1].color = '#123456';
    });
    const intoLeft = mergeEnvLeft(left, 'env-2');
    expect(intoLeft.environments[0]).toMatchObject({
      id: 'env-1',
      endMs: 163000,
      kind: 'environment',
      label: '左待定',
      color: '#123456',
    });
    expect(intoLeft.environments.some((env) => env.id === 'env-2')).toBe(false);

    const right = updateProject(makeSampleProject(), (draft) => {
      draft.environments[2].color = '#654321';
      draft.environments[3].kind = 'undecided';
      delete draft.environments[3].color;
      draft.environments[3].label = '右待定';
    });
    const intoRight = mergeEnvRight(right, 'env-3');
    expect(intoRight.environments[2]).toMatchObject({
      id: 'env-4',
      startMs: 163000,
      kind: 'environment',
      label: '右待定',
      color: '#654321',
    });
    expect(intoRight.environments.some((env) => env.id === 'env-3')).toBe(false);

    const twoPlaceholders = updateProject(makeSampleProject(), (draft) => {
      draft.environments[0].kind = 'undecided';
      delete draft.environments[0].color;
      draft.environments[1].kind = 'undecided';
      delete draft.environments[1].color;
    });
    const merged = mergeEnvLeft(twoPlaceholders, 'env-2');
    expect(merged.environments[0]).toMatchObject({
      id: 'env-1',
      endMs: 163000,
      kind: 'undecided',
    });
    expect('color' in merged.environments[0]).toBe(false);
  });
});

describe('enemy tags', () => {
  it('adds trimmed tags, normalizes counts and rejects duplicates', () => {
    const p = makeBlankProject();
    const beat = p.beats[1];
    const added = addEnemyTag(p, beat.id, '  Archer  ', 3);
    const tag = added.beats[1].enemies[0];
    expect(tag.name).toBe('Archer');
    expect(tag.count).toBe(3);
    expect(tag.id).toMatch(/^enemy_/);
    expect(added.beats[1].enemies).toHaveLength(1);
    expect(p.beats[1].enemies).toHaveLength(0);
    expect(addEnemyTag(added, beat.id, 'archer')).toBe(added);
    expect(addEnemyTag(p, beat.id, '   ', 2)).toBe(p);
    expect(addEnemyTag(p, 'missing', 'X')).toBe(p);
    const single = addEnemyTag(p, beat.id, 'Boss', 1);
    expect(single.beats[1].enemies[0].count).toBeUndefined();
    expect('count' in single.beats[1].enemies[0]).toBe(false);
  });

  it('updates, moves and removes tags', () => {
    const seed = makeBlankProject();
    let p = addEnemyTag(seed, seed.beats[1].id, 'A');
    const beatId = p.beats[1].id;
    p = addEnemyTag(p, beatId, 'B', 2);
    p = addEnemyTag(p, beatId, 'C');
    const [a, b, c] = p.beats[1].enemies;
    const moved = moveEnemyTag(p, beatId, b.id, -1);
    expect(moved.beats[1].enemies.map((e) => e.name)).toEqual(['B', 'A', 'C']);
    expect(moveEnemyTag(p, beatId, a.id, -1).beats[1].enemies.map((e) => e.name)).toEqual(['A', 'B', 'C']);
    expect(moveEnemyTag(p, beatId, c.id, 1).beats[1].enemies.map((e) => e.name)).toEqual(['A', 'B', 'C']);
    const renamed = updateEnemyTag(p, beatId, a.id, { name: 'Archer', count: 5 });
    expect(renamed.beats[1].enemies[0]).toMatchObject({ name: 'Archer', count: 5 });
    const cleared = updateEnemyTag(renamed, beatId, a.id, { count: undefined });
    expect(cleared.beats[1].enemies[0].name).toBe('Archer');
    expect('count' in cleared.beats[1].enemies[0]).toBe(false);
    const removed = removeEnemyTag(cleared, beatId, a.id);
    expect(removed.beats[1].enemies.map((e) => e.name)).toEqual(['B', 'C']);
  });

  it('reorders tags to an absolute index, clamps out-of-range targets and skips locked Beats', () => {
    const seed = makeBlankProject();
    const beatId = seed.beats[1].id;
    let p = addEnemyTag(seed, beatId, 'A');
    p = addEnemyTag(p, beatId, 'B', 2);
    p = addEnemyTag(p, beatId, 'C');
    const [a, b, c] = p.beats[1].enemies;
    const names = (proj: typeof p) => proj.beats[1].enemies.map((e) => e.name);

    const lastToFirst = moveEnemyTagTo(p, beatId, c.id, 0);
    expect(names(lastToFirst)).toEqual(['C', 'A', 'B']);
    expect(lastToFirst.beats[1].enemies.map((e) => e.id)).toEqual([c.id, a.id, b.id]);
    expect(names(p)).toEqual(['A', 'B', 'C']);

    const firstToLast = moveEnemyTagTo(p, beatId, a.id, 2);
    expect(names(firstToLast)).toEqual(['B', 'C', 'A']);
    expect(names(moveEnemyTagTo(firstToLast, beatId, a.id, 1))).toEqual(['B', 'A', 'C']);

    expect(names(moveEnemyTagTo(p, beatId, c.id, -5))).toEqual(['C', 'A', 'B']);
    expect(names(moveEnemyTagTo(p, beatId, a.id, 99))).toEqual(['B', 'C', 'A']);
    expect(moveEnemyTagTo(p, beatId, c.id, 99)).toBe(p);

    // No-op moves, unknown targets and locked Beats keep the same project reference.
    expect(moveEnemyTagTo(p, beatId, a.id, 0)).toBe(p);
    expect(moveEnemyTagTo(p, beatId, 'missing', 1)).toBe(p);
    expect(moveEnemyTagTo(p, 'missing', a.id, 1)).toBe(p);
    const locked = setBeatLocked(p, beatId, true);
    expect(moveEnemyTagTo(locked, beatId, c.id, 0)).toBe(locked);
    expect(names(locked)).toEqual(['A', 'B', 'C']);
  });

  it('adds one enemy or increments the matching count without duplicating', () => {
    const p = makeBlankProject();
    const beatId = p.beats[1].id;
    const first = addOrIncrementEnemyTag(p, beatId, '  Melee  ');
    expect(first.beats[1].enemies).toHaveLength(1);
    expect(first.beats[1].enemies[0]).toMatchObject({ name: 'Melee' });
    expect('count' in first.beats[1].enemies[0]).toBe(false);

    const second = addOrIncrementEnemyTag(first, beatId, 'melee');
    expect(second.beats[1].enemies).toHaveLength(1);
    expect(second.beats[1].enemies[0]).toMatchObject({ name: 'Melee', count: 2 });

    const seeded = addEnemyTag(p, beatId, 'Boss', 3);
    const fourth = addOrIncrementEnemyTag(seeded, beatId, 'BOSS');
    expect(fourth.beats[1].enemies).toHaveLength(1);
    expect(fourth.beats[1].enemies[0]).toMatchObject({ name: 'Boss', count: 4 });

    expect(addOrIncrementEnemyTag(fourth, beatId, '   ')).toBe(fourth);
    expect(addOrIncrementEnemyTag(fourth, 'missing', 'X')).toBe(fourth);
    const locked = setBeatLocked(fourth, beatId, true);
    expect(addOrIncrementEnemyTag(locked, beatId, 'Boss')).toBe(locked);
    expect(addOrIncrementEnemyTag(locked, beatId, 'New')).toBe(locked);
  });
});

describe('enemy preset library', () => {
  it('adds trimmed custom names once, ignoring case, and never mutates the input', () => {
    const p = makeSampleProject();
    const added = addEnemyPreset(p, '  DRAGON  ');
    expect(added.enemyPresets).toEqual([...DEFAULT_ENEMY_PRESETS, 'DRAGON']);
    expect(p.enemyPresets).toEqual([...DEFAULT_ENEMY_PRESETS]);
    expect(added).not.toBe(p);
    expect(addEnemyPreset(added, 'dragon')).toBe(added);
    expect(addEnemyPreset(p, '   ')).toBe(p);
    expect(addEnemyPreset(p, 'x'.repeat(25))).toBe(p);
    expect(addEnemyPreset(p, '一'.repeat(25))).toBe(p);
    expect(addEnemyPreset(p, '一'.repeat(24)).enemyPresets).toContain('一'.repeat(24));
  });

  it('removes a preset everywhere, including every Beats enemy tag', () => {
    const p = makeSampleProject();
    const removed = removeEnemyPreset(p, 'melee');
    expect(removed.enemyPresets).toEqual(['RANGE', 'MID-BOSS', 'SNIPER', 'BOSS']);
    expect(removed.beats.every((beat) => beat.enemies.every((e) => e.name !== 'MELEE'))).toBe(true);
    expect(removed.beats[1].enemies.map((e) => e.name)).toEqual(['RANGE', 'MID-BOSS']);
    expect(p.enemyPresets).toEqual([...DEFAULT_ENEMY_PRESETS]);
    expect(p.beats[1].enemies).toHaveLength(3);
    expect(removeEnemyPreset(p, 'NOT-THERE')).toBe(p);
    expect(removeEnemyPreset(p, '  ')).toBe(p);

    const allGone = DEFAULT_ENEMY_PRESETS.reduce((cur, name) => removeEnemyPreset(cur, name), p);
    expect(allGone.enemyPresets).toEqual([]);
    expect(allGone.beats.every((beat) => beat.enemies.length === 0)).toBe(true);
  });

  it('decrements an enemy count and removes the tag at zero', () => {
    const p = makeSampleProject();
    const twice = addOrIncrementEnemyTag(p, 'beat-2', 'MELEE');
    const once = decrementEnemyTag(twice, 'beat-2', 'MELEE');
    const gone = decrementEnemyTag(once, 'beat-2', 'MELEE');
    expect(twice.beats[1].enemies.find((e) => e.name === 'MELEE')?.count).toBe(2);
    expect(once.beats[1].enemies.find((e) => e.name === 'MELEE')).toMatchObject({ name: 'MELEE' });
    expect(once.beats[1].enemies.find((e) => e.name === 'MELEE')?.count).toBeUndefined();
    expect(gone.beats[1].enemies.some((e) => e.name === 'MELEE')).toBe(false);
    const locked = setBeatLocked(twice, 'beat-2', true);
    expect(decrementEnemyTag(locked, 'beat-2', 'MELEE')).toBe(locked);
    expect(decrementEnemyTag(p, 'beat-2', 'NOT-THERE')).toBe(p);
  });

  it('adds, renames and deletes flat categories while keeping Beat tags', () => {
    const p = makeSampleProject();
    const added = addEnemyCategory(p, '  Boss  ', 'cat-boss');
    expect(added.enemyCategories).toEqual([{ id: 'cat-boss', name: 'Boss' }]);
    expect(addEnemyCategory(added, 'boss')).toBe(added);
    expect(addEnemyCategory(added, '  ')).toBe(added);
    expect(addEnemyCategory(added, '未分类')).toBe(added);
    expect(addEnemyCategory(added, 'Uncategorized')).toBe(added);
    expect(addEnemyCategory(added, 'x'.repeat(25))).toBe(added);
    expect(addEnemyCategory(added, 'Boss', 'cat-boss')).toBe(added);
    expect(enemyCategoryNameProblem(added, ' boss ')).toBe('duplicate');
    expect(enemyCategoryNameProblem(added, '未分类')).toBe('reserved');
    const renamed = renameEnemyCategory(added, 'cat-boss', 'Elite');
    expect(renamed.enemyCategories[0]).toEqual({ id: 'cat-boss', name: 'Elite' });
    const categorized = addEnemyPreset(added, 'DRAGON', 'cat-boss');
    expect(categorized.enemyPresetCategories.DRAGON).toBe('cat-boss');
    const renamedAfter = renameEnemyCategory(categorized, 'cat-boss', 'Elite');
    expect(renamedAfter.enemyPresetCategories.DRAGON).toBe('cat-boss');
    const deleted = deleteEnemyCategory(renamedAfter, 'cat-boss');
    expect(deleted.enemyCategories).toEqual([]);
    expect(deleted.enemyPresetCategories.DRAGON).toBeUndefined();
    expect(deleted.enemyPresets).toContain('DRAGON');
    expect(deleted.beats).toEqual(renamedAfter.beats);
    expect(deleteEnemyCategory(deleted, 'missing')).toBe(deleted);
  });

  it('deletes chosen presets of a category everywhere while the rest move to uncategorized', () => {
    let p = makeSampleProject();
    p = addEnemyCategory(p, 'Boss', 'cat-boss');
    p = addEnemyCategory(p, 'Elite', 'cat-elite');
    p = moveEnemyPresetToCategory(p, 'MELEE', 'cat-boss');
    p = moveEnemyPresetToCategory(p, 'RANGE', 'cat-boss');
    p = addEnemyPreset(p, 'DRAGON', 'cat-boss');
    p = moveEnemyPresetToCategory(p, 'BOSS', 'cat-elite');
    p = setEnemyPresetNote(p, 'MELEE', 'front line');
    p = setEnemyPresetNote(p, 'RANGE', 'back line');
    p = setEnemyPresetNote(p, 'DRAGON', 'wave 2 boss');
    p = setEnemyPresetNote(p, 'BOSS', 'final');
    p = addOrIncrementEnemyTag(p, 'beat-1', 'DRAGON');
    p = addOrIncrementEnemyTag(p, 'beat-3', 'RANGE');
    p = updateBeat(p, 'beat-3', (beat) => {
      beat.enemies.push({ id: 'enemy-lower', name: '  dragon ' });
    });
    p = addOrIncrementEnemyTag(p, 'beat-1', 'MELEE');
    p = setBeatLocked(p, 'beat-2', true);
    const before = p;
    const next = deleteEnemyCategory(p, 'cat-boss', { deletePresets: [' dragon ', 'RANGE'] });
    const isDoomed = (name: string) => ['dragon', 'range'].includes(name.trim().toLowerCase());
    expect(next.enemyCategories.map((category) => category.id)).toEqual(['cat-elite']);
    expect(next.enemyPresets).not.toContain('DRAGON');
    expect(next.enemyPresets).not.toContain('RANGE');
    expect(next.enemyPresets).toContain('MELEE');
    expect(next.enemyPresets).toContain('BOSS');
    expect(next.enemyPresetCategories.MELEE).toBeUndefined();
    expect(next.enemyPresetCategories.DRAGON).toBeUndefined();
    expect(next.enemyPresetCategories.RANGE).toBeUndefined();
    expect(next.enemyPresetCategories.BOSS).toBe('cat-elite');
    expect(next.enemyPresetNotes.MELEE).toBe('front line');
    expect(next.enemyPresetNotes.DRAGON).toBeUndefined();
    expect(next.enemyPresetNotes.RANGE).toBeUndefined();
    expect(next.enemyPresetNotes.BOSS).toBe('final');
    for (const beat of next.beats) {
      expect(beat.enemies.some((enemy) => isDoomed(enemy.name))).toBe(false);
    }
    // Moved MELEE keeps its tags (including the one added to beat-1); locked beat loses doomed tags.
    expect(next.beats[0].enemies.map((enemy) => enemy.name)).toEqual(['MELEE']);
    expect(next.beats[1].enemies.map((enemy) => enemy.name)).toEqual(['MELEE', 'MID-BOSS']);
    expect(next.beats[1].locked).toBe(true);
    expect(next.beats[3].enemies.map((enemy) => enemy.name)).toEqual(['MELEE']);
    expect(next.beats.find((beat) => beat.id === 'beat-12')?.enemies.map((enemy) => enemy.name)).toEqual(['BOSS']);
    // Source project stays untouched.
    expect(before.enemyPresets).toContain('DRAGON');
    expect(before.beats[0].enemies.map((enemy) => enemy.name)).toEqual(['DRAGON', 'MELEE']);
  });

  it('deletes every preset of a category when all are marked for direct deletion', () => {
    let p = makeSampleProject();
    p = addEnemyCategory(p, 'Boss', 'cat-boss');
    p = addEnemyCategory(p, 'Elite', 'cat-elite');
    p = addEnemyPreset(p, 'DRAGON', 'cat-boss');
    p = moveEnemyPresetToCategory(p, 'MELEE', 'cat-boss');
    p = moveEnemyPresetToCategory(p, 'BOSS', 'cat-elite');
    p = setEnemyPresetNote(p, 'DRAGON', 'boss note');
    p = setEnemyPresetNote(p, 'BOSS', 'elite note');
    const next = deleteEnemyCategory(p, 'cat-boss', { deletePresets: ['DRAGON', 'MELEE'] });
    expect(next.enemyCategories.map((category) => category.id)).toEqual(['cat-elite']);
    expect(next.enemyPresets).not.toContain('DRAGON');
    expect(next.enemyPresets).not.toContain('MELEE');
    expect(next.enemyPresets).toContain('BOSS');
    expect(next.enemyPresetCategories.BOSS).toBe('cat-elite');
    expect(next.enemyPresetNotes).toEqual({ BOSS: 'elite note' });
    for (const beat of next.beats) {
      expect(beat.enemies.some((enemy) => ['dragon', 'melee'].includes(enemy.name.trim().toLowerCase()))).toBe(false);
    }
    expect(next.beats.find((beat) => beat.id === 'beat-12')?.enemies.map((enemy) => enemy.name)).toEqual(['BOSS']);
  });

  it('ignores delete choices that are not in the deleted category', () => {
    let p = makeSampleProject();
    p = addEnemyCategory(p, 'Boss', 'cat-boss');
    p = addEnemyCategory(p, 'Elite', 'cat-elite');
    p = addEnemyPreset(p, 'DRAGON', 'cat-boss');
    p = moveEnemyPresetToCategory(p, 'BOSS', 'cat-elite');
    p = setEnemyPresetNote(p, 'BOSS', 'elite note');
    p = setEnemyPresetNote(p, 'DRAGON', 'boss note');
    const next = deleteEnemyCategory(p, 'cat-boss', {
      deletePresets: ['BOSS', 'MELEE', 'NOT-THERE', '  ', '', 'DRAGON'],
    });
    // Only DRAGON belonged to cat-boss; BOSS (other category) and MELEE (uncategorized) stay intact.
    expect(next.enemyCategories.map((category) => category.id)).toEqual(['cat-elite']);
    expect(next.enemyPresets).toContain('BOSS');
    expect(next.enemyPresets).toContain('MELEE');
    expect(next.enemyPresets).not.toContain('DRAGON');
    expect(next.enemyPresetCategories).toEqual({ BOSS: 'cat-elite' });
    expect(next.enemyPresetNotes).toEqual({ BOSS: 'elite note' });
    expect(next.beats.find((beat) => beat.id === 'beat-12')?.enemies.map((enemy) => enemy.name)).toEqual(['BOSS']);
    expect(next.beats.find((beat) => beat.id === 'beat-2')?.enemies.map((enemy) => enemy.name)).toEqual([
      'MELEE',
      'RANGE',
      'MID-BOSS',
    ]);
  });

  it('returns the same project for unknown categories even when delete choices are given', () => {
    const p = makeSampleProject();
    expect(deleteEnemyCategory(p, 'missing', { deletePresets: ['MELEE'] })).toBe(p);
    const empty = addEnemyCategory(p, 'Empty', 'cat-empty');
    const afterEmpty = deleteEnemyCategory(empty, 'cat-empty', { deletePresets: ['MELEE'] });
    expect(afterEmpty.enemyCategories).toEqual([]);
    expect(afterEmpty.enemyPresets).toEqual(empty.enemyPresets);
    expect(afterEmpty.beats).toEqual(empty.beats);
  });

  it('moves presets between categories and clears stale category assignments', () => {
    const base = addEnemyCategory(makeSampleProject(), 'Boss', 'cat-boss');
    const added = addEnemyPreset(base, 'DRAGON', 'cat-boss');
    expect(added.enemyPresetCategories).toEqual({ DRAGON: 'cat-boss' });
    expect(addEnemyPreset(base, 'GOBLIN', 'missing-category').enemyPresetCategories).toEqual({});
    const moved = moveEnemyPresetToCategory(added, 'dragon', null);
    expect(moved.enemyPresetCategories).toEqual({});
    expect(moveEnemyPresetToCategory(moved, 'DRAGON', null)).toBe(moved);
    const recategorized = moveEnemyPresetToCategory(moved, 'DRAGON', 'cat-boss');
    expect(recategorized.enemyPresetCategories.DRAGON).toBe('cat-boss');
    const removed = removeEnemyPreset(recategorized, 'dragon');
    expect(removed.enemyPresetCategories).toEqual({});
    expect(removed.enemyPresets).not.toContain('DRAGON');
    expect(removed.beats).toEqual(recategorized.beats);
  });

  it('renames a preset everywhere and migrates its category and note keys', () => {
    const base = addEnemyCategory(makeSampleProject(), 'Boss', 'cat-boss');
    const added = addEnemyPreset(base, 'DRAGON', 'cat-boss');
    const withNote = setEnemyPresetNote(added, 'dragon', '  前后排喷火，优先击杀  ');
    expect(withNote.enemyPresetNotes).toEqual({ DRAGON: '前后排喷火，优先击杀' });
    const renamed = renameEnemyPreset(withNote, 'dragon', '  Wyvern  ');
    expect(renamed.enemyPresets).toContain('Wyvern');
    expect(renamed.enemyPresets).not.toContain('DRAGON');
    expect(renamed.enemyPresetCategories).toEqual({ Wyvern: 'cat-boss' });
    expect(renamed.enemyPresetNotes).toEqual({ Wyvern: '前后排喷火，优先击杀' });
    expect(renameEnemyPreset(renamed, 'wyvern', 'boss')).toBe(renamed);
    expect(renameEnemyPreset(renamed, 'missing', 'Anything')).toBe(renamed);
    expect(enemyPresetNameProblem(renamed, '  range ')).toBe('duplicate');
    expect(enemyPresetNameProblem(renamed, 'x'.repeat(25))).toBe('too-long');
    expect(enemyPresetNameProblem(renamed, '   ')).toBe('empty');
    expect(enemyPresetNameProblem(renamed, 'Wyvern', 'Wyvern')).toBeNull();

    const tagged = updateProject(renamed, (draft) => {
      draft.beats[1].enemies.push({ id: 'tag-w', name: 'wyvern', count: 2 });
    });
    const renamedTags = renameEnemyPreset(tagged, 'Wyvern', 'WYVERN');
    expect(renamedTags.beats[1].enemies.filter((e) => e.name === 'WYVERN')).toHaveLength(1);
    expect(renamedTags.beats[1].enemies.find((e) => e.name === 'WYVERN')?.count).toBe(2);
    const removed = removeEnemyPreset(renamed, 'wyvern');
    expect(removed.enemyPresetNotes).toEqual({});
    expect(removed.enemyPresetCategories).toEqual({});
  });

  it('sets, clears and limits preset notes without touching Beat tags', () => {
    const p = makeSampleProject();
    const withNote = setEnemyPresetNote(p, 'melee', '  第一波前排  ');
    expect(withNote.enemyPresetNotes).toEqual({ MELEE: '第一波前排' });
    expect(withNote.beats).toEqual(p.beats);
    expect(setEnemyPresetNote(withNote, 'MELEE', '第一波前排')).toBe(withNote);
    expect(setEnemyPresetNote(withNote, 'melee', '   ').enemyPresetNotes).toEqual({});
    expect(setEnemyPresetNote(p, 'MISSING', 'x')).toBe(p);
    const long = setEnemyPresetNote(p, 'MELEE', 'a'.repeat(520));
    expect(long.enemyPresetNotes.MELEE).toHaveLength(500);
  });

  it('reorders presets before or after another preset and carries notes and tags along', () => {
    const p = makeSampleProject();
    expect(p.enemyPresets).toEqual(['MELEE', 'RANGE', 'MID-BOSS', 'SNIPER', 'BOSS']);
    const withNote = setEnemyPresetNote(p, 'BOSS', '最终决战');
    const before = reorderEnemyPreset(withNote, 'boss', 'MELEE', 'before');
    expect(before.enemyPresets).toEqual(['BOSS', 'MELEE', 'RANGE', 'MID-BOSS', 'SNIPER']);
    expect(before.enemyPresetNotes).toEqual({ BOSS: '最终决战' });
    expect(before.beats).toEqual(withNote.beats);
    const after = reorderEnemyPreset(before, 'MELEE', 'RANGE', 'after');
    expect(after.enemyPresets).toEqual(['BOSS', 'RANGE', 'MELEE', 'MID-BOSS', 'SNIPER']);
    expect(after.enemyPresetCategories).toEqual({});
    expect(reorderEnemyPreset(withNote, 'BOSS', 'MELEE', 'before')).not.toBe(withNote);
    expect(reorderEnemyPreset(withNote, 'BOSS', 'BOSS', 'before')).toBe(withNote);
    expect(reorderEnemyPreset(withNote, 'MISSING', 'BOSS', 'before')).toBe(withNote);
    expect(reorderEnemyPreset(withNote, 'BOSS', 'MISSING', 'after')).toBe(withNote);
    expect(reorderEnemyPreset(withNote, 'MELEE', 'RANGE', 'before')).toBe(withNote);
  });

  it('moving a preset onto a card in another category also assigns that category', () => {
    const base = addEnemyCategory(makeSampleProject(), 'Boss', 'cat-boss');
    const added = addEnemyPreset(base, 'DRAGON', 'cat-boss');
    const movedIn = reorderEnemyPreset(added, 'MELEE', 'DRAGON', 'after');
    expect(movedIn.enemyPresets).toEqual(['RANGE', 'MID-BOSS', 'SNIPER', 'BOSS', 'DRAGON', 'MELEE']);
    expect(movedIn.enemyPresetCategories).toEqual({ DRAGON: 'cat-boss', MELEE: 'cat-boss' });
    expect(movedIn.beats).toEqual(added.beats);
    const movedOut = reorderEnemyPreset(movedIn, 'DRAGON', 'RANGE', 'before');
    expect(movedOut.enemyPresets).toEqual(['DRAGON', 'RANGE', 'MID-BOSS', 'SNIPER', 'BOSS', 'MELEE']);
    expect(movedOut.enemyPresetCategories).toEqual({ MELEE: 'cat-boss' });
  });
});

describe('tension control points', () => {
  it('adds a point in sorted order, clamps to the timeline and rounds values', () => {
    const p = makeBlankProject();
    const res = must(addTensionPoint(p, 30000, 7.55));
    expect(res.project.tension.points.map((pt) => pt.t)).toEqual([0, 30000, 60000, 120000]);
    expect(res.project.tension.points[1]).toMatchObject({ t: 30000, v: 7.6 });
    expect(res.project.tension.points[1].id).toBe(res.pointId);
    expect(p.tension.points).toHaveLength(3);
    const short = updateProject(p, (draft) => {
      draft.tension.points = draft.tension.points.slice(0, 2);
    });
    const clamped = must(addTensionPoint(short, 200000, 150));
    expect(clamped.project.tension.points[clamped.project.tension.points.length - 1]).toMatchObject({
      t: 120000,
      v: 10,
    });
    expect(addTensionPoint(p, 60000 + 99, 5)).toBeNull();
    expect(addTensionPoint(p, 60050, 5)).toBeNull();
  });

  it('moves points within their neighbours and clamps tension', () => {
    const p = makeBlankProject();
    const mid = p.tension.points[1];
    const moved = moveTensionPoint(p, mid.id, 70000, 7.55);
    expect(moved.tension.points[1]).toMatchObject({ t: 70000, v: 7.6 });
    const farRight = moveTensionPoint(p, mid.id, 999999, 123.4);
    expect(farRight.tension.points[1]).toMatchObject({ t: 119000, v: 10 });
    const farLeft = moveTensionPoint(p, mid.id, -500, -5);
    expect(farLeft.tension.points[1]).toMatchObject({ t: 1000, v: 0 });
    expect(moveTensionPoint(p, mid.id, 60000, 3.5)).toBe(p);
    expect(moveTensionPoint(p, 'missing', 1000, 10)).toBe(p);
  });

  it('removes points and ignores unknown ids', () => {
    const p = makeBlankProject();
    const id = p.tension.points[1].id;
    const next = removeTensionPoint(p, id);
    expect(next.tension.points.map((pt) => pt.t)).toEqual([0, 120000]);
    expect(p.tension.points).toHaveLength(3);
    expect(removeTensionPoint(p, 'missing')).toBe(p);
  });

  it('sets, normalizes and clears an optional event on one control point', () => {
    const p = makeBlankProject();
    const mid = p.tension.points[1];
    const tagged = setTensionEvent(p, mid.id, '  首次   遭遇精英敌人  ');
    expect(tagged.tension.points[1].event).toBe('首次 遭遇精英敌人');
    expect(tagged.tension.points[0].event).toBeUndefined();
    expect(setTensionEvent(tagged, mid.id, ' 首次 遭遇精英敌人 ')).toBe(tagged);
    expect(setTensionEvent(p, 'missing', 'x')).toBe(p);
    expect(setTensionEvent(p, mid.id, '一'.repeat(90)).tension.points[1].event).toBe('一'.repeat(80));
    const cleared = setTensionEvent(tagged, mid.id, '   ');
    expect(cleared.tension.points[1].event).toBeUndefined();
    expect('event' in cleared.tension.points[1]).toBe(false);
    expect(setTensionEvent(cleared, mid.id, '')).toBe(cleared);
    expect(p.tension.points[1].event).toBeUndefined();
  });

  it('keeps a point event through moves, normalization, cloning and duration scaling', () => {
    const p = makeBlankProject();
    const mid = p.tension.points[1];
    const tagged = setTensionEvent(p, mid.id, '取得钥匙');
    const moved = moveTensionPoint(tagged, mid.id, 70000, 4.2);
    expect(moved.tension.points[1]).toMatchObject({ t: 70000, v: 4.2, event: '取得钥匙' });
    expect(normalizePointTimes(tagged.tension.points, 120000)[1].event).toBe('取得钥匙');
    const added = must(addTensionPoint(tagged, 30000, 1)).project;
    expect(added.tension.points.filter((pt) => pt.event === '取得钥匙')).toHaveLength(1);
    const scaled = setDuration(tagged, 60000, 'scale');
    expect(scaled.tension.points.find((pt) => pt.event === '取得钥匙')?.event).toBe('取得钥匙');
    expect(tagged.tension.points[1].event).toBe('取得钥匙');
  });

  it('sets, normalizes, caps and clears an optional label on one control point', () => {
    const p = makeBlankProject();
    const mid = p.tension.points[1];
    const labeled = setTensionPointLabel(p, mid.id, '  Boss   登场  ');
    expect(labeled.tension.points[1].label).toBe('Boss 登场');
    expect(labeled.tension.points[0].label).toBeUndefined();
    expect(setTensionPointLabel(labeled, mid.id, 'Boss 登场')).toBe(labeled);
    expect(setTensionPointLabel(p, 'missing', 'x')).toBe(p);
    expect(setTensionPointLabel(p, mid.id, '一'.repeat(50)).tension.points[1].label).toBe('一'.repeat(40));
    const cleared = setTensionPointLabel(labeled, mid.id, '   ');
    expect(cleared.tension.points[1].label).toBeUndefined();
    expect('label' in cleared.tension.points[1]).toBe(false);
    expect(setTensionPointLabel(cleared, mid.id, '')).toBe(cleared);
    expect(p.tension.points[1].label).toBeUndefined();
  });

  it('keeps a point label through moves, normalization, cloning, scaling and extension', () => {
    const p = makeBlankProject();
    const mid = p.tension.points[1];
    const labeled = setTensionPointLabel(p, mid.id, 'Boss 登场');
    const moved = moveTensionPoint(labeled, mid.id, 70000, 4.2);
    expect(moved.tension.points[1]).toMatchObject({ t: 70000, v: 4.2, label: 'Boss 登场' });
    expect(normalizePointTimes(labeled.tension.points, 120000)[1].label).toBe('Boss 登场');
    const added = must(addTensionPoint(labeled, 30000, 1)).project;
    expect(added.tension.points.filter((pt) => pt.label === 'Boss 登场')).toHaveLength(1);
    const scaled = setDuration(labeled, 60000, 'scale');
    expect(scaled.tension.points.find((pt) => pt.label === 'Boss 登场')?.label).toBe('Boss 登场');
    const extended = extendDurationWithPendingBeat(labeled, 180000);
    expect(extended.tension.points[1].label).toBe('Boss 登场');
    expect(labeled.tension.points[1].label).toBe('Boss 登场');
  });

  it('normalizes times: sorts, clamps and enforces the minimum gap', () => {
    const points = [
      { id: 'a', t: 9000, v: 1 },
      { id: 'b', t: 5000, v: 2 },
      { id: 'c', t: 5000, v: 3 },
    ];
    expect(normalizePointTimes(points, 10000).map((pt) => pt.t)).toEqual([5000, 6000, 9000]);
    const crowd = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, t: 0, v: i }));
    expect(normalizePointTimes(crowd, 4000).map((pt) => pt.t)).toEqual([0, 1000, 2000, 3000, 4000]);
    const excess = Array.from({ length: 6 }, (_, i) => ({ id: `q${i}`, t: 0, v: i }));
    expect(normalizePointTimes(excess, 3000).map((pt) => pt.id)).toEqual(['q0', 'q2', 'q3', 'q5']);
    expect(normalizePointTimes([], 1000)).toEqual([]);
  });
});

describe('beat locking', () => {
  it('locks and unlocks a determined Beat without changing geometry', () => {
    const p = makeSampleProject();
    const locked = setBeatLocked(p, p.beats[1].id, true);
    expect(locked.beats[1].locked).toBe(true);
    expect(locked.beats.map((b) => [b.startMs, b.endMs])).toEqual(
      p.beats.map((b) => [b.startMs, b.endMs]),
    );
    expect(locked.durationMs).toBe(p.durationMs);
    expect(locked.environments).toEqual(p.environments);
    expect(p.beats[1].locked).toBeUndefined();
    expect(setBeatLocked(locked, p.beats[1].id, true)).toBe(locked);

    const unlocked = setBeatLocked(locked, p.beats[1].id, false);
    expect(unlocked.beats[1].locked).toBeUndefined();
    expect(unlocked.beats).toHaveLength(13);
  });

  it('does not lock an undecided Beat', () => {
    const p = makeSampleProject();
    const pending = must(deleteBeat(p, p.beats[1].id)).project;
    expect(pending.beats[1].kind).toBe('undecided');
    expect(setBeatLocked(pending, p.beats[1].id, true)).toBe(pending);
  });

  it('locks the final Beat without appending a buffer or changing geometry', () => {
    const p = makeSampleProject();
    const lastId = p.beats[12].id;
    const locked = setBeatLocked(p, lastId, true);
    expect(locked.beats).toHaveLength(13);
    expect(locked.beats[12]).toMatchObject({
      id: lastId,
      startMs: 510000,
      endMs: 528000,
      locked: true,
    });
    expect(locked.durationMs).toBe(528000);
    expect(locked.environments).toEqual(p.environments);
    expect(locked.tension.points).toEqual(p.tension.points);

    const unlocked = setBeatLocked(locked, lastId, false);
    expect(unlocked.beats).toHaveLength(13);
    expect(unlocked.beats[12].locked).toBeUndefined();
    expect(unlocked.durationMs).toBe(528000);
  });

  it('extends the level and adds a pending Beat in front when dragging a trailing locked Beat right', () => {
    const p = makeSampleProject();
    const lastId = p.beats[12].id;
    const locked = setBeatLocked(p, lastId, true);
    const moved = moveLockedBeat(locked, lastId, 1000);
    expect(moved.beats).toHaveLength(14);
    expect(moved.beats.slice(0, 12)).toEqual(locked.beats.slice(0, 12));
    expect(moved.beats.find((b) => b.id === lastId)).toMatchObject({
      startMs: 511000,
      endMs: 529000,
      locked: true,
    });
    expect(moved.beats[12]).toMatchObject({
      startMs: 510000,
      endMs: 511000,
      kind: 'undecided',
      label: '',
      labelLayout: 'auto',
      enemies: [],
    });
    expect(moved.beats[12].color).toBeUndefined();
    expect(moved.beats[13].id).toBe(lastId);
    expect(moved.durationMs).toBe(529000);
    expect(moved.environments.slice(0, 3)).toEqual(locked.environments.slice(0, 3));
    expect(moved.environments[3].endMs).toBe(529000);
    expect(moved.tension.points.find((point) => point.id === 'pt-17')?.t).toBe(529000);

    // The new pending Beat is reused on the next rightward drag instead of adding another one.
    const movedAgain = moveLockedBeat(moved, lastId, 1000);
    expect(movedAgain.beats).toHaveLength(14);
    expect(movedAgain.beats[12]).toMatchObject({
      id: moved.beats[12].id,
      startMs: 510000,
      endMs: 512000,
      kind: 'undecided',
    });
    expect(movedAgain.beats[13]).toMatchObject({
      id: lastId,
      startMs: 512000,
      endMs: 530000,
      locked: true,
    });
    expect(movedAgain.durationMs).toBe(530000);
    expect(movedAgain.environments[3].endMs).toBe(530000);
    expect(movedAgain.tension.points.find((point) => point.id === 'pt-17')?.t).toBe(530000);
  });

  it('reuses an existing pending Beat on the left when extending a trailing locked Beat right', () => {
    const p = makeSampleProject();
    const lastId = p.beats[12].id;
    const withLeftPending = must(deleteBeat(p, p.beats[11].id)).project;
    const locked = setBeatLocked(withLeftPending, lastId, true);
    expect(locked.beats[11]).toMatchObject({ startMs: 358000, endMs: 510000, kind: 'undecided' });
    const extended = moveLockedBeat(locked, lastId, 2000);
    expect(extended.beats).toHaveLength(13);
    expect(extended.beats[11]).toMatchObject({
      startMs: 358000,
      endMs: 512000,
      kind: 'undecided',
    });
    expect(extended.beats[12]).toMatchObject({
      id: lastId,
      startMs: 512000,
      endMs: 530000,
      locked: true,
    });
    expect(extended.durationMs).toBe(530000);
    expect(extended.environments[3].endMs).toBe(530000);
    expect(extended.tension.points.find((point) => point.id === 'pt-17')?.t).toBe(530000);

    // Dragging the same trailing locked Beat left still leaves a pending Beat behind.
    const movedLeft = moveLockedBeat(locked, lastId, -1000);
    expect(movedLeft.beats).toHaveLength(14);
    expect(movedLeft.beats[11]).toMatchObject({ startMs: 358000, endMs: 509000, kind: 'undecided' });
    expect(movedLeft.beats[12]).toMatchObject({
      id: lastId,
      startMs: 509000,
      endMs: 527000,
      locked: true,
    });
    expect(movedLeft.beats[13]).toMatchObject({
      startMs: 527000,
      endMs: 528000,
      kind: 'undecided',
    });
    expect(movedLeft.durationMs).toBe(528000);
  });

  it('extends the level in one move when a locked Beat consumes a trailing pending buffer', () => {
    let p = makeBlankProject();
    // Collapse beats 3 and 4 into one trailing pending buffer: [60s, 120s].
    p = must(deleteBeat(p, p.beats[3].id)).project;
    p = must(deleteBeat(p, p.beats[2].id)).project;
    expect(p.beats).toHaveLength(3);
    expect(p.beats[2]).toMatchObject({ startMs: 60000, endMs: 120000, kind: 'undecided' });
    // Drop the far endpoint so no foreign control point caps the locked Beat.
    const endpoint = p.tension.points[p.tension.points.length - 1];
    p = removeTensionPoint(p, endpoint.id);
    const locked = setBeatLocked(p, p.beats[1].id, true);
    const beatId = p.beats[1].id;

    // Exactly consuming the buffer reaches the old end without extending the level.
    const reachedEnd = moveLockedBeat(locked, beatId, 60000);
    expect(reachedEnd.durationMs).toBe(120000);
    expect(reachedEnd.beats).toHaveLength(3);
    expect(reachedEnd.beats[0]).toMatchObject({ id: p.beats[0].id, startMs: 0, endMs: 30000 });
    expect(reachedEnd.beats[1]).toMatchObject({
      startMs: 30000,
      endMs: 90000,
      kind: 'undecided',
    });
    expect(reachedEnd.beats[2]).toMatchObject({
      id: beatId,
      startMs: 90000,
      endMs: 120000,
      kind: 'combat',
      locked: true,
    });

    // Continuing through the buffer consumes it completely and grows the level by the overflow.
    const extended = moveLockedBeat(locked, beatId, 70000);
    expect(extended.durationMs).toBe(130000);
    expect(extended.beats).toHaveLength(3);
    expect(extended.beats[0]).toMatchObject({ id: p.beats[0].id, startMs: 0, endMs: 30000 });
    expect(extended.beats[1]).toMatchObject({
      startMs: 30000,
      endMs: 100000,
      kind: 'undecided',
      label: '',
      enemies: [],
    });
    expect(extended.beats[2]).toMatchObject({
      id: beatId,
      startMs: 100000,
      endMs: 130000,
      kind: 'combat',
      locked: true,
    });
    expect(extended.environments).toHaveLength(1);
    expect(extended.environments[0].endMs).toBe(130000);
    // The locked boundary point travels with the Beat to the new end.
    expect(extended.tension.points.find((pt) => pt.t === 130000)).toBeDefined();
    expect(extended.tension.points.find((pt) => pt.t === 60000)).toBeUndefined();
  });

  it('slides a locked Beat into an adjacent undecided buffer only', () => {
    const p = makeSampleProject();
    const beat2 = p.beats[1];
    const rightPending = must(deleteBeat(p, p.beats[2].id)).project;
    const locked = setBeatLocked(rightPending, beat2.id, true);
    expect(locked.beats[1]).toMatchObject({ startMs: 43000, endMs: 70000, locked: true });

    expect(moveLockedBeat(locked, beat2.id, -1000)).toBe(locked);
    const blocked = moveLockedBeat(locked, beat2.id, 100000);
    const maxDelta = 82000 - 70000 - 1000;
    expect(blocked.beats.find((b) => b.id === beat2.id)).toMatchObject({
      startMs: 43000 + maxDelta,
      endMs: 70000 + maxDelta,
      locked: true,
    });
    expect(blocked.beats.find((b) => b.id === p.beats[2].id)).toMatchObject({
      startMs: 70000 + maxDelta,
      endMs: 83000,
      kind: 'undecided',
    });

    const movedRight = moveLockedBeat(locked, beat2.id, 5000);
    expect(movedRight.beats).toHaveLength(14);
    expect(movedRight.beats[1]).toMatchObject({
      startMs: 43000,
      endMs: 48000,
      kind: 'undecided',
      label: '',
    });
    expect(movedRight.beats[2]).toMatchObject({
      id: beat2.id,
      startMs: 48000,
      endMs: 75000,
      locked: true,
    });
    expect(movedRight.beats.find((b) => b.id === p.beats[2].id)).toMatchObject({
      startMs: 75000,
      endMs: 83000,
      kind: 'undecided',
    });
    for (let i = 1; i < movedRight.beats.length; i++) {
      expect(movedRight.beats[i].startMs).toBe(movedRight.beats[i - 1].endMs);
    }
  });

  it('slides left and leaves a trailing undecided buffer behind', () => {
    const p = makeSampleProject();
    const beat2 = p.beats[1];
    const leftPending = must(deleteBeat(p, p.beats[0].id)).project;
    const locked = setBeatLocked(leftPending, beat2.id, true);
    const moved = moveLockedBeat(locked, beat2.id, -3000);
    expect(moved.beats[0]).toMatchObject({
      id: p.beats[0].id,
      startMs: 0,
      endMs: 40000,
      kind: 'undecided',
    });
    expect(moved.beats.find((b) => b.id === beat2.id)).toMatchObject({
      startMs: 40000,
      endMs: 67000,
      locked: true,
    });
    expect(moved.beats).toHaveLength(14);
    const lockedIndex = moved.beats.findIndex((b) => b.id === beat2.id);
    expect(moved.beats[lockedIndex + 1]).toMatchObject({
      startMs: 67000,
      endMs: 70000,
      kind: 'undecided',
    });
    expect(moved.beats.find((b) => b.id === p.beats[2].id)).toMatchObject({
      startMs: 70000,
      endMs: 83000,
      kind: 'traversal',
    });
  });

  it('consumes an entire undecided buffer and removes it when a locked Beat slides over', () => {
    const base = makeSampleProject();
    const beat2 = base.beats[1];
    const pendingRight = updateProject(base, (draft) => {
      draft.beats[2].kind = 'undecided';
      draft.beats[2].label = '';
      draft.beats[2].enemies = [];
      draft.tension.points = draft.tension.points.filter((pt) => pt.t <= 70000 || pt.t >= 83000);
    });
    const locked = setBeatLocked(pendingRight, beat2.id, true);
    const moved = moveLockedBeat(locked, beat2.id, 83000 - 70000);
    expect(moved.beats.some((b) => b.id === 'beat-3')).toBe(false);
    expect(moved.beats.find((b) => b.id === beat2.id)).toMatchObject({
      startMs: 43000 + (83000 - 70000),
      endMs: 83000,
      locked: true,
    });
    expect(moved.beats.find((b) => b.id === 'beat-4')?.startMs).toBe(83000);
  });

  it('moves owned control points with the locked Beat and stops before foreign points', () => {
    const p = makeSampleProject();
    const beat2 = p.beats[1];
    const rightPending = must(deleteBeat(p, p.beats[2].id)).project;
    const withBoundary = must(addTensionPoint(rightPending, 70000, 5)).project;
    const withExtra = must(addTensionPoint(withBoundary, 76000, 5)).project;
    const locked = setBeatLocked(withExtra, beat2.id, true);
    const boundaryPoint = locked.tension.points.find((point) => point.t === 70000)!;
    expect(isPointLocked(locked, boundaryPoint)).toBe(true);

    const moved = moveLockedBeat(locked, beat2.id, 5000);
    expect(moved.tension.points.find((point) => point.id === boundaryPoint.id)?.t).toBe(75000);
    expect(moved.tension.points.find((point) => point.t === 76000)?.t).toBe(76000);

    const capped = moveLockedBeat(locked, beat2.id, 10000);
    expect(capped.beats.find((b) => b.id === beat2.id)?.endMs).toBe(76000 - 1000);
  });

  it('blocks field, structural and boundary edits while locked', () => {
    const p = makeSampleProject();
    const locked = setBeatLocked(p, p.beats[1].id, true);
    expect(updateBeat(locked, p.beats[1].id, (b) => { b.label = 'X'; })).toBe(locked);
    expect(updateBeat(locked, p.beats[1].id, (b) => { b.note = 'X'; })).toBe(locked);
    expect(addEnemyTag(locked, p.beats[1].id, 'X')).toBe(locked);
    expect(moveBeatBoundary(locked, 1, 50000)).toBe(locked);
    expect(moveBeatBoundary(locked, 2, 50000)).toBe(locked);
    expect(splitBeat(locked, p.beats[1].id, 50000)).toBeNull();
    expect(mergeBeatLeft(locked, p.beats[1].id)).toBe(locked);
    expect(mergeBeatLeft(locked, p.beats[2].id)).toBe(locked);
    expect(mergeBeatRight(locked, p.beats[1].id)).toBe(locked);
    expect(mergeBeatRight(locked, p.beats[0].id)).toBe(locked);
    expect(deleteBeat(locked, p.beats[1].id)).toBeNull();
    expect(moveLockedBeat(locked, p.beats[1].id, -1000)).toBe(locked);
  });

  it('blocks control point edits through ownership and locked ranges', () => {
    let p = makeSampleProject();
    p = must(addTensionPoint(p, 43000, 2)).project;
    p = must(addTensionPoint(p, 70000, 3)).project;
    const leftPending = must(deleteBeat(p, p.beats[0].id)).project;
    const locked = setBeatLocked(leftPending, p.beats[1].id, true);
    const boundaryPoint = locked.tension.points.find((point) => point.t === 43000)!;
    const lockedEndPoint = locked.tension.points.find((point) => point.t === 70000)!;
    const unlockedPoint = locked.tension.points.find((point) => point.t === 5000)!;
    expect(isPointLocked(locked, boundaryPoint)).toBe(true);
    expect(isPointLocked(locked, lockedEndPoint)).toBe(true);
    expect(isPointLocked(locked, unlockedPoint)).toBe(false);

    expect(moveTensionPoint(locked, boundaryPoint.id, 45000, 5)).toBe(locked);
    expect(moveTensionPoint(locked, boundaryPoint.id, 43000, 5)).toBe(locked);
    expect(setTensionEvent(locked, boundaryPoint.id, 'X')).toBe(locked);
    expect(setTensionPointLabel(locked, boundaryPoint.id, 'X')).toBe(locked);
    expect(removeTensionPoint(locked, boundaryPoint.id)).toBe(locked);
    expect(addTensionPoint(locked, 50000, 5)).toBeNull();
    const boundaryLocked = setBeatLocked(makeSampleProject(), p.beats[1].id, true);
    expect(addTensionPoint(boundaryLocked, 43000, 5)).toBeNull();
    expect(addTensionPoint(boundaryLocked, 70000, 5)).toBeNull();
    const moveGuardBase = setBeatLocked(
      must(deleteBeat(makeSampleProject(), p.beats[0].id)).project,
      p.beats[1].id,
      true,
    );
    const guardPoint = moveGuardBase.tension.points.find((point) => point.t === 5000)!;
    expect(moveTensionPoint(moveGuardBase, guardPoint.id, 50000, 5)).toBe(moveGuardBase);

    const valueOnly = moveTensionPoint(locked, unlockedPoint.id, 5000, 5);
    expect(valueOnly.tension.points.find((point) => point.id === unlockedPoint.id)?.v).toBe(5);
    expect(removeTensionPoint(locked, unlockedPoint.id).tension.points).toHaveLength(
      locked.tension.points.length - 1,
    );
    expect(setPointOwner(locked, boundaryPoint.id, p.beats[0].id)).toBe(locked);
  });

  it('keeps total duration scaling and extension safe around locked Beats', () => {
    const p = makeSampleProject();
    const locked = setBeatLocked(p, p.beats[1].id, true);
    expect(() => setDuration(locked, 600000, 'scale')).toThrow(
      '存在已锁定的 Beat，无法等比缩放总时长；请先解锁',
    );
    const extended = setDuration(locked, 530000, 'extend');
    expect(extended.beats[1]).toMatchObject({ startMs: 43000, endMs: 70000, locked: true });
    expect(extended.beats[12].endMs).toBe(530000);
    expect(extended.environments[3].endMs).toBe(530000);

    const lockedLast = setBeatLocked(p, p.beats[12].id, true);
    expect(lockedLast.durationMs).toBe(528000);
    expect(lockedLast.beats).toHaveLength(13);
    expect(() => setDuration(lockedLast, 540000, 'extend')).toThrow(
      '最后一个 Beat 已锁定，无法修改总时长；请先解锁',
    );
    expect(() => setDuration(lockedLast, 540000, 'scale')).toThrow(
      '存在已锁定的 Beat，无法等比缩放总时长；请先解锁',
    );
    const extendedLast = extendDurationWithPendingBeat(lockedLast, 540000);
    expect(extendedLast.beats[12]).toMatchObject({
      startMs: 510000,
      endMs: 528000,
      locked: true,
    });
    expect(extendedLast.beats[13]).toMatchObject({
      startMs: 528000,
      endMs: 540000,
      kind: 'undecided',
    });
    expect(extendedLast.environments[3].endMs).toBe(540000);
  });
});

describe('duration changes', () => {
  it('extends only the final segments in extend mode', () => {
    const p = makeSampleProject();
    const next = setDuration(p, 600000, 'extend');
    expect(next.durationMs).toBe(600000);
    expect(next.beats).toHaveLength(13);
    expect(next.beats[11].startMs).toBe(p.beats[11].startMs);
    expect(next.beats[12]).toMatchObject({ startMs: 510000, endMs: 600000 });
    expect(next.environments[3].endMs).toBe(600000);
    expect(next.tension.points).toHaveLength(17);
    expect(next.tension.points[16].t).toBe(528000);
    expect(next).not.toBe(p);
    expect(setDuration(p, 528000, 'extend')).toBe(p);
  });

  it('shrinks in extend mode and collapses later tension points onto the end', () => {
    const p = makeBlankProject();
    const next = setDuration(p, 100000, 'extend');
    expect(next.durationMs).toBe(100000);
    expect(next.beats[3]).toMatchObject({ startMs: 90000, endMs: 100000 });
    expect(next.environments[0]).toMatchObject({ startMs: 0, endMs: 100000 });
    expect(next.tension.points.map((pt) => [pt.t, pt.v])).toEqual([
      [0, 0.8],
      [60000, 3.5],
      [100000, 0.8],
    ]);
    expect(() => setDuration(makeSampleProject(), 500000, 'extend')).toThrow('时长过短');
  });

  it('scales every layer proportionally in scale mode', () => {
    const p = makeSampleProject();
    const next = setDuration(p, 264000, 'scale');
    expect(next.durationMs).toBe(264000);
    expect(next.beats[0].startMs).toBe(0);
    expect(next.beats[12].endMs).toBe(264000);
    expect(next.beats[1].startMs).toBe(22000);
    expect(next.beats[1].endMs).toBe(35000);
    expect(next.environments[3].endMs).toBe(264000);
    expect(next.environments[1].startMs).toBe(25000);
    expect(next.tension.points).toHaveLength(17);
    expect(next.tension.points[16]).toMatchObject({ t: 264000, v: 0 });
    expect(next.tension.points[1].t).toBe(3000);
  });

  it('validates duration constraints', () => {
    const p = makeSampleProject();
    expect(() => setDuration(p, 0, 'extend')).toThrow('总时长不能小于 1 秒');
    expect(() => setDuration(p, Number.NaN, 'extend')).toThrow('总时长无效');
    expect(() => setDuration(p, 5000, 'scale')).toThrow('时长过短');
    const blank = makeBlankProject();
    expect(() => setDuration(blank, 100000, 'extend')).not.toThrow();
    expect(() => setDuration(blank, 90249, 'extend')).toThrow('时长过短');
    expect(() => setDuration(blank, 1000000, 'scale')).not.toThrow();
  });

  it('drops a trailing undecided Beat when extend shrinks it to zero', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.beats[12].kind = 'undecided';
      draft.beats[12].label = '';
      draft.beats[12].enemies = [];
    });
    const next = setDuration(p, 510000, 'extend');
    expect(next.durationMs).toBe(510000);
    expect(next.beats).toHaveLength(12);
    expect(next.beats[11]).toMatchObject({ id: 'beat-12', endMs: 510000 });
    expect(next.environments[3].endMs).toBe(510000);
  });

  it('keeps scaled segments and control points on whole seconds when undecided Beats may collapse', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.beats.forEach((beat, index) => {
        if (index === 9 || index === 11) return;
        beat.kind = 'undecided';
        beat.label = '';
        beat.enemies = [];
      });
    });
    const scaled = setDuration(p, 16000, 'scale');
    expect(scaled.durationMs).toBe(16000);
    expect(scaled.beats.every((beat) => beat.endMs > beat.startMs)).toBe(true);
    expect(scaled.beats.filter((beat) => beat.kind !== 'undecided')).toHaveLength(2);
    for (const beat of scaled.beats.filter((b) => b.kind !== 'undecided')) {
      expect(beat.endMs - beat.startMs).toBeGreaterThanOrEqual(1000);
      expect(beat.startMs % 1000).toBe(0);
      expect(beat.endMs % 1000).toBe(0);
    }
    expect(scaled.tension.points.length).toBeGreaterThan(1);
    expect(scaled.tension.points.every((point, index) =>
      point.t % 1000 === 0 && (index === 0 || point.t - scaled.tension.points[index - 1].t >= 1000),
    )).toBe(true);
  });
});

describe('snapping', () => {
  it('quantizes to the project snap grid by default', () => {
    const p = makeSampleProject();
    expect(p.snapMs).toBe(1000);
    expect(snapTimeMs(42900, p)).toBe(43000);
    expect(snapTimeMs(44400, p)).toBe(44000);
    expect(snapTimeMs(44600, p)).toBe(45000);
    expect(snapTimeMs(-50, p)).toBe(0);
    expect(snapTimeMs(999999, p)).toBe(528000);
  });

  it('changes the grid when the project snap step changes', () => {
    const p = setSnapMs(makeSampleProject(), 5000);
    expect(p.snapMs).toBe(5000);
    expect(p.version).toBe(16);
    expect(snapTimeMs(7300, p)).toBe(5000);
    expect(snapTimeMs(7800, p)).toBe(10000);
    expect(setSnapMs(p, 5000)).toBe(p);
    expect(setSnapMs(makeSampleProject(), 1500 as never).snapMs).toBe(1000);
    const blank = makeBlankProject();
    expect(blank.snapMs).toBe(1000);
    expect(snapTimeMs(61000, blank)).toBe(61000);
    expect(snapTimeMs(61400, blank)).toBe(61000);
    expect(snapTimeMs(61600, blank)).toBe(62000);
  });

  it('magnet-snaps to beat boundaries, environment boundaries and control points', () => {
    const p = makeSampleProject();
    expect(snapTimeMs(42900, p, { magnet: true, toleranceMs: 200 })).toBe(43000);
    expect(
      snapTimeMs(42900, p, { magnet: true, toleranceMs: 200, excludeBeatBoundaryIndex: 1 }),
    ).toBe(43000);
    expect(snapTimeMs(42900, p, { magnet: true, toleranceMs: 50 })).toBe(43000);
    expect(snapTimeMs(49050, p, { magnet: true, toleranceMs: 60 })).toBe(49000);
    expect(snapTimeMs(58800, p, { magnet: true, toleranceMs: 100 })).toBe(59000);
    expect(
      snapTimeMs(58800, p, { magnet: true, toleranceMs: 100, excludePointId: 'pt-4' }),
    ).toBe(59000);
    expect(snapTimeMs(5000, p, { magnet: true, toleranceMs: 200 })).toBe(5000);
    expect(snapTimeMs(5000, p)).toBe(5000);
    expect(snapTimeMs(42900, p, { magnet: true, toleranceMs: -1 })).toBe(43000);
  });

  it('limits magnetic snapping to one snap step so a 1s grid cannot jump several seconds', () => {
    const p = makeSampleProject();
    const toleranceMs = magnetToleranceMs(p, 10);
    expect(p.snapMs).toBe(1000);
    expect(toleranceMs).toBe(1000);
    // 5'56" is 2.5s away from the 5'58" environment/Beat boundary: too far for a 1s magnet,
    // so the grid value wins instead of jumping backwards to 358000.
    expect(snapTimeMs(356000, p, { magnet: true, toleranceMs })).toBe(356000);
    // Within one second the existing target still wins over the grid.
    expect(snapTimeMs(359000, p, { magnet: true, toleranceMs })).toBe(358000);
  });

  it('snaps a dragged trailing locked Beat and can grow past the old duration', () => {
    const locked = setBeatLocked(makeSampleProject(), 'beat-13', true);
    const beat = locked.beats.find((b) => b.id === 'beat-13')!;
    expect(beat.startMs).toBe(510000);
    expect(locked.durationMs).toBe(528000);
    expect(snapTimeMs(beat.startMs + 600, locked, { magnet: true, toleranceMs: 600 })).toBe(
      beat.startMs,
    );
    expect(
      snapTimeMs(beat.startMs + 600, locked, {
        magnet: true,
        toleranceMs: 600,
        excludeBeatId: beat.id,
      }),
    ).toBe(511000);
    expect(snapTimeMs(531400, locked, { maxTimeMs: Number.POSITIVE_INFINITY })).toBe(531000);
    expect(snapTimeMs(531600, locked, { maxTimeMs: Number.POSITIVE_INFINITY })).toBe(532000);
    expect(snapTimeMs(531400, locked)).toBe(528000);
  });
});

describe('end-boundary duration extension', () => {
  it('extends the level by appending an undecided Beat without moving existing data', () => {
    const p = makeSampleProject();
    const next = extendDurationWithPendingBeat(p, 560000);
    expect(next.durationMs).toBe(560000);
    expect(next.beats).toHaveLength(14);
    expect(next.beats.slice(0, 13)).toEqual(p.beats);
    const added = next.beats[13];
    expect(added.kind).toBe('undecided');
    expect(added.startMs).toBe(528000);
    expect(added.endMs).toBe(560000);
    expect(added.label).toBe('');
    expect(added.enemies).toEqual([]);
    expect(added.note).toBeUndefined();
    expect(added.locked).toBeUndefined();
    expect(next.environments).toHaveLength(4);
    expect(next.environments.slice(0, 3)).toEqual(p.environments.slice(0, 3));
    expect(next.environments[3].endMs).toBe(560000);
    expect(next.environments[3].startMs).toBe(p.environments[3].startMs);
    expect(next.tension.points).toEqual(p.tension.points);
    expect(p.durationMs).toBe(528000);
  });

  it('stretches a trailing undecided Beat instead of appending another one', () => {
    const pending = extendDurationWithPendingBeat(makeSampleProject(), 540000);
    const addedId = pending.beats[13].id;
    const extended = extendDurationWithPendingBeat(pending, 560000);
    expect(extended.beats).toHaveLength(14);
    expect(extended.beats[13].id).toBe(addedId);
    expect(extended.beats[13].startMs).toBe(528000);
    expect(extended.beats[13].endMs).toBe(560000);
    expect(extended.durationMs).toBe(560000);
    expect(extended.environments[3].endMs).toBe(560000);
  });

  it('ignores non-growing targets and never edits a locked last Beat', () => {
    const p = makeSampleProject();
    expect(extendDurationWithPendingBeat(p, 528000)).toBe(p);
    expect(extendDurationWithPendingBeat(p, 527000)).toBe(p);
    expect(extendDurationWithPendingBeat(p, Number.NaN)).toBe(p);
    const locked = updateProject(p, (draft) => {
      draft.beats[12].locked = true;
    });
    const extended = extendDurationWithPendingBeat(locked, 550000);
    expect(extended.beats[12]).toEqual(locked.beats[12]);
    expect(extended.beats[13].kind).toBe('undecided');
    expect(extended.beats[13].startMs).toBe(528000);
    expect(extended.beats[13].endMs).toBe(550000);
    expect(extended.environments[3].endMs).toBe(550000);
  });

  it('snaps extension targets to the snap step without ever shrinking the level', () => {
    const p = makeSampleProject();
    expect(snapEndExtensionMs(p, 528000)).toBe(528000);
    expect(snapEndExtensionMs(p, 528400)).toBe(528000);
    expect(snapEndExtensionMs(p, 528600)).toBe(529000);
    expect(snapEndExtensionMs(p, 529000)).toBe(529000);
    expect(snapEndExtensionMs(p, 526000)).toBe(528000);
    expect(snapEndExtensionMs(p, Number.POSITIVE_INFINITY)).toBe(528000);
    const coarse = setSnapMs(p, 5000);
    expect(snapEndExtensionMs(coarse, 531000)).toBe(530000);
    expect(snapEndExtensionMs(coarse, 533000)).toBe(535000);
    expect(snapEndExtensionMs(coarse, 536000)).toBe(535000);
    expect(snapEndExtensionMs(coarse, 537500)).toBe(540000);
  });
});

describe('pending Beat drag', () => {
  it('trims a partly covered Beat and removes fully covered Beats on the right', () => {
    const p = makeSampleProject();
    const result = createPendingBeatByDrag(p, 2, 85000);
    expect(result.pendingBeatId).not.toBeNull();
    expect(result.project.durationMs).toBe(p.durationMs);
    expect(result.project.beats).toHaveLength(p.beats.length);
    const pendingIndex = result.project.beats.findIndex((b) => b.id === result.pendingBeatId);
    expect(result.project.beats[pendingIndex]).toMatchObject({
      kind: 'undecided',
      startMs: 70000,
      endMs: 85000,
      label: '',
    });
    expect(result.project.beats[pendingIndex - 1].id).toBe('beat-2');
    expect(result.project.beats[pendingIndex + 1]).toMatchObject({ id: 'beat-4', startMs: 85000 });
    expect(result.project.environments).toEqual(p.environments);
    expect(result.project.tension.points).toEqual(p.tension.points);
    // the original project is untouched
    expect(p.beats[2].kind).toBe('traversal');
  });

  it('trims a partly covered Beat on the left without touching the anchor', () => {
    const p = makeSampleProject();
    const result = createPendingBeatByDrag(p, 2, 60000);
    expect(result.pendingBeatId).not.toBeNull();
    expect(result.project.beats).toHaveLength(p.beats.length + 1);
    expect(result.project.beats[1]).toMatchObject({ id: 'beat-2', endMs: 60000 });
    expect(result.project.beats[2]).toMatchObject({
      id: result.pendingBeatId,
      kind: 'undecided',
      startMs: 60000,
      endMs: 70000,
    });
    expect(result.project.beats[3].id).toBe('beat-3');
    expect(result.project.beats[3].startMs).toBe(70000);
  });

  it('stops at a locked Beat and before any position that would consume it', () => {
    const withLock = setBeatLocked(makeSampleProject(), 'beat-4', true);
    const lockedBeat = withLock.beats.find((b) => b.id === 'beat-4')!;
    const result = createPendingBeatByDrag(withLock, 1, 100000);
    expect(result.pendingBeatId).not.toBeNull();
    const pending = result.project.beats.find((b) => b.id === result.pendingBeatId)!;
    expect(pending.startMs).toBe(43000);
    expect(pending.endMs).toBe(lockedBeat.startMs);
    expect(result.project.beats.find((b) => b.id === 'beat-4')).toMatchObject({
      startMs: lockedBeat.startMs,
      endMs: lockedBeat.endMs,
      kind: 'combat',
    });
    // Drag left across the locked Beat: the pending Beat stops at its right border.
    const capped = createPendingBeatByDrag(withLock, 5, 0);
    expect(capped.pendingBeatId).not.toBeNull();
    const leftPending = capped.project.beats.find((b) => b.id === capped.pendingBeatId)!;
    expect(leftPending.startMs).toBe(lockedBeat.endMs);
    expect(leftPending.endMs).toBe(128000);
  });

  it('treats pending anchors and zero-length targets as no-ops', () => {
    const p = updateProject(makeSampleProject(), (draft) => {
      draft.beats[2].kind = 'undecided';
      draft.beats[2].color = undefined;
    });
    expect(createPendingBeatByDrag(p, 2, 85000).pendingBeatId).toBeNull();
    expect(createPendingBeatByDrag(p, 3, 76000).pendingBeatId).toBeNull();
    expect(createPendingBeatByDrag(p, 1, p.beats[1].startMs).pendingBeatId).toBeNull();
  });
});

describe('update helpers', () => {
  it('clone through updateBeat without sharing references', () => {
    const p = makeBlankProject();
    const next = updateBeat(p, p.beats[0].id, (b) => {
      b.label = 'START';
    });
    expect(next.beats[0].label).toBe('START');
    expect(next.beats[1]).not.toBe(p.beats[1]);
    expect(p.beats[0].label).toBe('');
  });
});
