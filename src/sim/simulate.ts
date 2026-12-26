/**
 * Dynamic relaxation of the bar-and-hinge model: explicit integration with
 * damping, as in Origami Simulator, run until the paper comes to rest at the
 * fold amount you ask for.
 */
import { foldAngleGradient, foldAngle, type SimModel } from './model.ts';

export interface SimParams {
  /** Bar stiffness EA (force per unit strain). */
  axial: number;
  /** Crease hinge stiffness per unit length. */
  crease: number;
  /** Facet hinge stiffness per unit length (keeps triangulated faces flat). */
  facet: number;
  /** Damping ratio (1 = critical). */
  damping: number;
}

/** Origami Simulator's defaults, scaled to a unit sheet. */
export const DEFAULT_PARAMS: SimParams = { axial: 20, crease: 0.7, facet: 0.2, damping: 0.45 };

export interface SimStats {
  /** Largest bar strain |L − L0| / L0. */
  maxStrain: number;
  /** Mean of |fold angle − target| over creases, radians. */
  meanCreaseError: number;
  /** Largest facet bend (how far a face is from flat), radians. */
  maxFacetBend: number;
  kinetic: number;
}

export class Simulation {
  readonly model: SimModel;
  readonly x: Float64Array;
  readonly v: Float64Array;
  readonly f: Float64Array;
  /** Bar strain per bar from the last step. */
  readonly strain: Float64Array;
  readonly angles: Float64Array;
  params: SimParams;
  percent = 0;
  private dt = 0;
  private readonly kBar: Float64Array;
  private readonly cBar: Float64Array;
  private readonly kHinge: Float64Array;
  private readonly cHinge: Float64Array;
  private readonly grad = new Float64Array(12);

  constructor(model: SimModel, params: SimParams = DEFAULT_PARAMS) {
    this.model = model;
    this.params = params;
    this.x = model.flat.slice();
    this.v = new Float64Array(model.flat.length);
    this.f = new Float64Array(model.flat.length);
    this.strain = new Float64Array(model.bars.length);
    this.angles = new Float64Array(model.hinges.length);
    this.kBar = new Float64Array(model.bars.length);
    this.cBar = new Float64Array(model.bars.length);
    this.kHinge = new Float64Array(model.hinges.length);
    this.cHinge = new Float64Array(model.hinges.length);
    this.setParams(params);
    this.perturb();
  }

  /** A tiny out-of-plane nudge so a perfectly flat sheet can choose which way to buckle. */
  perturb(seed = 1): void {
    let s = seed;
    for (let i = 0; i < this.model.n; i++) {
      s = (s * 16807) % 2147483647;
      this.x[3 * i + 2] = (s / 2147483647 - 0.5) * 1e-6;
    }
  }

  setParams(p: SimParams): void {
    this.params = p;
    let kmax = 0;
    this.model.bars.forEach((b, i) => {
      const k = p.axial / Math.max(b.rest, 1e-9);
      this.kBar[i] = k;
      this.cBar[i] = 2 * p.damping * Math.sqrt(k);
      kmax = Math.max(kmax, k);
    });
    const x = this.model.flat;
    this.model.hinges.forEach((h, i) => {
      const k = (h.crease ? p.crease : p.facet) * h.restLength;
      this.kHinge[i] = k;
      // A hinge acts on its wing nodes like a spring of stiffness k |∇θ|² = k / (wing height)².
      const hc = wingHeight(x, h.a, h.b, h.c);
      const hd = wingHeight(x, h.a, h.b, h.d);
      const hmin = Math.max(Math.min(hc, hd), 1e-9);
      this.cHinge[i] = 2 * p.damping * Math.sqrt(k) * hmin;
      kmax = Math.max(kmax, (2 * k) / (hmin * hmin));
    });
    // Stable explicit step for unit masses, with a safety margin.
    this.dt = 0.9 / (Math.PI * Math.sqrt(kmax || 1));
  }

  reset(): void {
    this.x.set(this.model.flat);
    this.v.fill(0);
    this.angles.fill(0);
    this.perturb();
  }

  target(i: number): number {
    const h = this.model.hinges[i];
    return h ? h.full * this.percent : 0;
  }

