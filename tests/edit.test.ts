import { describe, expect, it } from 'vitest';

import { analyze } from '../src/core/analyze.ts';
import { fromLines, squarePaper } from '../src/core/cp.ts';
import { addLine, eraseEdge, flipAll, flipEdge, History, nearestEdge, snap } from '../src/core/edit.ts';
import type { Summary } from '../src/core/summary.ts';
import { Analyzer } from '../src/core/summary.ts';
import { describeVerdict } from '../src/core/verdict.ts';
import { LIBRARY } from '../src/core/library.ts';

const blank = (): ReturnType<typeof fromLines> => fromLines(squarePaper());

describe('editing', () => {
  it('draws, flips and erases creases, building a square base step by step', () => {
    let cp = blank();
    cp = addLine(cp, [0.5, 0], [0.5, 1], 'M');
    cp = addLine(cp, [0, 0.5], [1, 0.5], 'M');
    cp = addLine(cp, [0, 0], [1, 1], 'M');
    expect(analyze(cp).verdict).toBe('not-flat-foldable'); // 6 mountains at the centre
    const diag = cp.edges.findIndex(
      ([u, v], k) =>
        cp.assignments[k] === 'M' && cp.vertices[u]?.[0] === 0 && cp.vertices[u][1] === 0 && v >= 0,
    );
    cp = flipEdge(cp, diag);
    const other = nearestEdge(cp, [0.75, 0.75], 0.05);
    cp = flipEdge(cp, other);
    expect(analyze(cp).verdict).toBe('flat-foldable');
    const before = cp.edges.length;
    cp = eraseEdge(cp, nearestEdge(cp, [0.5, 0.25], 0.05));
    expect(cp.edges.length).toBe(before - 2); // the crease, and the split it left in the paper's edge
  });
  it('never erases or flips the paper edge', () => {
    const cp = blank();
    expect(eraseEdge(cp, 0)).toBe(cp);
    expect(flipEdge(cp, 0)).toBe(cp);
  });
  it('flipAll swaps every mountain and valley and keeps the verdict', () => {
    const e = LIBRARY.find((x) => x.id === 'bird-base');
    const cp = (e as (typeof LIBRARY)[number]).build();
    const f = flipAll(cp);
    expect(f.assignments.filter((a) => a === 'M').length).toBe(
      cp.assignments.filter((a) => a === 'V').length,
    );
    expect(analyze(f).verdict).toBe('flat-foldable');
  });
  it('snaps to vertices first, then the grid, then 22.5° crossings', () => {
    const cp = addLine(blank(), [0, 0], [1, 1], 'V');
    expect(snap(cp, [0.985, 0.02], { grid: 8, radius: 0.04 }).kind).toBe('vertex');
    expect(snap(cp, [0.24, 0.76], { grid: 8, radius: 0.04 }).p).toEqual([0.25, 0.75]);
    const s = snap(cp, [0.7, 0.69], { grid: 0, radius: 0.04, from: [1, 0] });
    expect(s.kind).toBe('intersection');
    expect(s.p[0]).toBeCloseTo(s.p[1], 9);
    expect(snap(cp, [0.3, 0.6], { grid: 0, radius: 0.01 }).kind).toBe('free');
  });
  it('keeps an undo history', () => {
    const h = new History(blank());
    const a = addLine(h.current, [0.5, 0], [0.5, 1], 'V');
    h.push(a);
    expect(h.canUndo).toBe(true);
    h.undo();
    expect(h.current.edges.length).toBe(4);
    h.redo();
    expect(h.current).toBe(a);
  });
});

describe('verdict wording', () => {
  const run = (id: string): Summary =>
    new Analyzer().run((LIBRARY.find((e) => e.id === id) as (typeof LIBRARY)[number]).build());
  it('passes all three checks for the crane, and says how many states', () => {
    const v = describeVerdict(run('crane'));
    expect(v.kind).toBe('ok');
    expect(v.checks.map((c) => c.state)).toEqual(['ok', 'ok', 'ok']);
    expect(v.sub).toMatch(/5 ways/);
  });
  it('stops at the first failed check and names the theorem', () => {
    const v = describeVerdict(run('maekawa-fail'));
    expect(v.kind).toBe('bad');
    expect(v.checks[0]?.detail).toMatch(/Maekawa/);
    expect(v.checks.slice(1).every((c) => c.state === 'skip')).toBe(true);
  });
  it('blames the layers, with an explanation, for the bad twist', () => {
    const s = run('bad-twist');
    const v = describeVerdict(s);
    expect(v.checks.map((c) => c.state)).toEqual(['ok', 'ok', 'bad']);
    expect(s.explanation?.faces).toHaveLength(5);
    expect(new Analyzer().run(blank()).verdict).toBe('flat-foldable');
  });
});
