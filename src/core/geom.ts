/** Small 2D geometry kit. Points are plain [x, y] tuples so they serialise to FOLD unchanged. */

export type Vec = readonly [number, number];

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
export const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s];
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Vec, b: Vec): number => a[0] * b[1] - a[1] * b[0];
export const len = (a: Vec): number => Math.hypot(a[0], a[1]);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const unit = (a: Vec): Vec => {
  const l = len(a);
  return l === 0 ? [0, 0] : [a[0] / l, a[1] / l];
};
export const perp = (a: Vec): Vec => [-a[1], a[0]];
export const angleOf = (a: Vec): number => Math.atan2(a[1], a[0]);

/** Angle in [0, 2π). */
export function normAngle(a: number): number {
  const t = a % (2 * Math.PI);
  return t < 0 ? t + 2 * Math.PI : t;
}

/** Signed area of a polygon (positive when counter-clockwise). */
export function signedArea(poly: readonly Vec[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Vec;
    const b = poly[(i + 1) % poly.length] as Vec;
    s += a[0] * b[1] - a[1] * b[0];
  }
  return s / 2;
}

export function centroid(poly: readonly Vec[]): Vec {
  let cx = 0;
  let cy = 0;
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as Vec;
    const q = poly[(i + 1) % poly.length] as Vec;
    const w = p[0] * q[1] - q[0] * p[1];
    a += w;
    cx += (p[0] + q[0]) * w;
    cy += (p[1] + q[1]) * w;
  }
  if (Math.abs(a) < 1e-300) {
    let sx = 0;
    let sy = 0;
    for (const p of poly) {
      sx += p[0];
      sy += p[1];
    }
    return [sx / poly.length, sy / poly.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/** Distance from p to segment ab, and the parameter of the closest point. */
export function pointSegment(p: Vec, a: Vec, b: Vec): { d: number; t: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 === 0) return { d: dist(p, a), t: 0 };
  const t = dot(sub(p, a), ab) / l2;
  const tc = Math.max(0, Math.min(1, t));
  return { d: dist(p, lerp(a, b, tc)), t };
}

/**
 * Point-in-polygon by winding number. Points on the boundary give an
 * unspecified answer, so callers only ask about points well inside a region.
 */
export function insidePolygon(p: Vec, poly: readonly Vec[]): boolean {
  let wn = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Vec;
    const b = poly[(i + 1) % poly.length] as Vec;
    if (a[1] <= p[1]) {
      if (b[1] > p[1] && cross(sub(b, a), sub(p, a)) > 0) wn++;
    } else if (b[1] <= p[1] && cross(sub(b, a), sub(p, a)) < 0) wn--;
  }
  return wn !== 0;
}

/**
 * A point strictly inside a simple polygon (counter-clockwise or not): the
 * centroid of the fattest ear, which is robust for thin and non-convex shapes.
 */
export function interiorPoint(poly: readonly Vec[]): Vec {
  const pts = signedArea(poly) < 0 ? [...poly].reverse() : [...poly];
  const n = pts.length;
  if (n === 3) return centroid(pts);
  const c = centroid(pts);
  if (insidePolygon(c, pts) && minEdgeDistance(c, pts) > 1e-9 * bboxSize(pts)) return c;
  // Ear clipping: the triangle with the best inradius-like quality wins.
  let best: Vec = c;
  let bestScore = -Infinity;
  const idx = pts.map((_, i) => i);
  let guard = 0;
  while (idx.length > 2 && guard++ < 4 * n) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length] as number;
      const ib = idx[k] as number;
      const ic = idx[(k + 1) % idx.length] as number;
      const a = pts[ia] as Vec;
      const b = pts[ib] as Vec;
      const cc = pts[ic] as Vec;
      const area = cross(sub(b, a), sub(cc, a)) / 2;
      if (area <= 0) continue;
      let ear = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (inTriangle(pts[j] as Vec, a, b, cc)) {
          ear = false;
          break;
        }
      }
      if (!ear) continue;
      const per = dist(a, b) + dist(b, cc) + dist(cc, a);
      const score = area / per;
      if (score > bestScore) {
        bestScore = score;
        best = [(a[0] + b[0] + cc[0]) / 3, (a[1] + b[1] + cc[1]) / 3];
      }
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  return best;
}

