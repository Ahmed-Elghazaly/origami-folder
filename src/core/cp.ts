/**
 * The crease pattern: a planar graph on the paper with an assignment on each
 * edge, in the vocabulary of the FOLD format (Demaine, Ku and Lang):
 *
 *   B boundary, M mountain, V valley, F flat (a drawn line that is not folded),
 *   U unassigned (a crease whose direction is not decided yet).
 */
import { buildFaces, planarize, planarizeAdaptive, type Faces, type Segment } from './planar.ts';
import { cross, dist, signedArea, sub, type Vec } from './geom.ts';

export type Assignment = 'B' | 'M' | 'V' | 'F' | 'U';
export const FOLDED: ReadonlySet<Assignment> = new Set(['M', 'V', 'U']);

export interface Line {
  a: Vec;
  b: Vec;
  assignment: Assignment;
}

export interface CreasePattern {
  vertices: Vec[];
  edges: [number, number][];
  assignments: Assignment[];
  /** Optional faces (counter-clockwise vertex cycles); computed when missing. */
  faces?: number[][];
}

/** A crease pattern with all the adjacency the analysis needs. */
export interface Graph extends Faces {
  vertices: Vec[];
  edges: [number, number][];
  assignments: Assignment[];
  /** Vertices on the paper's outer boundary. */
  boundaryVertex: boolean[];
  /** Paper area, and the length of its bounding box side, for tolerances. */
  area: number;
  size: number;
}

/** Lines → crease pattern. Later lines win where lines overlap, except that boundary always wins. */
export function fromLines(lines: readonly Line[], eps?: number): CreasePattern {
  const segs: Segment[] = lines.map((l) => ({ a: l.a, b: l.b }));
  const g = eps === undefined ? planarizeAdaptive(segs) : planarize(segs, eps);
  const assignments = g.edges.map((e) => {
    let best: Assignment = 'F';
    let rank = -1;
    for (const s of e.sources) {
      const a = (lines[s] as Line).assignment;
      // B beats everything; among the rest, the last non-F line wins, F loses to anything.
      const r = a === 'B' ? 1e9 : a === 'F' ? -1 + s * 1e-9 : s;
      if (r > rank) {
        rank = r;
        best = a;
      }
    }
    return best;
  });
  const cp: CreasePattern = {
    vertices: g.points,
    edges: g.edges.map((e) => e.v),
    assignments,
  };
  return mergeCollinear(cp);
}

/**
 * Remove vertices of degree 2 that sit in the middle of one straight line with
 * the same assignment on both sides; they are left over from splitting.
 */
export function mergeCollinear(cp: CreasePattern): CreasePattern {
  const n = cp.vertices.length;
  const inc: number[][] = Array.from({ length: n }, () => []);
  cp.edges.forEach(([u, v], k) => {
    inc[u]?.push(k);
    inc[v]?.push(k);
  });
  const alive = cp.edges.map(() => true);
  const edges = cp.edges.map((e) => [...e] as [number, number]);
  for (let v = 0; v < n; v++) {
    const list = (inc[v] as number[]).filter((k) => alive[k]);
    if (list.length !== 2) continue;
    const [e1, e2] = list as [number, number];
    if (cp.assignments[e1] !== cp.assignments[e2]) continue;
    const a = other(edges[e1] as [number, number], v);
    const b = other(edges[e2] as [number, number], v);
    if (a === b) continue;
    const pa = cp.vertices[a] as Vec;
    const pb = cp.vertices[b] as Vec;
    const pv = cp.vertices[v] as Vec;
    const l = dist(pa, pb);
    if (Math.abs(cross(sub(pb, pa), sub(pv, pa))) / l > 1e-12 * Math.max(1, l)) continue;
    // Merge e2 into e1.
    edges[e1] = [a, b];
    alive[e2] = false;
    inc[b] = (inc[b] as number[]).map((k) => (k === e2 ? e1 : k));
    inc[v] = [];
  }
  return compact({
    vertices: cp.vertices,
    edges: edges.filter((_, k) => alive[k]),
    assignments: cp.assignments.filter((_, k) => alive[k]),
  });
}

