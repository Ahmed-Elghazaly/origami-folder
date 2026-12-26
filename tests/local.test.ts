import { describe, expect, it } from 'vitest';

import { analyze } from '../src/core/analyze.ts';
import type { Assignment } from '../src/core/cp.ts';
import { bigLittleBig, countValidAssignments, crimpReduce } from '../src/core/local.ts';
import { bruteForceVertex, kawasakiSectors, rad, rng, vertexPattern } from './helpers.ts';

const binom = (n: number, k: number): number => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
};

describe("Hull's bounds on valid mountain-valley assignments (degree 2n)", () => {
  it('equal angles reach the upper bound 2·C(2n, n−1)', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const sectors = new Array<number>(2 * n).fill(Math.PI / n);
      expect(countValidAssignments(sectors), `degree ${2 * n}`).toBe(2 * binom(2 * n, n - 1));
    }
  });
  it('generic angles reach the lower bound 2^n', () => {
    const r = rng(7);
    for (const n of [2, 3, 4, 5, 6]) {
      for (let t = 0; t < 5; t++) {
        const sectors = kawasakiSectors(n, r);
        expect(countValidAssignments(sectors), `degree ${2 * n}`).toBe(2 ** n);
      }
    }
  });
  it('every count lies between the bounds', () => {
    const r = rng(11);
    for (let t = 0; t < 60; t++) {
      const n = 2 + Math.floor(r() * 4);
      const sectors = kawasakiSectors(n, r, rad(15)); // on a 15° grid, so equal angles happen
      const c = countValidAssignments(sectors);
      expect(c).toBeGreaterThanOrEqual(2 ** n);
      expect(c).toBeLessThanOrEqual(2 * binom(2 * n, n - 1));
    }
  });
});

describe('crimp test against brute-force layer orders', () => {
  it('agrees on 400 random vertices of degree 4 to 8', () => {
    const r = rng(2026);
    let foldable = 0;
    for (let t = 0; t < 400; t++) {
      const n = 2 + Math.floor(r() * 3);
      const sectors = kawasakiSectors(n, r, t % 2 === 0 ? rad(15) : 0);
      const asg: Assignment[] = sectors.map(() => (r() < 0.5 ? 'M' : 'V'));
      const m = asg.filter((a) => a === 'M').length;
      if (Math.abs(2 * m - 2 * n) !== 2 && r() < 0.7) {
        // Mostly test Maekawa-satisfying assignments, the hard cases.
        asg[0] = asg[0] === 'M' ? 'V' : 'M';
      }
      const want = bruteForceVertex(sectors, asg);
      const mm = asg.filter((a) => a === 'M').length;
      const got = Math.abs(2 * mm - 2 * n) === 2 && crimpReduce(sectors, asg).ok;
      expect(got, `${sectors.map((s) => ((s * 180) / Math.PI).toFixed(1)).join(',')} ${asg.join('')}`).toBe(
        want,
      );
      if (want) foldable++;
    }
    expect(foldable).toBeGreaterThan(50);
  });

  it('agrees with the global layer solver on single-vertex patterns', () => {
    const r = rng(5);
    for (let t = 0; t < 60; t++) {
      const n = 2 + Math.floor(r() * 2);
      const sectors = kawasakiSectors(n, r, rad(15));
      if (sectors.some((s) => s > Math.PI * 0.95)) continue;
      const asg: Assignment[] = sectors.map(() => (r() < 0.5 ? 'M' : 'V'));
      const a = analyze(vertexPattern(sectors, asg), { alwaysSolve: true });
      const want = bruteForceVertex(sectors, asg);
      expect(a.solve?.ok ?? false, asg.join('')).toBe(want);
      expect(a.verdict === 'flat-foldable').toBe(want);
    }
  });
});

describe('big-little-big', () => {
  it('flags a small sector between two equal creases', () => {
    const s = [40, 95, 140, 85].map(rad);
    expect(bigLittleBig(s, ['M', 'M', 'V', 'M'])).toHaveLength(1);
    expect(bigLittleBig(s, ['V', 'M', 'M', 'M'])).toHaveLength(0);
  });
  it('generalises to runs of equal sectors', () => {
    // Two equal 30° sectors between larger ones: 3 creases need |M − V| = 1.
    const s = [30, 30, 150, 150].map(rad);
    expect(bigLittleBig(s, ['M', 'M', 'M', 'V'])).toHaveLength(1);
    expect(bigLittleBig(s, ['M', 'V', 'M', 'M'])).toHaveLength(0);
  });
});

describe('vertex reports', () => {
  it('explains each kind of failure in words with numbers', () => {
    const kaw = analyze(vertexPattern([80, 100, 95, 85].map(rad), ['M', 'M', 'M', 'V']));
    expect(kaw.badVertices[0]?.issues[0]?.text).toMatch(/Kawasaki.*175\.00°.*185\.00°/);
    const mae = analyze(vertexPattern([90, 90, 90, 90].map(rad), ['M', 'M', 'V', 'V']));
    expect(mae.badVertices[0]?.issues[0]?.text).toMatch(/Maekawa.*2 mountain and 2 valley/);
    const odd = analyze(vertexPattern([120, 120, 120].map(rad), ['M', 'M', 'V']));
    expect(odd.badVertices[0]?.issues[0]?.kind).toBe('odd');
  });
});
