import {
  DEFAULT_ENEMY_PRESETS,
  ENEMY_NAME_MAX_LENGTH,
  ENEMY_NOTE_MAX_LENGTH,
  findEnemyPresetIndex,
} from './enemies';
import { isWholeSecondMs } from './format';
import { newId } from './ids';
import {
  COLORS,
  DEFAULT_SNAP_MS,
  LEGACY_TENSION_STYLE_LIMITS,
  MIN_POINT_GAP_MS,
  TENSION_STYLE_LIMITS,
  isSnapStepMs,
} from './layout';
import { normalizePointOwnerForProject } from './ownership';
import {
  DEFAULT_TENSION_LABEL,
  POINT_EVENT_MAX_LENGTH,
  POINT_LABEL_MAX_LENGTH,
  TENSION_LABEL_MAX_LENGTH,
  TENSION_MAX,
  roundTensionValue,
} from './tension';
import type {
  Beat,
  BeatKind,
  DisplayOptions,
  EnemyCategory,
  EnemyTag,
  EnvKind,
  EnvSegment,
  LabelLayout,
  Project,
  SnapStepMs,
  TensionPoint,
  TensionStyleKey,
} from './types';

const HEX = /^#[0-9a-fA-F]{6}$/;

function fail(message: string): never {
  throw new Error(`项目文件格式错误：${message}`);
}

function asObject(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${path} 必须是对象`);
  }
  return value as Record<string, unknown>;
}

function numField(obj: Record<string, unknown>, key: string, path: string): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${path}.${key} 必须是数字`);
  }
  return value;
}

function isBeatKind(value: unknown): value is BeatKind {
  return value === 'traversal' || value === 'combat' || value === 'custom' || value === 'undecided';
}

function isEnvKind(value: unknown): value is EnvKind {
  return value === 'environment' || value === 'undecided';
}

function isLabelLayout(value: unknown): value is LabelLayout {
  return value === 'auto' || value === 'horizontal' || value === 'vertical';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** v16+ files must store timestamps as whole seconds. */
function wholeSecondField(obj: Record<string, unknown>, key: string, path: string): number {
  const value = numField(obj, key, path);
  if (!isWholeSecondMs(value)) {
    fail(`${path}.${key} 必须是整秒（1000 毫秒的整数倍）`);
  }
  return value;
}

interface LegacyLayer {
  seconds: Map<number, number>;
  lastInternalSec: number;
}

/**
 * Round every distinct internal boundary of a legacy layer (Beat or environment band)
 * to the nearest whole second. Adjacent boundaries never collapse onto the same second:
 * a collision pushes the later boundary forward by one second.
 */
function legacyLayer(rawItems: unknown[], durationRaw: number): LegacyLayer | null {
  if (rawItems.length === 0) return null;
  const items: Array<{ startMs: number; endMs: number }> = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    if (!isFiniteNumber(obj.startMs) || !isFiniteNumber(obj.endMs)) return null;
    items.push({ startMs: obj.startMs, endMs: obj.endMs });
  }
  const internal = new Set<number>();
  for (const item of items) {
    for (const value of [item.startMs, item.endMs]) {
      if (value < durationRaw) internal.add(value);
    }
  }
  const seconds = new Map<number, number>();
  let prev = -1;
  for (const value of [...internal].sort((a, b) => a - b)) {
    let sec = Math.max(0, Math.round(value / 1000));
    if (sec <= prev) sec = prev + 1;
    seconds.set(value, sec);
    prev = sec;
  }
  return { seconds, lastInternalSec: prev };
}

/**
 * Migrate a legacy (v1–v15) tension point list onto the whole-second grid. Points keep
 * their relative order, values and metadata; collisions are pushed apart to keep at
 * least a one-second gap. If the legacy file holds more points than whole-second slots
 * fit, the first and last survive and the rest are evenly sampled.
 */
