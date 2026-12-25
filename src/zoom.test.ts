import { describe, expect, it } from 'vitest';
import { ZOOM_MAX, ZOOM_MIN, clampZoom, nextWheelZoom, normalizeWheelDelta } from './zoom';

describe('canvas zoom helpers', () => {
  it('clamps zoom to 50–200% and rounds fractional values', () => {
    expect(clampZoom(10)).toBe(ZOOM_MIN);
    expect(clampZoom(50)).toBe(50);
    expect(clampZoom(112.6)).toBe(113);
    expect(clampZoom(260)).toBe(ZOOM_MAX);
    expect(clampZoom(Number.NaN)).toBe(100);
  });

  it('normalizes pixel, line and page wheel deltas', () => {
    expect(normalizeWheelDelta(100, 0)).toBe(100);
    expect(normalizeWheelDelta(-3, 1)).toBe(-48);
    expect(normalizeWheelDelta(1, 2)).toBe(100);
    expect(normalizeWheelDelta(0, 0)).toBe(0);
    expect(normalizeWheelDelta(Number.NaN, 0)).toBe(0);
  });

  it('zooms in with a negative wheel delta and out with a positive delta', () => {
    expect(nextWheelZoom(100, -100)).toBe(110);
    expect(nextWheelZoom(100, 100)).toBe(90);
    expect(nextWheelZoom(100, -100, 1)).toBe(125);
    expect(nextWheelZoom(100, 1)).toBe(99);
  });

  it('caps wheel zoom steps and stops at the zoom bounds', () => {
    expect(nextWheelZoom(100, -10000)).toBe(125);
    expect(nextWheelZoom(185, -100)).toBe(195);
    expect(nextWheelZoom(198, -100)).toBe(ZOOM_MAX);
    expect(nextWheelZoom(55, 100)).toBe(ZOOM_MIN);
    expect(nextWheelZoom(ZOOM_MAX, -100)).toBe(ZOOM_MAX);
    expect(nextWheelZoom(100, 0)).toBe(100);
  });
});
