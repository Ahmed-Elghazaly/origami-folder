# How accurate is Foldwise?

Everything here can be rerun. The numbers below are from 20 December 2026 on
Node.js 22.24.

## 1. Against Flat-Folder's published results

[Flat-Folder](https://github.com/origamimagiro/flat-folder) by Jason Ku (MIT
licence) is the reference tool for this problem. It ships 741 real crease
patterns, from small grids to complex models by well-known designers, with a
table of what it computed for each one: vertex, edge and face counts, the
number of overlapping face pairs (variables), the number of each kind of layer
constraint, and the number of valid flat-folded states.

`npm run benchmark` downloads Flat-Folder at a fixed commit
(`d50004815fb738d009e5b87b2307fbaefa717ef0`), runs Foldwise's engine on every
file and compares all nine numbers. Foldwise's engine is written from the
published maths, not ported: none of Flat-Folder's code runs in the
comparison, only its files and its table. Results, case by case, are in
[`benchmark.json`](benchmark.json).

| Outcome                                                         |   Files |
| --------------------------------------------------------------- | ------: |
| All nine numbers match                                          |     633 |
| File has changed since the table was made; states still match   |      48 |
| File repaired before analysis (overlapping edges); states match |       1 |
| Constraint counts differ slightly; states match                 |       5 |
| Number of states differs                                        |       1 |
| Not run: more than 1,200 faces                                  |      53 |
| Errors or time-outs                                             |       0 |
| **Number of states matches, of the 688 files run**              | **687** |

The run took 740 seconds in all; the median file took 61 ms and the slowest
(1,182 faces) 53 s.

What the non-matches are:

- **File has changed (48).** The table lists vertex and edge counts that differ
  from the file at that commit: the file was edited after the table was made.
  The number of states still matches in all 48.
