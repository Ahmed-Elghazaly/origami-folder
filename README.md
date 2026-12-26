# Foldwise

**[Open the live site](https://ahmed-elghazaly.github.io/origami-folder/)**

**Will it fold flat?** Draw an origami crease pattern, or load a traditional
one, and Foldwise tells you exactly whether it can be folded flat, and if not,
precisely where and why. Then watch it fold in 3D, and see the folded shape
with every layer in its proven order.

It runs entirely in the browser: no server, no account, nothing loaded from
anywhere else.

| The traditional crane: 5 valid ways to stack its layers, found and folded | The exact flat-folded crane, layer order solved |
| ------------------------------------------------------------------------- | ----------------------------------------------- |
| ![The crane in the editor and folding in 3D](docs/images/hero.jpg)        | ![The flat-folded crane](docs/images/flat.jpg)  |

| The crane's solved layers, pulled apart in 3D |
| --------------------------------------------- |
| ![Layers apart](docs/images/layers.jpg)       |

| Every vertex passes, yet it can't fold: the 5 faces that clash               | A vertex that breaks big-little-big, explained      | On a phone                             |
| ---------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------- |
| ![Ku's Bad Twist with its minimal clashing faces](docs/images/bad-twist.jpg) | ![A big-little-big failure](docs/images/vertex.jpg) | ![Phone layout](docs/images/phone.jpg) |

_Screenshots are real renders of the production build in headless Chromium (`scripts/screenshots.ts`)._

---

## Contents

- [What it does](#what-it-does)
- [How it decides, in one minute](#how-it-decides-in-one-minute)
- [How do we know it's right?](#how-do-we-know-its-right)
- [Quick start](#quick-start)
- [Project scripts](#project-scripts)
- [Project layout](#project-layout)
- [Tech stack and why](#tech-stack-and-why)
- [Known limits](#known-limits)
- [Credits and licences](#credits-and-licences)

## What it does

- **Draw** mountain, valley and flat lines with snapping to a grid, to vertices,
  to midpoints and to 22.5° crossings. Swap, erase, undo, redo.
- **Open** FOLD (`.fold`), ORIPA (`.cp`, `.opx`) and SVG crease patterns, and
  **save** FOLD, SVG or `.cp`, or the 3D shape on screen as `.obj` for 3D
  software. FOLD files whose edges overlap or cross are rebuilt on import.
- **Share a link** that holds the pattern itself, compressed after the `#`, so
  it opens anywhere and nothing is ever uploaded.
- **A verdict in three checks**, each shown as passed, failed or not reached:
  1. every vertex folds flat on its own (Kawasaki, Maekawa, big-little-big and
     an exact one-vertex test);
  2. the faces meet up when folded;
  3. the layers can be stacked without paper passing through paper.
- **Exact reasons.** A failing vertex is circled, with its numbers: "alternate
  angles add up to 181.40° and 178.60°". When every vertex is fine but the
  layers can't be stacked, Foldwise finds a **minimal set of faces that already
  clash** and shades it on the pattern and the folded shape.
- **Every valid folded state**, counted exactly and browsable: top view,
  bottom view and an x-ray of layer counts.
- **A 3D fold** you can scrub from flat to folded, with three paper
  stiffnesses and strain colouring that shows where paper would have to stretch.
  The fold is worked out once in a background worker, with an implicit solver
  that can't blow up, and the slider plays it, so unfolding retraces folding
  exactly. The app checks the last frame against the exact flat-folded shape
  and says whether the paper got there.
- **Layers apart:** the solved stacking order in 3D, every region of the
  folded shape drawn once per layer, pulled apart so you can turn it and look
  between the layers.
- **A library** of credited patterns: fold in half, square base, waterbomb base,
  bird base, the traditional crane, Miura-ori, a square twist, a single
  degree-4 vertex, and four that can't fold flat for four different reasons.

## How it decides, in one minute

1. **Each vertex.** Kawasaki's theorem (alternate angles sum to 180°),
   Maekawa's theorem (mountains and valleys differ by 2), the generalised
   big-little-big lemma, and for a fully assigned vertex an exact test: crimp
   away the smallest angle and repeat.
2. **The folded shape.** Every crease reflects the paper; composing reflections
   from one fixed face puts every face in its folded place. Overlaying the
   folded edges cuts the shape into cells, each covered by a known set of faces.
3. **The layers.** One variable per pair of overlapping faces (which is on top),
   with the standard constraints: crease, taco-taco, taco-tortilla,
   tortilla-tortilla and transitivity. A search with exact propagation finds and
   counts every solution. The problem is NP-hard in general (Bern & Hayes 1996),
   so the search has a time limit, and runs out honestly rather than guessing.

The maths, with sources, is in [docs/FLAT-FOLDABILITY.md](docs/FLAT-FOLDABILITY.md).
The 3D model is in [docs/SIMULATION.md](docs/SIMULATION.md). The code's design is
in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## How do we know it's right?

The engine is an independent implementation, checked against published
answers. Full details and how to rerun everything: [docs/ACCURACY.md](docs/ACCURACY.md).

| Check                                                                                            | Result                                                 |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| Flat-Folder's 741 real crease patterns: number of flat-folded states                             | **687 of 688** run match (53 over 1,200 faces not run) |
| Same files: all nine numbers (vertices, edges, faces, variables, four constraint counts, states) | 633 match exactly; the rest are explained case by case |
| Flat-Folder's 12 patterns that can't fold flat                                                   | all 12 rejected                                        |
| Hull's bounds on mountain-valley counts, degrees 4–12                                            | both bounds reached exactly                            |
| Single-vertex test against brute force                                                           | 400 of 400 agree                                       |
| 3D fold, Rigid panels, Miura-ori, against exact rigid folding                                    | within 0.54°                                           |

The one file whose state count differs is Lang's Golden Weave, whose rounded
coordinates leave it to judgement whether a few faces that nearly touch
overlap; Foldwise finds half Flat-Folder's count. ACCURACY.md says why.

## Quick start

Needs Node.js 20.19 or newer (22 recommended, see `.nvmrc`).

```sh
npm install
npm run dev        # http://localhost:5173
```

## Project scripts

| Script                          | What it does                                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------- |
| `npm run dev`                   | development server                                                                      |
| `npm run build`                 | production build in `dist/` (with its own Content-Security-Policy)                      |
| `npm run build:artifact`        | build for a sandboxed host frame in `dist-artifact/` (no own CSP, unminified)           |
| `npm run check`                 | types, lint, formatting and the unit tests                                              |
| `npm run coverage`              | unit tests with coverage                                                                |
| `npm run test:e2e`              | Playwright tests at desktop and phone sizes (set `CHROMIUM_PATH` to reuse a browser)    |
| `npm run benchmark`             | the comparison with Flat-Folder's 741 published results (downloads them into `.cache/`) |
| `node scripts/unsatisfiable.ts` | Flat-Folder's 12 patterns that can't fold flat, written to `docs/unsatisfiable.json`    |
| `node scripts/sim-accuracy.ts`  | the 3D model against exact rigid folding, written to `docs/sim-accuracy.json`           |
| `npm run screenshots`           | the README images, from a running `vite preview`                                        |

## Project layout

```
src/core     the engine: geometry, planar graphs, vertex theorems, folding, layers, solver, files
src/sim      the bar-and-hinge simulation and exact rigid kinematics
src/render   the crease pattern canvas, the folded view and the three.js scene
src/app      the page, the worker client
tests        Vitest unit tests        e2e   Playwright tests
scripts      benchmark, simulation accuracy, screenshots
docs         the maths, accuracy, simulation, patterns and architecture
```

## Tech stack and why

- **TypeScript (strict), Vite, no framework.** The engine is plain functions
  over plain data, so it runs unchanged in the page, a Web Worker, and Node.
- **Own engine.** Rabbit Ear would have made the app GPL; Flat-Folder is MIT but
  built as a UI. Writing it from the published definitions and checking it
  against Flat-Folder's published table gives an independent second opinion.
- **three.js** for the 3D view (WebGL); everything else is Canvas 2D.
- **Web Worker** for the analysis, with an on-page fallback for frames that
  don't allow workers.

## Known limits

- **NP-hard in general.** Big patterns can take long; past the time limit (15 s)
  the verdict is "not decided". The largest patterns in the benchmark (over 1,200
  faces) were not run.
- **Rounded coordinates.** Files whose angles miss Kawasaki by under 0.1° are
  treated as rounding: the verdict says "folds flat, up to rounding". On such
  files the overlap structure depends on tolerances, and one benchmark pattern
  (Lang's Golden Weave) comes out with half Flat-Folder's state count.
- **The 3D view is a simulation**, not proof: it doesn't stop paper passing
  through paper, and non-rigid patterns bend in it as real paper would. The
  "Folded flat" view comes from the solver and is exact.
- **Paper shape.** Any polygon outline works when loaded from a file; the
  editor starts from a square. Holes in the paper are not supported.
- **Files with overlapping edges** (a crease drawn on top of the paper edge,
  edges crossing without a vertex) are rebuilt from their lines on import, and
  the app says so.
- **Not tried on a real phone or in Safari or Firefox.** Tested in headless
  Chromium (desktop and Pixel 7 sizes, software WebGL).
- **Not tested by folding real paper**, including the square-twist finding in
  [docs/PATTERNS.md](docs/PATTERNS.md).

## Credits and licences

- Foldwise: MIT ([LICENSE](LICENSE)).
- The crane crease pattern file and "Bad Twist" are Jason S. Ku's, from
  Flat-Folder (MIT). Flat-Folder's published table is the benchmark.
- The simulation method is Ghassaei, Demaine and Gershenfeld's (Origami
  Simulator), with Liu and Paulino's hinge mechanics.
- three.js (MIT). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and
  [docs/PATTERNS.md](docs/PATTERNS.md) for every pattern's designer and source.
