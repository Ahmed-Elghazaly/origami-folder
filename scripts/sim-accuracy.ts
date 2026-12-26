/**
 * Measures how close the bar-and-hinge simulation comes to exact rigid
 * folding, and writes docs/sim-accuracy.json.
 *
 *   node scripts/sim-accuracy.ts
 *
 * For a single degree-4 vertex and a Miura-ori sheet (both rigidly
 * foldable), it relaxes the simulation at several fold amounts and compares
 * every crease's fold angle with the exact rigid motion through the same
 * first fold angle (src/sim/kinematics.ts).
 */
import { writeFileSync } from 'node:fs';

import { STIFFNESS_PRESETS } from '../src/sim/presets.ts';
import { buildGraph, type Graph } from '../src/core/cp.ts';
import { degree4Vertex, miuraOri } from '../src/core/patterns.ts';
import { degree4Branch } from '../src/sim/kinematics.ts';
import { buildModel, type SimModel } from '../src/sim/model.ts';
import { Simulation, type SimParams } from '../src/sim/simulate.ts';

const DEG = 180 / Math.PI;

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

function measure(
  g: Graph,
  params: SimParams,
  percents: number[],
): { percent: number; worstDeg: number; firstFoldDeg: number; maxStrain: number; maxFacetBendDeg: number }[] {
  const m = buildModel(g);
  const sim = new Simulation(m, params);
  const out = [];
  let p = 0;
  for (const target of percents) {
    while (p < target - 1e-9) {
      p = Math.min(target, p + 0.05);
      sim.percent = p;
      sim.relax(3_000_000, 1e-18);
    }
    let worst = 0;
    let first = 0;
    g.vertices.forEach((_, v) => {
      if (g.boundaryVertex[v]) return;
      const cs = creasesAround(g, m, v);
      if (cs.length !== 4) return;
      const rho = cs.map((c) => sim.angles[c.hinge] as number);
      first = Math.max(first, Math.abs(rho[0] as number));
      const exact = degree4Branch(
        cs.map((c) => c.angle),
        rho[0] as number,
        cs.map((c) => c.sign),
      );
      worst = Math.max(worst, ...rho.map((r, i) => Math.abs(r - (exact[i] as number))));
    });
    const s = sim.stats();
    out.push({
      percent: target,
      worstDeg: worst * DEG,
      firstFoldDeg: first * DEG,
      maxStrain: s.maxStrain,
      maxFacetBendDeg: s.maxFacetBend * DEG,
    });
  }
  return out;
}

const percents = [0.2, 0.4, 0.6, 0.8, 0.95];
const vertex = buildGraph(degree4Vertex(70, 80));
const miura = buildGraph(miuraOri({ rows: 6, cols: 6, angle: 70 }));
const result = {
  ranOn: new Date().toISOString().slice(0, 10),
  note: 'worstDeg: largest difference between a simulated fold angle and the exact rigid fold angle, in degrees.',
  convergence: [1, 10, 100, 1000].map((ratio) => ({
    ratio,
    params: { axial: 20 * ratio, crease: 0.7, facet: 0.7 * ratio, damping: 0.5 },
    degree4: measure(vertex, { axial: 20 * ratio, crease: 0.7, facet: 0.7 * ratio, damping: 0.5 }, percents),
  })),
  presets: Object.fromEntries(
    Object.entries(STIFFNESS_PRESETS).map(([name, params]) => [
      name,
      {
        params,
        degree4: measure(vertex, params, percents),
        miura6x6: measure(miura, params, [0.3, 0.6, 0.9]),
      },
    ]),
  ),
};
writeFileSync(new URL('../docs/sim-accuracy.json', import.meta.url), JSON.stringify(result, null, 1) + '\n');
for (const c of result.convergence)
  console.info(
    `ratio ${c.ratio}: ${c.degree4.map((r) => `${r.percent * 100}% ${r.worstDeg.toFixed(3)}°`).join(', ')}`,
  );
for (const [k, v] of Object.entries(result.presets)) {
  console.info(
    `${k}: vertex ${v.degree4.map((r) => r.worstDeg.toFixed(2)).join('/')}°, miura ${v.miura6x6.map((r) => `${r.worstDeg.toFixed(2)}° strain ${r.maxStrain.toExponential(1)}`).join(', ')}`,
  );
}
