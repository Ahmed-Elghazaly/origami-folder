/**
 * The overlap arrangement of the folded state.
 *
 * Every edge of the pattern, folded, becomes a segment. Overlaying them all
 * cuts the folded outline into cells; each cell is covered by a definite set
 * of faces. Two faces that share a cell overlap, so their stacking order is
 * a question the layer solver has to answer.
 */
import type { Graph } from './cp.ts';
import type { FoldedGeometry } from './fold.ts';
import { insidePolygon, interiorPoint, signedArea, type Vec } from './geom.ts';
import { buildFaces, planarizeAdaptive, type Segment } from './planar.ts';

export interface Overlap {
  points: Vec[];
  /** Folded segments: point pair, the pattern edges lying on it, and the cells on each side. */
  segments: { p: [number, number]; edges: number[]; left: number; right: number }[];
  /** Cells as point cycles (counter-clockwise), with the faces covering each. */
  cells: number[][];
  cellFaces: number[][];
  faceCells: number[][];
  cellArea: number[];
  eps: number;
}

export function buildOverlap(g: Graph, fold: FoldedGeometry): Overlap {
  const used: number[] = [];
  const segs: Segment[] = [];
  g.edges.forEach(([u, v], k) => {
    const [l, r] = g.edgeFaces[k] as [number, number];
    if (l < 0 && r < 0) return; // floating edge, not part of the paper
    used.push(k);
    segs.push({ a: fold.vertexFolded[u] as Vec, b: fold.vertexFolded[v] as Vec });
  });
  const arr = planarizeAdaptive(segs);
  const f = buildFaces(
    arr.points,
    arr.edges.map((e) => e.v),
  );
  const cells = f.faces;
  const cellArea = cells.map((c) => signedArea(c.map((i) => arr.points[i] as Vec)));
  // Folded face polygons and their bounding boxes.
  const polys = g.faces.map((face) => face.map((v) => fold.vertexFolded[v] as Vec));
  const boxes = polys.map((poly) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of poly) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
    return [x0, y0, x1, y1] as const;
  });
  const cellFaces: number[][] = cells.map((c) => {
    const p = interiorPoint(c.map((i) => arr.points[i] as Vec));
    const out: number[] = [];
    polys.forEach((poly, fi) => {
      const b = boxes[fi] as readonly [number, number, number, number];
      if (p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) return;
      if (insidePolygon(p, poly)) out.push(fi);
    });
    return out;
  });
  const faceCells: number[][] = g.faces.map(() => []);
  cellFaces.forEach((fs, ci) => {
    fs.forEach((fi) => (faceCells[fi] as number[]).push(ci));
  });
  const segments = arr.edges.map((e, k) => {
    const [left, right] = f.edgeFaces[k] as [number, number];
    return { p: e.v, edges: e.sources.map((s) => used[s] as number), left, right };
  });
  return { points: arr.points, segments, cells, cellFaces, faceCells, cellArea, eps: arr.eps };
}