function migrateLegacyPoints(points: unknown[], finalSec: number): unknown[] | null {
  if (points.length === 0) return [];
  const entries: Array<{ index: number; t: number; raw: Record<string, unknown> }> = [];
  for (let index = 0; index < points.length; index++) {
    const raw = points[index];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    if (!isFiniteNumber(obj.t)) return null;
    entries.push({ index, t: obj.t, raw: obj });
  }
  entries.sort((a, b) => a.t - b.t || a.index - b.index);
  const gapSec = MIN_POINT_GAP_MS / 1000;
  const maxPoints = Math.floor(finalSec / gapSec) + 1;
  let kept = entries;
  if (entries.length > maxPoints) {
    kept = [];
    for (let i = 0; i < maxPoints; i++) {
      kept.push(entries[Math.round((i * (entries.length - 1)) / Math.max(1, maxPoints - 1))]);
    }
  }
  const n = kept.length;
  const secs: number[] = [];
  let prev = -1;
  for (const entry of kept) {
    let sec = Math.max(0, Math.round(entry.t / 1000));
    if (sec <= prev) sec = prev + gapSec;
    secs.push(sec);
    prev = sec;
  }
  for (let i = n - 1; i >= 0; i--) {
    const maxAllowed = finalSec - (n - 1 - i) * gapSec;
    if (secs[i] > maxAllowed) secs[i] = maxAllowed;
    if (i > 0 && secs[i - 1] > secs[i] - gapSec) secs[i - 1] = secs[i] - gapSec;
  }
  const migrated: unknown[] = [];
  kept.forEach((entry, i) => {
    migrated.push({ ...entry.raw, t: secs[i] * 1000 });
  });
  return migrated;
}

/**
 * Older files may store arbitrary milliseconds. Before the regular validation runs,
 * rewrite their timing fields onto the whole-second grid: total duration, Beat and
 * environment boundaries (keeping segments contiguous and at least one second long)
 * and tension control points (at least one second apart).
 */
function migrateLegacyTiming(raw: Record<string, unknown>): Record<string, unknown> {
  const durationRaw = raw.durationMs;
  if (!isFiniteNumber(durationRaw)) return raw;
  const baseSec = Math.max(1, Math.round(durationRaw / 1000));
  const rawBeats = Array.isArray(raw.beats) ? raw.beats : null;
  const rawEnvs = Array.isArray(raw.environments) ? raw.environments : null;
  const beatLayer = rawBeats ? legacyLayer(rawBeats, durationRaw) : null;
  const envLayer = rawEnvs ? legacyLayer(rawEnvs, durationRaw) : null;
  let finalSec = baseSec;
  if (beatLayer) finalSec = Math.max(finalSec, beatLayer.lastInternalSec + 1);
  if (envLayer) finalSec = Math.max(finalSec, envLayer.lastInternalSec + 1);
  finalSec = Math.max(1, finalSec);

  const next: Record<string, unknown> = { ...raw, durationMs: finalSec * 1000 };
  if (rawBeats && beatLayer) {
    next.beats = rawBeats.map((rawBeat) => {
      const beat = rawBeat as Record<string, unknown>;
      const start = beat.startMs as number;
      const end = beat.endMs as number;
      return {
        ...beat,
        startMs: start < durationRaw ? (beatLayer.seconds.get(start) ?? 0) * 1000 : finalSec * 1000,
        endMs: end < durationRaw ? (beatLayer.seconds.get(end) ?? 0) * 1000 : finalSec * 1000,
      };
    });
  }
  if (rawEnvs && envLayer) {
    next.environments = rawEnvs.map((rawEnv) => {
      const env = rawEnv as Record<string, unknown>;
      const start = env.startMs as number;
      const end = env.endMs as number;
      return {
        ...env,
        startMs: start < durationRaw ? (envLayer.seconds.get(start) ?? 0) * 1000 : finalSec * 1000,
        endMs: end < durationRaw ? (envLayer.seconds.get(end) ?? 0) * 1000 : finalSec * 1000,
      };
    });
  }
  const tension = raw.tension;
  if (tension && typeof tension === 'object' && !Array.isArray(tension)) {
    const tObj = tension as Record<string, unknown>;
    if (Array.isArray(tObj.points)) {
      const migrated = migrateLegacyPoints(tObj.points, finalSec);
      if (migrated) next.tension = { ...tObj, points: migrated };
    }
  }
  return next;
}

