import { fromLines, squarePaper, type Assignment, type CreasePattern } from '../src/core/cp.ts';
import type { Vec } from '../src/core/geom.ts';
import { toBoundary } from '../src/core/patterns.ts';

/** Deterministic pseudo-random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rad = (d: number): number => (d * Math.PI) / 180;

/** Random sector angles (radians) for a vertex of degree 2n that satisfy Kawasaki. */
export function kawasakiSectors(n: number, r: () => number, quantum = 0): number[] {
  const half = (count: number): number[] => {
    // count positive parts summing to π, optionally on a grid of `quantum` radians
    if (quantum > 0) {
      const units = Math.round(Math.PI / quantum);
      const cuts = new Set<number>();
      while (cuts.size < count - 1) cuts.add(1 + Math.floor(r() * (units - 1)));
      const s = [0, ...[...cuts].sort((a, b) => a - b), units];
      return s.slice(1).map((x, i) => (x - (s[i] as number)) * quantum);
    }
    const w = Array.from({ length: count }, () => 0.2 + r());
    const sum = w.reduce((a, b) => a + b, 0);
    return w.map((x) => (x / sum) * Math.PI);
  };
  const odd = half(n);
  const even = half(n);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(odd[i] as number, even[i] as number);
  return out;
}

/** A single interior vertex at the centre of a square with the given sectors and assignments. */
export function vertexPattern(
  sectors: readonly number[],
  asg: readonly Assignment[],
  start = 0.1,
): CreasePattern {
  const c: Vec = [0.5, 0.5];
  let a = start;
  const lines = [...squarePaper()];
  sectors.forEach((s, i) => {
    lines.push({ a: c, b: toBoundary(c, a), assignment: asg[i] as Assignment });
    a += s;
  });
  return fromLines(lines);
}

/**
 * Independent single-vertex test by brute force: cut the cone with a small
 * circle to get a closed 1D chain, fold it onto a line, and try every
 * stacking order of the n segments.
 */
export function bruteForceVertex(sectors: readonly number[], asg: readonly Assignment[]): boolean {
  const n = sectors.length;
  const x: number[] = [0];
  const dir: number[] = [];
  for (let i = 0; i < n; i++) {
    const d = i % 2 === 0 ? 1 : -1;
    dir.push(d);
    x.push((x[i] as number) + d * (sectors[i] as number));
  }
  if (Math.abs(x[n] as number) > 1e-9) return false; // Kawasaki
  const eps = 1e-9;
  const lo = (i: number): number => Math.min(x[i] as number, x[i + 1] as number);
  const hi = (i: number): number => Math.max(x[i] as number, x[i + 1] as number);
  // Crease i joins segment i-1 (mod n) and segment i, at x[i], on side dir[i].
  const prev = (i: number): number => (i - 1 + n) % n;
  const perm = Array.from({ length: n }, (_, i) => i);
  const level = new Array<number>(n).fill(0);
  const valid = (): boolean => {
    perm.forEach((s, l) => (level[s] = l));
    for (let i = 0; i < n; i++) {
      const a = prev(i);
      const b = i;
      // Mountain/valley: segment a faces up when a is even.
      const up = a % 2 === 0;
      const bAbove = (asg[i] === 'V') === up;
      if (bAbove !== (level[b] as number) > (level[a] as number)) return false;
      const lmin = Math.min(level[a] as number, level[b] as number);
      const lmax = Math.max(level[a] as number, level[b] as number);
      const xi = x[i] as number;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const c = prev(j);
        const d = j;
        if (Math.abs((x[j] as number) - xi) < eps && dir[j] === dir[i]) {
          const m1 = Math.min(level[c] as number, level[d] as number);
          const m2 = Math.max(level[c] as number, level[d] as number);
          const inter = (lmin < m1 && m1 < lmax && lmax < m2) || (m1 < lmin && lmin < m2 && m2 < lmax);
          if (inter) return false;
        }
      }
      for (let k = 0; k < n; k++) {
        if (k === a || k === b) continue;
        if (lo(k) + eps < xi && xi < hi(k) - eps) {
          const lk = level[k] as number;
          if (lmin < lk && lk < lmax) return false;
        }
      }
    }
    return true;
  };
  // Heap's algorithm over all permutations.
  const c = new Array<number>(n).fill(0);
  if (valid()) return true;
  let i = 0;
  while (i < n) {
    if ((c[i] as number) < i) {
      const j = i % 2 === 0 ? 0 : (c[i] as number);
      [perm[j], perm[i]] = [perm[i] as number, perm[j] as number];
      if (valid()) return true;
      (c[i] as number)++;
      i = 0;
    } else {
      c[i] = 0;
      i++;
    }
  }
  return false;
}
