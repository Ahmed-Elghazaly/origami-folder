/**
 * Talks to the analysis worker, or runs the analysis on the page when the
 * browser won't start workers (some sandboxed frames don't allow them).
 */
import type { CreasePattern } from '../core/cp.ts';
import { Analyzer, type Summary } from '../core/summary.ts';
import type { Request, Response } from './protocol.ts';

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;

export class AnalysisClient {
  private worker: Worker | null = null;
  private local: Analyzer | null = null;
  private nextId = 1;
  private pending = new Map<number, (r: Response) => void>();
  /** 'worker' or 'page': where the analysis runs. */
  mode: 'worker' | 'page' = 'worker';

  constructor() {
    try {
      this.worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent<Response>) => {
        const cb = this.pending.get(ev.data.id);
        if (cb) {
          this.pending.delete(ev.data.id);
          cb(ev.data);
        }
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
    this.local ??= new Analyzer();
    // Answer anything still waiting.
    const waiting = [...this.pending.entries()];
    this.pending.clear();
    for (const [id, cb] of waiting) cb({ id, type: 'error', message: 'retry' });
  }

  private send(req: DistributiveOmit<Request, 'id'>): Promise<Response> {
    const id = this.nextId++;
    const full = { ...req, id };
    if (!this.worker) return Promise.resolve(this.runLocal(full));
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        // A worker that never answers (blocked script) — fall back once.
        if (this.pending.has(id) && this.mode === 'worker' && full.type === 'analyze' && !this.everAnswered) {
          this.pending.delete(id);
          this.fallBack();
          resolve(this.runLocal(full));
        }
      }, 8000);
      this.pending.set(id, (r) => {
        clearTimeout(timer);
        this.everAnswered = true;
        if (r.type === 'error' && r.message === 'retry') resolve(this.runLocal(full));
        else resolve(r);
      });
      (this.worker as Worker).postMessage(full);
    });
  }

  private everAnswered = false;

  private runLocal(req: Request): Response {
    this.local ??= new Analyzer();
    try {
      if (req.type === 'analyze') {
        return {
          id: req.id,
          type: 'summary',
          summary: this.local.run(req.cp, {
            timeBudgetMs: req.budgetMs,
            ...(req.root !== undefined ? { root: req.root } : {}),
          }),
        };
      }
      return { id: req.id, type: 'stacks', stacks: this.local.stacksFor(req.state), state: req.state };
    } catch (e) {
      return { id: req.id, type: 'error', message: String(e) };
    }
  }

  async analyze(cp: CreasePattern, root?: number): Promise<Summary> {
    const r = await this.send({
      type: 'analyze',
      cp,
      budgetMs: 15_000,
      ...(root !== undefined ? { root } : {}),
    });
    if (r.type !== 'summary') throw new Error(r.type === 'error' ? r.message : 'unexpected reply');
    return r.summary;
  }

  async stacks(state: number): Promise<number[][] | null> {
    const r = await this.send({ type: 'state', state });
    return r.type === 'stacks' ? r.stacks : null;
  }
}
