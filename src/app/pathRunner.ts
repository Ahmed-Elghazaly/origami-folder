/**
 * Runs the 3D fold path in a worker, or on the page a slice per animation
 * frame when the browser won't start workers, and keeps the frames made so
 * far for the slider to play.
 */
import type { CreasePattern } from '../core/cp.ts';
import { foldPathFor } from '../sim/pathFor.ts';
import { sampleFrames, type FoldPath } from '../sim/path.ts';
import type { PathMessage, PathStart } from '../sim/pathProtocol.ts';
import type { SimParams } from '../sim/simulate.ts';

export class PathRunner {
  frames: Float32Array[] = [];
  strains: Float32Array[] = [];
  /** Mean crease error per frame, radians. */
  errors: number[] = [];
  stations = 100;
  done = false;
  reachedExact: boolean | null = null;
  finalError: number | null = null;
  /** Time the whole path took, ms, once done. */
  ms = 0;
  mode: 'worker' | 'page' = 'worker';
  /** Called whenever frames arrive or the path finishes. */
  onChange: () => void = () => undefined;
  private worker: Worker | null = null;
  private job = 0;
  private local: FoldPath | null = null;
  private localStart = 0;
  private lastStart: { cp: CreasePattern; params: SimParams } | null = null;

  constructor() {
    try {
      this.worker = new Worker(new URL('../simWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent<PathMessage>) => {
        this.receive(ev.data);
      };
      this.worker.onerror = () => {
        this.fallBack();
      };
    } catch {
      this.fallBack();
    }
  }

  private fallBack(): void {
    this.worker?.terminate();
    this.worker = null;
    this.mode = 'page';
    if (this.lastStart && !this.done) this.start(this.lastStart.cp, this.lastStart.params);
  }

  private receive(m: PathMessage): void {
    if (m.job !== this.job) return;
    if (m.type === 'frame') {
      this.stations = m.stations;
      this.frames[m.index] = m.x;
      this.strains[m.index] = m.strain;
      this.errors[m.index] = m.meanCreaseError;
    } else if (m.type === 'done') {
      this.done = true;
      this.reachedExact = m.reachedExact;
      this.finalError = m.finalError;
      this.ms = m.ms;
    } else {
      this.fallBack();
      return;
    }
    this.onChange();
  }

  /** Fold `cp` from flat with paper `params`, dropping any path in progress. */
  start(cp: CreasePattern, params: SimParams): void {
    this.job++;
    this.frames = [];
    this.strains = [];
    this.errors = [];
    this.done = false;
    this.reachedExact = null;
    this.finalError = null;
    this.lastStart = { cp, params };
    if (this.worker) {
      const msg: PathStart = { type: 'start', job: this.job, cp, params };
      this.worker.postMessage(msg);
      // A worker that never starts (a blocked script) shows no frame: fall back.
      const job = this.job;
      setTimeout(() => {
        if (this.job === job && this.frames.length === 0 && this.worker) this.fallBack();
      }, 4000);
      this.local = null;
    } else {
      this.local = foldPathFor(cp, params);
      this.localStart = performance.now();
      this.copyLocal();
    }
  }

  /** On the page: compute for up to `budgetMs`. Call once per animation frame. */
  pump(budgetMs: number): void {
    const p = this.local;
    if (!p || this.done) return;
    const finished = p.advance(budgetMs);
    this.copyLocal();
    if (finished) {
      this.done = true;
      this.reachedExact = p.reachedExact;
      this.finalError = p.finalError;
      this.ms = performance.now() - this.localStart;
      this.local = null;
    }
    this.onChange();
  }

  private copyLocal(): void {
    const p = this.local;
    if (!p) return;
    this.stations = p.stations;
    this.frames = p.frames;
    this.strains = p.strains;
    this.errors = p.stats.map((s) => s.meanCreaseError);
  }

  /** How much of the path exists, as a fold amount in [0, 1]. */
  get reach(): number {
    // Frames can arrive in order only, so the count is the reach.
    return this.frames.length === 0 ? 0 : (this.frames.length - 1) / this.stations;
  }

  /** Shape at fold amount p (clamped to what exists). Returns the fold amount shown. */
  sample(p: number, outX: Float64Array, outStrain: Float64Array): number {
    return sampleFrames(this.frames, this.strains, this.stations, p, outX, outStrain);
  }
}
