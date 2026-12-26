/**
 * The bar-and-hinge model, moved implicitly and solved for rest exactly.
 *
 * Origami Simulator integrates the model with explicit steps, which are
 * stable only while each step is shorter than the fastest vibration in the
 * sheet. A crease pressed against a thin triangle vibrates very fast, and the
 * crane crossed that line: folding and unfolding it, creases wound round
 * whole turns, the paper shook and tore itself apart.
 *
 * Two solvers replace it, sharing one description of the energy
 *
 *   U(x) = Σ bars ½ k (L − L₀)² + Σ hinges ½ k (θ − θ*)² + Σ contact ½ 30k (|θ| − π)₊²
 *
 * where the last term stops a hinge folding past flat, as layers of paper
 * pressed together would.
 *
 *  - `step` moves the sheet in time with linearised backward Euler (Baraff
 *    and Witkin, "Large steps in cloth simulation", SIGGRAPH 1998):
 *    (M + hC + h²K) Δv = h (f − hKv), solved by conjugate gradients. It is
 *    stable at any step size and damps fast vibrations instead of feeding
 *    them, and the sheet keeps the momentum it needs to snap through the
 *    small barriers a non-rigid pattern like the crane meets on the way.
 *  - `settle` finds the rest shape at the current fold amount directly, by
 *    Newton's method with the full Hessian, a Levenberg-Marquardt term and a
 *    line search that only accepts steps that lower U.
 *
 * K is the Gauss-Newton stiffness (k ∇L∇Lᵀ plus the geometric stiffness of
 * stretched bars, k ∇θ∇θᵀ for hinges), which is never negative, so the
 * time-step system is always symmetric positive definite.
 */
import { foldAngleGradient, foldAngle, type Hinge, type SimModel } from './model.ts';

export interface SimParams {
  /** Bar stiffness EA (force per unit strain). */
  axial: number;
  /** Crease hinge stiffness per unit length. */
  crease: number;
  /** Facet hinge stiffness per unit length (keeps triangulated faces flat). */
  facet: number;
  /** Damping ratio of each bar and hinge on its own (1 = critical). */
  damping: number;
}

/** Origami Simulator's defaults, scaled to a unit sheet. */
export const DEFAULT_PARAMS: SimParams = { axial: 20, crease: 0.7, facet: 0.2, damping: 0.45 };

/** Time step of `step`, in the model's units (unit masses, unit paper). */
export const TIME_STEP = 0.05;

/** How much stiffer a hinge gets once it is pressed past flat (±180°). */
export const CONTACT = 30;

export interface SimStats {
  /** Largest bar strain |L − L0| / L0. */
  maxStrain: number;
  /** Mean of |fold angle − target| over creases, radians. */
  meanCreaseError: number;
  /** Largest facet bend (how far a face is from flat), radians. */
  maxFacetBend: number;
  kinetic: number;
  /** Largest force on any node, from the last evaluation (0 at rest). */
  residual: number;
}

/**
 * Fold angles move continuously, so the measured angle (in (−180°, 180°]) is
 * moved by whole turns to the branch nearest the reference: a valley pressed
 * a little past flat reads 181°, not −179°, and is pushed back.
 */
export function unwrapAngle(theta: number, ref: number): number {
  return theta + 2 * Math.PI * Math.round((ref - theta) / (2 * Math.PI));
}

