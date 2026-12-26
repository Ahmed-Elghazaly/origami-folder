# Will it fold flat? The maths, and how Foldwise decides

A crease pattern is a drawing of straight lines on a sheet, each a **mountain**
(M) or **valley** (V) fold, seen from the side the pattern is drawn on.
Folding it _flat_ means every crease turns a full 180° and the result lies in
a plane, with no paper stretched, torn or passing through other paper.

Foldwise answers in three stages, each a necessary condition for the next. It
reports the first stage that fails, and where.

## 1. Every vertex on its own (`src/core/local.ts`)

At an interior vertex with sector angles θ₁, θ₂, …, θₙ between consecutive
creases (flat lines, F, are ignored):

| Condition                                          | Statement                                                                                                                                                                                         | Source                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Even degree                                        | n is even (a crease can't stop in mid-paper, n ≠ 1)                                                                                                                                               | follows from Maekawa                                                              |
| **Kawasaki–Justin**                                | θ₁ − θ₂ + θ₃ − … = 0, so each alternate set of angles adds up to 180°                                                                                                                             | Kawasaki 1989; Justin 1986                                                        |
| **Maekawa–Justin**                                 | \|M − V\| = 2                                                                                                                                                                                     | Maekawa; Justin 1986                                                              |
| **Big-little-big** (generalised)                   | if k consecutive equal sectors are strictly smaller than both neighbours, their k + 1 creases have \|M − V\| ≤ 1 (= 0 when k + 1 is even); for k = 1: the two creases differ                      | Kawasaki; generalised by Hull (_Origametry_, 2020; Demaine & O'Rourke 2007 §12.2) |
| **Exact one-vertex test** (only when all assigned) | repeatedly _crimp_ a sector no larger than its neighbours whose two creases disagree (merging three sectors into θᵢ₋₁ − θᵢ + θᵢ₊₁); it folds flat iff this ends with two equal creases 180° apart | Demaine & O'Rourke, _Geometric Folding Algorithms_ (2007), §12.2                  |

Kawasaki is checked with a tolerance of 10⁻⁵ rad (0.00057°), the value Flat-Folder
uses. A miss smaller than 0.1° is reported as a warning, because it is almost
always rounding in a file; the layer stage still runs.

Every failure says which theorem failed, at which vertex, with the numbers
(for example "alternate angles add up to 181.40° and 178.60°"), and highlights
the creases involved.

## 2. Where every face lands (`src/core/fold.ts`, `src/core/overlap.ts`)

Folding flat reflects the paper across each M, V or unassigned crease (F lines
don't reflect). A breadth-first walk from one fixed face composes the
reflections. When Kawasaki holds at every interior vertex, every route round a
vertex agrees, so each vertex lands in one place; the largest disagreement is
reported (it is ~10⁻¹³ on the bundled crane).

This needs the crease pattern itself to be a proper planar graph. A FOLD file
is used as it stands, with its own faces, unless its edges overlap or cross
(`repairNonPlanar` in `src/core/io.ts` tests this at a billionth of the paper
size). Then it is rebuilt from its lines, and where a crease lies on the paper
edge the edge wins. One file in Flat-Folder's set needs this: Kei Morisue's
General Grievous has an unassigned crease drawn along part of the left edge,
which as drawn makes two faces disagree by 0.14 of the paper about where a
corner lands. Rebuilt, it gives Flat-Folder's 122,880 states.

All folded edges are overlaid and cut into a planar arrangement
(`src/core/planar.ts`: crossing and collinear segments split, endpoints within
a tolerance merged). Its faces are the **cells** of the folded shape; a point
inside each cell is tested against every folded face, giving the set of faces
stacked in that cell. The merging tolerance is chosen from the data, after
Flat-Folder: shrink it from ⅛ of the shortest segment until the vertex and
edge counts stay the same three times running.

## 3. A stacking order for the layers (`src/core/constraints.ts`, `src/core/solver.ts`)

Every pair of faces that share a cell gets one Boolean variable: which is on
top. The rules a valid flat-folded state must obey are the standard ones
(Demaine & O'Rourke 2007, ch. 11–12; Akitaya et al. 2016; Ku's Flat-Folder):

- **Crease.** Across a mountain or valley the order is fixed. Seen from above,
  with face _x_ showing its front, a valley puts its neighbour _y_ on top; a
  mountain puts it underneath. (The simulation test in `tests/sim.test.ts`
  checks this convention against the 3D model.)
- **Taco-taco.** Two creases that fold onto the same line and open to the same
  side form two "tacos"; their layers must nest or sit apart, never interleave.
  16 of the 24 orders of the four faces are allowed.
- **Taco-tortilla.** A face lying across a folded crease can't go between the
  crease's two layers.
- **Tortilla-tortilla.** Two flat (F) seams that land on each other keep the
  layers on one side in the same order as on the other.
- **Transitivity.** Three faces that share a cell can't form a cycle.

Which kind a pair of coincident edges gives is decided locally: from which side
of the shared line each face lies on (the cells on the left and right of the
folded segment). Opposite-facing tacos impose nothing, as in the textbook
definition.

### Solving

Deciding flat-foldability is **NP-hard** in general, both with and without a
mountain-valley assignment (Bern & Hayes 1996; a gap in their proof was closed
by Akitaya, Cheung, Demaine, Horiyama, Hull, Ku, Tachi & Uehara, "Box pleating
is hard", 2016). There is no fast exact method for every input, so Foldwise
does an exhaustive search that is exact when it finishes:

1. Fix the crease orders and propagate. Each constraint kind has a table, built
   once from the allowed complete assignments, that says for any partial
   assignment of its pairs whether it is already broken and which pairs are now
   forced (generalised arc consistency).
2. Split the remaining variables into groups that no live constraint joins; the
   number of states is the product of the groups' counts.
3. Count each group by depth-first search with the same propagation, keeping up
   to 64 solutions per group so you can browse the states.

The search has a time budget (15 s in the app). If it runs out the answer is
"not decided", never a guess.

### Explaining a failure (`src/core/layers.ts`)

When no stacking exists, Foldwise looks for a small set of faces that already
can't be stacked among themselves: restrict the problem to a subset of faces
(only their pairs and constraints), and drop faces, in halving chunks and then
one at a time, while the subset stays unsolvable. Satisfiability only grows as
faces are removed, so one final pass one face at a time leaves a **minimal**
set: dropping any one of its faces makes the rest stackable. It is a
certificate: whatever the rest of the paper does, these faces clash. (Minimal
is not necessarily smallest; finding the smallest is harder still.)

## What the 3D view is not

The 3D fold (docs/SIMULATION.md) is a physical model, not part of the verdict.
It doesn't detect paper passing through paper, so the "Folded flat" view, built
from the solved layer order, is the one to trust at 100%.

## References

- J. Justin, "Mathematics of origami, part 9", _British Origami_ (1986).
- T. Kawasaki, "On the relation between mountain-creases and valley-creases of a flat origami", _Origami Science and Art_ (1989).
- M. Bern and B. Hayes, "The complexity of flat origami", _SODA_ (1996).
- T. C. Hull, "The combinatorics of flat folds: a survey", _Origami³_ (2002); _Origametry_ (Cambridge, 2020).
- E. D. Demaine and J. O'Rourke, _Geometric Folding Algorithms: Linkages, Origami, Polyhedra_ (Cambridge, 2007).
- H. A. Akitaya et al., "Box pleating is hard", _JCDCGG 2015_, LNCS 9943 (2016).
- J. S. Ku, Flat-Folder, https://github.com/origamimagiro/flat-folder (MIT).
