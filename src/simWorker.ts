/// <reference lib="webworker" />
/**
 * Computes the 3D fold path off the main thread and sends each frame as it
 * is made, so the slider can follow along while the rest is computed.
 */
import { foldPathFor } from './sim/pathFor.ts';
import type { PathMessage, PathStart } from './sim/pathProtocol.ts';

let current = 0;
const post = (m: PathMessage, transfer: Transferable[] = []): void => {
  (self as unknown as Worker).postMessage(m, transfer);
};

self.onmessage = (ev: MessageEvent<PathStart>) => {
  const req = ev.data;
  current = req.job;
  const t0 = performance.now();
  let path: ReturnType<typeof foldPathFor>;
  try {
    path = foldPathFor(req.cp, req.params);
  } catch (e) {
    post({ type: 'error', job: req.job, message: String(e) });
    return;
  }
  let sent = 0;
  const flush = (): void => {
    while (sent < path.frames.length) {
      const x = (path.frames[sent] as Float32Array).slice();
      const strain = (path.strains[sent] as Float32Array).slice();
      post(
        {
          type: 'frame',
          job: req.job,
          index: sent,
          stations: path.stations,
          x,
          strain,
          meanCreaseError: path.stats[sent]?.meanCreaseError ?? 0,
        },
        [x.buffer, strain.buffer],
      );
      sent++;
    }
  };
  const run = (): void => {
    if (current !== req.job) return; // superseded
    try {
      const done = path.advance(25);
      flush();
      if (done)
        post({
          type: 'done',
          job: req.job,
          reachedExact: path.reachedExact,
          finalError: path.finalError,
          ms: performance.now() - t0,
        });
      else setTimeout(run, 0); // let a newer job's message in
    } catch (e) {
      post({ type: 'error', job: req.job, message: String(e) });
    }
  };
  flush();
  run();
};
