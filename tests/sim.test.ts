import { describe, expect, it } from 'vitest';

import { analyze } from '../src/core/analyze.ts';
import { buildGraph, type Graph } from '../src/core/cp.ts';
import { above } from '../src/core/layers.ts';
import { stateValues } from '../src/core/solver.ts';
import { degree4Vertex, halfFold, miuraOri, waterbombBase } from '../src/core/patterns.ts';
import { closureError, degree4Branch } from '../src/sim/kinematics.ts';
import { buildModel, foldAngle, foldAngleGradient, type SimModel } from '../src/sim/model.ts';
import { Simulation, type SimParams } from '../src/sim/simulate.ts';
import { rad, rng } from './helpers.ts';

const params = (ratio: number): SimParams => ({
  axial: 20 * ratio,
  crease: 0.7,
  facet: 0.7 * ratio,
  damping: 0.5,
});

/** Creases around an interior vertex, counter-clockwise, as hinge indices with their directions. */
function creasesAround(g: Graph, m: SimModel, v: number): { hinge: number; angle: number; sign: number }[] {
  const p = g.vertices[v] as readonly [number, number];
  return m.hinges
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => h.crease && (h.a === v || h.b === v))
    .map(({ h, i }) => {
      const q = g.vertices[h.a === v ? h.b : h.a] as readonly [number, number];
      let a = Math.atan2(q[1] - p[1], q[0] - p[0]);
      if (a < -1e-12) a += 2 * Math.PI;
      return { hinge: i, angle: a, sign: Math.sign(h.full) };
    })
    .sort((x, y) => x.angle - y.angle);
}

describe('hinge mechanics', () => {
  it('the fold-angle gradient matches finite differences', () => {
    const m = buildModel(buildGraph(miuraOri({ rows: 2, cols: 2, angle: 70 })));
    const r = rng(3);
    const x = m.flat.slice();
    for (let i = 0; i < x.length; i++) x[i] = (x[i] as number) + (r() - 0.5) * 0.1;
    const g = new Float64Array(12);
    let worst = 0;
    for (const h of m.hinges) {
      foldAngleGradient(x, h, g);
      [h.a, h.b, h.c, h.d].forEach((node, q) => {
        for (let t = 0; t < 3; t++) {
          const e = 1e-6;
          const y = x.slice();
          const z = x.slice();
          y[3 * node + t] = (y[3 * node + t] as number) + e;
          z[3 * node + t] = (z[3 * node + t] as number) - e;
          const fd = (foldAngle(y, h) - foldAngle(z, h)) / (2 * e);
          worst = Math.max(worst, Math.abs(fd - (g[3 * q + t] as number)));
        }
      });
    }
    expect(worst).toBeLessThan(1e-7);
  });
});

describe('exact rigid kinematics of a degree-4 vertex', () => {
  const A = rad(70);
  const B = rad(80);
  const dirs = [0, A, A + B, Math.PI + B];
  it('closes the loop and matches the closed-form fold-angle ratios', () => {
    // Branch 1 (ρ1 = ρ3): tan(ρ2/2) / tan(ρ1/2) = −cos((α+β)/2) / cos((α−β)/2).
    // Branch 2 (ρ2 = ρ4): tan(ρ2/2) / tan(ρ1/2) = sin((α+β)/2) / sin((α−β)/2).
    for (const r1 of [10, 60, 120, 170]) {
      const b1 = degree4Branch(dirs, -rad(r1), [-1, 1, -1, -1]);
      const b2 = degree4Branch(dirs, rad(r1), [1, -1, -1, -1]);
      for (const b of [b1, b2]) expect(closureError(dirs, b)).toBeLessThan(1e-12);
      expect(Math.tan((b1[1] as number) / 2) / Math.tan((b1[0] as number) / 2)).toBeCloseTo(
        -Math.cos((A + B) / 2) / Math.cos((A - B) / 2),
        9,
      );
      expect(Math.tan((b2[1] as number) / 2) / Math.tan((b2[0] as number) / 2)).toBeCloseTo(
        Math.sin((A + B) / 2) / Math.sin((A - B) / 2),
        9,
      );
      expect(b1[2]).toBeCloseTo(b1[0] as number, 9);
      expect(b2[3]).toBeCloseTo(b2[1] as number, 9);
    }
  });
});

