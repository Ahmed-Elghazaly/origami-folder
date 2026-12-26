/**
 * From a solved layer order to what you see: the stack of faces in every
 * cell of the folded shape, and a small set of faces that explains a failure.
 */
import { pairKey, type ConstraintSystem } from './constraints.ts';
import type { Overlap } from './overlap.ts';
import { satisfiable } from './solver.ts';

/** Is face a above face b? (Only meaningful for faces that overlap.) */
export function above(sys: ConstraintSystem, values: Uint8Array, a: number, b: number): boolean {
  const vi = sys.pairIndex.get(pairKey(a, b, sys.faceCount));
  if (vi === undefined) return false;
  const v = values[vi] as number;
  const loAbove = v === 1;
  return a < b ? loAbove : !loAbove;
}

/** For each cell, its faces from bottom to top. */
export function cellStacks(ov: Overlap, sys: ConstraintSystem, values: Uint8Array): number[][] {
  return ov.cellFaces.map((fs) => {
    // Faces in a cell are totally ordered by a valid state; rank = faces below.
    const rank = fs.map((f) => fs.filter((g) => g !== f && above(sys, values, f, g)).length);
    return fs
      .map((f, i) => ({ f, r: rank[i] as number }))
      .sort((x, y) => x.r - y.r)
      .map((x) => x.f);
  });
}

/** The subsystem on a subset of faces: only pairs and constraints entirely inside it. */
export function restrict(sys: ConstraintSystem, keep: Uint8Array): ConstraintSystem {
  const pairIndex = new Map<number, number>();
  const pairs: [number, number][] = [];
  const oldToNew = new Map<number, number>();
  sys.pairs.forEach(([a, b], i) => {
    if (!keep[a] || !keep[b]) return;
    oldToNew.set(i, pairs.length);
    pairIndex.set(pairKey(a, b, sys.faceCount), pairs.length);
    pairs.push([a, b]);
  });
  const constraints = sys.constraints.filter((c) => c.faces.every((f) => keep[f]));
  const fixed = new Map<number, { value: 0 | 1 | 2; edge: number }>();
  for (const [v, f] of sys.fixed) {
    const nv = oldToNew.get(v);
    if (nv !== undefined) fixed.set(nv, f);
  }
  const counts = [0, 0, 0, 0];
  for (const c of constraints) (counts[c.kind] as number)++;
  return { pairs, pairIndex, constraints, fixed, counts, edgeCounts: counts, faceCount: sys.faceCount };
}

export interface Explanation {
  /** Faces that cannot be stacked among themselves, whatever the rest of the paper does. */
  faces: number[];
  /** True when every face in the set is needed (removing any one makes it stackable). */
  minimal: boolean;
}

/**
 * Shrink the set of faces while it still can't be stacked: a certificate the
 * size of the problem, not the size of the paper. Deletion is greedy, so the
 * set is minimal (no face can be dropped), not necessarily the smallest.
 */
export function explainFailure(sys: ConstraintSystem, budgetMs = 4000): Explanation | null {
  const deadline = performance.now() + budgetMs;
  const n = sys.faceCount;
  const keep = new Uint8Array(n);
  // Start from faces that take part in anything.
  for (const [a, b] of sys.pairs) {
    keep[a] = 1;
    keep[b] = 1;
  }
  if (satisfiable(restrict(sys, keep), Math.max(1, deadline - performance.now())) !== false) return null;
  // Drop big chunks first, then single faces. Satisfiability is monotone (fewer faces,
  // fewer constraints), so one pass at chunk size 1 leaves a minimal set.
  let current = [...keep.keys()].filter((f) => keep[f]);
  let minimal = true;
  for (
    let chunk = Math.max(1, Math.floor(current.length / 2));
    ;
    chunk = Math.max(1, Math.floor(chunk / 2))
  ) {
    for (let s = 0; s < current.length;) {
      if (performance.now() > deadline) {
        minimal = false;
        break;
      }
      const drop = new Set(current.slice(s, s + chunk));
      const trial = new Uint8Array(n);
      for (const f of current) if (!drop.has(f)) trial[f] = 1;
      if (satisfiable(restrict(sys, trial), Math.max(1, deadline - performance.now())) === false) {
        current = current.filter((f) => !drop.has(f));
      } else s += chunk;
    }
    if (!minimal || chunk === 1) break;
  }
  return { faces: current.sort((a, b) => a - b), minimal };
}
