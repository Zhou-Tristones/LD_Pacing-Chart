import { createElement, type ReactNode, type SVGProps } from 'react';
import { buildTensionPath } from '../curve';
import { fitFontSize, measureText } from '../measure';
import {
  BEAT_COUNT_FONT_SIZE,
  BEAT_HEIGHT,
  BEAT_LABEL_FONT_SIZE,
  BEAT_STROKE,
  BEAT_TOP,
  COLORS,
  DURATION_FONT_SIZE,
  ENEMY_CARD_CONTENT_GAP,
  ENEMY_CARD_FONT_SIZE,
  ENEMY_CARD_GAP,
  ENEMY_CARD_MAX_WIDTH,
  ENEMY_CARD_MIN_FONT_SIZE,
  ENEMY_CARD_MIN_WIDTH,
  ENEMY_CARD_PAD_X,
  ENEMY_CARD_PAD_Y,
  ENEMY_CARD_RADIUS,
  ENEMY_CARD_ROW_HEIGHT,
  ENV_FONT_SIZE,
  ENV_PROJECTION_DASH,
  ENV_PROJECTION_MARKER_HALF_WIDTH,
  ENV_PROJECTION_MARKER_HEIGHT,
  ENV_PROJECTION_MARKER_OPACITY,
  ENV_PROJECTION_OPACITY,
  ENV_PROJECTION_STROKE,
  ENV_STROKE,
  FONT_FAMILY,
  FOOTER_Y,
  HEADER_Y,
  MINUTE_GRID_DASH,
  MINUTE_GRID_OPACITY,
  MINUTE_GRID_STROKE,
  METRIC_TICK_FONT_SIZE,
  METRIC_TICK_LABEL_GAP,
  METRIC_TICK_LENGTH,
  METRIC_TITLE_X,
  TENSION_LABEL_FONT_SIZE,
  TITLE_FONT_SIZE,
  UNDECIDED_BORDER_DASH,
  UNDECIDED_HATCH_SPACING,
  UNDECIDED_HATCH_STROKE,
  beatFill,
  envFill,
  environmentBoundaryTimes,
  envTimeToX,
  minuteGridTimes,
  tensionToY,
  timeToX,
  type Layout,
} from '../layout';
import type { Beat, EnemyTag, Project } from '../types';
import { clamp, formatDuration } from '../format';
import { TENSION_MAX } from '../tension';
import { CHART_PALETTES, type ChartTone } from '../chartTone';
import { displayMetricLabel, type Language } from '../i18n';

export interface ChartVisualsProps {
  project: Project;
  layout: Layout;
  /** Unique prefix for <defs> ids so multiple charts can live in one document. */
  idPrefix?: string;
  /** Canvas palette; exports keep the default light paper regardless of the editor theme. */
  tone?: ChartTone;
  language?: Language;
}

type TextProps = SVGProps<SVGTextElement> & { children?: ReactNode };

function ChartText({ children, ...rest }: TextProps) {
  return (
    <text fontFamily={FONT_FAMILY} fill={COLORS.ink} {...rest}>
      {children}
    </text>
  );
}

/** Pick black or white text for a fill colour, using a perceptual luminance approximation. */
function readableColor(fill: string, fallback: string = COLORS.ink): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(fill);
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq < 150 ? '#ffffff' : fallback;
}

interface LabelPlacement {
  orientation: 'horizontal' | 'vertical';
  fontSize: number;
}

/**
 * Auto layout: horizontal for wide beats when the label still reads comfortably,
 * otherwise vertical (the RUN / PLATFORMING / EPILOGUE treatment in the reference).
 */
function placeBeatLabel(beat: Beat, widthPx: number, heightPx: number): LabelPlacement | null {
  const label = beat.label;
  if (!label.trim()) return null;
  const preferred = BEAT_LABEL_FONT_SIZE;
  const availableW = Math.max(0, widthPx - 16);
  const availableV = Math.max(0, heightPx - 32);
  const need = measureText(label, preferred, 500);
  if (need <= 0) return null;
  const hFit = Math.min(preferred, availableW > 0 ? (preferred * availableW) / need : 0);
  const vFit = Math.min(preferred, availableV > 0 ? (preferred * availableV) / need : 0);
  let orientation: 'horizontal' | 'vertical';
  if (beat.labelLayout === 'horizontal') orientation = 'horizontal';
  else if (beat.labelLayout === 'vertical') orientation = 'vertical';
  else if (widthPx >= 90 && hFit >= 14) orientation = 'horizontal';
  else if (vFit >= 14) orientation = 'vertical';
  else orientation = hFit >= vFit ? 'horizontal' : 'vertical';
  const fontSize = Math.max(6, orientation === 'horizontal' ? hFit : vFit);
  return { orientation, fontSize };
}

