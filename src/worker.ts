/// <reference lib="webworker" />
/**
 * Runs the flat-foldability analysis off the main thread.
 */
import { Analyzer } from './core/summary.ts';
import type { Request, Response } from './app/protocol.ts';

const analyzer = new Analyzer();

self.onmessage = (ev: MessageEvent<Request>) => {
  const req = ev.data;
  try {
    if (req.type === 'analyze') {
      const summary = analyzer.run(req.cp, {
        timeBudgetMs: req.budgetMs,
        ...(req.root !== undefined ? { root: req.root } : {}),
      });
      (self as unknown as Worker).postMessage({ id: req.id, type: 'summary', summary } satisfies Response);
    } else {
      const stacks = analyzer.stacksFor(req.state);
      (self as unknown as Worker).postMessage({
        id: req.id,
        type: 'stacks',
        stacks,
        state: req.state,
      } satisfies Response);
    }
  } catch (e) {
    (self as unknown as Worker).postMessage({
      id: req.id,
      type: 'error',
      message: String(e),
    } satisfies Response);
  }
};