  /** Advance by `steps` time steps. Returns the kinetic energy at the end. */
  step(steps = 1): number {
    const { x, v, f, model } = this;
    const dt = this.dt;
    let ke = 0;
    for (let s = 0; s < steps; s++) {
      f.fill(0);
      // Bars.
      model.bars.forEach((b, i) => {
        const ax = 3 * b.a;
        const bx = 3 * b.b;
        const dx = (x[bx] as number) - (x[ax] as number);
        const dy = (x[bx + 1] as number) - (x[ax + 1] as number);
        const dz = (x[bx + 2] as number) - (x[ax + 2] as number);
        const l = Math.hypot(dx, dy, dz) || 1e-12;
        const ux = dx / l;
        const uy = dy / l;
        const uz = dz / l;
        this.strain[i] = (l - b.rest) / b.rest;
        const rv =
          ((v[bx] as number) - (v[ax] as number)) * ux +
          ((v[bx + 1] as number) - (v[ax + 1] as number)) * uy +
          ((v[bx + 2] as number) - (v[ax + 2] as number)) * uz;
        const mag = (this.kBar[i] as number) * (l - b.rest) + (this.cBar[i] as number) * rv;
        f[ax] = (f[ax] as number) + mag * ux;
        f[ax + 1] = (f[ax + 1] as number) + mag * uy;
        f[ax + 2] = (f[ax + 2] as number) + mag * uz;
        f[bx] = (f[bx] as number) - mag * ux;
        f[bx + 1] = (f[bx + 1] as number) - mag * uy;
        f[bx + 2] = (f[bx + 2] as number) - mag * uz;
      });
      // Hinges.
      const g = this.grad;
      model.hinges.forEach((h, i) => {
        // Unwrap: fold angles move continuously, so pick the branch nearest the last one.
        let th = foldAngle(x, h);
        const last = this.angles[i] as number;
        while (th - last > Math.PI) th -= 2 * Math.PI;
        while (th - last < -Math.PI) th += 2 * Math.PI;
        this.angles[i] = th;
        foldAngleGradient(x, h, g);
        const nodes = [h.a, h.b, h.c, h.d];
        // Angular velocity = ∇θ · v.
        let w = 0;
        for (let q = 0; q < 4; q++) {
          const p = 3 * (nodes[q] as number);
          w +=
            (g[3 * q] as number) * (v[p] as number) +
            (g[3 * q + 1] as number) * (v[p + 1] as number) +
            (g[3 * q + 2] as number) * (v[p + 2] as number);
        }
        const torque = -(this.kHinge[i] as number) * (th - this.target(i)) - (this.cHinge[i] as number) * w;
        for (let q = 0; q < 4; q++) {
          const p = 3 * (nodes[q] as number);
          f[p] = (f[p] as number) + torque * (g[3 * q] as number);
          f[p + 1] = (f[p + 1] as number) + torque * (g[3 * q + 1] as number);
          f[p + 2] = (f[p + 2] as number) + torque * (g[3 * q + 2] as number);
        }
      });
      // Semi-implicit Euler with unit masses.
      ke = 0;
      for (let k = 0; k < x.length; k++) {
        const nv = (v[k] as number) + dt * (f[k] as number);
        v[k] = nv;
        x[k] = (x[k] as number) + dt * nv;
        ke += 0.5 * nv * nv;
      }
    }
    return ke;
  }

  /** Step until the paper is at rest (or the step budget runs out). */
  relax(maxSteps = 200_000, tol = 1e-14): number {
    let steps = 0;
    while (steps < maxSteps) {
      const ke = this.step(200);
      steps += 200;
      if (ke < tol) break;
    }
    return steps;
  }

  stats(): SimStats {
    let maxStrain = 0;
    for (const s of this.strain) maxStrain = Math.max(maxStrain, Math.abs(s));
    let err = 0;
    let nc = 0;
    let maxFacetBend = 0;
    this.model.hinges.forEach((h, i) => {
      const th = this.angles[i] as number;
      if (h.crease) {
        err += Math.abs(th - this.target(i));
        nc++;
      } else maxFacetBend = Math.max(maxFacetBend, Math.abs(th));
    });
    let kinetic = 0;
    for (const vv of this.v) kinetic += 0.5 * vv * vv;
    return { maxStrain, meanCreaseError: nc ? err / nc : 0, maxFacetBend, kinetic };
  }
}

function wingHeight(x: Float64Array, a: number, b: number, c: number): number {
  const ex = (x[3 * b] as number) - (x[3 * a] as number);
  const ey = (x[3 * b + 1] as number) - (x[3 * a + 1] as number);
  const ez = (x[3 * b + 2] as number) - (x[3 * a + 2] as number);
  const px = (x[3 * c] as number) - (x[3 * a] as number);
  const py = (x[3 * c + 1] as number) - (x[3 * a + 1] as number);
  const pz = (x[3 * c + 2] as number) - (x[3 * a + 2] as number);
  const cx = ey * pz - ez * py;
  const cy = ez * px - ex * pz;
  const cz = ex * py - ey * px;
  return Math.hypot(cx, cy, cz) / (Math.hypot(ex, ey, ez) || 1);
}
