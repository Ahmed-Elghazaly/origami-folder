/**
 * Where every face lands when the pattern is folded completely flat.
 *
 * Each mountain, valley or unassigned crease reflects the paper across its
 * line; a flat line (F) does not. Starting from one face that stays put, a
 * breadth-first walk composes those reflections. When Kawasaki's condition
 * holds at every interior vertex, every way round a vertex gives the same
 * answer, so each vertex lands in one place; `maxError` measures how far
 * that is from true.
 */
import { FOLDED, type Assignment, type Graph } from './cp.ts';
import {
  apply,
  compose,
  determinant,
  IDENTITY,
  reflection,
  signedArea,
  type Affine,
  type Vec,
} from './geom.ts';

export interface FoldedGeometry {
  root: number;
  faceTransform: Affine[];
  /** True when the face shows its back (it was reflected an odd number of times). */
  faceFlip: boolean[];
  vertexFolded: Vec[];
  /** Largest disagreement between two faces about where a shared vertex lands, in paper units. */
  maxError: number;
  /** BFS parent edge of each face (−1 for the root). */
  parentEdge: number[];
}

/** The face that stays put by default: the one containing the paper's centre, else the largest. */
export function defaultRoot(g: Graph): number {
  let best = 0;
  let bestA = -Infinity;
  g.faces.forEach((f, i) => {
    const a = signedArea(f.map((v) => g.vertices[v] as Vec));
    if (a > bestA) {
      bestA = a;
      best = i;
    }
  });
  return best;
}

export function foldFlat(g: Graph, root = defaultRoot(g)): FoldedGeometry {
  const nf = g.faces.length;
  const faceTransform: Affine[] = new Array<Affine>(nf).fill(IDENTITY);
  const seen = new Uint8Array(nf);
  const parentEdge = new Array<number>(nf).fill(-1);
  const queue: number[] = [];
  if (nf > 0) {
    seen[root] = 1;
    queue.push(root);
  }
  // The queue grows while we walk it, so index it.
  // eslint-disable-next-line @typescript-eslint/prefer-for-of
  for (let qi = 0; qi < queue.length; qi++) {
    const f = queue[qi] as number;
    const T = faceTransform[f] as Affine;
    for (const e of g.faceEdges[f] as number[]) {
      if (e < 0) continue;
      const [l, r] = g.edgeFaces[e] as [number, number];
      const nb = l === f ? r : l;
      if (nb < 0 || nb === f || seen[nb]) continue;
      const a = g.assignments[e] as Assignment;
      const [u, v] = g.edges[e] as [number, number];
      const M = FOLDED.has(a) ? compose(T, reflection(g.vertices[u] as Vec, g.vertices[v] as Vec)) : T;
      faceTransform[nb] = M;
      parentEdge[nb] = e;
      seen[nb] = 1;
      queue.push(nb);
    }
  }
  const faceFlip = faceTransform.map((M) => determinant(M) < 0);
  const vertexFolded: (Vec | undefined)[] = new Array<Vec | undefined>(g.vertices.length);
  let maxError = 0;
  // Visit faces in BFS order so each vertex takes the shallowest face's image.
  for (const f of queue) {
    const M = faceTransform[f] as Affine;
    for (const v of g.faces[f] as number[]) {
      const p = apply(M, g.vertices[v] as Vec);
      const q = vertexFolded[v];
      if (q === undefined) vertexFolded[v] = p;
      else maxError = Math.max(maxError, Math.hypot(p[0] - q[0], p[1] - q[1]));
    }
  }
  return {
    root,
    faceTransform,
    faceFlip,
    vertexFolded: vertexFolded.map((p, i) => p ?? (g.vertices[i] as Vec)),
    maxError,
    parentEdge,
  };
}
