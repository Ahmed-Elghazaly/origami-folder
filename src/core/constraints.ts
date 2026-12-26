/**
 * Layer-order constraints for a flat folded state.
 *
 * One variable per pair of faces that overlap: which is on top. The rules a
 * valid stacking must obey are the standard ones (Demaine & O'Rourke,
 * Geometric Folding Algorithms ch. 12; Akitaya et al. 2016; Ku's Flat-Folder):
 *
 *  - crease: across a mountain or valley crease the order is fixed.
 *  - taco-taco: two creases folded onto the same line, opening the same way,
 *    must nest or sit apart, never interleave.
 *  - taco-tortilla: a face lying across a folded crease can't go between the
 *    two layers of that crease.
 *  - tortilla-tortilla: two flat (unfolded) seams that land on each other
 *    keep the layers on one side in the same order as on the other.
 *  - transitivity: three faces that share a point can't form a cycle.
 */
import { type Assignment, type Graph } from './cp.ts';
import type { FoldedGeometry } from './fold.ts';
import type { Overlap } from './overlap.ts';

export const Kind = { TacoTaco: 0, TacoTortilla: 1, TortillaTortilla: 2, Transitivity: 3 } as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export const KIND_NAMES = ['taco-taco', 'taco-tortilla', 'tortilla-tortilla', 'transitivity'] as const;

export interface Constraint {
  kind: Kind;
  /** Faces in the constraint's own order (see `pairsOf`). */
  faces: number[];
}

/**
 * The ordered face pairs a constraint talks about. A pair's value is 1 when
 * the first face is above the second and 2 when it is below.
 */
export function pairsOf(c: Constraint): [number, number][] {
  const f = c.faces;
  const [a, b, x, y] = f as [number, number, number, number];
  switch (c.kind) {
    case Kind.TacoTaco:
      return [
        [a, b],
        [x, y],
        [a, x],
        [a, y],
        [b, x],
        [b, y],
      ];
    case Kind.TacoTortilla: // faces A, B (the taco) and C (the tortilla)
      return [
        [a, x],
        [b, x],
      ];
    case Kind.TortillaTortilla: // A|B seam on C|D seam, A with C on one side, B with D on the other
      return [
        [a, x],
        [b, y],
      ];
    case Kind.Transitivity:
      return [
        [a, b],
        [b, x],
        [x, a],
      ];
  }
}

/** Which full assignments of a constraint's pairs are allowed. */
export function allowed(kind: Kind, vals: readonly number[]): boolean {
  switch (kind) {
    case Kind.TacoTortilla:
    case Kind.TortillaTortilla:
      return vals[0] === vals[1];
    case Kind.Transitivity:
      return !(vals[0] === vals[1] && vals[1] === vals[2]);
    case Kind.TacoTaco: {
      // Must come from a total order of A, B, C, D (indices 0..3) in which
      // {A, B} and {C, D} don't interleave.
      const above = (i: number, j: number): boolean | null => {
        const map: Record<string, [number, boolean]> = {
          '0,1': [0, true],
          '1,0': [0, false],
          '2,3': [1, true],
          '3,2': [1, false],
          '0,2': [2, true],
          '2,0': [2, false],
          '0,3': [3, true],
          '3,0': [3, false],
          '1,2': [4, true],
          '2,1': [4, false],
          '1,3': [5, true],
          '3,1': [5, false],
        };
        const m = map[`${i},${j}`];
        if (!m) return null;
        const v = vals[m[0]];
        return m[1] ? v === 1 : v === 2;
      };
      // Rank of each face = number of faces it is above; a total order gives ranks 0..3.
      const rank = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].filter((j) => j !== i && above(i, j)).length);
      if (new Set(rank).size !== 4) return false; // cyclic
      const order = [0, 1, 2, 3].sort((p, q) => (rank[p] as number) - (rank[q] as number));
      const pat = order.map((i) => (i < 2 ? 'a' : 'c')).join('');
      return pat !== 'acac' && pat !== 'caca';
    }
  }
}

export interface ConstraintSystem {
  /** Variables: face pairs [lo, hi] with lo < hi. */
  pairs: [number, number][];
  pairIndex: Map<number, number>;
  constraints: Constraint[];
  /** Fixed orders from creases: variable → 1 (lo above hi) or 2; 0 when two creases between the same faces disagree. */
  fixed: Map<number, { value: 0 | 1 | 2; edge: number }>;
  counts: number[];
  /**
   * Counts the way Flat-Folder reports them: once per pair of overlapping
   * edges (or edge and face), so a constraint reached through two edges
   * between the same faces counts twice. Only for comparing with its tables.
   */
  edgeCounts: number[];
  faceCount: number;
}

export const pairKey = (a: number, b: number, n: number): number => (a < b ? a * n + b : b * n + a);

