import { describe, expect, it } from 'vitest';
import {
  BASE_CHART_HEIGHT,
  CHART_WIDTH,
  COLORS,
  DEFAULT_SNAP_MS,
  SNAP_STEPS,
  computeLayout,
  beatFill,
  envFill,
  ENEMY_CARD_BOTTOM_GAP,
  ENEMY_CARD_PAD_Y,
  ENEMY_CARD_ROW_HEIGHT,
  ENEMY_CARD_TOP,
  ENV_WIDTH,
  environmentBoundaryTimes,
  findBeatIndexAt,
  findEnvIndexAt,
  isSnapStepMs,
  minuteGridTimes,
  magnetToleranceMs,
  snapStepLabel,
  snapToleranceMs,
  tensionToY,
  timeToX,
  xToTime,
  yToTension,
  envTimeToX,
  envXToTime,
} from './layout';
import { makeBlankProject, makeSampleProject, updateProject } from './model';

describe('chart layout', () => {
  it('uses the base canvas for the sample project', () => {
    const layout = computeLayout(makeSampleProject());
    expect(layout.width).toBe(CHART_WIDTH);
    expect(layout.height).toBe(BASE_CHART_HEIGHT);
    expect(layout.plotLeft).toBe(94);
    expect(layout.plotRight).toBe(1518);
    expect(layout.plotWidth).toBe(1424);
    expect(layout.envX).toBe(layout.plotLeft);
    expect(layout.envWidth).toBe(ENV_WIDTH);
    expect(layout.envWidth).toBe(layout.plotWidth);
    expect(layout.enemyCardTop).toBe(ENEMY_CARD_TOP);
  });

  it('grows the canvas when a beat has many enemy cards', () => {
    const project = updateProject(makeSampleProject(), (p) => {
      p.beats[0].enemies = Array.from({ length: 8 }, (_, i) => ({ id: `x-${i}`, name: `ENEMY ${i}` }));
    });
    const layout = computeLayout(project);
    expect(layout.height).toBe(
      ENEMY_CARD_TOP + 8 * ENEMY_CARD_ROW_HEIGHT + 2 * ENEMY_CARD_PAD_Y + ENEMY_CARD_BOTTOM_GAP,
    );
    expect(layout.height).toBeGreaterThan(BASE_CHART_HEIGHT);
  });

  it('maps time to x for the plot and the aligned environment band', () => {
    const project = makeSampleProject();
    const layout = computeLayout(project);
    expect(timeToX(0, layout, project.durationMs)).toBe(layout.plotLeft);
    expect(timeToX(project.durationMs, layout, project.durationMs)).toBe(layout.plotRight);
    expect(xToTime(layout.plotLeft, layout, project.durationMs)).toBe(0);
    expect(xToTime(layout.plotRight, layout, project.durationMs)).toBe(project.durationMs);
    expect(xToTime(timeToX(243165, layout, project.durationMs), layout, project.durationMs)).toBeCloseTo(243165, 6);
    expect(envTimeToX(0, layout, project.durationMs)).toBe(timeToX(0, layout, project.durationMs));
    expect(envTimeToX(project.durationMs, layout, project.durationMs)).toBe(
      timeToX(project.durationMs, layout, project.durationMs),
    );
    expect(envXToTime(layout.plotLeft, layout, project.durationMs)).toBe(0);
    expect(envXToTime(layout.plotRight, layout, project.durationMs)).toBe(project.durationMs);
    // The environment band starts and ends exactly where the beat plot does.
    expect(envTimeToX(project.environments[0].startMs, layout, project.durationMs)).toBe(
      timeToX(project.beats[0].startMs, layout, project.durationMs),
    );
    expect(envTimeToX(project.environments[3].endMs, layout, project.durationMs)).toBe(
      timeToX(project.beats[12].endMs, layout, project.durationMs),
    );
    expect(envTimeToX(243165, layout, project.durationMs)).toBeCloseTo(
      timeToX(243165, layout, project.durationMs),
      6,
    );
  });

  it('maps tension values between the plot bounds', () => {
    const layout = computeLayout(makeSampleProject());
    expect(layout.curveTop).toBe(layout.beatTop);
    expect(layout.curveBottom).toBe(layout.baseline);
    expect(tensionToY(0, layout)).toBe(layout.curveBottom);
    expect(tensionToY(10, layout)).toBe(layout.curveTop);
    expect(tensionToY(15, layout)).toBe(layout.curveTop);
    expect(tensionToY(-1, layout)).toBe(layout.curveBottom);
    expect(yToTension(layout.curveTop, layout)).toBe(10);
    expect(yToTension(layout.curveBottom, layout)).toBe(0);
    expect(yToTension(tensionToY(9.3, layout), layout)).toBe(9.3);
    expect(yToTension(layout.curveTop - 50, layout)).toBe(10);
    expect(yToTension(layout.curveBottom + 50, layout)).toBe(0);
  });

  it('resolves beat and environment indices at boundaries', () => {
    const project = makeSampleProject();
    expect(findBeatIndexAt(project.beats, 0)).toBe(0);
    expect(findBeatIndexAt(project.beats, 42999)).toBe(0);
    expect(findBeatIndexAt(project.beats, 43000)).toBe(1);
    expect(findBeatIndexAt(project.beats, 528000)).toBe(12);
    expect(findBeatIndexAt(project.beats, 999999)).toBe(12);
    expect(findBeatIndexAt(project.beats, -1)).toBe(-1);
    expect(findEnvIndexAt(project.environments, 48999)).toBe(0);
    expect(findEnvIndexAt(project.environments, 49000)).toBe(1);
    expect(findEnvIndexAt(project.environments, 528000)).toBe(3);
    expect(findEnvIndexAt([], 0)).toBe(-1);
  });

  it('exposes the snap steps and derives a readable snap tolerance', () => {
    const project = makeSampleProject();
    expect(snapToleranceMs(project, 10)).toBeCloseTo((10 / 1424) * 528000, 6);
    // Magnetic snapping may never jump farther than the current snap step.
    expect(magnetToleranceMs(project, 10)).toBe(1000);
    const coarse = updateProject(project, (p) => {
      p.snapMs = 5000;
    });
    expect(magnetToleranceMs(coarse, 10)).toBeCloseTo((10 / 1424) * 528000, 6);
    const longLevel = {
      ...project,
      durationMs: 5_280_000,
      snapMs: 5000 as const,
    };
    expect(magnetToleranceMs(longLevel, 10)).toBe(5000);
    expect(SNAP_STEPS).toEqual([1000, 5000, 10000, 30000, 60000]);
    expect(DEFAULT_SNAP_MS).toBe(1000);
    expect(snapStepLabel(1000)).toBe('1s');
    expect(snapStepLabel(5000)).toBe('5s');
    expect(snapStepLabel(10000)).toBe('10s');
    expect(snapStepLabel(30000)).toBe('30s');
    expect(snapStepLabel(60000)).toBe('1m');
    expect(SNAP_STEPS.every(isSnapStepMs)).toBe(true);
    expect(isSnapStepMs(500)).toBe(false);
    expect(isSnapStepMs(1500)).toBe(false);
    expect(isSnapStepMs(60000)).toBe(true);
  });

  it('lists whole-minute grid lines strictly inside the level', () => {
    expect(minuteGridTimes(528000)).toEqual([60000, 120000, 180000, 240000, 300000, 360000, 420000, 480000]);
    expect(minuteGridTimes(60000)).toEqual([]);
    expect(minuteGridTimes(59999)).toEqual([]);
    expect(minuteGridTimes(60001)).toEqual([60000]);
    expect(minuteGridTimes(150000)).toEqual([60000, 120000]);
  });

  it('keeps every whole-minute grid line, even next to or aligned with an environment boundary', () => {
    const project = makeSampleProject();
    // 6'00" sits ~4 chart units from the 5'58" environment boundary and must still be drawn.
    expect(minuteGridTimes(project.durationMs)).toEqual([
      60000, 120000, 180000, 240000, 300000, 360000, 420000, 480000,
    ]);
    // An environment boundary exactly on a whole minute must not hide that grid line either.
    const aligned = updateProject(makeSampleProject(), (p) => {
      p.environments = [
        { ...p.environments[0], id: 'env-test-a', startMs: 0, endMs: 120000 },
        { ...p.environments[0], id: 'env-test-b', startMs: 120000, endMs: 528000 },
      ];
    });
    expect(environmentBoundaryTimes(aligned.environments)).toContain(120000);
    expect(minuteGridTimes(aligned.durationMs)).toContain(120000);
    expect(minuteGridTimes(aligned.durationMs)).toHaveLength(8);
  });

  it('lists each unique environment boundary once in time order', () => {
    expect(environmentBoundaryTimes(makeSampleProject().environments)).toEqual([
      0, 49000, 163000, 358000, 528000,
    ]);
    expect(environmentBoundaryTimes([])).toEqual([]);
  });

  it('resolves fills from kind defaults or explicit colors', () => {
    expect(beatFill({ kind: 'traversal' }).toLowerCase()).toBe(COLORS.traversal);
    expect(beatFill({ kind: 'combat' }).toLowerCase()).toBe(COLORS.combat);
    expect(beatFill({ kind: 'custom' }).toLowerCase()).toBe(COLORS.custom);
    expect(beatFill({ kind: 'combat', color: '#123456' })).toBe('#123456');
    expect(beatFill({ kind: 'undecided' }).toLowerCase()).toBe(COLORS.undecided);
    expect(beatFill({ kind: 'undecided', color: '#123456' })).toBe(COLORS.undecided);
    expect(envFill({ kind: 'environment' }).toLowerCase()).toBe(COLORS.custom);
    expect(envFill({ kind: 'environment', color: '#123456' })).toBe('#123456');
    expect(envFill({ kind: 'undecided' }).toLowerCase()).toBe(COLORS.undecided);
    expect(envFill({ kind: 'undecided', color: '#123456' })).toBe(COLORS.undecided);
  });

  it('handles the blank project layout', () => {
    const layout = computeLayout(makeBlankProject());
    expect(layout.height).toBe(BASE_CHART_HEIGHT);
  });
});
