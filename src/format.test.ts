import { describe, expect, it } from 'vitest';
import {
  clamp,
  formatDuration,
  formatTime,
  parseTime,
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

  it('parses the supported time notations', () => {
    expect(parseTime("8'48\"")).toBe(528000);
    expect(parseTime("8'48''")).toBe(528000);
    expect(parseTime("8'48")).toBe(528000);
    expect(parseTime("2'")).toBe(120000);
    expect(parseTime("1’")).toBe(60000);
    expect(parseTime("0'")).toBe(0);
    expect(parseTime("1.5'")).toBe(90000);
    expect(parseTime("50''")).toBe(50000);
    expect(parseTime('50"')).toBe(50000);
    expect(parseTime("2''")).toBe(2000);
    expect(parseTime("0.1''")).toBe(100);
    expect(parseTime(' 0:42.8 ')).toBe(42800);
    expect(parseTime('1:02:03.5')).toBe(3723500);
    expect(parseTime('2')).toBe(120000);
    expect(parseTime('1.5')).toBe(90000);
    expect(parseTime('42.5')).toBe(2550000);
    expect(parseTime('0：42.8')).toBe(42800);
    expect(parseTime('8’48”')).toBe(528000);
    expect(parseTime('')).toBeNull();
    expect(parseTime('abc')).toBeNull();
    expect(parseTime('1:70')).toBeNull();
    expect(parseTime("1'60\"")).toBeNull();
    expect(parseTime("1'60''")).toBeNull();
    expect(parseTime("1'48'")).toBeNull();
    expect(parseTime('1:2:70')).toBeNull();
    expect(parseTime('-5')).toBeNull();
  });

  it('sanitizes filenames and falls back when empty', () => {
    expect(sanitizeFilename('a/b:c*?"<>|')).toBe('a_b_c______');
    expect(sanitizeFilename('  level.  ')).toBe('level');
    expect(sanitizeFilename('   ')).toBe('pacing-chart');
    expect(sanitizeFilename('...')).toBe('pacing-chart');
    expect(sanitizeFilename('x'.repeat(120))).toHaveLength(80);
  });
});
