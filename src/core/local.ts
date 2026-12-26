/**
 * Local flat-foldability: the conditions every single vertex must meet.
 *
 * At an interior vertex where creases meet with sector angles θ1 … θn:
 *
 *  - Kawasaki–Justin: the alternating sum θ1 − θ2 + θ3 − … is 0, so each
 *    alternate set of sectors adds up to 180°.
 *  - Maekawa–Justin: the mountain and valley counts differ by exactly 2.
 *  - Big-little-big (Kawasaki; generalised by Hull): a run of k equal sectors
 *    that is strictly smaller than both neighbours has k + 1 creases whose
 *    mountain and valley counts differ by at most 1 (0 if k + 1 is even).
 *
 * These are necessary. For one vertex alone the exact answer is also cheap:
 * crimp away a smallest sector whose two creases disagree, and repeat
 * (Demaine & O'Rourke, Geometric Folding Algorithms, §12.2). `singleVertex`
 * does that and is checked in the tests against Hull's counts of valid
 * mountain-valley assignments and against brute-force layer orders.
 */
import { FOLDED, type Assignment, type Graph } from './cp.ts';
import { normAngle, sub, type Vec } from './geom.ts';

/** Angle tolerances, in radians. Kawasaki's matches Flat-Folder's 1e-5. */
export const KAWASAKI_TOL = 1e-5;
export const EQUAL_TOL = 1e-6;

export type VertexIssueKind = 'dangling' | 'odd' | 'kawasaki' | 'maekawa' | 'blb' | 'crimp';

export interface VertexIssue {
  kind: VertexIssueKind;
  /** Plain-language reason, with the numbers. */
  text: string;
  /** Edges that show the problem (for highlighting). */
  edges: number[];
}

export interface VertexReport {
  vertex: number;
  /** Folded creases at the vertex, counter-clockwise. */
  creases: number[];
  /** Sector angles in radians; sector i lies between creases i and i+1. */
  sectors: number[];
  mountains: number;
  valleys: number;
  unassigned: number;
  /** Alternating sum Σ(−1)^i θi, which Kawasaki's theorem says is 0. */
  kawasaki: number;
  issues: VertexIssue[];
  /** Exact one-vertex answer when every crease is assigned; null when it can't be judged. */
  flatFoldable: boolean | null;
}

const deg = (r: number): string => `${((r * 180) / Math.PI).toFixed(r < 0.1 ? 4 : 2)}°`;

/** Sector angles and creases at a vertex, ignoring F (flat, unfolded) lines. */
export function vertexSectors(g: Graph, v: number): { creases: number[]; sectors: number[] } {
  const p = g.vertices[v] as Vec;
  const creases = (g.vertexEdges[v] as number[]).filter((k) => FOLDED.has(g.assignments[k] as Assignment));
  const ang = creases.map((k) => {
    const [a, b] = g.edges[k] as [number, number];
    const q = g.vertices[a === v ? b : a] as Vec;
    const d = sub(q, p);
    return Math.atan2(d[1], d[0]);
  });
  const sectors = ang.map((a, i) => {
    if (ang.length === 1) return 2 * Math.PI;
    const s = normAngle((ang[(i + 1) % ang.length] as number) - a);
    return s === 0 ? 2 * Math.PI : s;
  });
  return { creases, sectors };
}

