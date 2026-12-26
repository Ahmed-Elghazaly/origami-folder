import { describe, expect, it } from 'vitest';

import { analyze } from '../src/core/analyze.ts';
import { LIBRARY } from '../src/core/library.ts';
import { miuraOri, squareTwist } from '../src/core/patterns.ts';

describe('library', () => {
  for (const e of LIBRARY) {
    it(`${e.title}: ${e.expect.verdict}${e.expect.states ? `, ${e.expect.states} state(s)` : ''}`, () => {
      const a = analyze(e.build());
      expect(a.verdict).toBe(e.expect.verdict);
      if (e.expect.states) expect(a.solve?.states).toBe(e.expect.states);
      if (e.expect.reason === 'layers') {
        expect(a.badVertices).toHaveLength(0);
        expect(a.solve?.ok).toBe(false);
      } else if (e.expect.reason) {
        expect(a.badVertices.flatMap((v) => v.issues.map((i) => i.kind))).toContain(e.expect.reason);
      }
    });
  }
  it('the crane matches Flat-Folder’s published table exactly', () => {
    const crane = LIBRARY.find((e) => e.id === 'crane');
    const a = analyze((crane as (typeof LIBRARY)[number]).build());
    expect([a.graph.vertices.length, a.graph.edges.length, a.graph.faces.length]).toEqual([58, 129, 72]);
    expect(a.system?.pairs.length).toBe(892);
    expect(a.system?.edgeCounts).toEqual([197, 712, 254, 6392]);
    expect(a.solve?.components.map((c) => c.count)).toEqual([5]);
  });
});

describe('parametric patterns', () => {
  it('Miura-ori folds flat with one state for many sizes and angles', () => {
    for (const [rows, cols, angle] of [
      [2, 2, 70],
      [3, 5, 80],
      [6, 4, 65],
    ] as const) {
      const a = analyze(miuraOri({ rows, cols, angle }));
      expect(a.verdict, `${rows}x${cols} ${angle}°`).toBe('flat-foldable');
      expect(a.solve?.states).toBe('1');
    }
  });
  it('the square twist folds flat at 45°–75° and not at 15°–30° (all local tests pass either way)', () => {
    for (const paper of ['square', 'trimmed'] as const) {
      for (const t of [15, 30]) {
        const a = analyze(squareTwist({ side: 0.3, twist: t, paper }));
        expect(a.badVertices).toHaveLength(0);
        expect(a.verdict).toBe('not-flat-foldable');
      }
      for (const t of [45, 60, 75])
        expect(analyze(squareTwist({ side: 0.3, twist: t, paper })).verdict).toBe('flat-foldable');
    }
  });
  it('rejects a Miura angle too shallow for the grid', () => {
    expect(() => miuraOri({ rows: 2, cols: 8, angle: 20 })).toThrow(RangeError);
  });
});
