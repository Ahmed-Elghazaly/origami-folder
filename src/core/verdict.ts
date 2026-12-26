/**
 * The verdict in words: a headline, a sentence, and the three checks in the
 * order they are made, each passed, failed or not reached.
 */
import type { Summary } from './summary.ts';

export interface Check {
  title: string;
  detail: string;
  state: 'ok' | 'bad' | 'warn' | 'skip';
}

export interface Verdict {
  kind: 'ok' | 'bad' | 'warn' | 'pending';
  title: string;
  sub: string;
  checks: Check[];
}

const deg = (r: number, d = 3): string => `${((r * 180) / Math.PI).toFixed(d)}°`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function describeVerdict(s: Summary): Verdict {
  const nV = s.vertices.length;
  const bad = s.vertices.filter((v) => v.issues.length > 0);
  const kinds = new Set(bad.flatMap((v) => v.issues.map((i) => i.kind)));
  const onlySmall =
    bad.length > 0 &&
    bad.every(
      (v) => v.issues.every((i) => i.kind === 'kawasaki') && Math.abs(v.kawasaki) / 2 < (0.1 * Math.PI) / 180,
    );
  const checks: Check[] = [];
  if (s.verdict === 'empty') {
    return {
      kind: 'pending',
      title: 'No paper yet',
      sub: 'Start from a pattern or a blank square.',
      checks: [],
    };
  }
  // 1. Each vertex.
  if (s.floatingEdges.length > 0) {
    checks.push({
      title: 'Every crease connects',
      detail: `${plural(s.floatingEdges.length, 'line')} float in the paper without touching another crease or the edge.`,
      state: 'bad',
    });
  }
  if (bad.length === 0) {
    checks.push({
      title: 'Every vertex folds flat on its own',
      detail:
        nV === 0
          ? 'There are no interior vertices.'
          : `Kawasaki, Maekawa and big-little-big hold at all ${plural(nV, 'interior vertex', 'interior vertices')}, and the exact one-vertex test passes.`,
      state: 'ok',
    });
  } else {
    const names: string[] = [];
    if (kinds.has('dangling') || kinds.has('odd')) names.push('creases that stop or meet in odd numbers');
    if (kinds.has('kawasaki')) names.push('Kawasaki');
    if (kinds.has('maekawa')) names.push('Maekawa');
    if (kinds.has('blb')) names.push('big-little-big');
    if (kinds.has('crimp')) names.push('the one-vertex layer test');
    checks.push({
      title: onlySmall ? 'Every vertex folds flat on its own, nearly' : 'Every vertex folds flat on its own',
      detail: onlySmall
        ? `${plural(bad.length, 'vertex', 'vertices')} miss Kawasaki’s 180° by at most ${deg(s.worstKawasaki, 4)}, which usually means rounded coordinates in the file.`
        : `${plural(bad.length, 'vertex', 'vertices')} of ${nV} fail: ${names.join(', ')}. They are circled in red.`,
      state: onlySmall ? 'warn' : 'bad',
    });
  }
  // 2. Folded geometry.
  if (!s.folded || s.geometryProblem) {
    checks.push({
      title: 'Faces meet up when folded',
      detail: s.geometryProblem ?? 'Not reached.',
      state: s.geometryProblem ? 'bad' : 'skip',
    });
  } else {
    checks.push({
      title: 'Faces meet up when folded',
      detail: s.overlap
        ? `Every face lands in one place (largest gap ${s.folded.maxError.toExponential(1)} of the sheet’s width). The folded shape has ${plural(s.overlap.cells.length, 'cell')}.`
        : 'Not reached: fix the vertices first.',
      state: s.overlap ? 'ok' : 'skip',
    });
  }
  // 3. Layers.
  if (!s.overlap) {
    checks.push({ title: 'The layers can be stacked', detail: 'Not reached.', state: 'skip' });
  } else if (s.timedOut) {
    checks.push({
      title: 'The layers can be stacked',
      detail: `The search ran out of time on ${plural(s.variables, 'overlapping pair')}. This question is NP-hard in general; no answer is better than a wrong one.`,
      state: 'warn',
    });
  } else if (s.states === '0') {
    checks.push({
      title: 'The layers can be stacked',
      detail: s.explanation
        ? `No order works. ${plural(s.explanation.faces.length, 'face')} already clash among themselves (shaded).`
        : 'No order of the layers keeps the paper from passing through itself.',
      state: 'bad',
    });
  } else {
    const n = s.states;
    checks.push({
      title: 'The layers can be stacked',
      detail:
        n === '1'
          ? `Exactly one stacking order works, over ${plural(s.variables, 'overlapping pair')} of faces.`
          : `${n}${s.statesCapped ? ' or more' : ''} different stacking orders work. Each is a different way to tuck the same folds.`,
      state: 'ok',
    });
  }
  // Headline.
  let kind: Verdict['kind'];
  let title: string;
  let sub: string;
  if (s.verdict === 'flat-foldable') {
    kind = 'ok';
    title = 'Folds flat';
    sub =
      s.states === '1'
        ? 'One way to stack the layers, and every check passes.'
        : `${s.states}${s.statesCapped ? '+' : ''} ways to stack the layers.`;
  } else if (s.verdict === 'nearly') {
    kind = 'warn';
    title = 'Folds flat, up to rounding';
    sub = `The layers stack, but some angles are off by up to ${deg(s.worstKawasaki, 4)}.`;
  } else if (s.verdict === 'unknown') {
    kind = 'warn';
    title = 'Not decided';
    sub = 'The layer search ran out of time.';
  } else {
    kind = 'bad';
    title = 'Can’t fold flat';
    const first = checks.find((c) => c.state === 'bad');
    sub = first ? first.detail : 'A check failed.';
  }
  return { kind, title, sub, checks };
}