export class Simulation {
  readonly model: SimModel;
  readonly x: Float64Array;
  readonly v: Float64Array;
  /** Bar strain per bar at the last evaluation. */
  readonly strain: Float64Array;
  /** Fold angle per hinge (unwrapped, so it may pass ±π slightly). */
  readonly angles: Float64Array;
  params: SimParams;
  percent = 0;
  h = TIME_STEP;
  /** Conjugate-gradient iterations in the last time step, or Newton iterations in the last settle. */
  iterations = 0;
  private readonly kBar: Float64Array;
  private readonly cBar: Float64Array;
  private readonly kHinge: Float64Array;
  private readonly cHinge: Float64Array;
  // Linearisation at the last evaluated shape.
  private readonly grad: Float64Array; // ∇U
  private readonly barU: Float64Array;
  private readonly barKg: Float64Array; // geometric stiffness, kept ≥ 0
  private readonly barKgFull: Float64Array; // geometric stiffness, signed
  private readonly hingeG: Float64Array;
  private readonly hingeK: Float64Array;
  private readonly hingeTorque: Float64Array; // dU/dθ
  private readonly g12 = new Float64Array(12);
  private readonly gp12 = new Float64Array(12);
  private readonly gm12 = new Float64Array(12);
  private readonly h144 = new Float64Array(144);
  private mu = 1e-3;
  // Work arrays.
  private readonly trial: Float64Array;
  private readonly trialAngles: Float64Array;
  private readonly rhs: Float64Array;
  private readonly d: Float64Array;
  private readonly r: Float64Array;
  private readonly z: Float64Array;
  private readonly p: Float64Array;
  private readonly ap: Float64Array;
  private readonly diag: Float64Array;
  private dense: Float64Array | null = null;

  /** Largest system `settle` factorises directly (3 coordinates per node); bigger ones use conjugate gradients. */
  static DENSE_LIMIT = 900;

  constructor(model: SimModel, params: SimParams = DEFAULT_PARAMS) {
    this.model = model;
    this.params = params;
    const n3 = model.flat.length;
    const nb = model.bars.length;
    const nh = model.hinges.length;
    this.x = model.flat.slice();
    this.v = new Float64Array(n3);
    this.strain = new Float64Array(nb);
    this.angles = new Float64Array(nh);
    this.kBar = new Float64Array(nb);
    this.cBar = new Float64Array(nb);
    this.kHinge = new Float64Array(nh);
    this.cHinge = new Float64Array(nh);
    this.grad = new Float64Array(n3);
    this.barU = new Float64Array(3 * nb);
    this.barKg = new Float64Array(nb);
    this.barKgFull = new Float64Array(nb);
    this.hingeG = new Float64Array(12 * nh);
    this.hingeK = new Float64Array(nh);
    this.hingeTorque = new Float64Array(nh);
    this.trial = new Float64Array(n3);
    this.trialAngles = new Float64Array(nh);
    this.rhs = new Float64Array(n3);
    this.d = new Float64Array(n3);
    this.r = new Float64Array(n3);
    this.z = new Float64Array(n3);
    this.p = new Float64Array(n3);
    this.ap = new Float64Array(n3);
    this.diag = new Float64Array(n3);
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
    this.model.bars.forEach((b, i) => {
      const k = p.axial / Math.max(b.rest, 1e-9);
      this.kBar[i] = k;
      this.cBar[i] = 2 * p.damping * Math.sqrt(k);
    });
    const x = this.model.flat;
    this.model.hinges.forEach((h, i) => {
      const k = (h.crease ? p.crease : p.facet) * h.restLength;
      this.kHinge[i] = k;
      // A hinge moves its wing tips like a spring of stiffness k / (wing height)²: damp it on that scale.
      const hmin = Math.max(Math.min(wingHeight(x, h.a, h.b, h.c), wingHeight(x, h.a, h.b, h.d)), 1e-9);
      this.cHinge[i] = 2 * p.damping * Math.sqrt(k) * hmin;
    });
  }

