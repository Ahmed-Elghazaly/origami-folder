/**
 * The fold path for a crease pattern: its model, and its exact flat-folded
 * shape when the folding geometry is consistent (every vertex meets
 * Kawasaki), to tell whether the sheet got there.
 */
import { buildGraph, type CreasePattern } from '../core/cp.ts';
import { foldFlat } from '../core/fold.ts';
import { buildModel } from './model.ts';
import { FoldPath, type PathOptions } from './path.ts';
import type { SimParams } from './simulate.ts';

export function foldPathFor(cp: CreasePattern, params: SimParams, opts: PathOptions = {}): FoldPath {
  const g = buildGraph(cp);
  const model = buildModel(g);
  let exact = null;
  if (g.faces.length > 0) {
    const ff = foldFlat(g);
    if (ff.maxError <= 1e-6 * Math.max(g.size, 1)) exact = ff.vertexFolded;
  }
  return new FoldPath(model, params, exact, opts);
}