function other(e: readonly [number, number], v: number): number {
  return e[0] === v ? e[1] : e[0];
}

/** Drop vertices no edge uses. */
export function compact(cp: CreasePattern): CreasePattern {
  const map = new Map<number, number>();
  const vertices: Vec[] = [];
  const edges = cp.edges.map(
    (e) =>
      e.map((v) => {
        let m = map.get(v);
        if (m === undefined) {
          m = vertices.length;
          map.set(v, m);
          vertices.push(cp.vertices[v] as Vec);
        }
        return m;
      }) as [number, number],
  );
  return { vertices, edges, assignments: [...cp.assignments] };
}

export function toLines(cp: CreasePattern): Line[] {
  return cp.edges.map(([u, v], k) => ({
    a: cp.vertices[u] as Vec,
    b: cp.vertices[v] as Vec,
    assignment: cp.assignments[k] as Assignment,
  }));
}

/** Build adjacency, faces and boundary flags. Uses the pattern's own faces when it has them. */
export function buildGraph(cp: CreasePattern): Graph {
  const vertices = cp.vertices.map((p) => [p[0], p[1]] as Vec);
  const edges = cp.edges.map((e) => [e[0], e[1]] as [number, number]);
  const assignments = [...cp.assignments];
  let f: Faces;
  if (cp.faces && cp.faces.length > 0) f = facesFromList(vertices, edges, cp.faces);
  else f = buildFaces(vertices, edges);
  const boundaryVertex = vertices.map(() => false);
  edges.forEach(([u, v], k) => {
    const [l, r] = f.edgeFaces[k] as [number, number];
    if (assignments[k] === 'B' || l < 0 || r < 0) {
      boundaryVertex[u] = true;
      boundaryVertex[v] = true;
    }
  });
  let area = 0;
  for (const face of f.faces) area += signedArea(face.map((i) => vertices[i] as Vec));
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of vertices) {
    x0 = Math.min(x0, p[0]);
    y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  }
  return {
    vertices,
    edges,
    assignments,
    ...f,
    boundaryVertex,
    area,
    size: Math.max(x1 - x0, y1 - y0),
  };
}

/** Adjacency for a pattern that lists its own faces (as FOLD files often do). */
function facesFromList(vertices: Vec[], edges: [number, number][], facesIn: number[][]): Faces {
  const faces = facesIn.map((f) => {
    const poly = f.map((i) => vertices[i] as Vec);
    return signedArea(poly) < 0 ? [...f].reverse() : [...f];
  });
  const key = (u: number, v: number): string => (u < v ? `${u},${v}` : `${v},${u}`);
  const edgeIndex = new Map<string, number>();
  edges.forEach(([u, v], k) => edgeIndex.set(key(u, v), k));
  const edgeFaces: [number, number][] = edges.map(() => [-1, -1]);
  const faceEdges: number[][] = [];
  faces.forEach((f, fi) => {
    const fe: number[] = [];
    for (let i = 0; i < f.length; i++) {
      const u = f[i] as number;
      const v = f[(i + 1) % f.length] as number;
      const k = edgeIndex.get(key(u, v));
      if (k === undefined) {
        fe.push(-1);
        continue;
      }
      fe.push(k);
      const ef = edgeFaces[k] as [number, number];
      const e = edges[k] as [number, number];
      if (e[0] === u) ef[0] = fi;
      else ef[1] = fi;
    }
    faceEdges.push(fe);
  });
  const g = buildFaces(vertices, edges);
  return { faces, faceEdges, edgeFaces, vertexEdges: g.vertexEdges, floatingEdges: [] };
}

/** The square sheet [0,1]² with no creases. */
export function squarePaper(size = 1): Line[] {
  const p: Vec[] = [
    [0, 0],
    [size, 0],
    [size, size],
    [0, size],
  ];
  return p.map((a, i) => ({ a, b: p[(i + 1) % 4] as Vec, assignment: 'B' as const }));
}
