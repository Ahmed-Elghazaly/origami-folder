/**
 * The 3D fold as one recorded path, from flat to folded.
 *
 * The sheet is folded once, in fixed steps of fold amount, and its shape at
 * each step is kept. The slider then plays this film: folding and unfolding
 * show the same shapes in reverse order, and moving the slider back and
 * forth can't send the paper down a different route, which is what made the
 * crane tangle itself when it was unfolded live.
 *
 * Each station takes a few implicit time steps (src/sim/simulate.ts), so
 * the sheet keeps the momentum it needs to snap through the small barriers
 * a pattern that can't fold rigidly, like the crane, meets on the way. At
 * the end the sheet is brought exactly to rest, and when the layer solver
 * has found the exact flat-folded shape, the final frame is compared with
 * it after the best rigid fit (Horn's quaternion method).
 */
import type { Vec } from '../core/geom.ts';
import type { SimModel } from './model.ts';
import { Simulation, type SimParams } from './simulate.ts';

export interface PathOptions {
  /** Steps of fold amount from flat to folded. */
  stations?: number;
  /** Time steps of the simulation per station. */
  stepsPerStation?: number;
  /** Newton iterations to bring each recorded frame to rest (0 records the moving sheet as it is). */
  settleIterations?: number;
  /** Seed of the tiny out-of-plane nudge that lets the flat sheet start to buckle. */
  seed?: number;
}

export interface PathFrameStats {
  percent: number;
  /** Mean |fold angle − target| over creases, radians. */
  meanCreaseError: number;
  maxStrain: number;
}

export class FoldPath {
  readonly model: SimModel;
  readonly stations: number;
  readonly frames: Float32Array[] = [];
  readonly strains: Float32Array[] = [];
  readonly stats: PathFrameStats[] = [];
  /** Does the final shape match the exact flat-folded shape? Null when there is none to compare with. */
  reachedExact: boolean | null = null;
  /** Largest distance of a node from the exact flat-folded shape at the end, in paper units. */
  finalError: number | null = null;
  private readonly sim: Simulation;
  /** A copy brought to rest at each station, to record: the moving sheet lags behind its rest shape. */
  private readonly rest: Simulation;
  private readonly exact: Float64Array | null;
  private readonly target: Float64Array;
  private readonly steps: number;
  private readonly settleIterations: number;

  constructor(model: SimModel, params: SimParams, exact: readonly Vec[] | null, opts: PathOptions = {}) {
    this.model = model;
    this.stations = opts.stations ?? 100;
    this.steps = opts.stepsPerStation ?? 8;
    this.settleIterations = opts.settleIterations ?? 20;
    this.sim = new Simulation(model, params);
    this.sim.perturb(opts.seed ?? 1);
    this.rest = new Simulation(model, params);
    this.target = new Float64Array(model.flat.length);
    if (exact?.length === model.n) {
      this.exact = new Float64Array(3 * model.n);
      exact.forEach((p, i) => {
        (this.exact as Float64Array)[3 * i] = p[0];
        (this.exact as Float64Array)[3 * i + 1] = p[1];
      });
    } else this.exact = null;
    this.record();
  }

  get computed(): number {
    return this.frames.length;
  }

  get done(): boolean {
    return this.frames.length > this.stations;
  }

  private record(): void {
    const s = this.rest;
    s.copyFrom(this.sim);
    s.settle(this.settleIterations, 1e-6);
    this.frames.push(Float32Array.from(s.x));
    this.strains.push(Float32Array.from(s.strain));
    const st = s.stats();
    this.stats.push({ percent: s.percent, meanCreaseError: st.meanCreaseError, maxStrain: st.maxStrain });
  }

  /** Compute stations until `budgetMs` has passed. Returns true when the path is complete. */
  advance(budgetMs = Infinity): boolean {
    const t0 = performance.now();
    const sim = this.sim;
    while (!this.done && performance.now() - t0 < budgetMs) {
      const i = this.frames.length;
      const p = i / this.stations;
      sim.percent = p;
      sim.step(this.steps);
      if (i === this.stations) this.finish();
      this.record();
    }
    return this.done;
  }

  /** At the end: bring the sheet exactly to rest, and compare it with the exact flat-folded shape. */
  private finish(): void {
    this.sim.settle(100, 1e-9);
    if (!this.exact) return;
    this.finalError = this.distanceToExact();
    this.reachedExact = this.finalError < 1e-3;
  }

  private distanceToExact(): number {
    const sim = this.sim;
    alignRigid(this.exact as Float64Array, sim.x, this.target);
    let worst = 0;
    for (let k = 0; k < this.target.length; k += 3)
      worst = Math.max(
        worst,
        Math.hypot(
          (sim.x[k] as number) - (this.target[k] as number),
          (sim.x[k + 1] as number) - (this.target[k + 1] as number),
          (sim.x[k + 2] as number) - (this.target[k + 2] as number),
        ),
      );
    return worst;
  }

  /** Shape at fold amount p; see `sampleFrames`. */
  sample(p: number, outX: Float32Array | Float64Array, outStrain?: Float32Array | Float64Array): number {
    return sampleFrames(this.frames, this.strains, this.stations, p, outX, outStrain);
  }
}

