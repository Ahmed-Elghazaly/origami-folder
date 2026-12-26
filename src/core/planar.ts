/**
 * Planar graphs from line segments.
 *
 * `planarize` turns any set of segments into a planar straight-line graph:
 * endpoints closer than `eps` merge, segments are split wherever they cross
 * or touch, and overlapping collinear pieces become one edge that remembers
 * every segment it came from. `buildFaces` then walks the half-edges to find
 * the faces. The same code builds the crease pattern from drawn lines and the
 * overlap arrangement of the folded state.
 */
import { cross, dist, dot, signedArea, sub, type Vec } from './geom.ts';

export interface Segment {
  a: Vec;
  b: Vec;
}

export interface PlanarEdge {
  v: [number, number];
  /** Indices of the input segments this edge lies on, in input order. */
  sources: number[];
}

export interface PlanarGraph {
  points: Vec[];
  edges: PlanarEdge[];
}

class PointIndex {
  readonly points: Vec[] = [];
  private readonly cells = new Map<string, number[]>();
  private readonly eps: number;
  constructor(eps: number) {
    this.eps = eps;
  }

  private key(ix: number, iy: number): string {
    return `${ix},${iy}`;
  }

  /** The index of a point within eps of p, adding p if there is none. */
  add(p: Vec): number {
    const found = this.find(p);
    if (found >= 0) return found;
    const id = this.points.length;
    this.points.push(p);
    const ix = Math.floor(p[0] / this.eps);
    const iy = Math.floor(p[1] / this.eps);
    const k = this.key(ix, iy);
    const list = this.cells.get(k);
    if (list) list.push(id);
    else this.cells.set(k, [id]);
    return id;
  }

  find(p: Vec): number {
    const ix = Math.floor(p[0] / this.eps);
    const iy = Math.floor(p[1] / this.eps);
    let best = -1;
    let bestD = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.cells.get(this.key(ix + dx, iy + dy));
        if (!list) continue;
        for (const id of list) {
          const d = dist(this.points[id] as Vec, p);
          if (d <= this.eps && d < bestD) {
            best = id;
            bestD = d;
          }
        }
      }
    }
    return best;
  }
}

/** Uniform grid over segment bounding boxes, to find candidate pairs quickly. */
function candidatePairs(segs: readonly Segment[], eps: number): [number, number][] {
  if (segs.length === 0) return [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of segs) {
    x0 = Math.min(x0, s.a[0], s.b[0]);
    y0 = Math.min(y0, s.a[1], s.b[1]);
    x1 = Math.max(x1, s.a[0], s.b[0]);
    y1 = Math.max(y1, s.a[1], s.b[1]);
  }
  const size = Math.max(x1 - x0, y1 - y0, eps);
  const n = Math.max(1, Math.min(256, Math.ceil(Math.sqrt(segs.length) * 2)));
  const cell = size / n;
  const grid = new Map<number, number[]>();
  segs.forEach((s, i) => {
    const gx0 = Math.floor((Math.min(s.a[0], s.b[0]) - eps - x0) / cell);
    const gx1 = Math.floor((Math.max(s.a[0], s.b[0]) + eps - x0) / cell);
    const gy0 = Math.floor((Math.min(s.a[1], s.b[1]) - eps - y0) / cell);
    const gy1 = Math.floor((Math.max(s.a[1], s.b[1]) + eps - y0) / cell);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const k = gx * 100003 + gy;
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
    }
  });
  const seen = new Set<number>();
  const out: [number, number][] = [];
  for (const list of grid.values()) {
    for (let p = 0; p < list.length; p++) {
      for (let q = p + 1; q < list.length; q++) {
        const i = list[p] as number;
        const j = list[q] as number;
        const k = i < j ? i * segs.length + j : j * segs.length + i;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(i < j ? [i, j] : [j, i]);
      }
    }
  }
  return out;
}

