# Changelog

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