function tensionStyleValue(
  obj: Record<string, unknown>,
  key: TensionStyleKey,
  path: string,
  legacy: boolean,
): number {
  const raw = obj[key];
  const limits = TENSION_STYLE_LIMITS[key];
  if (raw === undefined) return limits.default;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    fail(`${path}.${key} 必须是数字`);
  }
  // Version 1 and 2 files may carry style values from the old bounds. Validate the raw
  // value against the bounds of its own version, then cap it to the current maximum.
  const allowed = legacy ? LEGACY_TENSION_STYLE_LIMITS[key] : limits;
  if (raw < allowed.min || raw > allowed.max) {
    fail(`${path}.${key} 必须在 ${allowed.min} 到 ${allowed.max} 之间`);
  }
  const snapped = Math.round(raw / limits.step) * limits.step;
  return Math.min(limits.max, snapped);
}

/**
 * Validate and normalize an imported / autosaved project.
 * Accepts v1 projects (0–100 emotion scale), v2 projects (older curve/point style
 * limits) and v3–v16 projects. Everything is written back as version 16; a legacy
 * `display.showAxes` field is ignored because axes are no longer drawn, older files
 * without `enemyPresets` receive the default library, and points without an `event`
 * keep an empty event note. The undecided Beat kind is preserved, without a custom colour.
 * The undecided environment kind is preserved the same way, and an optional
 * environment note is kept as plain text. v11 adds the optional Beat `locked` flag and
 * boundary control-point `ownerBeatId`; a `locked` undecided Beat is rejected and stale
 * ownership overrides are dropped after the Beat layout is validated. v12 adds the snap
 * grid step (`snapMs`) and defaults it to 1 second when missing. v13 adds the optional
 * control-point `label`; files without it stay unlabeled.
 * v14 adds enemy categories and preset category assignments; missing fields default to
 * a flat empty category list and the uncategorized bucket. v15 adds optional preset
 * enemy notes; files without them default to an empty note map. v16 stores every time
 * in whole seconds (1000 ms grid): older files are migrated by rounding boundaries and
 * control points to the nearest second, pushing collisions apart, and v16 files with
 * non-whole-second timestamps are rejected.
 * Throws a user-facing Chinese error message when the data is not a valid project.
 */