export interface EnemyCardRow {
  enemy: EnemyTag;
  countText: string;
}

export interface EnemyCardLayout {
  beat: Beat;
  rows: EnemyCardRow[];
  x: number;
  y: number;
  width: number;
  height: number;
  connectorX: number;
  fontSize: number;
}

/**
 * Option B enemy cards: one content-sized card below each Beat that has enemies.
 * Cards sit in a corridor bounded by midpoints to the neighbouring enemy cards (and the
 * plot edges), so they never overlap; long names shrink the shared row font to fit.
 */
function layoutEnemyCards(
  project: Project,
  layout: Layout,
  beatWidths: number[],
  durationMs: number,
): EnemyCardLayout[] {
  const entries: { beat: Beat; centerX: number }[] = [];
  project.beats.forEach((beat, beatIndex) => {
    if (beat.enemies.length === 0) return;
    const startX = timeToX(beat.startMs, layout, durationMs);
    entries.push({ beat, centerX: startX + beatWidths[beatIndex] / 2 });
  });

  return entries.map((entry, position) => {
    const previous = position > 0 ? entries[position - 1] : null;
    const next = position < entries.length - 1 ? entries[position + 1] : null;
    const leftBound = previous ? (previous.centerX + entry.centerX) / 2 : layout.plotLeft;
    const rightBound = next ? (entry.centerX + next.centerX) / 2 : layout.plotRight;
    const slotWidth = Math.max(0, rightBound - leftBound);
    const gap = Math.min(ENEMY_CARD_GAP, slotWidth * 0.2);
    const maxCardWidth = Math.max(0, slotWidth - gap);

    const rows: EnemyCardRow[] = entry.beat.enemies.map((enemy) => ({
      enemy,
      countText: `×${enemy.count && enemy.count > 1 ? enemy.count : 1}`,
    }));
    const maxNameWidth = Math.max(
      ...rows.map((row) => measureText(row.enemy.name, ENEMY_CARD_FONT_SIZE, 600)),
    );
    const maxCountWidth = Math.max(
      ...rows.map((row) => measureText(row.countText, ENEMY_CARD_FONT_SIZE, 600)),
    );
    const neededTextWidth = maxNameWidth + ENEMY_CARD_CONTENT_GAP + maxCountWidth;
    const desiredWidth = Math.max(
      ENEMY_CARD_MIN_WIDTH,
      Math.ceil(neededTextWidth + 2 * ENEMY_CARD_PAD_X),
    );
    const width = Math.max(
      0,
      Math.floor(Math.min(desiredWidth, ENEMY_CARD_MAX_WIDTH, maxCardWidth)),
    );

    let fontSize = ENEMY_CARD_FONT_SIZE;
    const contentWidth = Math.max(0, width - 2 * ENEMY_CARD_PAD_X);
    if (contentWidth < neededTextWidth) {
      const availableText = Math.max(0, contentWidth - ENEMY_CARD_CONTENT_GAP);
      const scale = availableText / Math.max(1, maxNameWidth + maxCountWidth);
      fontSize = Math.max(
        ENEMY_CARD_MIN_FONT_SIZE,
        Math.floor(ENEMY_CARD_FONT_SIZE * Math.min(1, scale) * 2) / 2,
      );
    }

    const inset = gap / 2;
    const centerX = clamp(
      entry.centerX,
      leftBound + inset + width / 2,
      rightBound - inset - width / 2,
    );
    const x = centerX - width / 2;
    const linkMargin = Math.min(8, width / 2);
    const connectorX = clamp(entry.centerX, x + linkMargin, x + width - linkMargin);
    return {
      beat: entry.beat,
      rows,
      x,
      y: layout.enemyCardTop,
      width,
      height: rows.length * ENEMY_CARD_ROW_HEIGHT + 2 * ENEMY_CARD_PAD_Y,
      connectorX,
      fontSize,
    };
  });
}