export function checkVertex(g: Graph, v: number): VertexReport {
  const { creases, sectors } = vertexSectors(g, v);
  const a = creases.map((k) => g.assignments[k] as Assignment);
  const mountains = a.filter((x) => x === 'M').length;
  const valleys = a.filter((x) => x === 'V').length;
  const unassigned = a.filter((x) => x === 'U').length;
  const n = creases.length;
  let alt = 0;
  sectors.forEach((s, i) => (alt += i % 2 === 0 ? s : -s));
  const report: VertexReport = {
    vertex: v,
    creases,
    sectors,
    mountains,
    valleys,
    unassigned,
    kawasaki: n % 2 === 0 ? alt : NaN,
    issues: [],
    flatFoldable: null,
  };
  if (n === 0) {
    report.flatFoldable = true;
    return report;
  }
  if (n === 1) {
    report.issues.push({
      kind: 'dangling',
      text: 'A crease stops here in the middle of the paper. A fold has to run to the edge or meet other folds.',
      edges: creases,
    });
    report.flatFoldable = false;
    return report;
  }
  if (n % 2 === 1) {
    report.issues.push({
      kind: 'odd',
      text: `${n} creases meet here. A vertex that folds flat always has an even number of creases.`,
      edges: creases,
    });
    report.flatFoldable = false;
    return report;
  }
  let even = 0;
  sectors.forEach((s, i) => (even += i % 2 === 0 ? s : 0));
  if (Math.abs(alt) > 2 * KAWASAKI_TOL) {
    report.issues.push({
      kind: 'kawasaki',
      text:
        `Kawasaki's theorem fails: alternate angles add up to ${deg(even)} and ${deg(2 * Math.PI - even)}, ` +
        `not 180° each (off by ${deg(Math.abs(alt) / 2)}). The paper would have to tear or stretch here.`,
      edges: creases,
    });
  }
  if (unassigned === 0 && Math.abs(mountains - valleys) !== 2) {
    report.issues.push({
      kind: 'maekawa',
      text: `Maekawa's theorem fails: ${mountains} mountain and ${valleys} valley folds differ by ${Math.abs(mountains - valleys)}, not 2.`,
      edges: creases,
    });
  }
  for (const run of bigLittleBig(sectors, a)) report.issues.push(run);
  if (report.issues.length > 0) {
    report.flatFoldable = false;
  } else if (unassigned === 0) {
    const r = crimpReduce(sectors, a);
    report.flatFoldable = r.ok;
    if (!r.ok) {
      report.issues.push({
        kind: 'crimp',
        text: r.reason,
        edges: r.creases.map((i) => creases[i] as number),
      });
    }
  } else if (unassigned <= 16) {
    // Some way to assign the unassigned creases?
    const free = a.flatMap((x, i) => (x === 'U' ? [i] : []));
    let any = false;
    for (let mask = 0; mask < 1 << free.length && !any; mask++) {
      const b = [...a];
      free.forEach((i, t) => (b[i] = (mask >> t) & 1 ? 'M' : 'V'));
      const m = b.filter((x) => x === 'M').length;
      if (Math.abs(2 * m - n) === 2 && crimpReduce(sectors, b).ok) any = true;
    }
    report.flatFoldable = any;
    if (!any) {
      report.issues.push({
        kind: 'maekawa',
        text: 'No choice of mountain and valley for the unassigned creases here folds flat.',
        edges: creases.map((_, i) => i),
      });
    }
  }
  // Translate run indices (positions around the vertex) into edge ids.
  for (const issue of report.issues) {
    if (issue.kind === 'blb' || (issue.kind === 'maekawa' && unassigned > 0))
      issue.edges = issue.edges.map((i) => creases[i] as number);
  }
  return report;
}

/** Generalised big-little-big violations, with crease positions (not edge ids) in `edges`. */
export function bigLittleBig(sectors: readonly number[], a: readonly Assignment[]): VertexIssue[] {
  const n = sectors.length;
  const out: VertexIssue[] = [];
  if (n < 4) return out;
  const eq = (x: number, y: number): boolean => Math.abs(x - y) <= EQUAL_TOL;
  // Find maximal runs of equal sectors; skip if all equal.
  if (sectors.every((s) => eq(s, sectors[0] as number))) return out;
  const seen = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (seen.has(i)) continue;
    const s = sectors[i] as number;
    // Extend run backwards and forwards.
    let start = i;
    while (eq(sectors[(start - 1 + n) % n] as number, s) && (start - 1 + n) % n !== i)
      start = (start - 1 + n) % n;
    const run: number[] = [];
    let j = start;
    do {
      run.push(j);
      seen.add(j);
      j = (j + 1) % n;
    } while (eq(sectors[j] as number, s) && j !== start);
    const before = sectors[(start - 1 + n) % n] as number;
    const after = sectors[j] as number;
    if (!(before > s + EQUAL_TOL && after > s + EQUAL_TOL)) continue;
    // Creases bounding and inside the run: start .. start + k.
    const k = run.length;
    const cs: number[] = [];
    for (let t = 0; t <= k; t++) cs.push((start + t) % n);
    const as = cs.map((c) => a[c] as Assignment);
    if (as.includes('U')) continue;
    const m = as.filter((x) => x === 'M').length;
    const v = as.length - m;
    const allowed = (k + 1) % 2;
    if (Math.abs(m - v) > allowed) {
      out.push({
        kind: 'blb',
        text:
          k === 1
            ? `Big-little-big fails: the ${deg(s)} sector is smaller than both its neighbours, so its two creases must fold opposite ways (one mountain, one valley). Here both are ${as[0] === 'M' ? 'mountains' : 'valleys'}.`
            : `Big-little-big fails: ${k} equal ${deg(s)} sectors sit between larger ones, so their ${k + 1} creases need mountains and valleys to differ by at most ${allowed}. Here it is ${m} mountain, ${v} valley.`,
        edges: cs,
      });
    }
  }
  return out;
}

