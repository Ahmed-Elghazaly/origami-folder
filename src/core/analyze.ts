/**
 * The whole flat-foldability analysis, from crease pattern to verdict.
 */
import { buildConstraints, type ConstraintSystem, type EdgeRule } from './constraints.ts';
import { buildGraph, type CreasePattern, type Graph } from './cp.ts';
import { foldFlat, type FoldedGeometry } from './fold.ts';
import { checkAllVertices, type VertexReport } from './local.ts';
import { buildOverlap, type Overlap } from './overlap.ts';
import { solveLayers, type SolveResult } from './solver.ts';

/** Kawasaki misses under this (0.1°) are treated as rounding when deciding whether to stack layers. */
export const SMALL_KAWASAKI = (0.1 * Math.PI) / 180;

export interface Analysis {
  graph: Graph;
  vertices: VertexReport[];
  /** Vertices with at least one local problem. */
  badVertices: VertexReport[];
  floatingEdges: number[];
  fold: FoldedGeometry | null;
  /** Why the folded geometry couldn't be computed or trusted, if it couldn't. */
  geometryProblem: string | null;
  overlap: Overlap | null;
  system: ConstraintSystem | null;
  solve: SolveResult | null;
  /** Overall verdict. */
  /**
   * flat-foldable: every check passes. nearly: layers stack, but some vertices
   * miss Kawasaki by a small angle (typically rounding in a file).
   */
  verdict: 'flat-foldable' | 'nearly' | 'not-flat-foldable' | 'unknown' | 'empty';
  /** Largest Kawasaki miss over all vertices, in radians. */
  worstKawasaki: number;
  timings: Record<string, number>;
}

export interface AnalyzeOptions {
  limit?: number;
  keep?: number;
  timeBudgetMs?: number;
  /** Solve layers even if local checks fail (the benchmark does, to compare with Flat-Folder). */
  alwaysSolve?: boolean;
  root?: number;
  edgeRule?: EdgeRule;
}

export function analyze(cp: CreasePattern, opts: AnalyzeOptions = {}): Analysis {
  const timings: Record<string, number> = {};
  let t = performance.now();
  const lap = (name: string): void => {
    const now = performance.now();
    timings[name] = now - t;
    t = now;
  };
  const graph = buildGraph(cp);
  lap('graph');
  const vertices = checkAllVertices(graph);
  const badVertices = vertices.filter((v) => v.issues.length > 0);
  lap('local');
  const base = {
    graph,
    vertices,
    badVertices,
    floatingEdges: graph.floatingEdges,
    timings,
  };
  if (graph.faces.length === 0) {
    return {
      ...base,
      fold: null,
      geometryProblem: 'There is no paper: draw or load a pattern with a closed boundary.',
      overlap: null,
      system: null,
      solve: null,
      verdict: 'empty',
      worstKawasaki: 0,
    };
  }
  const fold = foldFlat(graph, opts.root);
  lap('fold');
  let minEdge = Infinity;
  for (const [u, v] of graph.edges) {
    const a = graph.vertices[u] as readonly [number, number];
    const b = graph.vertices[v] as readonly [number, number];
    minEdge = Math.min(minEdge, Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  // Faces may miss by rounding in a file; past a quarter of the shortest edge it is a real mismatch.
  const tol = Math.max(1e-9 * graph.size, minEdge / 4);
  const kawasakiBad = badVertices.some((v) =>
    v.issues.some((i) => ['kawasaki', 'odd', 'dangling'].includes(i.kind)),
  );
  let geometryProblem: string | null = null;
  if (fold.maxError > tol) {
    geometryProblem = kawasakiBad
      ? 'Some vertices break Kawasaki’s theorem, so the folded faces do not meet up and there is no flat folded shape to stack.'
      : `The folded faces miss each other by up to ${fold.maxError.toExponential(1)} (paper width 1), more than the tolerance.`;
  }
  let worstKawasaki = 0;
  for (const v of vertices)
    if (Number.isFinite(v.kawasaki)) worstKawasaki = Math.max(worstKawasaki, Math.abs(v.kawasaki) / 2);
  // Small Kawasaki misses alone still let us stack layers (the paper needs to give a hair).
  const onlySmallKawasaki = badVertices.every((v) =>
    v.issues.every((i) => i.kind === 'kawasaki' && Math.abs(v.kawasaki) / 2 < SMALL_KAWASAKI),
  );
  const localFail = (badVertices.length > 0 && !onlySmallKawasaki) || graph.floatingEdges.length > 0;
  if (geometryProblem || (localFail && !opts.alwaysSolve)) {
    return {
      ...base,
      fold,
      geometryProblem,
      overlap: null,
      system: null,
      solve: null,
      verdict: localFail || geometryProblem ? 'not-flat-foldable' : 'unknown',
      worstKawasaki,
    };
  }
  const overlap = buildOverlap(graph, fold);
  lap('overlap');
  const system = buildConstraints(graph, fold, overlap, opts.edgeRule);
  lap('constraints');
  const solve = solveLayers(system, {
    limit: opts.limit ?? 10_000,
    keep: opts.keep ?? 64,
    timeBudgetMs: opts.timeBudgetMs ?? 20_000,
  });
  lap('solve');
  const verdict = solve.timedOut
    ? 'unknown'
    : !solve.ok || localFail
      ? 'not-flat-foldable'
      : badVertices.length > 0
        ? 'nearly'
        : 'flat-foldable';
  return { ...base, fold, geometryProblem, overlap, system, solve, verdict, worstKawasaki };
}