/** Planarize segments with a fixed merge tolerance. */
export function planarize(segs: readonly Segment[], eps: number): PlanarGraph {
  const index = new PointIndex(eps);
  const ends: [number, number][] = segs.map((s) => [index.add(s.a), index.add(s.b)]);
  // Splits per segment: point ids lying on it.
  const splits: Set<number>[] = segs.map(() => new Set<number>());
  const pairs = candidatePairs(segs, eps);
  // Proper crossings first, so crossing points exist before endpoint tests.
  for (const [i, j] of pairs) {
    const s = segs[i] as Segment;
    const t = segs[j] as Segment;
    const r = sub(s.b, s.a);
    const q = sub(t.b, t.a);
    const den = cross(r, q);
    const lr = Math.hypot(r[0], r[1]);
    const lq = Math.hypot(q[0], q[1]);
    if (lr === 0 || lq === 0) continue;
    if (Math.abs(den) <= eps * Math.max(lr, lq) * 1e-3 + 1e-300) continue; // parallel
    const w = sub(t.a, s.a);
    const u = cross(w, q) / den;
    const v = cross(w, r) / den;
    const tu = eps / lr;
    const tv = eps / lq;
    if (u < -tu || u > 1 + tu || v < -tv || v > 1 + tv) continue;
    const p: Vec = [s.a[0] + r[0] * u, s.a[1] + r[1] * u];
    const id = index.add(p);
    splits[i]?.add(id);
    splits[j]?.add(id);
  }
  // Any point (endpoint or crossing) within eps of a segment splits it.
  const pointSegs = new Map<number, number[]>();
  for (const [i, j] of pairs) {
    for (const [a, b] of [
      [i, j],
      [j, i],
    ] as const) {
      const e = ends[b] as [number, number];
      for (const pid of [e[0], e[1], ...(splits[b] as Set<number>)]) {
        let list = pointSegs.get(a);
        if (!list) pointSegs.set(a, (list = []));
        list.push(pid);
      }
    }
  }
  const edgeMap = new Map<string, PlanarEdge>();
  const edges: PlanarEdge[] = [];
  segs.forEach((_s, i) => {
    const [ia, ib] = ends[i] as [number, number];
    const a = index.points[ia] as Vec;
    const b = index.points[ib] as Vec;
    const ab = sub(b, a);
    const l2 = dot(ab, ab);
    if (ia === ib || l2 === 0) return;
    const l = Math.sqrt(l2);
    const on = new Map<number, number>();
    on.set(ia, 0);
    on.set(ib, 1);
    const cand = [...(splits[i] as Set<number>), ...(pointSegs.get(i) ?? [])];
    for (const pid of cand) {
      if (on.has(pid)) continue;
      const p = index.points[pid] as Vec;
      const t = dot(sub(p, a), ab) / l2;
      if (t * l <= eps || (1 - t) * l <= eps) continue;
      const off = Math.abs(cross(ab, sub(p, a))) / l;
      if (off > eps) continue;
      on.set(pid, t);
    }
    const order = [...on.entries()].sort((x, y) => x[1] - y[1]);
    for (let k = 0; k + 1 < order.length; k++) {
      const u = (order[k] as [number, number])[0];
      const v = (order[k + 1] as [number, number])[0];
      if (u === v) continue;
      const key = u < v ? `${u},${v}` : `${v},${u}`;
      let e = edgeMap.get(key);
      if (!e) {
        e = { v: u < v ? [u, v] : [v, u], sources: [] };
        edgeMap.set(key, e);
        edges.push(e);
      }
      if (!e.sources.includes(i)) e.sources.push(i);
    }
  });
  // Drop points no edge uses, keeping indices compact.
  const used = new Map<number, number>();
  const points: Vec[] = [];
  for (const e of edges) {
    for (let k = 0; k < 2; k++) {
      const old = e.v[k] as number;
      let nu = used.get(old);
      if (nu === undefined) {
        nu = points.length;
        used.set(old, nu);
        points.push(index.points[old] as Vec);
      }
      e.v[k] = nu;
    }
  }
  return { points, edges };
}

/**
 * Planarize with a tolerance chosen from the data, after Jason Ku's
 * Flat-Folder: shrink eps from 1/8 of the shortest segment until the vertex
 * and edge counts stay the same three times running.
 */
export function planarizeAdaptive(segs: readonly Segment[]): PlanarGraph & { eps: number } {
  let d = Infinity;
  for (const s of segs) {
    const l = dist(s.a, s.b);
    if (l > 0) d = Math.min(d, l);
  }
  if (!Number.isFinite(d)) return { points: [], edges: [], eps: 0 };
  let scaleRef = 0;
  for (const s of segs)
    scaleRef = Math.max(scaleRef, Math.abs(s.a[0]), Math.abs(s.a[1]), Math.abs(s.b[0]), Math.abs(s.b[1]));
  const floor = Math.max(scaleRef, 1) * 1e-13;
  let lastN = -1;
  let lastM = -1;
  let run = 0;
  let bestRun = 0;
  let bestI = 3;
  for (let i = 3; i < 28; i++) {
    const eps = d / 2 ** i;
    if (eps < floor) break;
    const g = planarize(segs, eps);
    if (lastN === g.points.length && lastM === g.edges.length) run++;
    else run = 1;
    lastN = g.points.length;
    lastM = g.edges.length;
    if (run > bestRun) {
      bestRun = run;
      bestI = i;
    }
    if (run === 3) break;
  }
  const eps = d / 2 ** (bestI - bestRun + 1);
  return { ...planarize(segs, eps), eps };
}