/**
 * Exact single-vertex test for a fully assigned vertex that meets Kawasaki:
 * repeatedly crimp a sector that is no larger than its neighbours and whose
 * two creases disagree. It folds flat exactly when this ends with two equal
 * creases opposite each other.
 */
export function crimpReduce(
  sectorsIn: readonly number[],
  assignIn: readonly Assignment[],
): { ok: true } | { ok: false; reason: string; creases: number[] } {
  const sec = [...sectorsIn];
  const asg = [...assignIn];
  const ids = asg.map((_, i) => i);
  while (sec.length > 2) {
    const n = sec.length;
    let pick = -1;
    let pickAngle = Infinity;
    for (let i = 0; i < n; i++) {
      const s = sec[i] as number;
      const prev = sec[(i - 1 + n) % n] as number;
      const next = sec[(i + 1) % n] as number;
      if (s > prev + EQUAL_TOL || s > next + EQUAL_TOL) continue;
      if (asg[i] === asg[(i + 1) % n]) continue;
      if (s < pickAngle - EQUAL_TOL) {
        pick = i;
        pickAngle = s;
      }
    }
    if (pick < 0) {
      // Report the smallest sector as the place where layers would have to cross.
      let m = 0;
      for (let i = 1; i < n; i++) if ((sec[i] as number) < (sec[m] as number)) m = i;
      return {
        ok: false,
        reason:
          'The layers around this vertex would have to pass through each other: after the small sectors fold away, ' +
          'every smallest sector is bounded by two creases that fold the same way.',
        creases: [ids[m] as number, ids[(m + 1) % n] as number],
      };
    }
    const i = pick;
    const prevI = (i - 1 + n) % n;
    const nextI = (i + 1) % n;
    const merged = (sec[prevI] as number) - (sec[i] as number) + (sec[nextI] as number);
    // Remove creases i and i+1; sectors prev, i, next become one.
    const keepS: number[] = [];
    const keepA: Assignment[] = [];
    const keepI: number[] = [];
    for (let t = 0; t < n; t++) {
      if (t === i || t === nextI) continue;
      keepA.push(asg[t] as Assignment);
      keepI.push(ids[t] as number);
    }
    // Sector t lies between creases t and t+1. After removing creases i, i+1,
    // the sector from crease i-1 spans old sectors i-1, i, i+1.
    for (let t = 0; t < n; t++) {
      if (t === i || t === nextI) continue;
      keepS.push(t === prevI ? merged : (sec[t] as number));
    }
    sec.length = 0;
    sec.push(...keepS);
    asg.length = 0;
    asg.push(...keepA);
    ids.length = 0;
    ids.push(...keepI);
  }
  if (sec.length === 2 && asg[0] !== asg[1]) {
    return {
      ok: false,
      reason:
        'The last two creases left after crimping fold opposite ways, so this vertex cannot close up flat.',
      creases: [ids[0] as number, ids[1] as number],
    };
  }
  return { ok: true };
}

/** Number of mountain-valley assignments that fold one vertex flat (exact, by brute force on the crimp test). */
export function countValidAssignments(sectors: readonly number[]): number {
  const n = sectors.length;
  if (n % 2 === 1 || n > 20) return 0;
  let count = 0;
  for (let mask = 0; mask < 1 << n; mask++) {
    const a: Assignment[] = [];
    let m = 0;
    for (let i = 0; i < n; i++) {
      const bit = (mask >> i) & 1;
      a.push(bit ? 'M' : 'V');
      m += bit;
    }
    if (Math.abs(2 * m - n) !== 2) continue;
    if (crimpReduce(sectors, a).ok) count++;
  }
  return count;
}

export function checkAllVertices(g: Graph): VertexReport[] {
  const out: VertexReport[] = [];
  for (let v = 0; v < g.vertices.length; v++) {
    if (g.boundaryVertex[v]) continue;
    out.push(checkVertex(g, v));
  }
  return out;
}