/**
 * Enemy card geometry keyed off the current project, shared by the artwork and the
 * editor's pointer hit-testing so drag targets always match what is drawn.
 */
export function enemyCardLayouts(project: Project, layout: Layout): EnemyCardLayout[] {
  const beatWidths = project.beats.map(
    (b) => timeToX(b.endMs, layout, project.durationMs) - timeToX(b.startMs, layout, project.durationMs),
  );
  return layoutEnemyCards(project, layout, beatWidths, project.durationMs);
}

/**
 * Pure, non-interactive chart artwork. Shared by the editor and the SVG/PNG exporters,
 * so the exported chart is always exactly what is on screen (minus selection overlays).
 */
export function ChartVisuals({
  project,
  layout,
  idPrefix = 'pacing',
  tone = 'light',
  language = 'zh',
}: ChartVisualsProps) {
  const { display, durationMs } = project;
  const palette = CHART_PALETTES[tone];
  const beatFillForTone = (beat: Beat): string =>
    beat.color ??
    (tone === 'dark' && beat.kind === 'traversal' ? palette.traversal : beatFill(beat));
  const beatWidths = project.beats.map((b) => timeToX(b.endMs, layout, durationMs) - timeToX(b.startMs, layout, durationMs));
  const metricLabel = displayMetricLabel(language, project.tension.label);
  const envWidths = project.environments.map(
    (e) => envTimeToX(e.endMs, layout, durationMs) - envTimeToX(e.startMs, layout, durationMs),
  );
  const enemyCards = enemyCardLayouts(project, layout);
  const envBoundaryTimes = environmentBoundaryTimes(project.environments);

  const beatCountText = `${project.beats.length} BEATS`;
  const showTitle = display.showTitle && project.title.trim().length > 0;
  const countW = display.showBeatCount ? measureText(beatCountText, BEAT_COUNT_FONT_SIZE, 600) : 0;
  const titleMaxWidth = Math.max(120, layout.plotRight - 84 - countW - 48);
  const titleSize = showTitle ? fitFontSize(project.title, TITLE_FONT_SIZE, titleMaxWidth, 14, 600) : TITLE_FONT_SIZE;
  const metricTitleY = layout.beatTop + layout.beatHeight / 2;
  const metricTitleSize = fitFontSize(
    metricLabel,
    TENSION_LABEL_FONT_SIZE,
    layout.beatHeight - 24,
    11,
    600,
  );
  const metricTicks = Array.from({ length: TENSION_MAX + 1 }, (_, value) => value);

  return (
    <g data-artwork={idPrefix}>
      <defs>
        {project.environments.map((env, i) => {
          const x = envTimeToX(env.startMs, layout, durationMs);
          const w = envWidths[i];
          return (
            createElement(
              'clipPath',
              { key: `ec-${env.id}`, id: `${idPrefix}-env-clip-${i}` },
              <rect x={x + 2} y={layout.envTop + 2} width={Math.max(0, w - 4)} height={Math.max(0, layout.envHeight - 4)} />,
            )
          );
        })}
        {project.beats.map((beat, i) => {
          const x = timeToX(beat.startMs, layout, durationMs);
          const w = beatWidths[i];
          return (
            createElement(
              'clipPath',
              { key: `bc-${beat.id}`, id: `${idPrefix}-beat-clip-${i}` },
              <rect x={x + 2} y={layout.beatTop + 2} width={Math.max(0, w - 4)} height={Math.max(0, layout.beatHeight - 4)} />,
            )
          );
        })}
        {project.beats.some((beat) => beat.kind === 'undecided') ||
        project.environments.some((env) => env.kind === 'undecided') ? (
          <pattern
            id={`${idPrefix}-undecided-hatch`}
            width={UNDECIDED_HATCH_SPACING}
            height={UNDECIDED_HATCH_SPACING}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect
              width={UNDECIDED_HATCH_SPACING}
              height={UNDECIDED_HATCH_SPACING}
              fill={palette.undecided}
            />
            <line
              x1={UNDECIDED_HATCH_SPACING / 2}
              y1={0}
              x2={UNDECIDED_HATCH_SPACING / 2}
              y2={UNDECIDED_HATCH_SPACING}
              stroke={palette.undecidedHatch}
              strokeWidth={UNDECIDED_HATCH_STROKE}
            />
          </pattern>
        ) : null}
      </defs>

      <rect x={0} y={0} width={layout.width} height={layout.height} fill={palette.paper} />

      {/* 1. Environment band */}
      <g data-layer="environments">
        {project.environments.map((env, i) => {
          const x = envTimeToX(env.startMs, layout, durationMs);
          const w = envWidths[i];
          const label = env.label;
          const undecided = env.kind === 'undecided';
          const baseFill = envFill(env);
          const fill = undecided ? `url(#${idPrefix}-undecided-hatch)` : baseFill;
          const fontSize = fitFontSize(label, ENV_FONT_SIZE, Math.max(0, w - 16), 8, 500);
          return (
            <g key={env.id} data-env-id={env.id} data-env-kind={env.kind}>
              <rect
                x={x}
                y={layout.envTop}
                width={w}
                height={layout.envHeight}
                fill={fill}
                stroke={palette.ink}
                strokeWidth={ENV_STROKE}
                strokeDasharray={undecided ? UNDECIDED_BORDER_DASH : undefined}
              />
              {label.trim() && w >= 26 ? (
                <g clipPath={`url(#${idPrefix}-env-clip-${i})`}>
                  <ChartText
                    x={x + w / 2}
                    y={layout.envTop + layout.envHeight / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={fontSize}
                    fontWeight={500}
                    fill={readableColor(undecided ? palette.undecided : baseFill, palette.ink)}
                    letterSpacing={0.2}
                  >
                    {label}
                  </ChartText>
                </g>
              ) : null}
            </g>
          );
        })}
      </g>

      {/* 2. Beat panel fills. Borders and labels come after the minute grid so
          the dashed lines sit above the fills but never cover text or edges. */}
      <g data-layer="beat-fills">
        {project.beats.map((beat, i) => {
          const x = timeToX(beat.startMs, layout, durationMs);
          const w = beatWidths[i];
          const fill =
            beat.kind === 'undecided'
              ? `url(#${idPrefix}-undecided-hatch)`
              : beatFillForTone(beat);
          return (
            <rect
              key={beat.id}
              data-beat-fill={beat.id}
              data-beat-kind={beat.kind}
              x={x}
              y={layout.beatTop}
              width={w}
              height={layout.beatHeight}
              fill={fill}
            />
          );
        })}
      </g>

      {/* 3. Optional one-minute vertical grid: a neutral dashed reference above the fills
          and below the beat borders, labels and tension curve. Every whole minute is drawn,
          even when an environment boundary sits at the same horizontal position. */}
      {display.showMinuteGrid ? (
        <g data-layer="minute-grid" pointerEvents="none">
          {minuteGridTimes(durationMs).map((t) => {
            const x = timeToX(t, layout, durationMs);
            return (
              <line
                key={t}
                data-minute={t}
                x1={x}
                y1={layout.beatTop}
                x2={x}
                y2={layout.baseline}
                stroke={palette.grid}
                strokeWidth={MINUTE_GRID_STROKE}
                strokeDasharray={MINUTE_GRID_DASH}
                strokeOpacity={MINUTE_GRID_OPACITY}
                strokeLinecap="butt"
              />
            );
          })}
        </g>
      ) : null}

      {/* 3b. Project every environment boundary down to the top edge of the beat plot,
          so environment transitions stay readable above the gameplay content. */}
      <g data-layer="environment-projections" pointerEvents="none">
        {envBoundaryTimes.map((timeMs) => {
          const x = timeToX(timeMs, layout, durationMs);
          return (
            <line
              key={timeMs}
              data-env-boundary={timeMs}
              x1={x}
              y1={layout.envTop + layout.envHeight}
              x2={x}
              y2={layout.beatTop}
              stroke={palette.envProjection}
              strokeWidth={ENV_PROJECTION_STROKE}
              strokeDasharray={ENV_PROJECTION_DASH}
              strokeOpacity={ENV_PROJECTION_OPACITY}
              strokeLinecap="butt"
            />
          );
        })}
        {/* Internal boundaries end in a small downward caret at the beat plot's top rim.
            Outer edges coincide with the chart frame, so they stay simple guide lines. */}
        {envBoundaryTimes.map((timeMs) => {
          if (timeMs <= 0 || timeMs >= durationMs) return null;
          const x = timeToX(timeMs, layout, durationMs);
          return (
            <path
              key={`env-marker-${timeMs}`}
              data-env-marker={timeMs}
              d={
                `M ${x - ENV_PROJECTION_MARKER_HALF_WIDTH} ${layout.beatTop - ENV_PROJECTION_MARKER_HEIGHT} ` +
                `L ${x + ENV_PROJECTION_MARKER_HALF_WIDTH} ${layout.beatTop - ENV_PROJECTION_MARKER_HEIGHT} ` +
                `L ${x} ${layout.beatTop} Z`
              }
              fill={palette.envProjection}
              fillOpacity={ENV_PROJECTION_MARKER_OPACITY}
            />
          );
        })}
      </g>

      {/* 4. Beat panel borders and labels */}
      <g data-layer="beats">
        {project.beats.map((beat, i) => {
          const x = timeToX(beat.startMs, layout, durationMs);
          const w = beatWidths[i];
          const fill = beatFillForTone(beat);
          const placement = placeBeatLabel(beat, w, layout.beatHeight);
          const labelColor = readableColor(fill);
          const textY = layout.beatTop + 16;
          return (
            <g key={beat.id} data-beat-id={beat.id} data-beat-kind={beat.kind}>
              <rect
                x={x}
                y={layout.beatTop}
                width={w}
                height={layout.beatHeight}
                fill="none"
                stroke={palette.ink}
                strokeWidth={BEAT_STROKE}
                strokeDasharray={beat.kind === 'undecided' ? UNDECIDED_BORDER_DASH : undefined}
              />
              {placement && beat.kind !== 'undecided' && beat.label.trim() ? (
                <g clipPath={`url(#${idPrefix}-beat-clip-${i})`}>
                  {placement.orientation === 'horizontal' ? (
                    <ChartText
                      x={x + w / 2}
                      y={textY}
                      textAnchor="middle"
                      dominantBaseline="hanging"
                      fontSize={placement.fontSize}
                      fontWeight={500}
                      fill={labelColor}
                    >
                      {beat.label}
                    </ChartText>
                  ) : (
                    <ChartText
                      x={x + w / 2}
                      y={textY}
                      textAnchor="start"
                      dominantBaseline="central"
                      fontSize={placement.fontSize}
                      fontWeight={500}
                      fill={labelColor}
                      transform={`rotate(90 ${x + w / 2} ${textY})`}
                    >
                      {beat.label}
                    </ChartText>
                  )}
                </g>
              ) : null}
            </g>
          );
        })}
      </g>

      {/* 5. Enemy cards under combat beats: name left, count right, connected to their Beat */}
      <g data-layer="enemies">
        {enemyCards.map((card) => {
          const beat = card.beat;
          return (
            <g key={`enemies-${beat.id}`} data-enemies-for={beat.id} data-enemy-card={beat.id}>
              <line
                data-enemy-connector={beat.id}
                x1={card.connectorX}
                x2={card.connectorX}
                y1={layout.baseline + 6}
                y2={card.y - 2}
                stroke={palette.enemy}
                strokeWidth={1.25}
                strokeOpacity={0.4}
              />
              <rect
                data-enemy-card-bg={beat.id}
                x={card.x}
                y={card.y}
                width={card.width}
                height={card.height}
                rx={ENEMY_CARD_RADIUS}
                fill={palette.enemyCard}
                stroke={palette.enemy}
                strokeWidth={1.25}
              />
              {card.rows.map((row, rowIndex) => {
                const rowTop =
                  card.y + ENEMY_CARD_PAD_Y + rowIndex * ENEMY_CARD_ROW_HEIGHT;
                const rowCenterY = rowTop + ENEMY_CARD_ROW_HEIGHT / 2;
                return (
                  <g key={row.enemy.id} data-enemy-id={row.enemy.id}>
                    {rowIndex > 0 ? (
                      <line
                        data-enemy-card-rule={row.enemy.id}
                        x1={card.x + ENEMY_CARD_PAD_X}
                        x2={card.x + card.width - ENEMY_CARD_PAD_X}
                        y1={rowTop}
                        y2={rowTop}
                        stroke={palette.enemyCardRule}
                        strokeWidth={1}
                      />
                    ) : null}
                    <ChartText
                      data-enemy-name={row.enemy.id}
                      x={card.x + ENEMY_CARD_PAD_X}
                      y={rowCenterY}
                      textAnchor="start"
                      dominantBaseline="central"
                      fontSize={card.fontSize}
                      fontWeight={600}
                      fill={palette.enemyCardInk}
                    >
                      {row.enemy.name}
                    </ChartText>
                    <ChartText
                      data-enemy-count={row.enemy.id}
                      x={card.x + card.width - ENEMY_CARD_PAD_X}
                      y={rowCenterY}
                      textAnchor="end"
                      dominantBaseline="central"
                      fontSize={card.fontSize}
                      fontWeight={600}
                      fill={palette.enemy}
                    >
                      {row.countText}
                    </ChartText>
                  </g>
                );
              })}
            </g>
          );
        })}
      </g>

      {/* 6. Rotated emotion-metric title in the far-left margin, plus the optional 0–10 scale */}
      {display.showMetricScale ? (
        <g data-layer="metric-scale" pointerEvents="none">
          {metricTicks.map((value) => {
            const y = tensionToY(value, layout);
            return (
              <g key={value} data-metric-tick={value}>
                <line
                  x1={layout.plotLeft - METRIC_TICK_LENGTH}
                  x2={layout.plotLeft}
                  y1={y}
                  y2={y}
                  stroke={palette.scale}
                  strokeWidth={1.25}
                />
                <ChartText
                  x={layout.plotLeft - METRIC_TICK_LENGTH - METRIC_TICK_LABEL_GAP}
                  y={y}
                  fontSize={METRIC_TICK_FONT_SIZE}
                  fontWeight={600}
                  fill={palette.scale}
                  textAnchor="end"
                  dominantBaseline="central"
                >
                  {value}
                </ChartText>
              </g>
            );
          })}
        </g>
      ) : null}
      <g data-layer="metric-label">
        <ChartText
          x={METRIC_TITLE_X}
          y={metricTitleY}
          fontSize={metricTitleSize}
          fontWeight={600}
          textAnchor="middle"
          dominantBaseline="central"
          transform={`rotate(-90 ${METRIC_TITLE_X} ${metricTitleY})`}
          fill={palette.ink}
        >
          {metricLabel}
        </ChartText>
      </g>

      {/* 7. Tension curve */}
      <g data-layer="tension">
        {project.tension.points.length > 0 ? (
          <path
            d={buildTensionPath(project.tension.points, layout, durationMs)}
            fill="none"
            stroke={palette.ink}
            strokeWidth={project.tension.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {project.tension.points.map((p) => (
          <circle
            key={p.id}
            cx={timeToX(p.t, layout, durationMs)}
            cy={tensionToY(p.v, layout)}
            r={project.tension.pointRadius}
            fill={palette.ink}
            data-point-id={p.id}
          />
        ))}
      </g>

      {/* 8. Header labels */}
      <g data-layer="header">
        {showTitle ? (
          <ChartText
            x={84}
            y={HEADER_Y}
            fontSize={titleSize}
            fontWeight={600}
            textAnchor="start"
            dominantBaseline="alphabetic"
            fill={palette.ink}
          >
            {project.title}
          </ChartText>
        ) : null}
        {display.showBeatCount ? (
          <ChartText
            x={layout.plotRight}
            y={HEADER_Y}
            fontSize={BEAT_COUNT_FONT_SIZE}
            fontWeight={600}
            textAnchor="end"
            dominantBaseline="alphabetic"
            fill={palette.ink}
          >
            {beatCountText}
          </ChartText>
        ) : null}
      </g>

      {/* 9. Footer label (duration) */}
      <g data-layer="footer">
        {display.showDuration ? (
          <ChartText
            x={layout.plotRight}
            y={FOOTER_Y}
            fontSize={DURATION_FONT_SIZE}
            fontWeight={600}
            textAnchor="end"
            dominantBaseline="alphabetic"
            fill={palette.ink}
          >
            {formatDuration(durationMs)}
          </ChartText>
        ) : null}
      </g>
    </g>
  );
}