/**
 * Shape at fold amount p ∈ [0, 1], linearly between the two nearest of
 * `stations + 1` evenly spaced frames; beyond the frames computed so far,
 * the last one. Returns the fold amount actually shown.
 */
export function sampleFrames(
  frames: readonly Float32Array[],
  strains: readonly Float32Array[],
  stations: number,
  p: number,
  outX: Float32Array | Float64Array,
  outStrain?: Float32Array | Float64Array,
): number {
  const last = frames.length - 1;
  if (last < 0) return 0;
  const f = Math.min(Math.max(p, 0) * stations, last);
  const i = Math.min(Math.floor(f), Math.max(last - 1, 0));
  const t = last === 0 ? 0 : f - i;
  const a = frames[i] as Float32Array;
  const b = frames[Math.min(i + 1, last)] as Float32Array;
  for (let k = 0; k < outX.length; k++)
    outX[k] = (a[k] as number) + ((b[k] as number) - (a[k] as number)) * t;
  if (outStrain) {
    const sa = strains[i] as Float32Array;
    const sb = strains[Math.min(i + 1, last)] as Float32Array;
    for (let k = 0; k < outStrain.length; k++)
      outStrain[k] = (sa[k] as number) + ((sb[k] as number) - (sa[k] as number)) * t;
  }
  return f / stations;
}

/**
 * Place `from` (xyz per node) as close as a rigid motion can to `to`, written
 * into `out`. Horn, "Closed-form solution of absolute orientation using unit
 * quaternions" (J. Opt. Soc. Am. A, 1987).
 */
export function alignRigid(from: Float64Array, to: Float64Array, out: Float64Array): void {
  const n = from.length / 3;
  const ca = [0, 0, 0];
  const cb = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let t = 0; t < 3; t++) {
      ca[t] = (ca[t] as number) + (from[3 * i + t] as number) / n;
      cb[t] = (cb[t] as number) + (to[3 * i + t] as number) / n;
    }
  }
  // S[j][k] = Σ a_j b_k over centred points.
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) {
      const a = (from[3 * i + j] as number) - (ca[j] as number);
      for (let k = 0; k < 3; k++)
        S[3 * j + k] = (S[3 * j + k] as number) + a * ((to[3 * i + k] as number) - (cb[k] as number));
    }
  }
  const [sxx, sxy, sxz, syx, syy, syz, szx, szy, szz] = S as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const N = [
    [sxx + syy + szz, syz - szy, szx - sxz, sxy - syx],
    [syz - szy, sxx - syy - szz, sxy + syx, szx + sxz],
    [szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy],
    [sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz],
  ];
  const q = largestEigenvector4(N);
  const [w, x, y, z] = q;
  const R = [
    w * w + x * x - y * y - z * z,
    2 * (x * y - w * z),
    2 * (x * z + w * y),
    2 * (x * y + w * z),
    w * w - x * x + y * y - z * z,
    2 * (y * z - w * x),
    2 * (x * z - w * y),
    2 * (y * z + w * x),
    w * w - x * x - y * y + z * z,
  ];
  for (let i = 0; i < n; i++) {
    const a0 = (from[3 * i] as number) - (ca[0] as number);
    const a1 = (from[3 * i + 1] as number) - (ca[1] as number);
    const a2 = (from[3 * i + 2] as number) - (ca[2] as number);
    for (let t = 0; t < 3; t++)
      out[3 * i + t] =
        (cb[t] as number) +
        (R[3 * t] as number) * a0 +
        (R[3 * t + 1] as number) * a1 +
        (R[3 * t + 2] as number) * a2;
  }
}

/** Unit eigenvector of the largest eigenvalue of a symmetric 4×4 matrix, by Jacobi rotations. */
function largestEigenvector4(M: number[][]): [number, number, number, number] {
  const a = M.map((r) => r.slice());
  const v = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  const at = (i: number, j: number): number => (a[i] as number[])[j] as number;
  const set = (m: number[][], i: number, j: number, x: number): void => {
    (m[i] as number[])[j] = x;
  };
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) off += at(i, j) ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < 4; p++) {
      for (let q = p + 1; q < 4; q++) {
        const apq = at(p, q);
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (at(q, q) - at(p, p)) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 4; k++) {
          const akp = at(k, p);
          const akq = at(k, q);
          set(a, k, p, c * akp - s * akq);
          set(a, k, q, s * akp + c * akq);
        }
        for (let k = 0; k < 4; k++) {
          const apk = at(p, k);
          const aqk = at(q, k);
          set(a, p, k, c * apk - s * aqk);
          set(a, q, k, s * apk + c * aqk);
        }
        for (let k = 0; k < 4; k++) {
          const vkp = (v[k] as number[])[p] as number;
          const vkq = (v[k] as number[])[q] as number;
          set(v, k, p, c * vkp - s * vkq);
          set(v, k, q, s * vkp + c * vkq);
        }
      }
    }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (at(i, i) > at(best, best)) best = i;
  const e = v.map((r) => r[best] as number);
  const l = Math.hypot(...e) || 1;
  return [(e[0] as number) / l, (e[1] as number) / l, (e[2] as number) / l, (e[3] as number) / l];
}