/**
 * How an edge-against-edge overlap is classified. `local` (the default and the
 * textbook rule) looks at which side of the shared line each face lies on.
 * `global` reproduces Flat-Folder's rule, which asks whether the faces overlap
 * anywhere in the model; it exists so the benchmark can show that this rule
 * accounts for every difference in constraint counts.
 */
export type EdgeRule = 'local' | 'global';

export function buildConstraints(
  g: Graph,
  fold: FoldedGeometry,
  ov: Overlap,
  edgeRule: EdgeRule = 'local',
): ConstraintSystem {
  const nf = g.faces.length;
  const pairIndex = new Map<number, number>();
  const pairs: [number, number][] = [];
  for (const fs of ov.cellFaces) {
    for (let i = 0; i < fs.length; i++) {
      for (let j = i + 1; j < fs.length; j++) {
        const a = fs[i] as number;
        const b = fs[j] as number;
        const k = pairKey(a, b, nf);
        if (!pairIndex.has(k)) {
          pairIndex.set(k, pairs.length);
          pairs.push(a < b ? [a, b] : [b, a]);
        }
      }
    }
  }
  const has = (a: number, b: number): boolean => pairIndex.has(pairKey(a, b, nf));
  const constraints: Constraint[] = [];
  const seen = new Set<string>();
  const push = (kind: Kind, faces: number[]): void => {
    const c: Constraint = { kind, faces };
    for (const [x, y] of pairsOf(c)) if (x === y || !has(x, y)) return;
    const key = `${kind}:${canonical(kind, faces).join(',')}`;
    if (seen.has(key)) return;
    seen.add(key);
    constraints.push(c);
  };
  const counts = [0, 0, 0, 0];
  const edgeCounts = [0, 0, 0, 0];
  const edgeSeen = new Set<string>();
  // Count a constraint once per (edge, edge) or (edge, face) occurrence.
  const tally = (kind: Kind, faces: number[], key: string): void => {
    const c: Constraint = { kind, faces };
    for (const [x, y] of pairsOf(c)) if (x === y || !has(x, y)) return;
    if (edgeSeen.has(key)) return;
    edgeSeen.add(key);
    (edgeCounts[kind] as number)++;
  };
  const cellSets = ov.cellFaces.map((fs) => new Set(fs));
  for (const s of ov.segments) {
    const L = s.left >= 0 ? (cellSets[s.left] as Set<number>) : new Set<number>();
    const R = s.right >= 0 ? (cellSets[s.right] as Set<number>) : new Set<number>();
    // Each edge on this segment, as (face on left, face on right) or a taco.
    interface Side {
      edge: number;
      taco: boolean;
      side: 'L' | 'R';
      faces: [number, number];
    }
    const sides: Side[] = [];
    for (const e of s.edges) {
      const [fa, fb] = g.edgeFaces[e] as [number, number];
      if (fa < 0 || fb < 0) continue;
      const aL = L.has(fa);
      const bL = L.has(fb);
      const aR = R.has(fa);
      const bR = R.has(fb);
      if (aL && bL) sides.push({ edge: e, taco: true, side: 'L', faces: [fa, fb] });
      else if (aR && bR) sides.push({ edge: e, taco: true, side: 'R', faces: [fa, fb] });
      else if (aL && bR) sides.push({ edge: e, taco: false, side: 'L', faces: [fa, fb] });
      else if (aR && bL) sides.push({ edge: e, taco: false, side: 'L', faces: [fb, fa] });
    }
    // Edge against edge.
    for (let i = 0; i < sides.length; i++) {
      for (let j = i + 1; j < sides.length; j++) {
        const p = sides[i] as Side;
        const q = sides[j] as Side;
        if (new Set([...p.faces, ...q.faces]).size !== 4) continue;
        const ek = p.edge < q.edge ? `${p.edge}:${q.edge}` : `${q.edge}:${p.edge}`;
        const pushE = (kind: Kind, faces: number[]): void => {
          tally(kind, faces, `e${ek}`);
          push(kind, faces);
        };
        if (edgeRule === 'global') {
          globalEdgeRule(p.faces, q.faces, has, pushE);
          continue;
        }
        if (p.taco && q.taco) {
          if (p.side === q.side) pushE(Kind.TacoTaco, [...p.faces, ...q.faces]);
        } else if (p.taco !== q.taco) {
          const t = p.taco ? p : q;
          const w = p.taco ? q : p; // w.faces = [left, right]
          const g3 = t.side === 'L' ? w.faces[0] : w.faces[1];
          pushE(Kind.TacoTortilla, [t.faces[0], t.faces[1], g3]);
        } else {
          // Both seams: left faces together, right faces together.
          pushE(Kind.TortillaTortilla, [p.faces[0], p.faces[1], q.faces[0], q.faces[1]]);
        }
      }
    }
    // Edge against a face lying across it.
    if (s.left >= 0 && s.right >= 0) {
      const across = [...L].filter((x) => R.has(x));
      for (const sd of sides) {
        for (const c of across) {
          if (c === sd.faces[0] || c === sd.faces[1]) continue;
          const taco = edgeRule === 'global' ? has(sd.faces[0], sd.faces[1]) : sd.taco;
          const kind = taco ? Kind.TacoTortilla : Kind.TortillaTortilla;
          const faces = taco ? [sd.faces[0], sd.faces[1], c] : [sd.faces[0], sd.faces[1], c, c];
          tally(kind, faces, `f${sd.edge}:${c}`);
          push(kind, faces);
        }
      }
    }
  }
  // Transitivity: every triple of faces that share a cell. (All three pairs
  // share that cell, so they are variables; a numeric key keeps this fast.)
  const triples = new Set<number>();
  for (const fs of ov.cellFaces) {
    const sorted = [...fs].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        for (let k = j + 1; k < sorted.length; k++) {
          const a = sorted[i] as number;
          const b = sorted[j] as number;
          const c = sorted[k] as number;
          const key = (a * nf + b) * nf + c;
          if (triples.has(key)) continue;
          triples.add(key);
          constraints.push({ kind: Kind.Transitivity, faces: [a, b, c] });
        }
      }
    }
  }
  for (const c of constraints) (counts[c.kind] as number)++;
  edgeCounts[Kind.Transitivity] = counts[Kind.Transitivity] as number;
  // Crease orders.
  const fixed = new Map<number, { value: 0 | 1 | 2; edge: number }>();
  g.edges.forEach((_, e) => {
    const a = g.assignments[e] as Assignment;
    if (a !== 'M' && a !== 'V') return;
    const [x, y] = g.edgeFaces[e] as [number, number];
    if (x < 0 || y < 0 || x === y) return;
    const vi = pairIndex.get(pairKey(x, y, nf));
    if (vi === undefined) return;
    // Seen from above, with x showing its front: a valley puts y on top.
    const yAbove = (a === 'V') !== (fold.faceFlip[x] as boolean);
    const lo = Math.min(x, y);
    const loAbove = lo === y ? yAbove : !yAbove;
    const value: 1 | 2 = loAbove ? 1 : 2;
    const prev = fixed.get(vi);
    if (prev && prev.value !== value)
      fixed.set(vi, { value: 0, edge: e }); // two creases disagree
    else if (!prev) fixed.set(vi, { value, edge: e });
  });
  return { pairs, pairIndex, constraints, fixed, counts, edgeCounts, faceCount: nf };
}

