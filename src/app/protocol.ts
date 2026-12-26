import type { CreasePattern } from '../core/cp.ts';
import type { Summary } from '../core/summary.ts';

export type Request =
  | { id: number; type: 'analyze'; cp: CreasePattern; budgetMs: number; root?: number }
  | { id: number; type: 'state'; state: number };

export type Response =
  | { id: number; type: 'summary'; summary: Summary }
  | { id: number; type: 'stacks'; stacks: number[][] | null; state: number }
  | { id: number; type: 'error'; message: string };
