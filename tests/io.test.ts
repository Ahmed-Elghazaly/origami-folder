import { describe, expect, it } from 'vitest';

import { analyze } from '../src/core/analyze.ts';
import {
  importFile,
  ImportError,
  parseCp,
  parseFold,
  parseOpx,
  parseSvg,
  toCp,
  toFold,
  toSvg,
} from '../src/core/io.ts';
import { birdBase, miuraOri } from '../src/core/patterns.ts';

const sameShape = (a: ReturnType<typeof analyze>, b: ReturnType<typeof analyze>): void => {
  expect(b.graph.faces.length).toBe(a.graph.faces.length);
  expect(b.graph.edges.length).toBe(a.graph.edges.length);
  expect(b.verdict).toBe(a.verdict);
  expect(b.solve?.states).toBe(a.solve?.states);
};

describe('round trips', () => {
  const cp = birdBase();
  const base = analyze(cp);
  it('FOLD', () => {
    sameShape(base, analyze(parseFold(toFold(cp, { title: 'Bird base' })).cp));
  });
  it('ORIPA .cp', () => {
    sameShape(base, analyze(parseCp(toCp(cp)).cp));
  });
  it('SVG', () => {
    sameShape(base, analyze(parseSvg(toSvg(cp)).cp));
  });
  it('keeps the title and the faces in FOLD', () => {
    const f = parseFold(toFold(miuraOri({ rows: 3, cols: 3, angle: 70 }), { title: 'M' }, base.graph.faces));
    expect(f.title).toBe('M');
    expect(f.cp.faces?.length).toBe(base.graph.faces.length);
  });
});

describe('formats', () => {
  it('keeps a planar FOLD file as it is, and rebuilds one whose edges overlap', () => {
    // A half fold with a valley crease, plus an unassigned crease drawn on top of
    // half the left paper edge: the same fault as a real file in Flat-Folder's set.
    const fold = (extra: boolean): string =>
      JSON.stringify({
        vertices_coords: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0.5, 0],
          [0.5, 1],
          [0, 0.5],
        ],
        edges_vertices: [
          [0, 4],
          [4, 1],
          [1, 2],
          [2, 5],
          [5, 3],
          [3, 6],
          [6, 0],
          [4, 5],
          ...(extra ? [[0, 6]] : []),
        ],
        edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'V', ...(extra ? ['U'] : [])],
      });
    const clean = parseFold(fold(false));
    expect(clean.repaired).toBeUndefined();
    expect(clean.cp.edges).toHaveLength(8);
    const bad = parseFold(fold(true));
    expect(bad.repaired).toEqual({ edgesBefore: 9, edgesAfter: 7 });
    expect(bad.cp.assignments.filter((a) => a === 'U')).toHaveLength(0);
    expect(analyze(bad.cp).verdict).toBe('flat-foldable');
  });
  it('reads ORIPA .opx', () => {
    const line = (t: number, x0: number, y0: number, x1: number, y1: number): string =>
      `<object class="oripa.OriLineProxy"><void property="type"><int>${t}</int></void><void property="x0"><double>${x0}</double></void><void property="x1"><double>${x1}</double></void><void property="y0"><double>${y0}</double></void><void property="y1"><double>${y1}</double></void></object>`;
    const doc = [
      line(1, -200, -200, 200, -200),
      line(1, 200, -200, 200, 200),
      line(1, 200, 200, -200, 200),
      line(1, -200, 200, -200, -200),
      line(3, 0, -200, 0, 200),
    ].join('\n');
    const a = analyze(parseOpx(doc).cp);
    expect(a.graph.faces).toHaveLength(2);
    expect(a.verdict).toBe('flat-foldable');
  });
  it('reads SVG paths and colours, and treats a file without boundary as cut to its bounding box', () => {
    const svg = `<svg><path d="M0,0 L100,100" style="stroke:#ff0000"/><path d="M0 0 H100 V100 H0 Z" stroke="black"/></svg>`;
    const a = analyze(parseSvg(svg).cp);
    expect(a.graph.faces).toHaveLength(2);
    expect(a.graph.assignments.filter((x) => x === 'M')).toHaveLength(1);
  });
  it('explains what is wrong with a bad file', () => {
    expect(() => importFile('x.fold', '{oops')).toThrow(ImportError);
    expect(() => importFile('x.fold', '{"vertices_coords": [[0,0]], "edges_vertices": [[0,5]]}')).toThrow(
      /doesn't exist/,
    );
    expect(() => importFile('x.pdf', '%PDF-1.4')).toThrow(/aren't supported/);
    expect(importFile('download', toFold(birdBase(), { title: 'B' })).title).toBe('B');
  });
});
