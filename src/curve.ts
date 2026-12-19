import { tensionToY, timeToX, type Layout } from './layout';
import type { TensionPoint } from './types';

export interface XY {
  x: number;
  y: number;
}

function pointsToXY(points: TensionPoint[], layout: Layout, durationMs: number): XY[] {
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const out: XY[] = [];
  for (const p of sorted) {
    const x = timeToX(p.t, layout, durationMs);
    const y = tensionToY(p.v, layout);
    if (out.length > 0 && Math.abs(out[out.length - 1].x - x) < 1e-6) {
      out[out.length - 1] = { x, y };
    } else {
      out.push({ x, y });
    }
  }
  return out;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Fritsch–Carlson / PCHIP slopes for strictly increasing x. */
function monotoneSlopes(xs: number[], ys: number[]): number[] {
  const n = xs.length;
  if (n < 2) return new Array(n).fill(0);
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i]);
    d.push((ys[i + 1] - ys[i]) / h[i]);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return m;
}

/** Smooth monotone cubic path (SVG cubic Béziers) through tension control points. */
export function buildTensionPath(points: TensionPoint[], layout: Layout, durationMs: number): string {
  const pts = pointsToXY(points, layout, durationMs);
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    return `M ${round2(pts[0].x)} ${round2(pts[0].y)}`;
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const m = monotoneSlopes(xs, ys);
  let path = `M ${round2(xs[0])} ${round2(ys[0])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const h = xs[i + 1] - xs[i];
    const c1x = xs[i] + h / 3;
    const c1y = ys[i] + (m[i] * h) / 3;
    const c2x = xs[i + 1] - h / 3;
    const c2y = ys[i + 1] - (m[i + 1] * h) / 3;
    path += ` C ${round2(c1x)} ${round2(c1y)}, ${round2(c2x)} ${round2(c2y)}, ${round2(xs[i + 1])} ${round2(ys[i + 1])}`;
  }
  return path;
}

/** Polyline approximation used for curve hit-testing (double-click to add a point). */
export function sampleTensionCurve(
  points: TensionPoint[],
  layout: Layout,
  durationMs: number,
  samplesPerSegment = 24,
): XY[] {
  const pts = pointsToXY(points, layout, durationMs);
  if (pts.length <= 1) return pts;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const m = monotoneSlopes(xs, ys);
  const out: XY[] = [{ ...pts[0] }];
  for (let i = 0; i < pts.length - 1; i++) {
    const h = xs[i + 1] - xs[i];
    for (let s = 1; s <= samplesPerSegment; s++) {
      const u = s / samplesPerSegment;
      const u2 = u * u;
      const u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + u;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;
      out.push({
        x: xs[i] + h * u,
        y: h00 * ys[i] + h10 * h * m[i] + h01 * ys[i + 1] + h11 * h * m[i + 1],
      });
    }
  }
  return out;
}

export function distanceToPolyline(px: number, py: number, poly: XY[]): number {
  if (poly.length === 0) return Infinity;
  if (poly.length === 1) return Math.hypot(px - poly[0].x, py - poly[0].y);
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - a.x) * dx + (py - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
    if (dist < best) best = dist;
  }
  return best;
}
