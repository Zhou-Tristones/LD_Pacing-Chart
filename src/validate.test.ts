import { describe, expect, it } from 'vitest';
import { makeSampleProject } from './model';
import { parseProject, tryParseProject } from './validate';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function expectInvalid(mutate: (draft: Record<string, any>) => void): void {
  const draft = clone(makeSampleProject()) as Record<string, any>;
  mutate(draft);
  expect(() => parseProject(draft)).toThrow('项目文件格式错误');
}

describe('project import validation', () => {
  it('round-trips the sample project losslessly', () => {
    const sample = makeSampleProject();
    expect(parseProject(clone(sample))).toEqual(sample);
    expect(tryParseProject(clone(sample))).toEqual(sample);
  });

  it('normalizes a minimal project and fills defaults', () => {
    const parsed = parseProject({
      version: 1,
      durationMs: 10000,
      beats: [{ startMs: 0, endMs: 10000 }],
      environments: [{ startMs: 0, endMs: 10000 }],
    });
    expect(parsed.version).toBe(16);
    expect(parsed.title).toBe('未命名关卡');
    expect(parsed.beats[0]).toMatchObject({
      startMs: 0,
      endMs: 10000,
      kind: 'traversal',
      label: '',
      labelLayout: 'auto',
      enemies: [],
    });
    expect(parsed.beats[0].id).toBeTruthy();
    expect(parsed.environments[0]).toMatchObject({
      startMs: 0,
      endMs: 10000,
      kind: 'environment',
      label: '',
      color: '#dbe2ea',
    });
    expect(parsed.environments[0].id).toBeTruthy();
    expect(parsed.tension.points).toEqual([]);
    expect(parsed.tension.strokeWidth).toBe(5.5);
    expect(parsed.tension.pointRadius).toBe(6.5);
    expect(parsed.tension.label).toBe('紧张度');
    expect(parsed.display).toEqual({
      showTitle: false,
      showBeatCount: true,
      showDuration: true,
      showMinuteGrid: true,
      showMetricScale: true,
    });
  });

  it('defaults minute grid on for older files that lack the setting', () => {
    const draft = clone(makeSampleProject());
    delete (draft.display as Partial<typeof draft.display>).showMinuteGrid;
    expect(parseProject(draft).display.showMinuteGrid).toBe(true);

    const parsed = parseProject({
      version: 1,
      durationMs: 10000,
      beats: [{ startMs: 0, endMs: 10000 }],
      environments: [{ startMs: 0, endMs: 10000 }],
      display: { showTitle: true, showBeatCount: false },
    });
    expect(parsed.display).toEqual({
      showTitle: true,
      showBeatCount: false,
      showDuration: true,
      showMinuteGrid: true,
      showMetricScale: true,
    });
  });

  it('defaults the tension style for older files and snaps custom values', () => {
    const draft = clone(makeSampleProject());
    delete (draft.tension as Partial<typeof draft.tension>).strokeWidth;
    delete (draft.tension as Partial<typeof draft.tension>).pointRadius;
    const parsed = parseProject(draft);
    expect(parsed.tension.strokeWidth).toBe(5.5);
    expect(parsed.tension.pointRadius).toBe(6.5);

    draft.tension.strokeWidth = 8.26;
    draft.tension.pointRadius = 11.26;
    const custom = parseProject(draft);
    expect(custom.tension.strokeWidth).toBe(8.5);
    expect(custom.tension.pointRadius).toBe(11.5);
  });

  it('rejects invalid tension style values', () => {
    expectInvalid((d) => { d.tension.strokeWidth = 1; });
    expectInvalid((d) => { d.tension.strokeWidth = 10.1; });
    expectInvalid((d) => { d.tension.strokeWidth = 11; });
    expectInvalid((d) => { d.tension.strokeWidth = 17; });
    expectInvalid((d) => { d.tension.strokeWidth = 'thick'; });
    expectInvalid((d) => { d.tension.pointRadius = 2; });
    expectInvalid((d) => { d.tension.pointRadius = 12.1; });
    expectInvalid((d) => { d.tension.pointRadius = 13; });
    expectInvalid((d) => { d.tension.pointRadius = 21; });
    expectInvalid((d) => { d.tension.pointRadius = null; });
    expectInvalid((d) => { d.tension = []; });
  });

  it('caps legacy tension style values in version 2 files', () => {
    const legacy = clone(makeSampleProject()) as Record<string, any>;
    legacy.version = 2;
    legacy.tension.strokeWidth = 16;
    legacy.tension.pointRadius = 20;
    const migrated = parseProject(legacy);
    expect(migrated.version).toBe(16);
    expect(migrated.tension.strokeWidth).toBe(10);
    expect(migrated.tension.pointRadius).toBe(12);

    const inRange = clone(makeSampleProject()) as Record<string, any>;
    inRange.version = 2;
    inRange.tension.strokeWidth = 9.26;
    inRange.tension.pointRadius = 11.26;
    const parsed = parseProject(inRange);
    expect(parsed.tension.strokeWidth).toBe(9.5);
    expect(parsed.tension.pointRadius).toBe(11.5);

    expectInvalid((d) => { d.version = 2; d.tension.strokeWidth = 16.1; });
    expectInvalid((d) => { d.version = 2; d.tension.strokeWidth = 1.9; });
    expectInvalid((d) => { d.version = 2; d.tension.pointRadius = 20.1; });
    expectInvalid((d) => { d.version = 2; d.tension.pointRadius = 2.9; });
  });

  it('defaults and validates the emotion metric label', () => {
    const draft = clone(makeSampleProject());
    delete (draft.tension as Partial<typeof draft.tension>).label;
    expect(parseProject(draft).tension.label).toBe('紧张度');

    const parsedLegacy = parseProject({
      version: 1,
      durationMs: 10000,
      beats: [{ startMs: 0, endMs: 10000 }],
      environments: [{ startMs: 0, endMs: 10000 }],
      tension: { points: [] },
    });
    expect(parsedLegacy.tension.label).toBe('紧张度');

    const renamed = clone(makeSampleProject());
    renamed.tension.label = '  惊吓   峰值 ';
    expect(parseProject(renamed).tension.label).toBe('惊吓 峰值');

    expectInvalid((d) => { d.tension.label = 5; });
    expectInvalid((d) => { d.tension.label = '   '; });
    expectInvalid((d) => { d.tension.label = '一'.repeat(21); });
  });

  it('migrates version 1 tension values from 0–100 to 0–10', () => {
    const sample = makeSampleProject();
    const legacy = {
      ...clone(sample),
      version: 1,
      tension: {
        ...sample.tension,
        points: sample.tension.points.map((point) => ({ ...point, v: point.v * 10 })),
      },
    };
    delete (legacy.tension as Partial<typeof legacy.tension>).label;
    expect(parseProject(legacy)).toEqual(sample);
  });

  it('repairs duplicate ids and sorts layers by time', () => {
    const draft = clone(makeSampleProject());
    draft.beats.reverse();
    draft.beats[0].id = 'same';
    draft.beats[1].id = 'same';
    draft.environments.reverse();
    draft.environments[0].id = 'env-same';
    draft.environments[1].id = 'env-same';
    draft.tension.points.reverse();
    draft.tension.points[0].id = '';
    draft.tension.points[1].id = '';
    draft.tension.points[0].v = 9.34;
    const parsed = parseProject(draft);
    expect(parsed.beats[0].startMs).toBe(0);
    expect(new Set(parsed.beats.map((b) => b.id)).size).toBe(13);
    expect(new Set(parsed.environments.map((e) => e.id)).size).toBe(4);
    expect(parsed.environments[0].startMs).toBe(0);
    expect(parsed.tension.points.map((p) => p.t)).toEqual([...parsed.tension.points.map((p) => p.t)].sort((a, b) => a - b));
    expect(parsed.tension.points[0].v).toBe(0.1);
    expect(parsed.tension.points[16].v).toBe(9.3);
    expect(new Set(parsed.tension.points.map((p) => p.id)).size).toBe(17);
  });

  it('rejects unsupported versions and malformed roots', () => {
    expectInvalid((d) => { d.version = 17; });
    expectInvalid((d) => { d.version = 0; });
    expectInvalid((d) => { d.version = '2'; });
    expectInvalid((d) => { d.durationMs = 0; });
    expectInvalid((d) => { d.beats = []; });
    expectInvalid((d) => { d.environments = []; });
  });

  it('drops the legacy showAxes option and writes version 14', () => {
    for (const version of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
      const legacy = clone(makeSampleProject()) as Record<string, any>;
      legacy.version = version;
      legacy.display.showAxes = version === 3 ? false : true;
      const parsed = parseProject(legacy);
      expect(parsed.version).toBe(16);
      expect('showAxes' in parsed.display).toBe(false);
      expect(parsed.display).toEqual({
        showTitle: false,
        showBeatCount: true,
        showDuration: true,
        showMinuteGrid: true,
        showMetricScale: true,
      });
    }
    const minimal = parseProject({
      version: 3,
      durationMs: 10000,
      beats: [{ startMs: 0, endMs: 10000 }],
      environments: [{ startMs: 0, endMs: 10000 }],
      display: { showAxes: false },
    });
    expect(minimal.version).toBe(16);
    expect('showAxes' in minimal.display).toBe(false);
    expect(minimal.display.showMinuteGrid).toBe(true);
    expect(minimal.display.showMetricScale).toBe(true);
  });

  it('defaults the metric scale on for older files and keeps an explicit off choice', () => {
    const legacy = clone(makeSampleProject()) as Record<string, any>;
    legacy.version = 4;
    delete legacy.display.showMetricScale;
    const parsed = parseProject(legacy);
    expect(parsed.version).toBe(16);
    expect(parsed.display.showMetricScale).toBe(true);

    legacy.display.showMetricScale = false;
    const parsedOff = parseProject(legacy);
    expect(parsedOff.version).toBe(16);
    expect(parsedOff.display.showMetricScale).toBe(false);

    const minimal = parseProject({
      version: 1,
      durationMs: 10000,
      beats: [{ startMs: 0, endMs: 10000 }],
      environments: [{ startMs: 0, endMs: 10000 }],
    });
    expect(minimal.display.showMetricScale).toBe(true);
  });

  it('fills the default enemy presets for older files and normalizes custom lists', () => {
    const legacy = clone(makeSampleProject()) as Record<string, any>;
    legacy.version = 5;
    delete legacy.enemyPresets;
    const parsed = parseProject(legacy);
    expect(parsed.version).toBe(16);
    expect(parsed.enemyPresets).toEqual(['MELEE', 'RANGE', 'MID-BOSS', 'SNIPER', 'BOSS']);

    const minimal = parseProject({
      version: 1,
      durationMs: 10000,
      beats: [{ startMs: 0, endMs: 10000 }],
      environments: [{ startMs: 0, endMs: 10000 }],
    });
    expect(minimal.enemyPresets).toEqual(['MELEE', 'RANGE', 'MID-BOSS', 'SNIPER', 'BOSS']);

    const custom = clone(makeSampleProject()) as Record<string, any>;
    custom.enemyPresets = ['  Zombie ', 'archer', 'ARCHER', '', 'Boss'];
    expect(() => parseProject(custom)).toThrow('enemyPresets[3] 不能为空');
    custom.enemyPresets = ['  Zombie ', 'archer', 'ARCHER', 'Boss'];
    expect(parseProject(custom).enemyPresets).toEqual(['Zombie', 'archer', 'Boss']);
    custom.enemyPresets = [];
    expect(parseProject(custom).enemyPresets).toEqual([]);
  });

  it('rejects malformed enemy preset libraries', () => {
    expectInvalid((d) => { d.enemyPresets = 'MELEE'; });
    expectInvalid((d) => { d.enemyPresets = [42]; });
    expectInvalid((d) => { d.enemyPresets = ['   ']; });
    expectInvalid((d) => { d.enemyPresets = ['一'.repeat(25)]; });
  });

  it('imports trimmed point events, drops empty ones and migrates older files to version 13', () => {
    const draft = clone(makeSampleProject());
    draft.tension.points[1].event = '  首次   遭遇精英敌人  ';
    draft.tension.points[2].event = '   ';
    const parsed = parseProject(draft);
    expect(parsed.version).toBe(16);
    expect(parsed.tension.points[1].event).toBe('首次 遭遇精英敌人');
    expect('event' in parsed.tension.points[2]).toBe(false);

    const older = clone(makeSampleProject()) as Record<string, any>;
    older.version = 6;
    const migrated = parseProject(older);
    expect(migrated.version).toBe(16);
    expect(migrated.tension.points.every((p) => !('event' in p))).toBe(true);
  });

  it('rejects invalid point event values', () => {
    expectInvalid((d) => { d.tension.points[0].event = 42; });
    expectInvalid((d) => { d.tension.points[0].event = null; });
    expectInvalid((d) => { d.tension.points[0].event = ['x']; });
    expectInvalid((d) => { d.tension.points[0].event = '一'.repeat(81); });
    const max = clone(makeSampleProject());
    max.tension.points[0].event = '一'.repeat(80);
    expect(parseProject(max).tension.points[0].event).toBe('一'.repeat(80));
  });

  it('accepts undecided beats without a custom colour', () => {
    const draft = clone(makeSampleProject());
    draft.beats[1].kind = 'undecided';
    draft.beats[1].color = '#123456';
    const parsed = parseProject(draft);
    expect(parsed.beats[1].kind).toBe('undecided');
    expect('color' in parsed.beats[1]).toBe(false);

    const older = clone(makeSampleProject()) as Record<string, any>;
    older.version = 7;
    older.beats[0].kind = 'undecided';
    const migrated = parseProject(older);
    expect(migrated.version).toBe(16);
    expect(migrated.beats[0].kind).toBe('undecided');
  });

  it('defaults older environments to the decided kind and migrates to version 13', () => {
    const older = clone(makeSampleProject()) as Record<string, any>;
    older.version = 8;
    delete older.environments[1].kind;
    const parsed = parseProject(older);
    expect(parsed.version).toBe(16);
    expect(parsed.environments[1].kind).toBe('environment');
    expect(parsed.environments[1].color).toBeTruthy();
  });

  it('accepts undecided environments without a custom colour', () => {
    const draft = clone(makeSampleProject());
    draft.environments[1].kind = 'undecided';
    draft.environments[1].color = '#123456';
    draft.environments[1].label = '';
    const parsed = parseProject(draft);
    expect(parsed.version).toBe(16);
    expect(parsed.environments[1].kind).toBe('undecided');
    expect(parsed.environments[1].label).toBe('');
    expect('color' in parsed.environments[1]).toBe(false);

    const labeled = clone(makeSampleProject());
    labeled.environments[0].kind = 'undecided';
    expect(parseProject(labeled).environments[0].kind).toBe('undecided');
    expect('color' in parseProject(labeled).environments[0]).toBe(false);
  });

  it('rejects invalid environment kinds', () => {
    expectInvalid((d) => { d.environments[0].kind = 'boss'; });
    expectInvalid((d) => { d.environments[0].kind = 42; });
    expectInvalid((d) => { d.environments[0].kind = null; });
  });

  it('keeps an optional environment note and migrates version 9 files to version 13', () => {
    const draft = clone(makeSampleProject()) as Record<string, any>;
    draft.version = 9;
    draft.environments[1].note = '  洞穴细节  ';
    const parsed = parseProject(draft);
    expect(parsed.version).toBe(16);
    expect(parsed.environments[1].note).toBe('  洞穴细节  ');
    expect(parsed.environments[0].note).toBeUndefined();

    const invalid = clone(makeSampleProject()) as Record<string, any>;
    invalid.environments[1].note = 42;
    expect('note' in parseProject(invalid).environments[1]).toBe(false);
  });

  it('rejects gaps, overlaps and invalid beat/environment fields', () => {
    expectInvalid((d) => { d.beats[1].startMs += 1; });
    expectInvalid((d) => { d.beats[0].endMs = 0; });
    expectInvalid((d) => { d.beats[0].kind = 'boss'; });
    expectInvalid((d) => { d.beats[0].labelLayout = 'diagonal'; });
    expectInvalid((d) => { d.beats[0].color = 'red'; });
    expectInvalid((d) => { d.beats[0].enemies = 'MELEE'; });
    expectInvalid((d) => { d.beats[0].enemies = [{ name: '  ' }]; });
    expectInvalid((d) => { d.beats[0].enemies = [{ name: 'X', count: '3' }]; });
    expectInvalid((d) => { d.beats[0].endMs = d.durationMs; });
    expectInvalid((d) => { d.environments[1].startMs -= 1; });
    expectInvalid((d) => { d.environments[0].color = '#fff'; });
    expectInvalid((d) => { d.environments[1].endMs = 1; });
    expectInvalid((d) => { d.beats = 'nope'; });
    expectInvalid((d) => { d.environments = {}; });
  });

  it('rejects invalid tension points', () => {
    expectInvalid((d) => { d.tension.points = {}; });
    expectInvalid((d) => { d.tension.points[0].t = -1; });
    expectInvalid((d) => { d.tension.points[0].t = d.durationMs + 1; });
    expectInvalid((d) => { d.tension.points[0].v = 10.1; });
    expectInvalid((d) => { d.tension.points[0].v = -0.1; });
    expectInvalid((d) => { d.tension.points[0].v = 'high'; });
    expectInvalid((d) => { d.tension.points[0].label = 42; });
    expectInvalid((d) => { d.tension.points[0].label = '一'.repeat(41); });
    expectInvalid((d) => { d.tension.points[1].t = d.tension.points[0].t; });
    expectInvalid((d) => { d.display = []; });
  });

  it('imports trimmed optional control-point labels and backfills older files without them', () => {
    const draft = clone(makeSampleProject()) as Record<string, any>;
    draft.version = 12;
    draft.tension.points[0].label = '  Boss   登场  ';
    const parsed = parseProject(draft);
    expect(parsed.version).toBe(16);
    expect(parsed.tension.points[0].label).toBe('Boss 登场');

    const blankLabel = clone(makeSampleProject()) as Record<string, any>;
    blankLabel.tension.points[0].label = '   ';
    expect('label' in parseProject(blankLabel).tension.points[0]).toBe(false);

    const older = clone(makeSampleProject()) as Record<string, any>;
    older.version = 12;
    const migrated = parseProject(older);
    expect(migrated.version).toBe(16);
    expect('label' in migrated.tension.points[0]).toBe(false);

    const current = clone(makeSampleProject());
    current.tension.points[0].label = '存档点';
    expect(parseProject(current).tension.points[0].label).toBe('存档点');
  });

  it('normalizes enemy counts and optional colors', () => {
    const draft = clone(makeSampleProject());
    draft.beats[0].enemies = [
      { name: 'Melee', count: 3.4 },
      { name: 'Range', count: 1 },
      { name: 'Sniper', count: 0 },
    ] as unknown as typeof draft.beats[0]['enemies'];
    draft.beats[0].color = '#ABCDEF';
    draft.beats[0].note = 'note';
    draft.tension.points[0].v = 7.06;
    const parsed = parseProject(draft);
    expect(parsed.beats[0].enemies.map((e) => ('count' in e ? e.count : undefined))).toEqual([3, undefined, undefined]);
    expect(parsed.beats[0].color).toBe('#ABCDEF');
    expect(parsed.beats[0].note).toBe('note');
    expect(parsed.tension.points[0].v).toBe(7.1);
    expect(parsed.tension.points.every((p) => p.v >= 0 && p.v <= 10)).toBe(true);
  });

  it('keeps beat locks and boundary owners while dropping stale ownership on import', () => {
    const draft = clone(makeSampleProject()) as Record<string, any>;
    draft.version = 10;
    draft.beats[1].locked = true;
    draft.beats[2].locked = false;
    draft.tension.points.find((point: Record<string, any>) => point.t === 5000).ownerBeatId = 'beat-1';
    draft.tension.points.find((point: Record<string, any>) => point.t === 0).ownerBeatId = 'missing-beat';
    draft.tension.points.push({
      id: 'pt-boundary',
      t: draft.beats[1].startMs,
      v: 4,
      ownerBeatId: draft.beats[1].id,
    });

    const parsed = parseProject(draft);
    expect(parsed.version).toBe(16);
    expect(parsed.beats[1].locked).toBe(true);
    expect(parsed.beats[2].locked).toBeUndefined();
    const boundary = parsed.tension.points.find((point) => point.t === draft.beats[1].startMs)!;
    expect(boundary.ownerBeatId).toBe(draft.beats[1].id);
    expect(parsed.tension.points.find((point) => point.t === 5000)!.ownerBeatId).toBeUndefined();
    expect(parsed.tension.points.find((point) => point.t === 0)!.ownerBeatId).toBeUndefined();
  });

  it('rejects invalid beat lock and control point owner fields', () => {
    expectInvalid((d) => { d.beats[1].locked = 'yes'; });
    expectInvalid((d) => { d.beats[1].kind = 'undecided'; d.beats[1].locked = true; });
    expectInvalid((d) => { d.tension.points[0].ownerBeatId = 42; });
  });

  it('defaults old snap steps to 1 second and validates the allowed snap steps', () => {
    const legacy = clone(makeSampleProject()) as Record<string, any>;
    legacy.version = 11;
    delete legacy.snapMs;
    const parsed = parseProject(legacy);
    expect(parsed.version).toBe(16);
    expect(parsed.snapMs).toBe(1000);

    for (const step of [1000, 5000, 10000, 30000, 60000]) {
      const custom = clone(makeSampleProject()) as Record<string, any>;
      custom.snapMs = step;
      expect(parseProject(custom).snapMs).toBe(step);
    }

    expectInvalid((d) => { d.snapMs = 0; });
    expectInvalid((d) => { d.snapMs = 500; });
    expectInvalid((d) => { d.snapMs = 1500; });
    expectInvalid((d) => { d.snapMs = '5000'; });
    expectInvalid((d) => { d.snapMs = null; });
  });

  it('tryParseProject returns null for invalid data', () => {
    expect(parseProject({ ...clone(makeSampleProject()), title: 5 }).title).toBe('未命名关卡');
    expect(tryParseProject(null)).toBeNull();
    expect(tryParseProject({ version: 1 })).toBeNull();
    expect(tryParseProject('not an object')).toBeNull();
    expect(tryParseProject({ version: 1, durationMs: 1000, beats: [{ startMs: 0, endMs: 1000 }], environments: [{ startMs: 0, endMs: 1000 }] })).not.toBeNull();
  });

  it('backfills enemy categories for older files and validates v14 category metadata', () => {
    const legacy = clone(makeSampleProject()) as Record<string, any>;
    legacy.version = 13;
    delete legacy.enemyCategories;
    delete legacy.enemyPresetCategories;
    const parsedLegacy = parseProject(legacy);
    expect(parsedLegacy.version).toBe(16);
    expect(parsedLegacy.enemyCategories).toEqual([]);
    expect(parsedLegacy.enemyPresetCategories).toEqual({});

    const withCategories = clone(makeSampleProject()) as Record<string, any>;
    withCategories.enemyCategories = [
      { id: 'cat-a', name: '  Boss  ' },
      { id: 'cat-a', name: 'Elite' },
      { id: 'cat-c', name: 'Other' },
    ];
    withCategories.enemyPresetCategories = {
      melee: 'cat-a',
      RANGE: 'missing',
      UNKNOWN: 'cat-a',
    };
    const parsed = parseProject(withCategories);
    expect(parsed.enemyCategories.map((c) => c.name)).toEqual(['Boss', 'Elite', 'Other']);
    expect(new Set(parsed.enemyCategories.map((c) => c.id)).size).toBe(3);
    expect(parsed.enemyCategories[0]).toEqual({ id: 'cat-a', name: 'Boss' });
    expect(parsed.enemyPresetCategories).toEqual({ MELEE: 'cat-a' });

    expectInvalid((d) => { d.enemyCategories = {}; });
    expectInvalid((d) => { d.enemyCategories = [{ id: 'x', name: 42 }]; });
    expectInvalid((d) => { d.enemyCategories = [{ id: 'x', name: '未分类' }]; });
    expectInvalid((d) => { d.enemyCategories = [{ id: 'x', name: 'Boss' }, { id: 'y', name: 'boss' }]; });
    expectInvalid((d) => { d.enemyPresetCategories = []; });
    expectInvalid((d) => { d.enemyPresetCategories = { MELEE: 1 }; });
  });

  it('backfills preset notes for older files and validates v15 note metadata', () => {
    const legacy = clone(makeSampleProject()) as Record<string, any>;
    legacy.version = 14;
    delete legacy.enemyPresetNotes;
    const parsedLegacy = parseProject(legacy);
    expect(parsedLegacy.version).toBe(16);
    expect(parsedLegacy.enemyPresetNotes).toEqual({});

    const withNotes = clone(makeSampleProject()) as Record<string, any>;
    withNotes.enemyPresetNotes = {
      melee: '  前排\n近战  ',
      RANGE: '   ',
      BOSS: '阶段 2 召唤',
      UNKNOWN: 'ignored',
    };
    const parsed = parseProject(withNotes);
    expect(parsed.enemyPresetNotes).toEqual({ MELEE: '前排\n近战', BOSS: '阶段 2 召唤' });

    expectInvalid((d) => { d.enemyPresetNotes = []; });
    expectInvalid((d) => { d.enemyPresetNotes = { MELEE: 1 }; });
    expectInvalid((d) => { d.enemyPresetNotes = { MELEE: 'a'.repeat(501) }; });
  });

  it('rejects non-whole-second timestamps in version 16 files', () => {
    expectInvalid((d) => {
      d.durationMs = 528500;
      d.beats[d.beats.length - 1].endMs = 528500;
    });
    expectInvalid((d) => { d.beats[0].endMs = 43100; d.beats[1].startMs = 43100; });
    expectInvalid((d) => { d.beats[0].endMs = 43000; d.beats[1].startMs = 43100; });
    expectInvalid((d) => { d.environments[0].endMs = 49500; d.environments[1].startMs = 49500; });
    expectInvalid((d) => { d.tension.points[0].t = 500; });
  });

  it('migrates version 15 millisecond timings onto whole seconds with contiguous segments', () => {
    const legacy: Record<string, any> = {
      version: 15,
      durationMs: 10000,
      beats: [
        { id: 'b1', startMs: 0, endMs: 3210, kind: 'combat', label: '', labelLayout: 'auto', enemies: [] },
        { id: 'b2', startMs: 3210, endMs: 6900, kind: 'traversal', label: '', labelLayout: 'auto', enemies: [] },
        { id: 'b3', startMs: 6900, endMs: 10000, kind: 'traversal', label: '', labelLayout: 'auto', enemies: [] },
      ],
      environments: [
        { id: 'e1', startMs: 0, endMs: 4990, kind: 'environment', label: '', color: '#dbe2ea' },
        { id: 'e2', startMs: 4990, endMs: 10000, kind: 'environment', label: '', color: '#dbe2ea' },
      ],
      tension: {
        points: [
          { id: 'p1', t: 0, v: 1 },
          { id: 'p2', t: 2100, v: 2 },
          { id: 'p3', t: 2600, v: 3 },
          { id: 'p4', t: 10000, v: 0 },
        ],
      },
    };
    const parsed = parseProject(legacy);
    expect(parsed.version).toBe(16);
    expect(parsed.beats.map((b) => [b.startMs, b.endMs])).toEqual([[0, 3000], [3000, 7000], [7000, 10000]]);
    expect(parsed.environments.map((e) => [e.startMs, e.endMs])).toEqual([[0, 5000], [5000, 10000]]);
    expect(parsed.tension.points.map((p) => p.t)).toEqual([0, 2000, 3000, 10000]);
  });

  it('extends the timeline when rounding legacy boundaries would collapse two segments into one second', () => {
    const legacy: Record<string, any> = {
      version: 15,
      durationMs: 2000,
      beats: [
        { id: 'b1', startMs: 0, endMs: 700, kind: 'traversal', label: '', labelLayout: 'auto', enemies: [] },
        { id: 'b2', startMs: 700, endMs: 1400, kind: 'combat', label: '', labelLayout: 'auto', enemies: [] },
        { id: 'b3', startMs: 1400, endMs: 2000, kind: 'traversal', label: '', labelLayout: 'auto', enemies: [] },
      ],
      environments: [
        { id: 'e1', startMs: 0, endMs: 2000, kind: 'environment', label: '', color: '#dbe2ea' },
      ],
    };
    const parsed = parseProject(legacy);
    expect(parsed.version).toBe(16);
    expect(parsed.durationMs).toBe(3000);
    expect(parsed.beats.map((b) => [b.startMs, b.endMs])).toEqual([[0, 1000], [1000, 2000], [2000, 3000]]);
    expect(parsed.environments.map((e) => [e.startMs, e.endMs])).toEqual([[0, 3000]]);
  });

  it('subsamples crowded legacy control points so each keeps a whole-second gap', () => {
    const legacy = clone(makeSampleProject()) as Record<string, any>;
    legacy.version = 15;
    legacy.durationMs = 2000;
    legacy.beats = [{ id: 'b1', startMs: 0, endMs: 2000, kind: 'traversal', label: '', labelLayout: 'auto', enemies: [] }];
    legacy.environments = [{ id: 'e1', startMs: 0, endMs: 2000, kind: 'environment', label: '', color: '#dbe2ea' }];
    legacy.tension.points = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, t: i * 200, v: i }));
    const parsed = parseProject(legacy);
    expect(parsed.durationMs).toBe(2000);
    expect(parsed.tension.points.map((p) => p.id)).toEqual(['p0', 'p3', 'p5']);
    expect(parsed.tension.points.map((p) => p.t)).toEqual([0, 1000, 2000]);
  });
});
