import { describe, expect, it } from 'vitest';
import {
  clamp,
  formatDuration,
  formatTime,
  formatTimeSpan,
  isWholeSecondMs,
  parseTime,
  roundToSecondsMs,
  sanitizeFilename,
} from './format';

describe('format helpers', () => {
  it('clamps numbers', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });

  it('formats total duration in chart style', () => {
    expect(formatDuration(528000)).toBe("8'48\"");
    expect(formatDuration(59999)).toBe("1'00\"");
    expect(formatDuration(0)).toBe("0'00\"");
    expect(formatDuration(-500)).toBe("0'00\"");
  });

  it('formats every time in the unified whole-second chart style', () => {
    expect(formatTime(42811)).toBe("0'43\"");
    expect(formatTime(70210)).toBe("1'10\"");
    expect(formatTime(59950)).toBe("1'00\"");
    expect(formatTime(5500)).toBe("0'06\"");
    expect(formatTime(528000)).toBe("8'48\"");
    expect(formatTime(0)).toBe("0'00\"");
    expect(formatDuration(528000)).toBe(formatTime(528000));
  });

  it('derives a displayed span from the rounded endpoints so start, end and duration agree on screen', () => {
    // Reported case: start 2'43.252" – end 2'43.7" is shown as 2'43" – 2'44", so the span must read 0'01".
    expect(formatTime(163252)).toBe("2'43\"");
    expect(formatTime(163700)).toBe("2'44\"");
    expect(formatTimeSpan(163252, 163700)).toBe("0'01\"");
    // Sample Beat 5: 1'47.883" – 2'08.432" is shown as 1'48" – 2'08", so the span is 0'20" (not 21s from the raw diff).
    expect(formatTime(107883)).toBe("1'48\"");
    expect(formatTime(128432)).toBe("2'08\"");
    expect(formatTimeSpan(107883, 128432)).toBe("0'20\"");
    // Sample Beat 8: 3'07.797" – 3'45.470" is shown as 3'08" – 3'45", so the span is 0'37".
    expect(formatTimeSpan(187797, 225470)).toBe("0'37\"");
  });

  it('keeps displayed span arithmetic consistent across minutes, half-second rounding and invalid ranges', () => {
    const spanSeconds = (startMs: number, endMs: number) =>
      formatTimeSpan(startMs, endMs).split("'").reduce((min, rest) => min * 60 + Number(rest.replace('"', '')), 0);
    const cases: Array<[number, number]> = [
      [0, 0],
      [0, 5500],
      [5500, 10000],
      [42811, 70210],
      [119500, 120500],
      [163499, 163500],
      [163500, 163600],
      [163200, 163700],
      [243165, 340774],
      [510306, 528000],
    ];
    for (const [startMs, endMs] of cases) {
      const startSec = Number(formatTime(startMs).split("'")[0]) * 60 + Number(formatTime(startMs).split("'")[1].replace('"', ''));
      const endSec = Number(formatTime(endMs).split("'")[0]) * 60 + Number(formatTime(endMs).split("'")[1].replace('"', ''));
      expect(spanSeconds(startMs, endMs)).toBe(Math.max(0, endSec - startSec));
    }
    expect(formatTimeSpan(5000, 4000)).toBe("0'00\"");
    expect(formatTimeSpan(-2000, 4000)).toBe(formatTime(4000));
  });

  it('parses the supported time notations', () => {
    expect(parseTime("8'48\"")).toBe(528000);
    expect(parseTime("8'48''")).toBe(528000);
    expect(parseTime("8'48")).toBe(528000);
    expect(parseTime("2'")).toBe(120000);
    expect(parseTime("1’")).toBe(60000);
    expect(parseTime("0'")).toBe(0);
    expect(parseTime("50''")).toBe(50000);
    expect(parseTime('50"')).toBe(50000);
    expect(parseTime("2''")).toBe(2000);
    expect(parseTime(' 0:42 ')).toBe(42000);
    expect(parseTime('1:02:03')).toBe(3723000);
    expect(parseTime('2')).toBe(120000);
    expect(parseTime('42')).toBe(2520000);
    expect(parseTime('0：42')).toBe(42000);
    expect(parseTime('8’48”')).toBe(528000);
    // The smallest unit is one second: fractional notations are rejected, not rounded.
    expect(parseTime("1.5'")).toBeNull();
    expect(parseTime("0.1''")).toBeNull();
    expect(parseTime(' 0:42.8 ')).toBeNull();
    expect(parseTime('1:02:03.5')).toBeNull();
    expect(parseTime('1.5')).toBeNull();
    expect(parseTime('42.5')).toBeNull();
    expect(parseTime('0：42.8')).toBeNull();
    expect(parseTime('')).toBeNull();
    expect(parseTime('abc')).toBeNull();
    expect(parseTime('1:70')).toBeNull();
    expect(parseTime("1'60\"")).toBeNull();
    expect(parseTime("1'60''")).toBeNull();
    expect(parseTime("1'48'")).toBeNull();
    expect(parseTime('1:2:70')).toBeNull();
    expect(parseTime('-5')).toBeNull();
  });

  it('rounds timestamps onto the whole-second grid', () => {
    expect(roundToSecondsMs(0)).toBe(0);
    expect(roundToSecondsMs(42811)).toBe(43000);
    expect(roundToSecondsMs(163499)).toBe(163000);
    expect(roundToSecondsMs(163500)).toBe(164000);
    expect(roundToSecondsMs(527999)).toBe(528000);
    expect(roundToSecondsMs(-520)).toBe(-1000);
    expect(isWholeSecondMs(0)).toBe(true);
    expect(isWholeSecondMs(528000)).toBe(true);
    expect(isWholeSecondMs(163252)).toBe(false);
    expect(isWholeSecondMs(1000.5)).toBe(false);
    expect(isWholeSecondMs(Number.NaN)).toBe(false);
    expect(isWholeSecondMs(Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('sanitizes filenames and falls back when empty', () => {
    expect(sanitizeFilename('a/b:c*?"<>|')).toBe('a_b_c______');
    expect(sanitizeFilename('  level.  ')).toBe('level');
    expect(sanitizeFilename('   ')).toBe('pacing-chart');
    expect(sanitizeFilename('...')).toBe('pacing-chart');
    expect(sanitizeFilename('x'.repeat(120))).toHaveLength(80);
  });
});
