/**
 * Bar-and-hinge model of the paper, after Ghassaei, Demaine and Gershenfeld,
 * "Fast, Interactive Origami Simulation using GPU Computation" (7OSME, 2018),
 * with the hinge mechanics of Liu and Paulino, "Nonlinear mechanics of
 * non-rigid origami" (Proc. R. Soc. A, 2017).
 *
 * Faces are triangulated. Every edge is a stiff bar that resists stretching;
 * every crease is a hinge driven towards its target fold angle; every
 * triangulation diagonal (and every flat line) is a stiffer hinge that wants
 * to stay flat. Paper that can fold rigidly folds with no strain; paper that
 * can't shows where it would have to stretch or bend.
 */
import { FOLDED, type Assignment, type Graph } from '../core/cp.ts';
import { triangulate, type Vec } from '../core/geom.ts';

export interface Hinge {
  /** Hinge edge nodes a → b; wing c on the left of a → b in the flat pattern, d on the right. */
  a: number;
  b: number;
  c: number;
  d: number;
  /** Pattern edge this hinge sits on, or −1 for a triangulation diagonal. */
  edge: number;
  /** Fold angle when fully folded: +π valley, −π mountain, 0 flat. */
  full: number;
  /** Is this a crease (driven) or a facet hinge (kept flat)? */
  crease: boolean;
  restLength: number;
}

export interface Bar {
  a: number;
  b: number;
  rest: number;
}

export interface SimModel {
  n: number;
  flat: Float64Array; // rest positions, xyz
  triangles: [number, number, number][];
  /** For each triangle, the pattern face it came from. */
  triangleFace: number[];
  bars: Bar[];
  hinges: Hinge[];
}

export function buildModel(g: Graph): SimModel {
  const n = g.vertices.length;
  const flat = new Float64Array(3 * n);
  g.vertices.forEach((p, i) => {
    flat[3 * i] = p[0];
    flat[3 * i + 1] = p[1];
  });
  const triangles: [number, number, number][] = [];
  const triangleFace: number[] = [];
  g.faces.forEach((face, fi) => {
    const poly = face.map((v) => g.vertices[v] as Vec);
    for (const [i, j, k] of triangulate(poly)) {
      triangles.push([face[i] as number, face[j] as number, face[k] as number]);
      triangleFace.push(fi);
    }
  });
  // Directed half-edge → triangle third vertex, to find hinge wings.
  const key = (u: number, v: number): number => u * n + v;
  const wing = new Map<number, number>();
  for (const [i, j, k] of triangles) {
    // Triangles are counter-clockwise: the third vertex is left of each directed edge.
    wing.set(key(i, j), k);
    wing.set(key(j, k), i);
    wing.set(key(k, i), j);
  }
  const edgeOf = new Map<number, number>();
  g.edges.forEach(([u, v], k) => {
    edgeOf.set(key(Math.min(u, v), Math.max(u, v)), k);
  });
  const bars: Bar[] = [];
  const hinges: Hinge[] = [];
  const seen = new Set<number>();
  const len = (u: number, v: number): number => {
    const p = g.vertices[u] as Vec;
    const q = g.vertices[v] as Vec;
    return Math.hypot(p[0] - q[0], p[1] - q[1]);
  };
  for (const [i, j, k] of triangles) {
    for (const [u, v] of [
      [i, j],
      [j, k],
      [k, i],
    ] as const) {
      const lo = Math.min(u, v);
      const hi = Math.max(u, v);
      const kk = key(lo, hi);
      if (seen.has(kk)) continue;
      seen.add(kk);
      bars.push({ a: lo, b: hi, rest: len(lo, hi) });
      const left = wing.get(key(lo, hi));
      const right = wing.get(key(hi, lo));
      if (left === undefined || right === undefined) continue; // boundary
      const e = edgeOf.get(kk) ?? -1;
      const asg: Assignment = e >= 0 ? (g.assignments[e] as Assignment) : 'F';
      const crease = FOLDED.has(asg);
      hinges.push({
        a: lo,
        b: hi,
        c: left,
        d: right,
        edge: e,
        full: asg === 'V' ? Math.PI : asg === 'M' ? -Math.PI : 0,
        crease,
        restLength: len(lo, hi),
      });
    }
  }
  return { n, flat, triangles, triangleFace, bars, hinges };
}

// ---- Fold angle and its gradient -------------------------------------------------------------

type V3 = [number, number, number];
const sub3 = (x: Float64Array, i: number, j: number): V3 => [
  (x[3 * i] as number) - (x[3 * j] as number),
  (x[3 * i + 1] as number) - (x[3 * j + 1] as number),
  (x[3 * i + 2] as number) - (x[3 * j + 2] as number),
];
const cross3 = (p: V3, q: V3): V3 => [
  p[1] * q[2] - p[2] * q[1],
  p[2] * q[0] - p[0] * q[2],
  p[0] * q[1] - p[1] * q[0],
];
const dot3 = (p: V3, q: V3): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];

/**
 * Signed fold angle of a hinge: 0 flat, positive for a valley (the wings rise
 * towards +z, the side the pattern is drawn on), in (−π, π].
 */
export function foldAngle(x: Float64Array, h: Hinge): number {
  const e = sub3(x, h.b, h.a);
  const n1 = cross3(e, sub3(x, h.c, h.a));
  const n2 = cross3(sub3(x, h.d, h.a), e);
  const el = Math.hypot(e[0], e[1], e[2]);
  const s = dot3(cross3(n1, n2), e) / el;
  return Math.atan2(-s, dot3(n1, n2));
}

/**
 * Gradient of the fold angle with respect to the four nodes (Liu & Paulino
 * 2017, eq. 15–16, written for this angle's sign). Writes into g[0..11] in
 * the order a, b, c, d.
 */
export function foldAngleGradient(x: Float64Array, h: Hinge, g: Float64Array): void {
  // Liu & Paulino's labels: hinge j → k, wings i (with m) and l (with n).
  const j = h.a;
  const k = h.b;
  const i = h.c;
  const l = h.d;
  const rij = sub3(x, i, j);
  const rkj = sub3(x, k, j);
  const rkl = sub3(x, k, l);
  const m = cross3(rij, rkj);
  const nn = cross3(rkj, rkl);
  const kj2 = dot3(rkj, rkj);
  const kjl = Math.sqrt(kj2);
  const m2 = dot3(m, m);
  const n2 = dot3(nn, nn);
  // For their dihedral angle θ (π when flat); our fold angle is π − θ, so the gradient flips.
  const s = -1;
  const gi: V3 = [(s * kjl * m[0]) / m2, (s * kjl * m[1]) / m2, (s * kjl * m[2]) / m2];
  const gl: V3 = [(-s * kjl * nn[0]) / n2, (-s * kjl * nn[1]) / n2, (-s * kjl * nn[2]) / n2];
  const a1 = dot3(rij, rkj) / kj2;
  const a2 = dot3(rkl, rkj) / kj2;
  for (let t = 0; t < 3; t++) {
    const gj = (a1 - 1) * (gi[t] as number) - a2 * (gl[t] as number);
    const gk = (a2 - 1) * (gl[t] as number) - a1 * (gi[t] as number);
    g[t] = gj; // a
    g[3 + t] = gk; // b
    g[6 + t] = gi[t] as number; // c
    g[9 + t] = gl[t] as number; // d
  }
}
