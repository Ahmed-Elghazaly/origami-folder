# Changelog

## 1.1.0 (2026-12-26)

- Fixed: the crane shook and tangled in the 3D view when folded and unfolded.
  Creases were driven round past ±180° and their unwrapped angles counted the
  turns, so unfolding had to unwind them (up to 455° on stiff paper; on
  flexible paper the explicit integrator blew up). The 3D fold is now worked
  out once, in a worker, and the slider plays it: unfolding retraces folding
  exactly, and nothing moves while the slider is still. Regression tests in
  `tests/sim.test.ts` and `e2e/app.spec.ts`.
- New solvers: implicit backward-Euler steps (stable at any step size),
  Newton's method with the full Hessian to bring each frame exactly to rest, and
  contact that stops a hinge folding past flat.
- The app checks the last frame against the exact flat-folded shape and says
  whether the paper got there (the crane does on stiff paper, to 1.6 × 10⁻¹³).
- Layers apart: the solved stacking order in 3D, pulled apart.
- Share links that carry the pattern itself after `#p=`, compressed.
- Save the 3D shape on screen as a Wavefront `.obj` file.
- `scripts/sim-accuracy.ts` runs in under 3 seconds with the Newton solver.

## 1.0.0 (2026-12-20)

- Crease pattern editor: mountain, valley and flat lines with snapping to the
  grid, vertices, midpoints and 22.5° crossings; swap, erase, undo.
- Flat-foldability in three stages: per-vertex theorems with an exact
  one-vertex test, folded geometry, and an exact counting search over layer
  orders, with a minimal set of clashing faces when there is none.
- Exact flat-folded view (top, bottom, x-ray) and every valid state.
- 3D bar-and-hinge simulation with three paper stiffnesses and strain colouring.
- FOLD, ORIPA .cp/.opx and SVG import, rebuilding FOLD files whose edges
  overlap or cross; FOLD, SVG and .cp export.
- Pattern library with credits; benchmark against Flat-Folder's 741 published
  results; simulation checked against exact rigid folding.
