import { describe, expect, it } from 'vitest';
import { buildTensionPath, distanceToPolyline, sampleTensionCurve } from './curve';
import { computeLayout, tensionToY, timeToX, yToTension } from './layout';
import { makeBlankProject, makeSampleProject } from './model';

describe('tension curve', () => {
  it('renders the sample curve as a smooth SVG path', () => {
    const project = makeSampleProject();
    const layout = computeLayout(project);
    const d = buildTensionPath(project.tension.points, layout, project.durationMs);
    expect(d.startsWith('M ')).toBe(true);
    expect(d.split(' C ').length).toBe(project.tension.points.length - 1 + 1);
    expect(d).not.toContain('NaN');
    expect(d).not.toContain('Infinity');
  });

  it('returns a move-only path for zero or one point', () => {
    const project = makeBlankProject();
    const layout = computeLayout(project);
    expect(buildTensionPath([], layout, project.durationMs)).toBe('');
    const one = buildTensionPath([project.tension.points[0]], layout, project.durationMs);
    expect(one.startsWith('M ')).toBe(true);
    expect(one).not.toContain('C ');
  });

  it('samples through the control points and stays within the value range', () => {
    const project = makeBlankProject();
    project.tension.points = [
      { id: 'a', t: 0, v: 1 },
      { id: 'b', t: 60000, v: 9 },
      { id: 'c', t: 120000, v: 1 },
    ];
    const layout = computeLayout(project);
    const poly = sampleTensionCurve(project.tension.points, layout, project.durationMs, 32);
    expect(poly).toHaveLength(1 + 2 * 32);
    expect(poly.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    expect(poly[0].x).toBeCloseTo(timeToX(0, layout, project.durationMs), 6);
    expect(poly[0].y).toBeCloseTo(tensionToY(1, layout), 6);
    const last = poly[poly.length - 1];
    expect(last.x).toBeCloseTo(timeToX(120000, layout, project.durationMs), 6);
    expect(last.y).toBeCloseTo(tensionToY(1, layout), 6);

    // The first half rises monotonically from 1 to 9, the second half falls back.
    const values = poly.map((p) => yToTension(p.y, layout));
    for (let i = 1; i <= 32; i++) {
      expect(values[i]).toBeGreaterThanOrEqual(values[i - 1] - 0.11);
      expect(values[i]).toBeLessThanOrEqual(9.11);
    }
    for (let i = 33; i < values.length; i++) {
      expect(values[i]).toBeLessThanOrEqual(values[i - 1] + 0.11);
      expect(values[i]).toBeGreaterThanOrEqual(0.89);
    }
  });

  it('collapses points that share the same x coordinate', () => {
    const project = makeBlankProject();
    const layout = computeLayout(project);
    const pts = [
      { id: 'a', t: 1000, v: 10 },
      { id: 'b', t: 1000, v: 8 },
    ];
    const d = buildTensionPath(pts, layout, project.durationMs);
    expect(d.startsWith('M ')).toBe(true);
    expect(d).not.toContain('C ');
    expect(sampleTensionCurve(pts, layout, project.durationMs)).toHaveLength(1);
  });

  it('computes distances to a polyline', () => {
    const poly = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    expect(distanceToPolyline(5, 3, poly)).toBe(3);
    expect(distanceToPolyline(-4, 3, poly)).toBe(5);
    expect(distanceToPolyline(14, 0, poly)).toBe(4);
    expect(distanceToPolyline(1, 2, [])).toBe(Infinity);
    expect(distanceToPolyline(3, 4, [{ x: 0, y: 0 }])).toBe(5);
  });
});
