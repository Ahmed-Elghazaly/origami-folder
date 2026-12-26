/**
 * Flat-Folder ships 12 crease patterns that cannot fold flat. This checks
 * that Foldwise says so for every one, and why, and writes
 * docs/unsatisfiable.json.
 *
 *   node scripts/unsatisfiable.ts
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { analyze } from '../src/core/analyze.ts';
import { parseFold } from '../src/core/io.ts';
import { ensureFlatFolder, FLAT_FOLDER_COMMIT } from './benchmark.ts';

const root = new URL('..', import.meta.url).pathname;
const dir = join(ensureFlatFolder(), 'examples', 'unsatisfiable');
const results = readdirSync(dir)
  .filter((f) => f.endsWith('.fold'))
  .sort()
  .map((file) => {
    const t0 = performance.now();
    const { cp, repaired } = parseFold(readFileSync(join(dir, file), 'utf8'));
    const a = analyze(cp, { timeBudgetMs: 60000 });
    const reason =
      a.badVertices.length > 0
        ? `${a.badVertices.length} vertices fail a local test`
        : a.geometryProblem
          ? 'the folded faces do not meet up'
          : a.solve?.timedOut
            ? 'the layer search ran out of time'
            : a.solve?.states === '0'
              ? 'no layer order exists'
              : 'none';
    const r = {
      file,
      faces: a.graph.faces.length,
      verdict: a.verdict,
      reason,
      repaired: Boolean(repaired),
      ms: Math.round(performance.now() - t0),
    };
    console.info(`${file}: ${r.verdict} (${r.reason}) ${r.ms} ms`);
    return r;
  });
const summary = {
  flatFolderCommit: FLAT_FOLDER_COMMIT,
  ranOn: new Date().toISOString().slice(0, 10),
  cases: results.length,
  notFlatFoldable: results.filter((r) => r.verdict === 'not-flat-foldable').length,
};
console.info(JSON.stringify(summary));
writeFileSync(join(root, 'docs', 'unsatisfiable.json'), JSON.stringify({ summary, results }, null, 1) + '\n');
