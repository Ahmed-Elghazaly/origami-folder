import { describe, expect, it } from 'vitest';

import { buildGraph, fromLines, squarePaper } from '../src/core/cp.ts';
import { buildFaces, planarize, planarizeAdaptive } from '../src/core/planar.ts';

describe('planarize', () => {
  it('splits crossing segments into four edges at one shared point', () => {
    const g = planarize(
      [
        { a: [0, 0], b: [1, 1] },
        { a: [0, 1], b: [1, 0] },
      ],
      1e-9,
    );
    expect(g.points).toHaveLength(5);
    expect(g.edges).toHaveLength(4);
  });
  it('merges overlapping collinear segments and remembers both sources', () => {
    const g = planarize(
      [
        { a: [0, 0], b: [2, 0] },
        { a: [1, 0], b: [3, 0] },
      ],
      1e-9,
    );
    expect(g.edges).toHaveLength(3);
    const middle = g.edges.find((e) => e.sources.length === 2);
    expect(middle?.sources.sort()).toEqual([0, 1]);
  });
  it('splits at T-junctions and merges endpoints closer than eps', () => {
    const g = planarize(
      [
        { a: [0, 0], b: [2, 0] },
        { a: [1, 1e-12], b: [1, 1] },
      ],
      1e-9,
    );
    expect(g.points).toHaveLength(4);
    expect(g.edges).toHaveLength(3);
  });
  it('chooses a tolerance that survives float noise', () => {
    const n = 1e-10;
    const g = planarizeAdaptive([
      { a: [0, 0], b: [1, 0] },
      { a: [1 + n, n], b: [1, 1] },
      { a: [1, 1 - n], b: [0, 1] },
      { a: [n, 1], b: [0, 0] },
    ]);
    expect(g.points).toHaveLength(4);
    expect(
      buildFaces(
        g.points,
        g.edges.map((e) => e.v),
      ).faces,
    ).toHaveLength(1);
  });
});

describe('faces', () => {
  it('finds the 8 triangles of a square with both diagonals and midlines', () => {
    const cp = fromLines([
      ...squarePaper(),
      { a: [0, 0], b: [1, 1], assignment: 'M' },
      { a: [0, 1], b: [1, 0], assignment: 'M' },
      { a: [0.5, 0], b: [0.5, 1], assignment: 'V' },
      { a: [0, 0.5], b: [1, 0.5], assignment: 'V' },
    ]);
    const g = buildGraph(cp);
    expect(g.faces).toHaveLength(8);
    expect(g.area).toBeCloseTo(1, 12);
    expect(g.boundaryVertex.filter(Boolean)).toHaveLength(8);
  });
  it('reports lines floating inside the paper', () => {
    const cp = fromLines([...squarePaper(), { a: [0.3, 0.5], b: [0.7, 0.5], assignment: 'M' }]);
    const g = buildGraph(cp);
    expect(g.faces).toHaveLength(1);
    expect(g.floatingEdges).toHaveLength(1);
  });
  it('drops leftover degree-2 vertices in the middle of a straight crease', () => {
    const cp = fromLines([
      ...squarePaper(),
      { a: [0.5, 0], b: [0.5, 0.5], assignment: 'V' },
      { a: [0.5, 0.5], b: [0.5, 1], assignment: 'V' },
    ]);
    expect(cp.edges.filter((_, k) => cp.assignments[k] === 'V')).toHaveLength(1);
  });
});