export function parseProject(input: unknown): Project {
  const source = asObject(input, '根节点');
  if (
    source.version !== 1 &&
    source.version !== 2 &&
    source.version !== 3 &&
    source.version !== 4 &&
    source.version !== 5 &&
    source.version !== 6 &&
    source.version !== 7 &&
    source.version !== 8 &&
    source.version !== 9 &&
    source.version !== 10 &&
    source.version !== 11 &&
    source.version !== 12 &&
    source.version !== 13 &&
    source.version !== 14 &&
    source.version !== 15 &&
    source.version !== 16
  ) {
    fail(`不支持的版本 ${JSON.stringify(source.version)}（当前支持 version: 1、2、3、4、5、6、7、8、9、10、11、12、13、14、15 与 16）`);
  }
  const legacyTiming = source.version < 16;
  const o = legacyTiming ? migrateLegacyTiming(source) : source;
  const legacyScale = o.version === 1;
  const legacyStyle = o.version === 1 || o.version === 2;
  const durationMs = legacyTiming
    ? Math.round(numField(o, 'durationMs', '项目'))
    : wholeSecondField(o, 'durationMs', '项目');
  if (durationMs < 1) fail('durationMs 必须大于 0');
  const title = typeof o.title === 'string' ? o.title : '未命名关卡';
  let snapMs: SnapStepMs = DEFAULT_SNAP_MS;
  if (o.snapMs !== undefined) {
    if (!isSnapStepMs(o.snapMs)) {
      fail('snapMs 必须是 1000、5000、10000、30000 或 60000 毫秒');
    }
    snapMs = o.snapMs;
  }

  const enemyPresets: string[] = [];
  if (o.enemyPresets === undefined) {
    enemyPresets.push(...DEFAULT_ENEMY_PRESETS);
  } else {
    if (!Array.isArray(o.enemyPresets)) fail('enemyPresets 必须是数组');
    o.enemyPresets.forEach((raw, i) => {
      const path = `enemyPresets[${i}]`;
      if (typeof raw !== 'string') fail(`${path} 必须是字符串`);
      const name = raw.trim();
      if (!name) fail(`${path} 不能为空`);
      if (Array.from(name).length > ENEMY_NAME_MAX_LENGTH) {
        fail(`${path} 不能超过 ${ENEMY_NAME_MAX_LENGTH} 个字符`);
      }
      if (findEnemyPresetIndex(enemyPresets, name) >= 0) return;
      enemyPresets.push(name);
    });
  }

  const enemyCategories: EnemyCategory[] = [];
  if (o.enemyCategories !== undefined) {
    if (!Array.isArray(o.enemyCategories)) fail('enemyCategories 必须是数组');
    const seenNames = new Set<string>();
    const seenIds = new Set<string>();
    o.enemyCategories.forEach((raw, i) => {
      const path = `enemyCategories[${i}]`;
      const c = asObject(raw, path);
      if (typeof c.name !== 'string') fail(`${path}.name 必须是字符串`);
      const name = c.name.trim();
      if (!name) fail(`${path}.name 不能为空`);
      if (Array.from(name).length > ENEMY_NAME_MAX_LENGTH) {
        fail(`${path}.name 不能超过 ${ENEMY_NAME_MAX_LENGTH} 个字符`);
      }
      const lower = name.toLowerCase();
      if (lower === '未分类' || lower === 'uncategorized') {
        fail(`${path}.name 使用了保留名称“未分类”`);
      }
      if (seenNames.has(lower)) fail(`${path}.name 重复：${name}`);
      seenNames.add(lower);
      let id = typeof c.id === 'string' && c.id ? c.id : newId('cat');
      while (seenIds.has(id)) id = newId('cat');
      seenIds.add(id);
      enemyCategories.push({ id, name });
    });
  }

  const enemyPresetCategories: Record<string, string> = {};
  if (o.enemyPresetCategories !== undefined) {
    if (!o.enemyPresetCategories || typeof o.enemyPresetCategories !== 'object' || Array.isArray(o.enemyPresetCategories)) {
      fail('enemyPresetCategories 必须是对象');
    }
    const categoryIds = new Set(enemyCategories.map((category) => category.id));
    Object.entries(o.enemyPresetCategories as Record<string, unknown>).forEach(([rawKey, rawValue]) => {
      if (typeof rawValue !== 'string') fail(`enemyPresetCategories.${rawKey} 必须是字符串`);
      const presetIndex = findEnemyPresetIndex(enemyPresets, rawKey);
      if (presetIndex < 0 || !categoryIds.has(rawValue)) return;
      enemyPresetCategories[enemyPresets[presetIndex]] = rawValue;
    });
  }

  const enemyPresetNotes: Record<string, string> = {};
  if (o.enemyPresetNotes !== undefined) {
    if (!o.enemyPresetNotes || typeof o.enemyPresetNotes !== 'object' || Array.isArray(o.enemyPresetNotes)) {
      fail('enemyPresetNotes 必须是对象');
    }
    Object.entries(o.enemyPresetNotes as Record<string, unknown>).forEach(([rawKey, rawValue]) => {
      if (typeof rawValue !== 'string') fail(`enemyPresetNotes.${rawKey} 必须是字符串`);
      const presetIndex = findEnemyPresetIndex(enemyPresets, rawKey);
      if (presetIndex < 0) return;
      const note = rawValue.trim();
      if (Array.from(note).length > ENEMY_NOTE_MAX_LENGTH) {
        fail(`enemyPresetNotes.${rawKey} 不能超过 ${ENEMY_NOTE_MAX_LENGTH} 个字符`);
      }
      if (note) enemyPresetNotes[enemyPresets[presetIndex]] = note;
    });
  }

  if (!Array.isArray(o.beats) || o.beats.length === 0) {
    fail('beats 必须是非空数组');
  }
  const usedBeatIds = new Set<string>();
  const beats: Beat[] = o.beats.map((raw, i) => {
    const path = `beats[${i}]`;
    const b = asObject(raw, path);
    const startMs = legacyTiming ? Math.round(numField(b, 'startMs', path)) : wholeSecondField(b, 'startMs', path);
    const endMs = legacyTiming ? Math.round(numField(b, 'endMs', path)) : wholeSecondField(b, 'endMs', path);
    if (endMs <= startMs) fail(`${path} 的 endMs 必须大于 startMs`);

    let kind: BeatKind = 'traversal';
    if (b.kind !== undefined) {
      if (!isBeatKind(b.kind)) fail(`${path}.kind 只能是 traversal / combat / custom / undecided`);
      kind = b.kind;
    }
    let labelLayout: LabelLayout = 'auto';
    if (b.labelLayout !== undefined) {
      if (!isLabelLayout(b.labelLayout)) fail(`${path}.labelLayout 只能是 auto / horizontal / vertical`);
      labelLayout = b.labelLayout;
    }
    const label = typeof b.label === 'string' ? b.label : '';
    let color: string | undefined;
    if (b.color !== undefined && b.color !== null && b.color !== '') {
      if (typeof b.color !== 'string' || !HEX.test(b.color)) fail(`${path}.color 必须是 #RRGGBB`);
      color = b.color;
    }

    const enemies: EnemyTag[] = [];
    if (b.enemies !== undefined) {
      if (!Array.isArray(b.enemies)) fail(`${path}.enemies 必须是数组`);
      b.enemies.forEach((rawTag, j) => {
        const tagPath = `${path}.enemies[${j}]`;
        const t = asObject(rawTag, tagPath);
        const name = typeof t.name === 'string' ? t.name.trim() : '';
        if (!name) fail(`${tagPath}.name 不能为空`);
        let count: number | undefined;
        if (t.count !== undefined && t.count !== null) {
          if (typeof t.count !== 'number' || !Number.isFinite(t.count)) {
            fail(`${tagPath}.count 必须是数字`);
          }
          const c = Math.round(t.count);
          if (c > 1) count = c;
        }
        const id = typeof t.id === 'string' && t.id ? t.id : newId('enemy');
        const tag: EnemyTag = { id, name };
        if (count !== undefined) tag.count = count;
        enemies.push(tag);
      });
    }

    let id = typeof b.id === 'string' && b.id ? b.id : newId('beat');
    while (usedBeatIds.has(id)) id = newId('beat');
    usedBeatIds.add(id);

    let locked = false;
    if (b.locked !== undefined) {
      if (typeof b.locked !== 'boolean') fail(`${path}.locked 必须是布尔值`);
      locked = b.locked;
    }
    if (locked && kind === 'undecided') fail(`${path}.locked：待定区间不能锁定`);

    const beat: Beat = { id, startMs, endMs, kind, label, labelLayout, enemies };
    if (color && kind !== 'undecided') beat.color = color;
    if (typeof b.note === 'string') beat.note = b.note;
    if (locked) beat.locked = true;
    return beat;
  });
  beats.sort((a, b) => a.startMs - b.startMs);
  if (beats[0].startMs !== 0) fail('第一个 beat 必须从 0 开始');
  if (beats[beats.length - 1].endMs !== durationMs) {
    fail('最后一个 beat 必须结束于 durationMs');
  }
  for (let i = 1; i < beats.length; i++) {
    if (beats[i].startMs !== beats[i - 1].endMs) {
      fail(`beat 分段必须首尾相接（第 ${i} 段与第 ${i + 1} 段之间有缝隙或重叠）`);
    }
  }

  if (!Array.isArray(o.environments) || o.environments.length === 0) {
    fail('environments 必须是非空数组');
  }
  const usedEnvIds = new Set<string>();
  const environments: EnvSegment[] = o.environments.map((raw, i) => {
    const path = `environments[${i}]`;
    const e = asObject(raw, path);
    const startMs = legacyTiming ? Math.round(numField(e, 'startMs', path)) : wholeSecondField(e, 'startMs', path);
    const endMs = legacyTiming ? Math.round(numField(e, 'endMs', path)) : wholeSecondField(e, 'endMs', path);
    if (endMs <= startMs) fail(`${path} 的 endMs 必须大于 startMs`);
    let kind: EnvKind = 'environment';
    if (e.kind !== undefined) {
      if (!isEnvKind(e.kind)) fail(`${path}.kind 只能是 environment / undecided`);
      kind = e.kind;
    }
    const label = typeof e.label === 'string' ? e.label : '';
    let color: string | undefined;
    if (e.color !== undefined && e.color !== null && e.color !== '') {
      if (typeof e.color !== 'string' || !HEX.test(e.color)) fail(`${path}.color 必须是 #RRGGBB`);
      color = e.color;
    }
    let id = typeof e.id === 'string' && e.id ? e.id : newId('env');
    while (usedEnvIds.has(id)) id = newId('env');
    usedEnvIds.add(id);
    const env: EnvSegment = { id, startMs, endMs, kind, label };
    if (kind !== 'undecided') env.color = color || COLORS.custom;
    if (typeof e.note === 'string') env.note = e.note;
    return env;
  });
  environments.sort((a, b) => a.startMs - b.startMs);
  if (environments[0].startMs !== 0) fail('第一个环境段必须从 0 开始');
  if (environments[environments.length - 1].endMs !== durationMs) {
    fail('最后一个环境段必须结束于 durationMs');
  }
  for (let i = 1; i < environments.length; i++) {
    if (environments[i].startMs !== environments[i - 1].endMs) {
      fail(`环境分段必须首尾相接（第 ${i} 段与第 ${i + 1} 段之间有缝隙或重叠）`);
    }
  }

  const tensionPoints: TensionPoint[] = [];
  let tensionLabel: string = DEFAULT_TENSION_LABEL;
  let tensionStrokeWidth: number = TENSION_STYLE_LIMITS.strokeWidth.default;
  let tensionPointRadius: number = TENSION_STYLE_LIMITS.pointRadius.default;
  if (o.tension !== undefined) {
    const tension = asObject(o.tension, 'tension');
    if (tension.label !== undefined) {
      if (typeof tension.label !== 'string') fail('tension.label 必须是字符串');
      const label = tension.label.trim().replace(/\s+/g, ' ');
      if (!label) fail('tension.label 不能为空');
      if (Array.from(label).length > TENSION_LABEL_MAX_LENGTH) {
        fail(`tension.label 不能超过 ${TENSION_LABEL_MAX_LENGTH} 个字符`);
      }
      tensionLabel = label;
    }
    tensionStrokeWidth = tensionStyleValue(tension, 'strokeWidth', 'tension', legacyStyle);
    tensionPointRadius = tensionStyleValue(tension, 'pointRadius', 'tension', legacyStyle);
    if (tension.points !== undefined) {
      if (!Array.isArray(tension.points)) fail('tension.points 必须是数组');
      tension.points.forEach((raw, i) => {
        const path = `tension.points[${i}]`;
        const p = asObject(raw, path);
        const t = legacyTiming ? Math.round(numField(p, 't', path)) : wholeSecondField(p, 't', path);
        const rawV = numField(p, 'v', path);
        if (t < 0 || t > durationMs) fail(`${path}.t 必须在 0 到 durationMs 之间`);
        if (legacyScale) {
          if (rawV < 0 || rawV > 100) fail(`${path}.v 必须在 0 到 100 之间`);
        } else if (rawV < 0 || rawV > TENSION_MAX) {
          fail(`${path}.v 必须在 0 到 ${TENSION_MAX} 之间`);
        }
        let event: string | undefined;
        if (p.event !== undefined) {
          if (typeof p.event !== 'string') fail(`${path}.event 必须是字符串`);
          const cleaned = p.event.trim().replace(/\s+/g, ' ');
          if (Array.from(cleaned).length > POINT_EVENT_MAX_LENGTH) {
            fail(`${path}.event 不能超过 ${POINT_EVENT_MAX_LENGTH} 个字符`);
          }
          if (cleaned) event = cleaned;
        }
        let label: string | undefined;
        if (p.label !== undefined) {
          if (typeof p.label !== 'string') fail(`${path}.label 必须是字符串`);
          const cleaned = p.label.trim().replace(/\s+/g, ' ');
          if (Array.from(cleaned).length > POINT_LABEL_MAX_LENGTH) {
            fail(`${path}.label 不能超过 ${POINT_LABEL_MAX_LENGTH} 个字符`);
          }
          if (cleaned) label = cleaned;
        }
        const id = typeof p.id === 'string' && p.id ? p.id : newId('pt');
        let ownerBeatId: string | undefined;
        if (p.ownerBeatId !== undefined) {
          if (typeof p.ownerBeatId !== 'string') fail(`${path}.ownerBeatId 必须是字符串`);
          if (p.ownerBeatId) ownerBeatId = p.ownerBeatId;
        }
        tensionPoints.push({
          id,
          t,
          v: roundTensionValue(legacyScale ? rawV / 10 : rawV),
          ...(label ? { label } : {}),
          ...(event ? { event } : {}),
          ...(ownerBeatId ? { ownerBeatId } : {}),
        });
      });
    }
  }
  tensionPoints.sort((a, b) => a.t - b.t);
  for (let i = 1; i < tensionPoints.length; i++) {
    if (tensionPoints[i].t === tensionPoints[i - 1].t) {
      fail(`${tensionLabel}控制点的时间不能相同（请删除重复的点）`);
    }
  }

  const rawDisplay = o.display !== undefined ? asObject(o.display, 'display') : {};
  const display: DisplayOptions = {
    showTitle: typeof rawDisplay.showTitle === 'boolean' ? rawDisplay.showTitle : false,
    showBeatCount: typeof rawDisplay.showBeatCount === 'boolean' ? rawDisplay.showBeatCount : true,
    showDuration: typeof rawDisplay.showDuration === 'boolean' ? rawDisplay.showDuration : true,
    showMinuteGrid: typeof rawDisplay.showMinuteGrid === 'boolean' ? rawDisplay.showMinuteGrid : true,
    showMetricScale:
      typeof rawDisplay.showMetricScale === 'boolean' ? rawDisplay.showMetricScale : true,
  };

  const project: Project = {
    version: 16,
    title,
    durationMs,
    snapMs,
    enemyPresets,
    enemyCategories,
    enemyPresetCategories,
    enemyPresetNotes,
    environments,
    beats,
    tension: {
      label: tensionLabel,
      points: tensionPoints,
      strokeWidth: tensionStrokeWidth,
      pointRadius: tensionPointRadius,
    },
    display,
  };
  normalizePointOwnerForProject(project);
  return project;
}

export function tryParseProject(input: unknown): Project | null {
  try {
    return parseProject(input);
  } catch {
    return null;
  }
}
