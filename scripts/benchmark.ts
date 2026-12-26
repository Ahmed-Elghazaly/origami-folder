/**
 * Checks the flat-foldability engine against published answers.
 *
 * Jason Ku's Flat-Folder (MIT licence) ships 741 real crease patterns with a
 * table of what it computed for each: vertex, edge and face counts, the
 * number of overlapping face pairs, the number of each kind of layer
 * constraint and the number of valid flat-folded states. This script fetches
 * that repository at a fixed commit, runs our engine on every pattern, and
 * writes docs/benchmark.json and a summary.
 *
 *   node scripts/benchmark.ts [--max-faces N] [--budget-ms N] [--only regex]
 *
 * The crease patterns belong to their designers and are not part of this
 * project; they stay in .cache/, which git ignores.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { analyze } from '../src/core/analyze.ts';
import { parseFold } from '../src/core/io.ts';

export const FLAT_FOLDER_REPO = 'https://github.com/origamimagiro/flat-folder.git';
export const FLAT_FOLDER_COMMIT = 'd50004815fb738d009e5b87b2307fbaefa717ef0';

const root = new URL('..', import.meta.url).pathname;
const cache = join(root, '.cache', 'flat-folder');

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
}

export function ensureFlatFolder(): string {
  if (!existsSync(join(cache, '.git'))) {
    execFileSync('git', ['clone', '--quiet', FLAT_FOLDER_REPO, cache], { stdio: 'inherit' });
  }
  const head = execFileSync('git', ['-C', cache, 'rev-parse', 'HEAD']).toString().trim();
  if (head !== FLAT_FOLDER_COMMIT) {
    execFileSync('git', ['-C', cache, 'fetch', '--quiet', 'origin', FLAT_FOLDER_COMMIT], {
      stdio: 'inherit',
    });
    execFileSync('git', ['-C', cache, 'checkout', '--quiet', FLAT_FOLDER_COMMIT], { stdio: 'inherit' });
  }
  return cache;
}

interface Row {
  number: string;
  author: string;
  title: string;
  vertices: number;
  edges: number;
  faces: number;
  variables: number;
  taco_taco: number;
  taco_tortilla: number;
  tortilla_tortilla: number;
  transitivity: number;
  limited: string;
  states: string;
}

function readCsv(file: string): Row[] {
  const lines = readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const head = (lines[0] as string).split(',');
  return lines.slice(1).map((line) => {
    // Titles never contain commas in these files, but authors can be quoted.
    const cells: string[] = [];
    let cur = '';
    let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) {
        cells.push(cur);
        cur = '';
      } else cur += ch;
    }
    cells.push(cur);
    const get = (k: string): string => cells[head.indexOf(k)] ?? '';
    return {
      number: get('number'),
      author: get('author'),
      title: get('title'),
      vertices: Number(get('vertices')),
      edges: Number(get('edges')),
      faces: Number(get('faces')),
      variables: Number(get('variables')),
      taco_taco: Number(get('taco-taco')),
      taco_tortilla: Number(get('taco-tortilla')),
      tortilla_tortilla: Number(get('tortilla-tortilla')),
      transitivity: Number(get('transitivity')),
      limited: get('limited'),
      states: get('states'),
    };
  });
}

export interface CaseResult {
  set: string;
  file: string;
  author: string;
  title: string;
  faces: number;
  expected: Record<string, number | string>;
  got: Record<string, number | string>;
  match: Record<string, boolean>;
  status: 'match' | 'mismatch' | 'file-changed' | 'repaired' | 'skipped' | 'timeout' | 'error';
  verdict?: string;
  note?: string;
  ms: number;
}

function main(): void {
  const dir = ensureFlatFolder();
  const maxFaces = Number(arg('--max-faces', '2500'));
  const budget = Number(arg('--budget-ms', '60000'));
  const only = new RegExp(arg('--only', '.'));
  const results: CaseResult[] = [];
  for (const set of ['grids', 'instagram']) {
    const rows = readCsv(join(dir, 'examples', `${set}_data.csv`));
    const files = execFileSync('ls', [join(dir, 'examples', set)])
      .toString()
      .trim()
      .split('\n');
    for (const row of rows) {
      const file = files.find((f) => f.startsWith(`${row.number}_`));
      if (!file || !only.test(file)) continue;
      const expected = {
        vertices: row.vertices,
        edges: row.edges,
        faces: row.faces,
        variables: row.variables,
        taco_taco: row.taco_taco,
        taco_tortilla: row.taco_tortilla,
        tortilla_tortilla: row.tortilla_tortilla,
        transitivity: row.transitivity,
        states:
          row.limited === 'no limit' ? row.states : `${row.states} (capped at ${row.limited} per group)`,
      };
      const base = { set, file, author: row.author, title: row.title, faces: row.faces, expected };
      if (row.faces > maxFaces) {
        results.push({
          ...base,
          got: {},
          match: {},
          status: 'skipped',
          note: `more than ${maxFaces} faces`,
          ms: 0,
        });
        continue;
      }
      const t0 = performance.now();
      try {
        const text = readFileSync(join(dir, 'examples', set, file), 'utf8');
        const { cp, repaired } = parseFold(text);
        const raw = JSON.parse(text) as { vertices_coords?: unknown[]; edges_vertices?: unknown[] };
        const rawV = raw.vertices_coords?.length ?? cp.vertices.length;
        const rawE = raw.edges_vertices?.length ?? cp.edges.length;
        // The table was sometimes made from an earlier version of a file.
        const fileDiffers = rawV !== row.vertices || rawE !== row.edges;
        const limit = row.limited === 'no limit' ? Number.MAX_SAFE_INTEGER : Number(row.limited);
        const a = analyze(cp, { alwaysSolve: true, limit, keep: 1, timeBudgetMs: budget });
        const sys = a.system;
        const got: Record<string, number | string> = {
          vertices: a.graph.vertices.length,
          edges: a.graph.edges.length,
          faces: a.graph.faces.length,
          variables: sys?.pairs.length ?? -1,
          // Counted per overlapping edge pair, as Flat-Folder's table counts them.
          taco_taco: sys?.edgeCounts[0] ?? -1,
          taco_tortilla: sys?.edgeCounts[1] ?? -1,
          tortilla_tortilla: sys?.edgeCounts[2] ?? -1,
          transitivity: sys?.edgeCounts[3] ?? -1,
          states: a.solve
            ? row.limited === 'no limit'
              ? a.solve.states
              : `${a.solve.states} (capped at ${row.limited} per group)`
            : 'n/a',
        };
        const match: Record<string, boolean> = {};
        for (const k of Object.keys(expected))
          match[k] = String(got[k]) === String(expected[k as keyof typeof expected]);
        const ms = performance.now() - t0;
        const timedOut = a.solve?.timedOut ?? false;
        results.push({
          ...base,
          got,
          match,
          status: timedOut
            ? 'timeout'
            : Object.values(match).every(Boolean)
              ? 'match'
              : fileDiffers
                ? 'file-changed'
                : repaired
                  ? 'repaired'
                  : 'mismatch',
          ...(fileDiffers
            ? {
                note: `the file now has ${rawV} vertices and ${rawE} edges; the table lists ${row.vertices} and ${row.edges}`,
              }
            : repaired
              ? {
                  note: `the file's edges overlap or cross; rebuilt from ${repaired.edgesBefore} to ${repaired.edgesAfter} edges before analysis`,
                }
              : {}),
          verdict: a.verdict,
          ms,
        });
      } catch (e) {
        results.push({
          ...base,
          got: {},
          match: {},
          status: 'error',
          note: String(e),
          ms: performance.now() - t0,
        });
      }
      const r = results[results.length - 1] as CaseResult;
      process.stderr.write(`${set}/${file} ${r.status} ${Math.round(r.ms)} ms\n`);
      if (r.status !== 'match')
        console.info(
          `${set}/${file}: ${r.status} ${JSON.stringify(r.got)} vs ${JSON.stringify(r.expected)} ${r.note ?? ''}`,
        );
    }
  }
  const tally = (s: string): number => results.filter((r) => r.status === s).length;
  const summary = {
    flatFolderCommit: FLAT_FOLDER_COMMIT,
    ranOn: new Date().toISOString().slice(0, 10),
    node: process.version,
    maxFaces,
    budgetMs: budget,
    cases: results.length,
    match: tally('match'),
    mismatch: tally('mismatch'),
    fileChanged: tally('file-changed'),
    fileChangedStatesMatch: results.filter((r) => r.status === 'file-changed' && r.match.states).length,
    repaired: tally('repaired'),
    repairedStatesMatch: results.filter((r) => r.status === 'repaired' && r.match.states).length,
    timeout: tally('timeout'),
    skipped: tally('skipped'),
    error: tally('error'),
    statesMatch: results.filter((r) => r.match.states).length,
    totalSeconds: Math.round(results.reduce((s, r) => s + r.ms, 0) / 100) / 10,
  };
  console.info(JSON.stringify(summary, null, 2));
  if (only.source === '.') {
    writeFileSync(join(root, 'docs', 'benchmark.json'), JSON.stringify({ summary, results }, null, 1) + '\n');
  }
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) main();