function inTriangle(p: Vec, a: Vec, b: Vec, c: Vec): boolean {
  const d1 = cross(sub(b, a), sub(p, a));
  const d2 = cross(sub(c, b), sub(p, b));
  const d3 = cross(sub(a, c), sub(p, c));
  return d1 >= 0 && d2 >= 0 && d3 >= 0;
}

function minEdgeDistance(p: Vec, poly: readonly Vec[]): number {
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) {
    m = Math.min(m, pointSegment(p, poly[i] as Vec, poly[(i + 1) % poly.length] as Vec).d);
  }
  return m;
}

export function bboxSize(pts: readonly Vec[]): number {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p[0]);
    y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  }
  return Math.max(x1 - x0, y1 - y0);
}

/** Triangulate a simple polygon (indices into poly) by ear clipping. */
export function triangulate(poly: readonly Vec[]): [number, number, number][] {
  const ccw = signedArea(poly) >= 0;
  const idx = poly.map((_, i) => i);
  if (!ccw) idx.reverse();
  const tris: [number, number, number][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 10 * poly.length) {
    let clipped = false;
    let bestK = -1;
    let bestScore = -Infinity;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length] as number;
      const ib = idx[k] as number;
      const ic = idx[(k + 1) % idx.length] as number;
      const a = poly[ia] as Vec;
      const b = poly[ib] as Vec;
      const c = poly[ic] as Vec;
      const area = cross(sub(b, a), sub(c, a));
      if (area <= 1e-14 * (dist(a, b) + dist(b, c)) ** 2) continue;
      let ear = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        const pj = poly[j] as Vec;
        if (inTriangle(pj, a, b, c) && dist(pj, a) > 0 && dist(pj, b) > 0 && dist(pj, c) > 0) {
          ear = false;
          break;
        }
      }
      if (!ear) continue;
      // Prefer well-shaped ears: the smallest angle of the ear, largest first.
      const score = minAngle(a, b, c);
      if (score > bestScore) {
        bestScore = score;
        bestK = k;
      }
    }
    if (bestK >= 0) {
      const k = bestK;
      tris.push([
        idx[(k + idx.length - 1) % idx.length] as number,
        idx[k] as number,
        idx[(k + 1) % idx.length] as number,
      ]);
      idx.splice(k, 1);
      clipped = true;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push([idx[0] as number, idx[1] as number, idx[2] as number]);
  return tris;
}

function minAngle(a: Vec, b: Vec, c: Vec): number {
  const ang = (p: Vec, q: Vec, r: Vec): number => {
    const u = sub(q, p);
    const v = sub(r, p);
    return Math.abs(Math.atan2(cross(u, v), dot(u, v)));
  };
  return Math.min(ang(a, b, c), ang(b, c, a), ang(c, a, b));
}

/** Reflection across the line through a and b, as an affine map [a, b, c, d, e, f]: x' = a x + b y + e, y' = c x + d y + f. */
export type Affine = readonly [number, number, number, number, number, number];
export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export function reflection(p: Vec, q: Vec): Affine {
  const [ux, uy] = unit(sub(q, p));
  const a = ux * ux - uy * uy;
  const b = 2 * ux * uy;
  const c = b;
  const d = -a;
  // x' = R (x - p) + p
  const e = p[0] - (a * p[0] + b * p[1]);
  const f = p[1] - (c * p[0] + d * p[1]);
  return [a, b, c, d, e, f];
}

/** compose(m, n) applies n first, then m. */
export function compose(m: Affine, n: Affine): Affine {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[0] * n[4] + m[1] * n[5] + m[4],
    m[2] * n[4] + m[3] * n[5] + m[5],
  ];
}

export const apply = (m: Affine, p: Vec): Vec => [
  m[0] * p[0] + m[1] * p[1] + m[4],
  m[2] * p[0] + m[3] * p[1] + m[5],
];
export const determinant = (m: Affine): number => m[0] * m[3] - m[1] * m[2];