describe('simulation against exact rigid folding', () => {
  it('converges to the rigid motion as the panels stiffen (error falls about tenfold per step)', () => {
    const g = buildGraph(degree4Vertex(70, 80));
    const m = buildModel(g);
    const centre = g.vertices.findIndex((p) => Math.abs(p[0] - 0.5) < 1e-9 && Math.abs(p[1] - 0.5) < 1e-9);
    const cs = creasesAround(g, m, centre);
    const errAt = (ratio: number, pct: number): number => {
      const sim = new Simulation(m, params(ratio));
      for (let p = 0.1; p < pct; p += 0.1) {
        sim.percent = p;
        sim.relax(2_000_000, 1e-18);
      }
      sim.percent = pct;
      sim.relax(2_000_000, 1e-18);
      const rho = cs.map((c) => sim.angles[c.hinge] as number);
      const exact = degree4Branch(
        cs.map((c) => c.angle),
        rho[0] as number,
        cs.map((c) => c.sign),
      );
      return Math.max(...rho.map((r, i) => Math.abs(r - (exact[i] as number))));
    };
    const e = [10, 100, 1000].map((r) => errAt(r, 0.6));
    expect(e[1] as number).toBeLessThan((e[0] as number) / 5);
    expect(e[2] as number).toBeLessThan((e[1] as number) / 5);
    expect(e[2] as number).toBeLessThan(rad(0.15));
  });

  it('folds the Miura-ori rigidly: every vertex on the exact branch, almost no stretch', () => {
    const g = buildGraph(miuraOri({ rows: 3, cols: 3, angle: 70 }));
    const m = buildModel(g);
    const sim = new Simulation(m, params(1000));
    for (const p of [0.15, 0.3, 0.45, 0.6]) {
      sim.percent = p;
      sim.relax(3_000_000, 1e-18);
    }
    let worst = 0;
    g.vertices.forEach((_, v) => {
      if (g.boundaryVertex[v]) return;
      const cs = creasesAround(g, m, v);
      const rho = cs.map((c) => sim.angles[c.hinge] as number);
      const exact = degree4Branch(
        cs.map((c) => c.angle),
        rho[0] as number,
        cs.map((c) => c.sign),
      );
      worst = Math.max(worst, ...rho.map((r, i) => Math.abs(r - (exact[i] as number))));
    });
    expect(worst).toBeLessThan(rad(0.5));
    expect(sim.stats().maxStrain).toBeLessThan(1e-4);
  });
});

describe('simulation and layer solver agree on which way is up', () => {
  for (const [name, build] of [
    ['half fold', halfFold],
    ['waterbomb base', () => waterbombBase()],
  ] as const) {
    it(name, () => {
      const cp = build();
      const a = analyze(cp);
      const g = a.graph;
      const m = buildModel(g);
      const sim = new Simulation(m, params(100));
      for (let p = 0.1; p <= 0.85; p += 0.05) {
        sim.percent = p;
        sim.relax(1_000_000, 1e-16);
      }
      const vals = stateValues(a.solve as NonNullable<typeof a.solve>);
      // For each crease, compare: is face y above face x (seen from x's front)?
      const centroid = (f: number): [number, number, number] => {
        const vs = g.faces[f] as number[];
        const s = [0, 0, 0];
        for (const v of vs)
          for (let t = 0; t < 3; t++) s[t] = (s[t] as number) + (sim.x[3 * v + t] as number) / vs.length;
        return s as [number, number, number];
      };
      const normal = (f: number): [number, number, number] => {
        const [i, j, k] = g.faces[f] as [number, number, number];
        const p = (n: number): number[] => [0, 1, 2].map((t) => sim.x[3 * n + t] as number);
        const u = p(j).map((x, t) => x - (p(i)[t] as number));
        const w = p(k).map((x, t) => x - (p(i)[t] as number));
        return [
          (u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number),
          (u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number),
          (u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number),
        ];
      };
      let checked = 0;
      g.edges.forEach((_, e) => {
        const asg = g.assignments[e];
        if (asg !== 'M' && asg !== 'V') return;
        const [x, y] = g.edgeFaces[e] as [number, number];
        const n = normal(x);
        const cx = centroid(x);
        const cy = centroid(y);
        const side = n.reduce((s, ni, t) => s + ni * ((cy[t] as number) - (cx[t] as number)), 0);
        // Solver, in the folded frame: y above x when (y over x) xor x flipped.
        const flip = a.fold?.faceFlip[x] ?? false;
        const yOverX = above(a.system as NonNullable<typeof a.system>, vals, y, x);
        expect(side > 0, `crease ${e}`).toBe(yOverX !== flip);
        checked++;
      });
      expect(checked).toBeGreaterThan(0);
    });
  }
});
