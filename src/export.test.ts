import { describe, expect, it } from 'vitest';
import { buildSvgMarkup, exportBaseName, renderPngBlob } from './export';
import {
  COLORS,
  ENEMY_CARD_GAP,
  ENEMY_CARD_PAD_X,
  ENEMY_CARD_PAD_Y,
  ENEMY_CARD_RADIUS,
  ENEMY_CARD_ROW_HEIGHT,
  ENV_PROJECTION_DASH,
  ENV_PROJECTION_MARKER_HALF_WIDTH,
  ENV_PROJECTION_MARKER_HEIGHT,
  ENV_PROJECTION_OPACITY,
  ENV_PROJECTION_STROKE,
  METRIC_TICK_FONT_SIZE,
  METRIC_TICK_LABEL_GAP,
  METRIC_TICK_LENGTH,
  METRIC_TITLE_X,
  MINUTE_GRID_DASH,
  MINUTE_GRID_OPACITY,
  MINUTE_GRID_STROKE,
  computeLayout,
  environmentBoundaryTimes,
  tensionToY,
  timeToX,
} from './layout';
import { makeSampleProject, moveEnemyTagTo } from './model';

describe('standalone SVG export', () => {
  it('writes a self-contained SVG with the chart layers and embedded fonts', () => {
    const markup = buildSvgMarkup(makeSampleProject());
    expect(markup.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(markup).toContain('viewBox="0 0 1600 840"');
    expect(markup).toContain('data:font/woff2;base64,');
    expect(markup).toContain('OUTDOOR');
    expect(markup).toContain('BOSS ARENA');
    expect(markup).toContain('13 BEATS');
    expect(markup).toContain('8&#x27;48&quot;');
    expect(markup).not.toContain('class=');
  });

  it('escapes user text and renders the title when enabled', () => {
    const project = makeSampleProject();
    project.title = 'Level <A> & "B"';
    project.display.showTitle = true;
    const markup = buildSvgMarkup(project);
    expect(markup).toContain('Level &lt;A&gt; &amp; &quot;B&quot;');
    expect(markup).not.toContain('<A>');
  });

  it('does not render editor-only control-point labels in standalone exports', () => {
    const project = makeSampleProject();
    project.tension.points[0].label = 'POINT_LABEL_SHOULD_NOT_EXPORT';
    const markup = buildSvgMarkup(project);
    expect(markup).not.toContain('POINT_LABEL_SHOULD_NOT_EXPORT');
  });

  it('draws no coordinate axes or TIME label, while the duration stays in the footer', () => {
    const project = makeSampleProject();
    const layout = computeLayout(project);
    const markup = buildSvgMarkup(project);
    expect(markup).not.toContain('data-layer="axes"');
    expect(markup).not.toMatch(/>TIME<\/text>/);
    expect(markup).not.toContain('showAxes');
    const footer = markup.match(/<g data-layer="footer">([\s\S]*?)<\/g>/)?.[1] ?? '';
    expect(footer).toContain(`x="${layout.plotRight}"`);
    expect(footer).toContain('8&#x27;48&quot;');
    expect(markup).toContain('data-layer="metric-label"');
    expect(markup).toContain('data-layer="metric-scale"');
    expect(markup).toContain('>紧张度</text>');
    expect(markup).not.toContain('0–10');
  });

  it('renders undecided beats with a hatch pattern and dashed border', () => {
    const project = makeSampleProject();
    project.beats[1].kind = 'undecided';
    project.beats[1].color = '#ff0000';
    project.beats[1].label = 'HIDDEN_PENDING_LABEL';
    project.beats[2].label = 'VISIBLE_LABEL';
    const markup = buildSvgMarkup(project);
    expect(markup).toContain('<pattern id="export-undecided-hatch"');
    expect(markup).toContain('patternTransform="rotate(45)"');
    expect(markup).toContain(`fill="${COLORS.undecided}"`);
    expect(markup).toContain(`stroke="${COLORS.undecidedHatch}"`);
    const fill = markup.match(/<rect[^>]*data-beat-fill="beat-2"[^>]*>/)?.[0] ?? '';
    expect(fill).toContain('fill="url(#export-undecided-hatch)"');
    expect(fill).toContain('data-beat-kind="undecided"');
    const border = markup.match(/<rect[^>]*stroke-dasharray="6 4"[^>]*>/)?.[0] ?? '';
    expect(border).toContain(`stroke="${COLORS.ink}"`);
    expect(border).toContain('stroke-width="1.5"');
    expect(markup.match(/<g[^>]*data-enemy-card="/g)?.length).toBe(6);
    expect(markup).not.toContain('HIDDEN_PENDING_LABEL');
    expect(markup).toContain('VISIBLE_LABEL');
  });

  it('renders undecided environments with a hatch pattern and dashed border', () => {
    const project = makeSampleProject();
    project.environments[1].kind = 'undecided';
    project.environments[1].color = '#ff0000';
    const markup = buildSvgMarkup(project);
    expect(markup).toContain('<pattern id="export-undecided-hatch"');
    const env = markup.match(/<g data-env-id="env-2"[^>]*>([\s\S]*?)<\/g>/)?.[0] ?? '';
    expect(env).toContain('data-env-kind="undecided"');
    expect(env).toContain('fill="url(#export-undecided-hatch)"');
    expect(env).toContain('stroke-dasharray="6 4"');
    expect(env).not.toContain('fill="#ff0000"');
    expect(env).not.toContain('fill="#123456"');

    const decided = markup.match(/<g data-env-id="env-3"[^>]*>([\s\S]*?)<\/g>/)?.[0] ?? '';
    expect(decided).toContain('data-env-kind="environment"');
    expect(decided).not.toContain('url(#export-undecided-hatch)');
    expect(decided).not.toContain('stroke-dasharray="6 4"');
  });

  it('builds safe base names for downloads', () => {
    const project = makeSampleProject();
    project.title = '关卡/节奏: 示例?';
    expect(exportBaseName(project)).toBe('关卡_节奏_ 示例_');
    project.title = '   ';
    expect(exportBaseName(project)).toBe('pacing-chart');
  });

  it('draws one dashed minute grid line per whole minute inside the plot by default', () => {
    const project = makeSampleProject();
    const layout = computeLayout(project);
    const markup = buildSvgMarkup(project);
    expect(markup.match(/data-minute="/g)?.length).toBe(8);
    expect(markup).toContain('data-layer="minute-grid"');
    expect(markup).toContain('data-minute="60000"');
    expect(markup).toContain('data-minute="360000"');
    expect(markup).toContain('data-minute="480000"');
    expect(markup).not.toContain('data-minute="540000"');
    // Minute marks align with the same time→x mapping as the editable chart.
    const line = markup.match(/<line[^>]*data-minute="60000"[^>]*>/)?.[0] ?? '';
    expect(line).toContain(`stroke="${COLORS.grid}"`);
    expect(line).toContain(`stroke-width="${MINUTE_GRID_STROKE}"`);
    expect(line).toContain(`stroke-dasharray="${MINUTE_GRID_DASH}"`);
    expect(line).toContain(`stroke-opacity="${MINUTE_GRID_OPACITY}"`);
    const expectedX = timeToX(60000, layout, project.durationMs);
    expect(line).toContain(`x1="${expectedX}"`);
    expect(line).toContain(`x2="${expectedX}"`);
    expect(line).toContain(`y1="${layout.beatTop}"`);
    expect(line).toContain(`y2="${layout.baseline}"`);
  });

  it('omits minute grid lines when the display option is off', () => {
    const project = makeSampleProject();
    project.display.showMinuteGrid = false;
    const markup = buildSvgMarkup(project);
    expect(markup).not.toContain('data-layer="minute-grid"');
    expect(markup).not.toContain('data-minute=');
    expect(markup).toContain('13 BEATS');
  });

  it('renders enemy type and count as one aligned card per enemy-bearing beat', () => {
    const project = makeSampleProject();
    project.beats[1].enemies[0].count = 3;
    const layout = computeLayout(project);
    const markup = buildSvgMarkup(project);

    const cardIds = [...markup.matchAll(/<g[^>]*data-enemy-card="([^"]+)"/g)].map((m) => m[1]);
    expect(cardIds).toEqual(['beat-2', 'beat-4', 'beat-6', 'beat-8', 'beat-10', 'beat-12']);
    expect(markup.match(/<line[^>]*data-enemy-connector=/g)).toHaveLength(cardIds.length);

    const nameTags = [...markup.matchAll(/<text[^>]*data-enemy-name="([^"]+)"[^>]*>([^<]*)<\/text>/g)];
    const countTags = [...markup.matchAll(/<text[^>]*data-enemy-count="([^"]+)"[^>]*>([^<]*)<\/text>/g)];
    expect(nameTags).toHaveLength(14);
    expect(countTags).toHaveLength(14);
    expect(countTags.find((match) => match[1] === 'enemy-2-1')?.[2]).toBe('×3');
    expect(countTags.filter((match) => match[1] !== 'enemy-2-1').every((match) => match[2] === '×1')).toBe(
      true,
    );

    const readAttrs = (tag: string) =>
      new Map([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]] as const));
    const rects = [...markup.matchAll(/<rect[^>]*data-enemy-card-bg="([^"]+)"[^>]*>/g)].map((match) => {
      const attrs = readAttrs(match[0]);
      return {
        id: match[1],
        attrs,
        x: Number(attrs.get('x')),
        y: Number(attrs.get('y')),
        width: Number(attrs.get('width')),
        height: Number(attrs.get('height')),
      };
    });
    expect(rects).toHaveLength(6);
    for (const card of rects) {
      expect(card.y).toBe(layout.enemyCardTop);
      expect(card.width).toBeGreaterThan(0);
      expect(card.attrs.get('rx')).toBe(String(ENEMY_CARD_RADIUS));
      expect(card.attrs.get('fill')).toBe(COLORS.enemyCard);
      expect(card.attrs.get('stroke')).toBe(COLORS.enemy);
    }
    const byId = new Map(rects.map((card) => [card.id, card]));
    expect(byId.get('beat-2')?.height).toBe(3 * ENEMY_CARD_ROW_HEIGHT + 2 * ENEMY_CARD_PAD_Y);
    expect(byId.get('beat-12')?.height).toBe(1 * ENEMY_CARD_ROW_HEIGHT + 2 * ENEMY_CARD_PAD_Y);

    const ordered = [...rects].sort((a, b) => a.x - b.x);
    expect(ordered[0].x).toBeGreaterThanOrEqual(layout.plotLeft);
    expect(ordered[ordered.length - 1].x + ordered[ordered.length - 1].width).toBeLessThanOrEqual(
      layout.plotRight,
    );
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i].x - (ordered[i - 1].x + ordered[i - 1].width)).toBeGreaterThanOrEqual(
        ENEMY_CARD_GAP - 1e-6,
      );
    }

    const beat2 = byId.get('beat-2')!;
    const rowCenterY = beat2.y + ENEMY_CARD_PAD_Y + ENEMY_CARD_ROW_HEIGHT / 2;
    const meleeNameTag =
      markup.match(/<text[^>]*data-enemy-name="enemy-2-1"[^>]*>MELEE<\/text>/)?.[0] ?? '';
    const meleeCountTag =
      markup.match(/<text[^>]*data-enemy-count="enemy-2-1"[^>]*>×3<\/text>/)?.[0] ?? '';
    expect(meleeNameTag).toContain(`x="${beat2.x + ENEMY_CARD_PAD_X}"`);
    expect(meleeNameTag).toContain('text-anchor="start"');
    expect(meleeNameTag).toContain(`y="${rowCenterY}"`);
    expect(meleeCountTag).toContain(`x="${beat2.x + beat2.width - ENEMY_CARD_PAD_X}"`);
    expect(meleeCountTag).toContain('text-anchor="end"');
    expect(meleeCountTag).toContain(`y="${rowCenterY}"`);

    const beat2Beat = project.beats[1];
    const beat2Start = timeToX(beat2Beat.startMs, layout, project.durationMs);
    const beat2Width = timeToX(beat2Beat.endMs, layout, project.durationMs) - beat2Start;
    const linkX = beat2Start + beat2Width / 2;
    const connector = markup.match(/<line[^>]*data-enemy-connector="beat-2"[^>]*>/)?.[0] ?? '';
    expect(connector).toContain(`x1="${linkX}"`);
    expect(connector).toContain(`x2="${linkX}"`);
    expect(connector).toContain(`y1="${layout.baseline + 6}"`);
    expect(connector).toContain(`y2="${layout.enemyCardTop - 2}"`);
    expect(linkX).toBeGreaterThanOrEqual(beat2.x);
    expect(linkX).toBeLessThanOrEqual(beat2.x + beat2.width);
    // Editor-only drag affordances must never leak into exported artwork.
    expect(markup).not.toContain('enemy-row-handle');
    expect(markup).not.toContain('data-draggable');
  });

  it('exports enemy rows in the Beat enemy order after a reorder', () => {
    const project = makeSampleProject();
    const beat2 = project.beats[1];
    expect(beat2.enemies.length).toBeGreaterThan(1);
    const reordered = moveEnemyTagTo(project, beat2.id, beat2.enemies[0].id, beat2.enemies.length - 1);
    expect(reordered).not.toBe(project);
    const markup = buildSvgMarkup(reordered);
    const exportedIds = [...markup.matchAll(/<text[^>]*data-enemy-name="([^"]+)"/g)].map((m) => m[1]);
    const expectedIds = reordered.beats.flatMap((beat) => beat.enemies.map((enemy) => enemy.id));
    expect(exportedIds).toEqual(expectedIds);
    expect(markup).not.toContain('enemy-row-handle');
    expect(markup).not.toContain('data-draggable');
  });

  it('projects every environment boundary down to the top edge of the beat plot', () => {
    const project = makeSampleProject();
    const layout = computeLayout(project);
    const markup = buildSvgMarkup(project);
    const layer =
      markup.match(/<g[^>]*data-layer="environment-projections"[^>]*>([\s\S]*?)<\/g>/)?.[1] ?? '';
    const lines = layer.match(/<line[^>]*>/g) ?? [];
    const boundaries = environmentBoundaryTimes(project.environments);
    expect(lines).toHaveLength(boundaries.length);
    expect(lines).toHaveLength(5);
    for (const timeMs of boundaries) {
      const x = timeToX(timeMs, layout, project.durationMs);
      const line = lines.find((candidate) => candidate.includes(`data-env-boundary="${timeMs}"`)) ?? '';
      expect(line).not.toBe('');
      expect(line).toContain(`x1="${x}"`);
      expect(line).toContain(`x2="${x}"`);
      expect(line).toContain(`y1="${layout.envTop + layout.envHeight}"`);
      expect(line).toContain(`y2="${layout.beatTop}"`);
      expect(line).toContain(`stroke="${COLORS.envProjection}"`);
      expect(line).toContain(`stroke-width="${ENV_PROJECTION_STROKE}"`);
      expect(line).toContain(`stroke-dasharray="${ENV_PROJECTION_DASH}"`);
      expect(line).toContain(`stroke-opacity="${ENV_PROJECTION_OPACITY}"`);
    }
    // Every internal boundary gets a small downward caret at the beat plot's top rim;
    // outer edges coincide with the frame, so they stay plain guide lines.
    const markers = layer.match(/<path[^>]*data-env-marker="[^"]+"[^>]*>/g) ?? [];
    expect(markers).toHaveLength(boundaries.length - 2);
    expect(
      markers.map((marker) => marker.match(/data-env-marker="(\d+)"/)?.[1] ?? ''),
    ).toEqual(['49090', '163252', '358469']);
    for (const timeMs of boundaries.slice(1, -1)) {
      const marker =
        markers.find((candidate) => candidate.includes(`data-env-marker="${timeMs}"`)) ?? '';
      const x = timeToX(timeMs, layout, project.durationMs);
      expect(marker).toContain(
        `d="M ${x - ENV_PROJECTION_MARKER_HALF_WIDTH} ${layout.beatTop - ENV_PROJECTION_MARKER_HEIGHT} ` +
          `L ${x + ENV_PROJECTION_MARKER_HALF_WIDTH} ${layout.beatTop - ENV_PROJECTION_MARKER_HEIGHT} ` +
          `L ${x} ${layout.beatTop} Z"`,
      );
      expect(marker).toContain(`fill="${COLORS.envProjection}"`);
    }
    // The aligned band starts and ends on the same x as the beat plot's outer edges.
    expect(timeToX(project.environments[0].startMs, layout, project.durationMs)).toBe(
      timeToX(project.beats[0].startMs, layout, project.durationMs),
    );
    // Guides sit above the minute grid and below the beat borders and labels.
    const gridIndex = markup.indexOf('data-layer="minute-grid"');
    const projectionIndex = markup.indexOf('data-layer="environment-projections"');
    const beatsIndex = markup.indexOf('data-layer="beats"');
    expect(gridIndex).toBeGreaterThan(-1);
    expect(projectionIndex).toBeGreaterThan(gridIndex);
    expect(projectionIndex).toBeLessThan(beatsIndex);
  });

  it('keeps the minute grid visible and distinct from the environment projections', () => {
    const markup = buildSvgMarkup(makeSampleProject());
    const grid = markup.match(/<line[^>]*data-minute="60000"[^>]*>/)?.[0] ?? '';
    const projection = markup.match(/<line[^>]*data-env-boundary="49090"[^>]*>/)?.[0] ?? '';
    expect(COLORS.grid).not.toBe(COLORS.envProjection);
    expect(MINUTE_GRID_DASH).not.toBe(ENV_PROJECTION_DASH);
    expect(MINUTE_GRID_STROKE).toBeGreaterThanOrEqual(1.4);
    expect(MINUTE_GRID_OPACITY).toBeGreaterThanOrEqual(0.8);
    expect(COLORS.grid).not.toBe('#94a3b8');
    expect(MINUTE_GRID_DASH).not.toBe('2 5');
    expect(grid).toContain(`stroke="${COLORS.grid}"`);
    expect(projection).toContain(`stroke="${COLORS.envProjection}"`);
  });

  it('uses the project tension style in the exported SVG', () => {
    const project = makeSampleProject();
    project.tension.strokeWidth = 9.5;
    project.tension.pointRadius = 11.5;
    const markup = buildSvgMarkup(project);
    const tension = markup.match(/<g data-layer="tension">([\s\S]*?)<\/g>/)?.[1] ?? '';
    expect(tension).toContain('stroke-width="9.5"');
    expect(tension).toContain('r="11.5"');
    expect(tension).not.toContain('stroke-width="6.5"');
    expect(tension).not.toContain('r="8.5"');
  });

  it('draws the rotated metric name at the far left and the optional 0–10 scale', () => {
    const project = makeSampleProject();
    const layout = computeLayout(project);
    project.tension.label = '惊吓度';
    const markup = buildSvgMarkup(project);
    const metricLabel = markup.match(/<g data-layer="metric-label">([\s\S]*?)<\/g>/)?.[1] ?? '';
    const titleY = layout.beatTop + layout.beatHeight / 2;
    expect(metricLabel).toContain('>惊吓度</text>');
    expect(metricLabel).not.toContain('0–10');
    expect(metricLabel).toContain(`x="${METRIC_TITLE_X}"`);
    expect(metricLabel).toContain(`y="${titleY}"`);
    expect(metricLabel).toContain(`transform="rotate(-90 ${METRIC_TITLE_X} ${titleY})"`);
    expect(metricLabel).toContain('font-size="18"');

    const scale = markup.slice(
      markup.indexOf('data-layer="metric-scale"'),
      markup.indexOf('data-layer="metric-label"'),
    );
    const ticks = scale.match(/<g[^>]*data-metric-tick="\d+"[^>]*>[\s\S]*?<\/g>/g) ?? [];
    expect(ticks).toHaveLength(11);
    for (let value = 0; value <= 10; value++) {
      const tick = ticks.find((candidate) => candidate.includes(`data-metric-tick="${value}"`)) ?? '';
      const y = tensionToY(value, layout);
      expect(tick).toContain(
        `<line x1="${layout.plotLeft - METRIC_TICK_LENGTH}" x2="${layout.plotLeft}" y1="${y}" y2="${y}"`,
      );
      expect(tick).toContain(
        `x="${layout.plotLeft - METRIC_TICK_LENGTH - METRIC_TICK_LABEL_GAP}"`,
      );
      expect(tick).toContain(`font-size="${METRIC_TICK_FONT_SIZE}"`);
      expect(tick).toContain(`>${value}</text>`);
    }
    expect(tensionToY(10, layout)).toBe(layout.beatTop);
    expect(tensionToY(0, layout)).toBe(layout.baseline);
    expect(tensionToY(10, layout)).toBe(layout.curveTop);
    expect(tensionToY(0, layout)).toBe(layout.curveBottom);
    expect(markup.indexOf('data-layer="metric-scale"')).toBeLessThan(
      markup.indexOf('data-layer="metric-label"'),
    );
    expect(markup.indexOf('data-layer="metric-label"')).toBeLessThan(
      markup.indexOf('data-layer="tension"'),
    );
    expect(markup).toContain('data-layer="tension"');
  });

  it('hides only the 0–10 metric scale when its display option is off', () => {
    const project = makeSampleProject();
    project.display.showMetricScale = false;
    const markup = buildSvgMarkup(project);
    expect(markup).not.toContain('data-layer="metric-scale"');
    expect(markup).not.toContain('data-metric-tick=');
    const metricLabel = markup.match(/<g data-layer="metric-label">([\s\S]*?)<\/g>/)?.[1] ?? '';
    expect(metricLabel).toContain('>紧张度</text>');
    expect(markup).toContain('data-layer="minute-grid"');
    expect(markup).toContain('data-layer="tension"');
  });

  it('rejects rasterisation outside the browser', async () => {
    await expect(renderPngBlob(makeSampleProject(), 2)).rejects.toThrow('浏览器');
  });

  it('keeps Beat locks and control point ownership out of the exported chart', () => {
    const project = makeSampleProject();
    const before = buildSvgMarkup(project);
    const locked = makeSampleProject();
    locked.beats[1].locked = true;
    locked.tension.points[2].ownerBeatId = locked.beats[1].id;
    const markup = buildSvgMarkup(locked);
    expect(markup).toBe(before);
    expect(markup).not.toContain('ownerBeatId');
    expect(markup).not.toContain('locked');
  });
});
