# The pattern library

Every pattern in the app, who designed it, where its coordinates came from,
and what the engine finds. `tests/patterns.test.ts` re-checks every row.

| Pattern                             | Design                | Coordinates                                                                                   | Result                                                                                         | Checked against                                                                                                                 |
| ----------------------------------- | --------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Fold in half                        | everyone              | built in `src/core/patterns.ts`                                                               | folds flat, 1 state                                                                            | by hand                                                                                                                         |
| Square base                         | traditional           | built: both midlines mountain, one diagonal valley                                            | folds flat, 1 state                                                                            | Origami Simulator's `squareBase.svg` has the same lines; engine agrees                                                          |
| Waterbomb base                      | traditional           | built: both diagonals mountain, one midline valley                                            | folds flat, 1 state                                                                            | Maekawa (4 M + 2 V at the centre) and Kawasaki (45+90+45)                                                                       |
| Bird base                           | traditional           | built: kite creases at exactly 22.5° (inner points at ½·tan 22.5° from the edge midlines)     | folds flat, 1 state                                                                            | Origami Simulator's `birdBase.svg` has the same structure but rounded coordinates (3/14 for 0.2071)                             |
| Crane                               | traditional (orizuru) | Jason S. Ku's FOLD file from Flat-Folder's examples, MIT (`004_traditional_Crane.fold`)       | folds flat, **5 states**                                                                       | Flat-Folder's published table: 58 vertices, 129 edges, 72 faces, 892 pairs, 197/712/254/6,392 constraints, 5 states — all equal |
| Miura-ori                           | Koryo Miura           | built: 6 × 6 cells, 70° parallelograms, zig-zags alternate M/V                                | folds flat, 1 state                                                                            | Flat-Folder's ORIPA Miura-ori also has 1 state; the 3D model matches exact rigid kinematics (docs/SIMULATION.md)                |
| Square twist                        | Shuzo Fujimoto        | built: 60° twist, the twist's own outline (as in Origami Simulator's `singlesquaretwist.svg`) | folds flat, 1 state                                                                            | Origami Simulator's file (rounded) gives the same answer                                                                        |
| Four creases at a point             | geometry              | built: sectors 70°, 80°, 110°, 100°, V M M M                                                  | folds flat, 1 state                                                                            | exact rigid kinematics and its closed form                                                                                      |
| Square twist on a square sheet      | Jason S. Ku           | Flat-Folder's unsatisfiable examples, MIT (`001_ku_Bad_Twist.fold`)                           | **can't fold flat**: every vertex passes, no stacking exists; a minimal set of 5 faces clashes | Flat-Folder files it as unsatisfiable                                                                                           |
| Angles that don't add up            | demonstration         | built: sectors 70°, 85°, 111.4°, 93.6°                                                        | Kawasaki fails (181.4° / 178.6°)                                                               | by hand                                                                                                                         |
| Square base with one crease flipped | demonstration         | built                                                                                         | Maekawa fails (3 M, 3 V)                                                                       | by hand                                                                                                                         |
| Big-little-big                      | demonstration         | built: sectors 40°, 95°, 140°, 85°, both creases of the 40° sector mountain                   | big-little-big fails                                                                           | Kawasaki and Maekawa both hold, by hand                                                                                         |

## A finding about square twists

With the construction in `squareTwist()`, the engine finds that the square
twist folds flat when the pleats turn 45°, 60° or 75° from the square's sides,
and can't when they turn 15° or 30°, on a square sheet and on the trimmed
outline alike. At 15° and 30° every vertex still passes Kawasaki, Maekawa,
big-little-big and the exact one-vertex test: the failure is purely in the
layer order. This is the same kind of failure as Ku's "Bad Twist". It has not
been checked by folding real paper.

## Designs not included

Flat-Folder's examples also include hundreds of designs by living origami
artists (Ku, Lang, Komatsu, Kamiya and others). They are used only by the
benchmark (`npm run benchmark`), which downloads them into `.cache/`; they are
not part of this project and are not shipped in the app.