- **Repaired (1).** Kei Morisue's _General Grievous_ has an unassigned crease
  drawn on top of part of the paper edge. Used as it stands, two faces
  disagree by 0.14 of the paper about where a corner lands, so Foldwise first
  rebuilds such files from their lines (see
  [FLAT-FOLDABILITY.md](FLAT-FOLDABILITY.md#2-where-every-face-lands-srccorefoldts-srccoreoverlapts)).
  After that it finds Flat-Folder's 122,880 states. The counts that the
  rebuild changes (772 vertices and 1,704 edges, against 773 and 1,706) and
  the tortilla-tortilla count (0 against 99) differ, because the stray crease
  is gone.
- **Constraint counts differ, states match (5).** Ku's _Checkerboard 26×26_,
  Lang's _5-Fold 2-Layer Weave_, Imai's _Sailor Suit_, Yuchao's _Bing Dwen
  Dwen_ and Shuki's _Giganotosaurus v4_ differ in one to four constraint
  counts, by 0.1% to 1%. In the Sailor Suit the taco-taco and taco-tortilla
  counts differ by 4 in opposite directions, so the same constraints are
  classified differently where folded edges very nearly coincide. The others
  were not traced to their root. Every one has exactly Flat-Folder's number of
  states.
- **States differ (1).** Lang's _Golden Weave_: Foldwise finds 2,097,152
  states, Flat-Folder 4,194,304. The file's coordinates are rounded, so its
  vertices miss Kawasaki's condition by a small angle (Foldwise's verdict is
  "nearly flat-foldable"), and Foldwise counts 4 fewer overlapping face pairs
  (3,134 against 3,138). Whether faces that very nearly touch overlap is a
  judgement about tolerance in a rounded file, and one pair more that is free
  to go either way doubles the count. Neither answer is wrong for the file as
  drawn; it is listed here as a disagreement.

Two more checks on the same data:

- Flat-Folder includes 12 examples that cannot fold flat.
  `node scripts/unsatisfiable.ts` runs them: Foldwise says "not flat-foldable"
  for all 12, four because vertices fail a local test and eight because no
  layer order exists (the slowest, Imai's old Tarantula, takes 17 s to rule
  out). Details: [`unsatisfiable.json`](unsatisfiable.json).
- The bundled crane is Flat-Folder's own file. `tests/patterns.test.ts` checks
  all nine of its numbers exactly: 58 vertices, 129 edges, 72 faces, 892
  variables, 197 taco-taco, 712 taco-tortilla, 254 tortilla-tortilla, 6,392
  transitivity, 5 states.

How the constraint counts compare: Flat-Folder counts a constraint once for
each overlapping pair of folded edges (or edge and face) that produces it,
while Foldwise's solver keeps each distinct constraint once. The benchmark
reports the per-edge count (`edgeCounts` in `src/core/constraints.ts`) so the
two tables use the same units.

## 2. The theorems, checked by brute force (`npm test`)

- **Hull's bounds.** For a vertex of degree 2n, the number of valid
  mountain-valley assignments is between 2ⁿ (generic angles) and
  2·C(2n, n−1) (all angles equal). Both bounds are reached exactly for degrees
  4 to 12, and random vertices always fall between them.
- **The single-vertex test.** On 400 random vertices of degree 4, 6 or 8 that
  satisfy Kawasaki (half of them with sectors as small as 15°), mostly with
  assignments that satisfy Maekawa, the crimp test agrees with a brute-force
  search over every layer order of the sectors, every time. It also agrees with the
  global layer solver run on the same vertex as a whole pattern.
- **Constraint tables.** Taco-taco allows exactly the 16 orders of four faces
  that don't interleave; transitivity forbids exactly the two cycles.
- **Solved states.** Every solved state stacks every cell into a strict order
  that agrees with every variable.
- **Library.** Each of the 12 bundled patterns gets its expected verdict and,
  where it is known, its number of states (Miura-ori: 1 for many sizes and
  angles; the square twist folds flat at 45° to 75° and not at 15° to 30°).
- **Files.** FOLD, ORIPA .cp and SVG round trips give the same faces, edges,
  verdict and states.

## 3. The 3D fold against exact rigid folding

The 3D view is a physical simulation, not an exact construction. How close it
is was measured against the exact motion of a rigid degree-4 vertex, computed
by loop closure and matching the textbook closed forms to 9 decimal places.
The full tables are in [SIMULATION.md](SIMULATION.md#how-close-to-exact-is-it)
and [`sim-accuracy.json`](sim-accuracy.json); in short:

- On the Miura-ori, which folds rigidly, the **Rigid panels** setting stays
  within 0.54° of the exact fold angles at 30%, 60% and 90% folded, with
  stretch under 0.1%. **Stiff** (the default) stays within 4.0°, **Flexible**
  within 16.7°.
- On a single degree-4 vertex, the error falls about tenfold each time the
  panels get ten times stiffer: the worst error at 40% folded goes 70°, 25°,
  3.2°, 0.33° for stiffness ratios 1, 10, 100, 1,000.
- The frames the app plays are these rest shapes. For the 6 × 6 Miura-ori, the
  bird base and the lone vertex, every crease of every tenth frame of the
  recorded path matches the solver brought to rest at the same fold amount to
  0.01° or better (`tests/sim.test.ts` checks the vertex).
- The crane, which can't fold rigidly, lands on its exact flat-folded shape on
  stiff paper to 1.6 × 10⁻¹³ of the paper size, with no bar stretched more than
  6% on the way (`tests/sim.test.ts`, and in the browser, `e2e/app.spec.ts`).
- So the 3D view shows what the paper does, closely for rigid patterns on the
  Rigid setting. It does not decide flat-foldability; the checks above do.

## What has not been checked

- Patterns with more than 1,200 faces (53 of Flat-Folder's files) were not run
  in the benchmark. They load in the app, but the layer search may hit its
  time limit there.
- The app was tested in Chromium at desktop and phone sizes (Playwright, 22
  tests), not in Safari or Firefox and not on real phones.
- The fold path is the one the physics finds from a flat sheet. Where a
  pattern can fold in more than one way, only the last frame is checked, against
  the exact flat-folded shape.
- No pattern was folded in real paper for this project. The library patterns
  are standard ones whose foldability is well known, and the verdicts agree
  with that.
- The five small constraint-count differences above were not traced to their
  root.
