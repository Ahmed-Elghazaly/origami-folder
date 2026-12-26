/**
 * Editing a crease pattern: adding lines, erasing and flipping creases, with
 * undo, and snapping the pointer to the places a folder would aim for.
 */
import { compact, fromLines, toLines, type Assignment, type CreasePattern, type Line } from './cp.ts';
import { dist, pointSegment, sub, cross, type Vec } from './geom.ts';

/** Merge tolerance for edited patterns (coordinates on the unit sheet). */
export const EDIT_EPS = 1e-9;

export function rebuild(lines: Line[]): CreasePattern {
  return fromLines(lines, EDIT_EPS);
}

/** Add a line; where it lies over an existing crease, the new assignment wins. */
export function addLine(cp: CreasePattern, a: Vec, b: Vec, assignment: Assignment): CreasePattern {
  if (dist(a, b) < 1e-7) return cp;
  return rebuild([...toLines(cp), { a, b, assignment }]);
}

export function eraseEdge(cp: CreasePattern, k: number): CreasePattern {
  if (cp.assignments[k] === 'B') return cp;
  return rebuild(toLines(cp).filter((_, i) => i !== k));
}

export function setAssignment(cp: CreasePattern, k: number, a: Assignment): CreasePattern {
  if (cp.assignments[k] === 'B' || cp.assignments[k] === a) return cp;
  const lines = toLines(cp);
  (lines[k] as Line).assignment = a;
  return rebuild(lines);
}

/** M ↔ V; unassigned and flat lines become mountains. */
export function flipEdge(cp: CreasePattern, k: number): CreasePattern {
  const a = cp.assignments[k];
  if (a === 'B' || a === undefined) return cp;
  return setAssignment(cp, k, a === 'M' ? 'V' : 'M');
}

/** Mirror every mountain and valley (the same pattern seen from the back). */
export function flipAll(cp: CreasePattern): CreasePattern {
  return {
    ...compact(cp),
    assignments: cp.assignments.map((a) => (a === 'M' ? 'V' : a === 'V' ? 'M' : a)),
  };
}

export function nearestEdge(cp: CreasePattern, p: Vec, radius: number, includeBoundary = false): number {
  let best = -1;
  let bestD = radius;
  cp.edges.forEach(([u, v], k) => {
    if (!includeBoundary && cp.assignments[k] === 'B') return;
    const { d, t } = pointSegment(p, cp.vertices[u] as Vec, cp.vertices[v] as Vec);
    if (t < -0.02 || t > 1.02) return;
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  });
  return best;
}

export function nearestVertex(cp: CreasePattern, p: Vec, radius: number): number {
  let best = -1;
  let bestD = radius;
  cp.vertices.forEach((q, i) => {
    const d = dist(p, q);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export type SnapKind = 'vertex' | 'grid' | 'midpoint' | 'intersection' | 'edge' | 'free';

export interface Snap {
  p: Vec;
  kind: SnapKind;
}

export interface SnapOptions {
  /** Grid divisions of the unit sheet (0 for none). */
  grid: number;
  radius: number;
  /** Snap the direction from `from` to multiples of 22.5°. */
  from?: Vec;
}

/** Is p inside (or on) the paper outline? */
function onPaper(cp: CreasePattern, p: Vec): boolean {
  // Winding test against boundary edges.
  let wn = 0;
  cp.edges.forEach(([u, v], k) => {
    if (cp.assignments[k] !== 'B') return;
    const a = cp.vertices[u] as Vec;
    const b = cp.vertices[v] as Vec;
    const c = cross(sub(b, a), sub(p, a));
    if (a[1] <= p[1]) {
      if (b[1] > p[1] && c > 0) wn++;
    } else if (b[1] <= p[1] && c < 0) wn--;
  });
  return wn !== 0 || nearestEdge(cp, p, 1e-9, true) >= 0;
}

/** Where a click at p should land. */
export function snap(cp: CreasePattern, p: Vec, opts: SnapOptions): Snap {
  const r = opts.radius;
  const cands: Snap[] = [];
  const v = nearestVertex(cp, p, r);
  if (v >= 0) cands.push({ p: cp.vertices[v] as Vec, kind: 'vertex' });
  if (opts.grid > 0) {
    const g = opts.grid;
    const q: Vec = [Math.round(p[0] * g) / g, Math.round(p[1] * g) / g];
    if (dist(p, q) < r && onPaper(cp, q)) cands.push({ p: q, kind: 'grid' });
  }
  cp.edges.forEach(([u, w]) => {
    const a = cp.vertices[u] as Vec;
    const b = cp.vertices[w] as Vec;
    const m: Vec = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (dist(p, m) < r * 0.8) cands.push({ p: m, kind: 'midpoint' });
  });
  // Direction snapping (22.5° steps) from the start of a line, to the nearest crossing with an existing line.
  if (opts.from) {
    const f = opts.from;
    const ang = Math.atan2(p[1] - f[1], p[0] - f[0]);
    const step = Math.PI / 8;
    const sa = Math.round(ang / step) * step;
    const dir: Vec = [Math.cos(sa), Math.sin(sa)];
    const along = (p[0] - f[0]) * dir[0] + (p[1] - f[1]) * dir[1];
    const proj: Vec = [f[0] + dir[0] * along, f[1] + dir[1] * along];
    if (dist(proj, p) < r) {
      // Crossings of that ray with existing edges near the pointer.
      cp.edges.forEach(([u, w]) => {
        const a = cp.vertices[u] as Vec;
        const b = cp.vertices[w] as Vec;
        const e = sub(b, a);
        const den = cross(dir, e);
        if (Math.abs(den) < 1e-12) return;
        const t = cross(sub(a, f), e) / den;
        const s = cross(sub(a, f), dir) / den;
        if (t <= 1e-9 || s < -1e-9 || s > 1 + 1e-9) return;
        const x: Vec = [f[0] + dir[0] * t, f[1] + dir[1] * t];
        if (dist(x, p) < r) cands.push({ p: x, kind: 'intersection' });
      });
    }
  }
  if (cands.length) {
    const rank: Record<SnapKind, number> = {
      vertex: 0,
      intersection: 0.3,
      grid: 0.5,
      midpoint: 0.7,
      edge: 1,
      free: 2,
    };
    cands.sort((x, y) => dist(x.p, p) + rank[x.kind] * r * 0.25 - (dist(y.p, p) + rank[y.kind] * r * 0.25));
    return cands[0] as Snap;
  }
  const e = nearestEdge(cp, p, r * 0.6, true);
  if (e >= 0) {
    const [u, w] = cp.edges[e] as [number, number];
    const a = cp.vertices[u] as Vec;
    const b = cp.vertices[w] as Vec;
    const { t } = pointSegment(p, a, b);
    const tc = Math.max(0, Math.min(1, t));
    return { p: [a[0] + (b[0] - a[0]) * tc, a[1] + (b[1] - a[1]) * tc], kind: 'edge' };
  }
  return { p, kind: 'free' };
}

/** A bounded undo history of patterns. */
export class History {
  private past: CreasePattern[] = [];
  private future: CreasePattern[] = [];
  current: CreasePattern;
  constructor(cp: CreasePattern) {
    this.current = cp;
  }
  push(cp: CreasePattern): void {
    if (cp === this.current) return;
    this.past.push(this.current);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.current = cp;
  }
  undo(): boolean {
    const p = this.past.pop();
    if (!p) return false;
    this.future.push(this.current);
    this.current = p;
    return true;
  }
  redo(): boolean {
    const f = this.future.pop();
    if (!f) return false;
    this.past.push(this.current);
    this.current = f;
    return true;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
}
