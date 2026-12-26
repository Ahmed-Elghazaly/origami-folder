import { describe, expect, it } from 'vitest';

import { analyze } from '../src/core/analyze.ts';
import { allowed, Kind } from '../src/core/constraints.ts';
import { cellStacks, explainFailure } from '../src/core/layers.ts';
import { LIBRARY } from '../src/core/library.ts';
import { stateValues } from '../src/core/solver.ts';

describe('constraint tables', () => {
  it('taco-taco allows exactly the 16 non-interleaving orders of four faces', () => {
    let n = 0;
    for (let m = 0; m < 64; m++) {
      const vals = [0, 1, 2, 3, 4, 5].map((i) => ((m >> i) & 1) + 1);
      if (allowed(Kind.TacoTaco, vals)) n++;
    }
    expect(n).toBe(16);
  });
  it('transitivity forbids the two cycles', () => {
    let n = 0;
    for (let m = 0; m < 8; m++)
      if (
        allowed(
          Kind.Transitivity,
          [0, 1, 2].map((i) => ((m >> i) & 1) + 1),
        )
      )
        n++;
    expect(n).toBe(6);
  });
});

describe('solved states', () => {
  it('stacks every cell into a strict order consistent with the variables', () => {
    const crane = LIBRARY.find((e) => e.id === 'crane');
    const a = analyze((crane as (typeof LIBRARY)[number]).build());
    expect(a.solve?.states).toBe('5');
    for (let k = 0; k < 5; k++) {
      const stacks = cellStacks(
        a.overlap as NonNullable<typeof a.overlap>,
        a.system as NonNullable<typeof a.system>,
        stateValues(a.solve as NonNullable<typeof a.solve>, k),
      );
      stacks.forEach((s, ci) => {
        expect(new Set(s).size).toBe(a.overlap?.cellFaces[ci]?.length);
      });
    }
  });
  it('explains the bad twist with a small minimal set of faces', () => {
    const e = LIBRARY.find((x) => x.id === 'bad-twist');
    const a = analyze((e as (typeof LIBRARY)[number]).build());
    expect(a.badVertices).toHaveLength(0);
    expect(a.solve?.ok).toBe(false);
    const why = explainFailure(a.system as NonNullable<typeof a.system>);
    expect(why?.minimal).toBe(true);
    expect(why?.faces.length).toBe(5);
  });
  it('gives up honestly when the time budget runs out', () => {
    const e = LIBRARY.find((x) => x.id === 'crane');
    const a = analyze((e as (typeof LIBRARY)[number]).build(), { timeBudgetMs: 0 });
    expect(['unknown', 'flat-foldable']).toContain(a.verdict);
    if (a.verdict === 'unknown') expect(a.solve?.states).toBe('?');
  });
});