/** Flat-Folder's classification (src/conversion.js, ExE_fill_BT), by global overlap. */
function globalEdgeRule(
  e1: [number, number],
  e2: [number, number],
  has: (a: number, b: number) => boolean,
  push: (kind: Kind, faces: number[]) => void,
): void {
  const [f1, f2] = e1;
  const [f3, f4] = e2;
  const choice = ((has(f1, f2) ? 1 : 0) << 2) | ((has(f1, f3) ? 1 : 0) << 1) | (has(f1, f4) ? 1 : 0);
  switch (choice) {
    case 0:
      push(Kind.TacoTortilla, [f3, f4, f2]);
      return;
    case 1:
      push(Kind.TortillaTortilla, [f1, f2, f4, f3]);
      return;
    case 2:
      push(Kind.TortillaTortilla, [f1, f2, f3, f4]);
      return;
    case 3:
      push(Kind.TacoTortilla, [f3, f4, f1]);
      return;
    case 5:
      push(Kind.TacoTortilla, [f1, f2, f4]);
      return;
    case 6:
      push(Kind.TacoTortilla, [f1, f2, f3]);
      return;
    case 7:
      push(Kind.TacoTaco, [f1, f2, f3, f4]);
      return;
    default:
      return;
  }
}

/** A key that identifies a constraint regardless of how its symmetric parts were listed. */
function canonical(kind: Kind, f: number[]): number[] {
  const [a, b, c, d] = f as [number, number, number, number];
  switch (kind) {
    case Kind.TacoTaco: {
      const p = a < b ? [a, b] : [b, a];
      const q = c < d ? [c, d] : [d, c];
      return (p[0] as number) < (q[0] as number) ? [...p, ...q] : [...q, ...p];
    }
    case Kind.TacoTortilla:
      return a < b ? [a, b, c] : [b, a, c];
    case Kind.TortillaTortilla: {
      // (A,B,C,D) ≡ (B,A,D,C) ≡ (C,D,A,B) ≡ (D,C,B,A)
      const opts = [
        [a, b, c, d],
        [b, a, d, c],
        [c, d, a, b],
        [d, c, b, a],
      ];
      opts.sort((x, y) => x.join(',').localeCompare(y.join(',')));
      return opts[0] as number[];
    }
    case Kind.Transitivity:
      return [a, b, c].sort((x, y) => x - y);
  }
}