  /** Take over another simulation's shape, motion and fold amount (same model). */
  copyFrom(o: Simulation): void {
    this.x.set(o.x);
    this.v.set(o.v);
    this.angles.set(o.angles);
    this.percent = o.percent;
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

  // ---- Energy ----------------------------------------------------------------------------------

  /**
   * U at shape y, with fold angles unwrapped against `ref` and written to
   * `angOut`. With `linearise`, also ∇U, the pieces of the stiffness, and the
   * bar strains.
   */
  private evaluate(y: Float64Array, ref: Float64Array, angOut: Float64Array, linearise: boolean): number {
    const { model } = this;
    const G = this.grad;
    if (linearise) G.fill(0);
    let E = 0;
    model.bars.forEach((b, i) => {
      const ax = 3 * b.a;
      const bx = 3 * b.b;
      const dx = (y[bx] as number) - (y[ax] as number);
      const dy = (y[bx + 1] as number) - (y[ax + 1] as number);
      const dz = (y[bx + 2] as number) - (y[ax + 2] as number);
      const l = Math.hypot(dx, dy, dz) || 1e-12;
      const k = this.kBar[i] as number;
      const ext = l - b.rest;
      E += 0.5 * k * ext * ext;
      if (!linearise) return;
      const ux = dx / l;
      const uy = dy / l;
      const uz = dz / l;
      this.barU[3 * i] = ux;
      this.barU[3 * i + 1] = uy;
      this.barU[3 * i + 2] = uz;
      const kg = k * (1 - b.rest / l);
      this.barKgFull[i] = kg;
      this.barKg[i] = Math.max(0, kg);
      this.strain[i] = ext / b.rest;
      const m = k * ext;
      G[ax] = (G[ax] as number) - m * ux;
      G[ax + 1] = (G[ax + 1] as number) - m * uy;
      G[ax + 2] = (G[ax + 2] as number) - m * uz;
      G[bx] = (G[bx] as number) + m * ux;
      G[bx + 1] = (G[bx + 1] as number) + m * uy;
      G[bx + 2] = (G[bx + 2] as number) + m * uz;
    });
    const g = this.g12;
    model.hinges.forEach((h, i) => {
      const th = unwrapAngle(foldAngle(y, h), ref[i] as number);
      angOut[i] = th;
      const k = this.kHinge[i] as number;
      const dev = th - this.target(i);
      const over = overshoot(th);
      E += 0.5 * k * dev * dev + 0.5 * CONTACT * k * over * over;
      if (!linearise) return;
      foldAngleGradient(y, h, g);
      this.hingeG.set(g, 12 * i);
      this.hingeK[i] = over !== 0 ? k * (1 + CONTACT) : k;
      const torque = k * dev + CONTACT * k * over;
      this.hingeTorque[i] = torque;
      const nodes = [h.a, h.b, h.c, h.d];
      for (let q = 0; q < 4; q++) {
        const p = 3 * (nodes[q] as number);
        G[p] = (G[p] as number) + torque * (g[3 * q] as number);
        G[p + 1] = (G[p + 1] as number) + torque * (g[3 * q + 1] as number);
        G[p + 2] = (G[p + 2] as number) + torque * (g[3 * q + 2] as number);
      }
    });
    return E;
  }

  /**
   * out = (a I + b C + c K) · vec, from the last linearisation: C is the
   * damping of bars and hinges, K their Gauss-Newton stiffness.
   */
  private apply(vec: Float64Array, out: Float64Array, a: number, b: number, c: number): void {
    const { model } = this;
    for (let k = 0; k < out.length; k++) out[k] = a * (vec[k] as number);
    model.bars.forEach((bar, i) => {
      const ax = 3 * bar.a;
      const bx = 3 * bar.b;
      const ux = this.barU[3 * i] as number;
      const uy = this.barU[3 * i + 1] as number;
      const uz = this.barU[3 * i + 2] as number;
      const d0 = (vec[bx] as number) - (vec[ax] as number);
      const d1 = (vec[bx + 1] as number) - (vec[ax + 1] as number);
      const d2 = (vec[bx + 2] as number) - (vec[ax + 2] as number);
      const s = ux * d0 + uy * d1 + uz * d2;
      const along = (b * (this.cBar[i] as number) + c * (this.kBar[i] as number)) * s;
      const kg = c * (this.barKg[i] as number);
      const y0 = along * ux + kg * (d0 - s * ux);
      const y1 = along * uy + kg * (d1 - s * uy);
      const y2 = along * uz + kg * (d2 - s * uz);
      out[ax] = (out[ax] as number) - y0;
      out[ax + 1] = (out[ax + 1] as number) - y1;
      out[ax + 2] = (out[ax + 2] as number) - y2;
      out[bx] = (out[bx] as number) + y0;
      out[bx + 1] = (out[bx + 1] as number) + y1;
      out[bx + 2] = (out[bx + 2] as number) + y2;
    });
    model.hinges.forEach((h, i) => {
      const o = 12 * i;
      const nodes = [h.a, h.b, h.c, h.d];
      let q = 0;
      for (let t = 0; t < 4; t++) {
        const p = 3 * (nodes[t] as number);
        q +=
          (this.hingeG[o + 3 * t] as number) * (vec[p] as number) +
          (this.hingeG[o + 3 * t + 1] as number) * (vec[p + 1] as number) +
          (this.hingeG[o + 3 * t + 2] as number) * (vec[p + 2] as number);
      }
      const alpha = (b * (this.cHinge[i] as number) + c * (this.hingeK[i] as number)) * q;
      for (let t = 0; t < 4; t++) {
        const p = 3 * (nodes[t] as number);
        out[p] = (out[p] as number) + alpha * (this.hingeG[o + 3 * t] as number);
        out[p + 1] = (out[p + 1] as number) + alpha * (this.hingeG[o + 3 * t + 1] as number);
        out[p + 2] = (out[p + 2] as number) + alpha * (this.hingeG[o + 3 * t + 2] as number);
      }
    });
  }

  /** Diagonal of a I + b C + c K, for the preconditioner. */
  private diagonal(a: number, b: number, c: number): void {
    const dg = this.diag;
    dg.fill(a);
    this.model.bars.forEach((bar, i) => {
      const kk = b * (this.cBar[i] as number) + c * (this.kBar[i] as number);
      const kg = c * (this.barKg[i] as number);
      for (let t = 0; t < 3; t++) {
        const u = this.barU[3 * i + t] as number;
        const e = kk * u * u + kg * (1 - u * u);
        dg[3 * bar.a + t] = (dg[3 * bar.a + t] as number) + e;
        dg[3 * bar.b + t] = (dg[3 * bar.b + t] as number) + e;
      }
    });
    this.model.hinges.forEach((hg, i) => {
      const kk = b * (this.cHinge[i] as number) + c * (this.hingeK[i] as number);
      const nodes = [hg.a, hg.b, hg.c, hg.d];
      for (let t = 0; t < 4; t++) {
        for (let s = 0; s < 3; s++) {
          const gq = this.hingeG[12 * i + 3 * t + s] as number;
          const idx = 3 * (nodes[t] as number) + s;
          dg[idx] = (dg[idx] as number) + kk * gq * gq;
        }
      }
    });
  }

  /** Solve (a I + b C + c K) d = rhs by preconditioned conjugate gradients from d = 0. */
  private cg(rhs: Float64Array, a: number, b: number, c: number, relTol: number): number {
    const { d, r, z, p, ap, diag } = this;
    const n = d.length;
    this.diagonal(a, b, c);
    d.fill(0);
    let rz = 0;
    let rr0 = 0;
    for (let k = 0; k < n; k++) {
      r[k] = rhs[k] as number;
      z[k] = (r[k] as number) / (diag[k] as number);
      rz += (r[k] as number) * (z[k] as number);
      rr0 += (r[k] as number) ** 2;
    }
    p.set(z);
    const tol2 = rr0 * relTol * relTol;
    let it = 0;
    for (; it < 400 && rr0 > 0; it++) {
      this.apply(p, ap, a, b, c);
      let pap = 0;
      for (let k = 0; k < n; k++) pap += (p[k] as number) * (ap[k] as number);
      if (!(pap > 0)) break;
      const alpha = rz / pap;
      let rr = 0;
      let rzNew = 0;
      for (let k = 0; k < n; k++) {
        d[k] = (d[k] as number) + alpha * (p[k] as number);
        r[k] = (r[k] as number) - alpha * (ap[k] as number);
        z[k] = (r[k] as number) / (diag[k] as number);
        rr += (r[k] as number) ** 2;
        rzNew += (r[k] as number) * (z[k] as number);
      }
      if (rr <= tol2) {
        it++;
        break;
      }
      const beta = rzNew / rz;
      rz = rzNew;
      for (let k = 0; k < n; k++) p[k] = (z[k] as number) + beta * (p[k] as number);
    }
    return it;
  }

  // ---- Motion -----------------------------------------------------------------------------------

  /** Advance by `steps` time steps of length h. Returns the kinetic energy at the end. */
  step(steps = 1): number {
    const { x, v, grad, rhs, d, ap } = this;
    const h = this.h;
    const n = x.length;
    let ke = 0;
    for (let s = 0; s < steps; s++) {
      this.evaluate(x, this.angles, this.angles, true);
      // f = −∇U − C v;  rhs = h (f − h K v) = −h ∇U − h (C + h K) v
      this.apply(v, ap, 0, 1, h);
      for (let k = 0; k < n; k++) rhs[k] = -h * ((grad[k] as number) + (ap[k] as number));
      this.iterations = this.cg(rhs, 1, h, h * h, 1e-6);
      for (let k = 0; k < n; k++) {
        v[k] = (v[k] as number) + (d[k] as number);
        x[k] = (x[k] as number) + h * (v[k] as number);
      }
      this.removeRigidMotion();
      ke = 0;
      for (let k = 0; k < n; k++) ke += 0.5 * (v[k] as number) ** 2;
    }
    return ke;
  }

  /**
   * Take out any drift or spin of the sheet as a whole. Internal forces can't
   * create it, but rounding can, and nothing damps it.
   */
  private removeRigidMotion(): void {
    const { x, v } = this;
    const n = this.model.n;
    if (n < 3) return;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    for (let i = 0; i < n; i++) {
      cx += x[3 * i] as number;
      cy += x[3 * i + 1] as number;
      cz += x[3 * i + 2] as number;
      vx += v[3 * i] as number;
      vy += v[3 * i + 1] as number;
      vz += v[3 * i + 2] as number;
    }
    cx /= n;
    cy /= n;
    cz /= n;
    vx /= n;
    vy /= n;
    vz /= n;
    let lx = 0;
    let ly = 0;
    let lz = 0;
    let ixx = 0;
    let iyy = 0;
    let izz = 0;
    let ixy = 0;
    let ixz = 0;
    let iyz = 0;
    for (let i = 0; i < n; i++) {
      const rx = (x[3 * i] as number) - cx;
      const ry = (x[3 * i + 1] as number) - cy;
      const rz = (x[3 * i + 2] as number) - cz;
      const ux = (v[3 * i] as number) - vx;
      const uy = (v[3 * i + 1] as number) - vy;
      const uz = (v[3 * i + 2] as number) - vz;
      lx += ry * uz - rz * uy;
      ly += rz * ux - rx * uz;
      lz += rx * uy - ry * ux;
      ixx += ry * ry + rz * rz;
      iyy += rx * rx + rz * rz;
      izz += rx * rx + ry * ry;
      ixy -= rx * ry;
      ixz -= rx * rz;
      iyz -= ry * rz;
    }
    // ω = I⁻¹ L by Cramer's rule; a sheet folded to a line keeps its spin about that line.
    const det = ixx * (iyy * izz - iyz * iyz) - ixy * (ixy * izz - iyz * ixz) + ixz * (ixy * iyz - iyy * ixz);
    let wx = 0;
    let wy = 0;
    let wz = 0;
    if (Math.abs(det) > 1e-12) {
      wx = (lx * (iyy * izz - iyz * iyz) - ixy * (ly * izz - iyz * lz) + ixz * (ly * iyz - iyy * lz)) / det;
      wy = (ixx * (ly * izz - iyz * lz) - lx * (ixy * izz - iyz * ixz) + ixz * (ixy * lz - ly * ixz)) / det;
      wz = (ixx * (iyy * lz - ly * iyz) - ixy * (ixy * lz - ly * ixz) + lx * (ixy * iyz - iyy * ixz)) / det;
    }
    for (let i = 0; i < n; i++) {
      const rx = (x[3 * i] as number) - cx;
      const ry = (x[3 * i + 1] as number) - cy;
      const rz = (x[3 * i + 2] as number) - cz;
      v[3 * i] = (v[3 * i] as number) - vx - (wy * rz - wz * ry);
      v[3 * i + 1] = (v[3 * i + 1] as number) - vy - (wz * rx - wx * rz);
      v[3 * i + 2] = (v[3 * i + 2] as number) - vz - (wx * ry - wy * rx);
    }
  }

  // ---- Rest -------------------------------------------------------------------------------------

  /** ∇²θ of hinge h at the current shape, by central differences of the exact gradient. */
  private hingeHessian(h: Hinge, out: Float64Array): void {
    const x = this.x;
    const nodes = [h.a, h.b, h.c, h.d];
    const gp = this.gp12;
    const gm = this.gm12;
    const eps = 1e-6 * Math.max(h.restLength, 1e-6);
    for (let q = 0; q < 12; q++) {
      const idx = 3 * (nodes[Math.floor(q / 3)] as number) + (q % 3);
      const keep = x[idx] as number;
      x[idx] = keep + eps;
      foldAngleGradient(x, h, gp);
      x[idx] = keep - eps;
      foldAngleGradient(x, h, gm);
      x[idx] = keep;
      for (let r = 0; r < 12; r++) out[12 * r + q] = ((gp[r] as number) - (gm[r] as number)) / (2 * eps);
    }
    for (let q = 0; q < 12; q++) {
      for (let r = q + 1; r < 12; r++) {
        const m = 0.5 * ((out[12 * q + r] as number) + (out[12 * r + q] as number));
        out[12 * q + r] = m;
        out[12 * r + q] = m;
      }
    }
  }

  /**
   * Solve (H + μI) d = −∇U with the full Hessian H, by Cholesky factorisation.
   * False when H + μI is not positive definite.
   */
  private newtonDense(mu: number): boolean {
    const n = this.d.length;
    const A = (this.dense ??= new Float64Array(n * n));
    A.fill(0);
    for (let i = 0; i < n; i++) A[i * n + i] = mu;
    const add = (i: number, j: number, v: number): void => {
      A[i * n + j] = (A[i * n + j] as number) + v;
    };
    this.model.bars.forEach((bar, b) => {
      const k = this.kBar[b] as number;
      const kg = this.barKgFull[b] as number;
      const u = [this.barU[3 * b] as number, this.barU[3 * b + 1] as number, this.barU[3 * b + 2] as number];
      for (let s = 0; s < 3; s++) {
        for (let t = 0; t < 3; t++) {
          const uu = (u[s] as number) * (u[t] as number);
          const val = k * uu + kg * ((s === t ? 1 : 0) - uu);
          add(3 * bar.a + s, 3 * bar.a + t, val);
          add(3 * bar.b + s, 3 * bar.b + t, val);
          add(3 * bar.a + s, 3 * bar.b + t, -val);
          add(3 * bar.b + s, 3 * bar.a + t, -val);
        }
      }
    });
    const H = this.h144;
    this.model.hinges.forEach((h, i) => {
      const k = this.hingeK[i] as number;
      const torque = this.hingeTorque[i] as number;
      const nodes = [h.a, h.b, h.c, h.d];
      const o = 12 * i;
      // dU/dθ · ∇²θ is the part Gauss-Newton leaves out; without it Newton only converges
      // linearly while creases are far from their targets.
      if (torque !== 0) this.hingeHessian(h, H);
      for (let q = 0; q < 12; q++) {
        const iq = 3 * (nodes[Math.floor(q / 3)] as number) + (q % 3);
        const gq = k * (this.hingeG[o + q] as number);
        for (let r = 0; r < 12; r++) {
          const ir = 3 * (nodes[Math.floor(r / 3)] as number) + (r % 3);
          let val = gq * (this.hingeG[o + r] as number);
          if (torque !== 0) val += torque * (H[12 * q + r] as number);
          add(iq, ir, val);
        }
      }
    });
    for (let j = 0; j < n; j++) {
      let s = A[j * n + j] as number;
      for (let k = 0; k < j; k++) s -= (A[j * n + k] as number) ** 2;
      if (!(s > 0)) return false;
      const ljj = Math.sqrt(s);
      A[j * n + j] = ljj;
      for (let i = j + 1; i < n; i++) {
        let t = A[i * n + j] as number;
        for (let k = 0; k < j; k++) t -= (A[i * n + k] as number) * (A[j * n + k] as number);
        A[i * n + j] = t / ljj;
      }
    }
    const d = this.d;
    for (let i = 0; i < n; i++) {
      let t = -(this.grad[i] as number);
      for (let k = 0; k < i; k++) t -= (A[i * n + k] as number) * (d[k] as number);
      d[i] = t / (A[i * n + i] as number);
    }
    for (let i = n - 1; i >= 0; i--) {
      let t = d[i] as number;
      for (let k = i + 1; k < n; k++) t -= (A[k * n + i] as number) * (d[k] as number);
      d[i] = t / (A[i * n + i] as number);
    }
    return true;
  }

  /** Largest force on any node at the last linearisation. */
  private residual(): number {
    let worst = 0;
    const G = this.grad;
    for (let i = 0; i < G.length; i += 3)
      worst = Math.max(worst, Math.hypot(G[i] as number, G[i + 1] as number, G[i + 2] as number));
    return worst;
  }

  /** One Newton step towards rest. Returns the largest force on a node before the step. */
  private newtonStep(): number {
    const { x, trial, d, angles, trialAngles, grad } = this;
    const E0 = this.evaluate(x, angles, angles, true);
    const res = this.residual();
    if (res === 0) return 0;
    let slope: number;
    for (;;) {
      let ok = true;
      if (d.length <= Simulation.DENSE_LIMIT) ok = this.newtonDense(this.mu);
      else {
        for (let k = 0; k < d.length; k++) this.rhs[k] = -(grad[k] as number);
        this.cg(this.rhs, this.mu, 0, 1, 1e-4);
      }
      if (ok) {
        slope = 0;
        for (let k = 0; k < d.length; k++) slope += (d[k] as number) * (grad[k] as number);
        if (slope < 0) break;
      }
      this.mu = Math.max(this.mu * 10, 1e-6 * this.params.crease);
      if (this.mu > 1e12) return res;
    }
    // Keep any one node from moving further than a tenth of the paper in one step.
    let dmax = 0;
    for (let k = 0; k < d.length; k += 3)
      dmax = Math.max(dmax, Math.hypot(d[k] as number, d[k + 1] as number, d[k + 2] as number));
    let alpha = dmax > 0.1 ? 0.1 / dmax : 1;
    for (let tries = 0; tries < 30; tries++) {
      for (let k = 0; k < x.length; k++) trial[k] = (x[k] as number) + alpha * (d[k] as number);
      const E = this.evaluate(trial, angles, trialAngles, false);
      // Near rest U barely changes, below what doubles resolve: accept a full step that
      // doesn't raise it beyond rounding, since Newton's direction is reliable there.
      if (E <= E0 + 1e-4 * alpha * slope || (alpha === 1 && E <= E0 + 1e-13 * Math.abs(E0))) {
        x.set(trial);
        angles.set(trialAngles);
        this.mu = alpha === 1 ? Math.max(this.mu / 3, 1e-12) : Math.min(this.mu * 2, 1e12);
        return res;
      }
      alpha *= 0.5;
    }
    this.mu = Math.min(this.mu * 10, 1e12);
    return res;
  }

  /**
   * Bring the sheet to rest at the current fold amount: Newton steps until the
   * largest force on a node is below `tol` times the crease stiffness, or
   * `maxIterations`. Velocities are cleared. Returns the iterations used.
   */
  settle(maxIterations = 100, tol = 1e-9): number {
    const scale = Math.max(this.params.crease, 1e-12);
    let it = 0;
    for (; it < maxIterations; it++) {
      if (this.newtonStep() < tol * scale) break;
    }
    this.evaluate(this.x, this.angles, this.angles, true);
    this.v.fill(0);
    this.iterations = it;
    return it;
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
    return {
      maxStrain,
      meanCreaseError: nc ? err / nc : 0,
      maxFacetBend,
      kinetic,
      residual: this.residual(),
    };
  }
}

/** How far a fold angle is past flat (±180°), where the layers of paper meet. */
export function overshoot(theta: number): number {
  return theta > Math.PI ? theta - Math.PI : theta < -Math.PI ? theta + Math.PI : 0;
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
