/**
 * A plain, structured-cloneable summary of an analysis: what the screens
 * need, without the solver's internal maps. Built in the worker.
 */
import { analyze, type AnalyzeOptions } from './analyze.ts';
import type { Assignment, CreasePattern } from './cp.ts';
import type { Vec } from './geom.ts';
import { cellStacks, explainFailure } from './layers.ts';
import type { VertexReport } from './local.ts';
import { browsableStates, stateValues, type SolveResult } from './solver.ts';
import type { ConstraintSystem } from './constraints.ts';
import type { Overlap } from './overlap.ts';

export interface Summary {
  graph: {
    vertices: Vec[];
    edges: [number, number][];
    assignments: Assignment[];
    faces: number[][];
    edgeFaces: [number, number][];
    boundaryVertex: boolean[];
  };
  vertices: VertexReport[];
  badVertices: number[];
  floatingEdges: number[];
  verdict: 'flat-foldable' | 'nearly' | 'not-flat-foldable' | 'unknown' | 'empty';
  worstKawasaki: number;
  geometryProblem: string | null;
  folded: { vertexFolded: Vec[]; faceFlip: boolean[]; root: number; maxError: number } | null;
  overlap: {
    points: Vec[];
    cells: number[][];
    cellFaces: number[][];
    segments: { p: [number, number]; edges: number[]; left: number; right: number }[];
  } | null;
  /** Bottom-to-top faces per cell for the chosen state. */
  stacks: number[][] | null;
  state: number;
  /** Exact count as a decimal string ('?' if the search ran out of time). */
  states: string;
  statesCapped: boolean;
  browsable: number;
  components: { variables: number; count: number; capped: boolean }[];
  variables: number;
  constraintCounts: number[];
  timedOut: boolean;
  /** Faces that can't be stacked among themselves, when the layers fail. */
  explanation: { faces: number[]; creases: number[]; minimal: boolean } | null;
  timings: Record<string, number>;
}

/** Keeps the last solve so other states can be shown without solving again. */
export class Analyzer {
  private last: { sys: ConstraintSystem; ov: Overlap; solve: SolveResult } | null = null;

  run(cp: CreasePattern, opts: AnalyzeOptions & { explainMs?: number } = {}): Summary {
    const a = analyze(cp, opts);
    const g = a.graph;
    let explanation: Summary['explanation'] = null;
    let stacks: number[][] | null = null;
    this.last = null;
    if (a.system && a.solve && a.overlap) {
      this.last = { sys: a.system, ov: a.overlap, solve: a.solve };
      if (a.solve.ok) stacks = cellStacks(a.overlap, a.system, stateValues(a.solve, 0));
      else if (!a.solve.timedOut) {
        const t = performance.now();
        const e = explainFailure(a.system, opts.explainMs ?? 3000);
        a.timings.explain = performance.now() - t;
        if (e) {
          const inCore = new Set(e.faces);
          const creases = g.edges.flatMap((_, k) => {
            const [l, r] = g.edgeFaces[k] as [number, number];
            return inCore.has(l) && inCore.has(r) ? [k] : [];
          });
          explanation = { faces: e.faces, creases, minimal: e.minimal };
        }
      }
    }
    return {
      graph: {
        vertices: g.vertices,
        edges: g.edges,
        assignments: g.assignments,
        faces: g.faces,
        edgeFaces: g.edgeFaces,
        boundaryVertex: g.boundaryVertex,
      },
      vertices: a.vertices,
      badVertices: a.badVertices.map((v) => v.vertex),
      floatingEdges: a.floatingEdges,
      verdict: a.verdict,
      worstKawasaki: a.worstKawasaki,
      geometryProblem: a.geometryProblem,
      folded: a.fold
        ? {
            vertexFolded: a.fold.vertexFolded,
            faceFlip: a.fold.faceFlip,
            root: a.fold.root,
            maxError: a.fold.maxError,
          }
        : null,
      overlap: a.overlap
        ? {
            points: a.overlap.points,
            cells: a.overlap.cells,
            cellFaces: a.overlap.cellFaces,
            segments: a.overlap.segments,
          }
        : null,
      stacks,
      state: 0,
      states: a.solve?.states ?? '0',
      statesCapped: a.solve?.capped ?? false,
      browsable: a.solve ? browsableStates(a.solve) : 0,
      components:
        a.solve?.components.map((c) => ({ variables: c.vars.length, count: c.count, capped: c.capped })) ??
        [],
      variables: a.system?.pairs.length ?? 0,
      constraintCounts: a.system?.counts ?? [0, 0, 0, 0],
      timedOut: a.solve?.timedOut ?? false,
      explanation,
      timings: a.timings,
    };
  }

  /** Stacks for state k of the last pattern. */
  stacksFor(k: number): number[][] | null {
    if (!this.last?.solve.ok) return null;
    return cellStacks(this.last.ov, this.last.sys, stateValues(this.last.solve, k));
  }
}