export interface Faces {
  /** Vertex cycles, counter-clockwise, outer face excluded. */
  faces: number[][];
  /** For each face, the edge between faces[f][k] and faces[f][k+1]. */
  faceEdges: number[][];
  /** For each edge: [face on the left of v0→v1, face on the right], -1 for outside. */
  edgeFaces: [number, number][];
  /** For each vertex, incident edge indices sorted counter-clockwise by angle. */
  vertexEdges: number[][];
  /** Edges whose component never touches the outer boundary of the main component. */
  floatingEdges: number[];
}

/** Faces of a planar straight-line graph, by walking half-edges. */
export function buildFaces(points: readonly Vec[], edges: readonly (readonly [number, number])[]): Faces {
  const n = points.length;
  const out: { h: number; ang: number }[][] = Array.from({ length: n }, () => []);
  edges.forEach(([u, v], k) => {
    const pu = points[u] as Vec;
    const pv = points[v] as Vec;
    out[u]?.push({ h: 2 * k, ang: Math.atan2(pv[1] - pu[1], pv[0] - pu[0]) });
    out[v]?.push({ h: 2 * k + 1, ang: Math.atan2(pu[1] - pv[1], pu[0] - pv[0]) });
  });
  for (const list of out) list.sort((a, b) => a.ang - b.ang);
  const pos = new Int32Array(2 * edges.length);
  out.forEach((list) => {
    list.forEach((o, i) => (pos[o.h] = i));
  });
  const origin = (h: number): number => {
    const e = edges[h >> 1] as readonly [number, number];
    return (h & 1) === 0 ? e[0] : e[1];
  };
  const next = (h: number): number => {
    const tw = h ^ 1;
    const v = origin(tw);
    const list = out[v] as { h: number }[];
    const i = pos[tw] as number;
    return (list[(i - 1 + list.length) % list.length] as { h: number }).h;
  };
  const faceOf = new Int32Array(2 * edges.length).fill(-2);
  const cycles: { verts: number[]; hs: number[]; area: number }[] = [];
  for (let h0 = 0; h0 < 2 * edges.length; h0++) {
    if (faceOf[h0] !== -2) continue;
    const verts: number[] = [];
    const hs: number[] = [];
    let h = h0;
    let guard = 0;
    while (faceOf[h] === -2 && guard++ < 4 * edges.length + 4) {
      faceOf[h] = cycles.length;
      verts.push(origin(h));
      hs.push(h);
      h = next(h);
    }
    cycles.push({ verts, hs, area: signedArea(verts.map((i) => points[i] as Vec)) });
  }
  // Connected components (by edges).
  const comp = new Int32Array(n).fill(-1);
  const adj: number[][] = Array.from({ length: n }, () => []);
  edges.forEach(([u, v]) => {
    adj[u]?.push(v);
    adj[v]?.push(u);
  });
  let nc = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1 || (adj[s] as number[]).length === 0) continue;
    const stack = [s];
    comp[s] = nc;
    while (stack.length) {
      const x = stack.pop() as number;
      for (const y of adj[x] as number[]) {
        if (comp[y] === -1) {
          comp[y] = nc;
          stack.push(y);
        }
      }
    }
    nc++;
  }
  // The main component is the one whose outer cycle encloses the most area.
  let mainComp = 0;
  let mainArea = 0;
  for (const c of cycles) {
    if (c.area < 0 && -c.area > mainArea) {
      mainArea = -c.area;
      mainComp = comp[c.verts[0] as number] as number;
    }
  }
  const faces: number[][] = [];
  const faceEdges: number[][] = [];
  const cycleToFace = new Int32Array(cycles.length).fill(-1);
  cycles.forEach((c, i) => {
    if (comp[c.verts[0] as number] !== mainComp) return;
    if (c.area <= 0) return;
    cycleToFace[i] = faces.length;
    faces.push(c.verts);
    faceEdges.push(c.hs.map((h) => h >> 1));
  });
  const edgeFaces: [number, number][] = edges.map((_, k) => [
    cycleToFace[faceOf[2 * k] as number] as number,
    cycleToFace[faceOf[2 * k + 1] as number] as number,
  ]);
  const floatingEdges: number[] = [];
  edges.forEach(([u], k) => {
    if (comp[u] !== mainComp) floatingEdges.push(k);
  });
  const vertexEdges = out.map((list) => list.map((o) => o.h >> 1));
  return { faces, faceEdges, edgeFaces, vertexEdges, floatingEdges };
}
