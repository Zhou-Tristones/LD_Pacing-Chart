import { describe, expect, it } from 'vitest';
import {
  POINT_HOVER_DELAY_MS,
  estimateTextWidth,
  formatPointDragTip,
  formatPointEventTooltip,
  formatPointMetricTooltip,
  wrapTooltipText,
} from './tooltip';

describe('control point tooltips', () => {
  it('waits 0.3 seconds before revealing a hovered point', () => {
    expect(POINT_HOVER_DELAY_MS).toBe(300);
  });

  it('formats the event and metric lines for hover tips and handles missing events', () => {
    expect(formatPointEventTooltip('  第二波敌人出现  ')).toBe('事件：第二波敌人出现');
    expect(formatPointEventTooltip('')).toBe('事件：未设置');
    expect(formatPointEventTooltip('   ')).toBe('事件：未设置');
    expect(formatPointEventTooltip(undefined)).toBe('事件：未设置');
    expect(formatPointMetricTooltip('紧张度', 9.3)).toBe('紧张度：9.3');
    expect(formatPointMetricTooltip('惊吓度', 8)).toBe('惊吓度：8');
  });

  it('formats the drag readout with time and the value change', () => {
    expect(formatPointDragTip(480000, '紧张度', 9.3, 8.5)).toBe("8'00\" · 紧张度 9.3 → 8.5 (-0.8)");
    expect(formatPointDragTip(503912, '紧张度', 9.3, 9.5)).toBe("8'24\" · 紧张度 9.3 → 9.5 (+0.2)");
    expect(formatPointDragTip(480000, '紧张度', 9.3, 9.3)).toBe("8'00\" · 紧张度 9.3 → 9.3");
  });

  it('wraps long events without dropping characters or overflowing the width', () => {
    const text = `事件：${'长'.repeat(60)}「终点」`;
    const lines = wrapTooltipText(text, 340, 15);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(text);
    expect(lines.every((line) => line.length > 0)).toBe(true);
    for (const line of lines) {
      expect(estimateTextWidth(line, 15)).toBeLessThanOrEqual(340);
    }
    expect(wrapTooltipText('', 340, 15)).toEqual(['']);
  });

  it('estimates CJK labels wider than the same number of Latin letters', () => {
    expect(estimateTextWidth('事件', 15)).toBeGreaterThan(estimateTextWidth('AB', 15));
    expect(estimateTextWidth('', 15)).toBe(0);
  });
});
