# Architecture

TypeScript (strict), Vite, no framework. The engine is plain functions over
plain data, so it runs the same in the browser, in a Web Worker and in Node
(tests and scripts).

```
src/
  core/                 the engine (no DOM)
    geom.ts             vectors, polygons, reflections, ear-clipping triangulation
    planar.ts           segments → planar graph (split, merge, adaptive tolerance) → faces
    cp.ts               crease pattern model (FOLD vocabulary: B M V F U), lines ↔ graph
    local.ts            per-vertex theorems and the exact one-vertex crimp test
    fold.ts             flat-folded position of every face (composed reflections)
    overlap.ts          arrangement of the folded edges → cells and the faces in each
    constraints.ts      layer-order variables and the four constraint kinds
    solver.ts           propagation tables, independent groups, counting search
    layers.ts           stacks per cell, minimal unsatisfiable face sets
    analyze.ts          the pipeline, with timings and the verdict
    summary.ts          a structured-cloneable result for the screens (built in the worker)
    verdict.ts          the verdict and the three checks, in words
    edit.ts             add / erase / flip creases, snapping, undo history
    io.ts               FOLD, ORIPA .cp / .opx and SVG, in and out
    share.ts            a pattern packed into a link (#p=…)
    patterns.ts         patterns built from their geometry
    library.ts          the library: credits, sources, expected results
  sim/                  the 3D fold (no DOM)
    model.ts            triangulation, bars, hinges, fold angle and its gradient
    simulate.ts         the energy, implicit time steps and Newton's method to rest
    path.ts             the fold recorded once from flat to folded, and played back
    pathFor.ts          a path for a crease pattern, with its exact flat-folded shape
    pathProtocol.ts     messages to and from the fold worker
    obj.ts              the 3D shape as a Wavefront OBJ file
    kinematics.ts       exact rigid folding of a vertex (for checking the model)
    presets.ts          paper stiffness choices
  render/               canvas and WebGL drawing
    cpView.ts           the editor drawing and pointer ↔ paper coordinates
    foldedView.ts       the exact flat-folded shape (top, bottom, x-ray)
    view3d.ts           three.js scene: the folding sheet, or the solved layers pulled apart
  app/                  the page
    App.ts              wiring: editor, library, tabs, simulation loop, analysis panel
    client.ts           worker client, with an on-page fallback
    protocol.ts         worker messages
    pathRunner.ts       runs the fold path in its worker, or on the page
  worker.ts             runs analyses off the main thread
  simWorker.ts          folds the pattern off the main thread, frame by frame
```

## Data flow

1. Every edit produces a new immutable `CreasePattern` (lines are
   re-planarized with a fixed 10⁻⁹ tolerance) and pushes it on the undo history.
2. The pattern goes to the worker, which runs `analyze()` and returns a
   `Summary`: the graph, vertex reports, folded positions, overlap cells, the
   stacks of state 1, the state count and, on failure, the explanation. Results
   that arrive after a newer edit are dropped.
3. Browsing states asks the worker for the stacks of state _k_; the solver kept
   up to 64 solutions per independent group, so states are combined without
   searching again.
4. The pattern also goes to the fold worker, which folds it once from flat to
   folded in 100 steps and sends each frame as soon as it is made. The slider
   plays the frames that exist, blending between neighbours; a newer edit or a
   different paper setting starts a new path and drops the old one.

If the browser won't start a module worker (some sandboxed frames), or the
worker never answers, the client runs the same analysis on the page.

## Decisions

- **Own engine, cross-checked, rather than a library.** Rabbit Ear (GPL-3.0)
  would have made the app GPL; Flat-Folder is MIT but organised as a UI. The
  engine here is written from the published definitions and checked against
  Flat-Folder's published table instead (docs/ACCURACY.md).
- **Exact over fast.** The solver either proves an answer or says it ran out
  of time. Nothing is sampled or estimated.
- **Local classification of coincident edges** (which side each face lies on),
  the textbook rule. Flat-Folder classifies by whether faces overlap anywhere;
  `edgeRule: 'global'` reproduces that for comparison.
- **The simulation is separate from the verdict.** Physics is approximate;
  the verdict comes only from geometry and the layer search.

## Tests

- `npm run check`: types, lint, formatting and the Vitest suite (Hull's MV
  counts, 400 brute-force single vertices, constraint tables, the library,
  file round trips, gradient and kinematics checks, simulation convergence).
- `npm run test:e2e`: Playwright at desktop and phone sizes, including a run
  inside a sandboxed frame and a check that nothing loads from anywhere else.
- `npm run benchmark`: the 741-pattern comparison with Flat-Folder (minutes).
- `node scripts/unsatisfiable.ts`: Flat-Folder's 12 patterns that can't fold flat.
- `node scripts/sim-accuracy.ts`: the simulation against exact rigid folding.
