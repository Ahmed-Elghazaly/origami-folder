import type { CreasePattern } from '../core/cp.ts';
import type { SimParams } from './simulate.ts';

/** Start folding `cp` from flat; any earlier job is dropped. */
export interface PathStart {
  type: 'start';
  job: number;
  cp: CreasePattern;
  params: SimParams;
}

export type PathMessage =
  | {
      type: 'frame';
      job: number;
      index: number;
      stations: number;
      x: Float32Array;
      strain: Float32Array;
      meanCreaseError: number;
    }
  | { type: 'done'; job: number; reachedExact: boolean | null; finalError: number | null; ms: number }
  | { type: 'error'; job: number; message: string };
