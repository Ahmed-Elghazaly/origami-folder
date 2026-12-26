/**
 * Crease patterns built from their geometry, so every coordinate is exact.
 * Credits and the checks each one passes are in docs/PATTERNS.md; the test
 * suite re-runs those checks (tests/patterns.test.ts).
 */
import { fromLines, squarePaper, type Assignment, type CreasePattern, type Line } from './cp.ts';
import type { Vec } from './geom.ts';

const L = (a: Vec, b: Vec, assignment: Assignment): Line => ({ a, b, assignment });
const T22 = Math.tan(Math.PI / 8); // tan 22.5° = √2 − 1

export function halfFold(): CreasePattern {
  return fromLines([...squarePaper(), L([0.5, 0], [0.5, 1], 'V')]);
}

export function diagonalFold(): CreasePattern {
  return fromLines([...squarePaper(), L([0, 0], [1, 1], 'V')]);
}

/**
 * Preliminary (square) base, traditional. In the flat base only one diagonal
 * is folded; the other is a pre-crease that ends up flat.
 */
export function squareBase(precrease = false): CreasePattern {
  return fromLines([
    ...squarePaper(),
    L([0.5, 0], [0.5, 1], 'M'),
    L([0, 0.5], [1, 0.5], 'M'),
    L([0, 0], [1, 1], 'V'),
    ...(precrease ? [L([1, 0], [0, 1], 'F')] : []),
  ]);
}

/** Waterbomb base, traditional: the square base turned inside out. */
export function waterbombBase(precrease = false): CreasePattern {
  return fromLines([
    ...squarePaper(),
    L([0, 0], [1, 1], 'M'),
    L([1, 0], [0, 1], 'M'),
    L([0, 0.5], [1, 0.5], 'V'),
    ...(precrease ? [L([0.5, 0], [0.5, 1], 'F')] : []),
  ]);
}

/**
 * Bird base, traditional (the base of the crane): a square base with both
 * sides petal-folded. The kite creases bisect the corners exactly, at 22.5°.
 */
export function birdBase(precrease = false): CreasePattern {
  const a = 0.5 * T22; // distance of the inner points from the edges' midlines
  const top: Vec = [0.5, 1 - a];
  const bottom: Vec = [0.5, a];
  const left: Vec = [a, 0.5];
  const right: Vec = [1 - a, 0.5];
  return fromLines([
    ...squarePaper(),
    // Kite creases from each corner to the two nearest inner points.
    L([0, 1], top, 'M'),
    L([1, 1], top, 'M'),
    L([1, 1], right, 'M'),
    L([1, 0], right, 'M'),
    L([1, 0], bottom, 'M'),
    L([0, 0], bottom, 'M'),
    L([0, 0], left, 'M'),
    L([0, 1], left, 'M'),
    // The inner square's axes.
    L(left, right, 'M'),
    L(bottom, top, 'M'),
    // Outer halves of the axes, reversed by the petal folds.
    L([0, 0.5], left, 'V'),
    L(right, [1, 0.5], 'V'),
    L(top, [0.5, 1], 'V'),
    L([0.5, 0], bottom, 'V'),
    // One diagonal folds; the other stays flat.
    L([0, 0], [1, 1], 'V'),
    ...(precrease ? [L([1, 0], [0, 1], 'F')] : []),
  ]);
}

export interface MiuraOptions {
  rows: number;
  cols: number;
  /** Acute angle of the parallelograms, in degrees. */
  angle: number;
}

/**
 * Miura-ori (Koryo Miura, 1970s): straight horizontal creases crossed by
 * zig-zag creases. Each zig-zag folds one way along its whole length,
 * alternating from one to the next; along each straight line the folds
 * alternate at every crossing.
 */
export function miuraOri({ rows, cols, angle }: MiuraOptions): CreasePattern {
  const h = 1 / rows;
  const w = 1 / cols;
  const d = h / Math.tan((angle * Math.PI) / 180);
  if (d >= w / 2) throw new RangeError('That angle is too shallow for this many columns.');
  const zx = (i: number, j: number): number => (i + 0.5) * w - d / 2 + (j % 2) * d;
  const lines: Line[] = [...squarePaper()];
  for (let i = 0; i < cols; i++) {
    const a: Assignment = i % 2 === 0 ? 'M' : 'V';
    for (let j = 0; j < rows; j++) lines.push(L([zx(i, j), j * h], [zx(i, j + 1), (j + 1) * h], a));
  }
  for (let j = 1; j < rows; j++) {
    const y = j * h;
    let x0 = 0;
    for (let i = 0; i <= cols; i++) {
      const x1 = i < cols ? zx(i, j) : 1;
      const a: Assignment = (i + j) % 2 === 0 ? 'M' : 'V';
      lines.push(L([x0, y], [x1, y], a));
      x0 = x1;
    }
  }
  return fromLines(lines);
}

export interface TwistOptions {
  /** Side of the central square, as a fraction of the paper. */
  side: number;
  /** How far the pleats turn from the square's sides, in degrees (0 < twist < 90). */
  twist: number;
  /**
   * 'square': a square sheet with the pleats running to its edges, which can't
   * fold flat (Jason Ku's "Bad Twist" in Flat-Folder's examples is this
   * pattern). 'trimmed': the twist's own outline (as in Origami Simulator's
   * single square twist), which does.
   */
  paper: 'square' | 'trimmed';
}

/**
 * Square twist (Shuzo Fujimoto): a central square whose four corners each
 * send out a pair of creases at right angles to each other; neighbouring
 * corners' creases pair up into four pleats.
 */
export function squareTwist({ side, twist, paper }: TwistOptions): CreasePattern {
  const b = (twist * Math.PI) / 180;
  const c: Vec = [0.5, 0.5];
  const half = side / 2;
  const corners: Vec[] = [
    [c[0] - half, c[1] - half],
    [c[0] + half, c[1] - half],
    [c[0] + half, c[1] + half],
    [c[0] - half, c[1] + half],
  ];
  const lines: Line[] = paper === 'square' ? [...squarePaper()] : [];
  corners.forEach((p, k) => lines.push(L(p, corners[(k + 1) % 4] as Vec, 'V')));
  const ends: { v: Vec; m: Vec; q: Vec }[] = [];
  corners.forEach((p, k) => {
    const base = (k * Math.PI) / 2; // rotate corner 0's rays by k quarter turns
    const r1 = base + Math.PI + b; // valley
    const r2 = base + 1.5 * Math.PI + b; // mountain
    if (paper === 'square') {
      lines.push(L(p, toBoundary(p, r1), 'V'));
      lines.push(L(p, toBoundary(p, r2), 'M'));
    } else {
      const v: Vec = [p[0] + side * Math.cos(r1), p[1] + side * Math.sin(r1)];
      const m: Vec = [p[0] + side * Math.cos(r2), p[1] + side * Math.sin(r2)];
      const q: Vec = [v[0] + m[0] - p[0], v[1] + m[1] - p[1]];
      lines.push(L(p, v, 'V'), L(p, m, 'M'));
      ends.push({ v, m, q });
    }
  });
  if (paper === 'trimmed') {
    // Outline: each corner's small square, then across the end of the next pleat.
    ends.forEach((e, k) => {
      const next = ends[(k + 1) % 4] as { v: Vec; m: Vec; q: Vec };
      lines.push(L(e.v, e.q, 'B'), L(e.q, e.m, 'B'), L(e.m, next.v, 'B'));
    });
    return fromLines(fitUnit(lines));
  }
  return fromLines(lines);
}

/** Scale and centre lines into the unit square, keeping the aspect ratio. */
function fitUnit(lines: Line[]): Line[] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const l of lines) {
    for (const p of [l.a, l.b]) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
  }
  const s = Math.max(x1 - x0, y1 - y0);
  const ox = (s - (x1 - x0)) / 2;
  const oy = (s - (y1 - y0)) / 2;
  const f = (p: Vec): Vec => [(p[0] - x0 + ox) / s, (p[1] - y0 + oy) / s];
  return lines.map((l) => ({ a: f(l.a), b: f(l.b), assignment: l.assignment }));
}

/** Where a ray from p (inside the unit square) at angle a leaves the square. */
export function toBoundary(p: Vec, a: number): Vec {
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  let t = Infinity;
  if (dx > 1e-12) t = Math.min(t, (1 - p[0]) / dx);
  if (dx < -1e-12) t = Math.min(t, -p[0] / dx);
  if (dy > 1e-12) t = Math.min(t, (1 - p[1]) / dy);
  if (dy < -1e-12) t = Math.min(t, -p[1] / dy);
  return [p[0] + dx * t, p[1] + dy * t];
}

/**
 * One interior vertex with four creases (three mountains, one valley), its
 * sectors α, β, 180° − α, 180° − β. The smallest unit of rigid folding.
 */
export function degree4Vertex(alpha = 70, beta = 80): CreasePattern {
  const c: Vec = [0.5, 0.5];
  const A = (alpha * Math.PI) / 180;
  const B = (beta * Math.PI) / 180;
  // Crease directions, counter-clockwise: 0, α, α+β, α+β+(180−α) = 180+β.
  const dirs = [0, A, A + B, Math.PI + B];
  const asg: Assignment[] = ['V', 'M', 'M', 'M'];
  return fromLines([...squarePaper(), ...dirs.map((d, i) => L(c, toBoundary(c, d), asg[i] as Assignment))]);
}

/** A vertex whose angles don't satisfy Kawasaki's theorem: sectors 70°, 85°, 111.4°, 93.6°. */
export function kawasakiFail(): CreasePattern {
  const c: Vec = [0.5, 0.5];
  const dirs = [0, 70, 155, 266.4].map((d) => (d * Math.PI) / 180); // alternate sums 181.4° and 178.6°
  const asg: Assignment[] = ['V', 'M', 'M', 'M'];
  return fromLines([...squarePaper(), ...dirs.map((d, i) => L(c, toBoundary(c, d), asg[i] as Assignment))]);
}

/** The square base with one crease flipped: Maekawa's theorem fails at the centre. */
export function maekawaFail(): CreasePattern {
  return fromLines([
    ...squarePaper(),
    L([0.5, 0], [0.5, 0.5], 'M'),
    L([0.5, 0.5], [0.5, 1], 'V'),
    L([0, 0.5], [1, 0.5], 'M'),
    L([0, 0], [1, 1], 'V'),
  ]);
}

/** A degree-4 vertex that meets Kawasaki and Maekawa but breaks big-little-big. */
export function bigLittleBigFail(): CreasePattern {
  const c: Vec = [0.5, 0.5];
  const A = (40 * Math.PI) / 180;
  const B = (95 * Math.PI) / 180;
  // Sectors 40°, 95°, 140°, 85°: the 40° sector is smallest, but both its creases are mountains.
  const dirs = [0, A, A + B, Math.PI + B];
  const asg: Assignment[] = ['M', 'M', 'V', 'M'];
  return fromLines([...squarePaper(), ...dirs.map((d, i) => L(c, toBoundary(c, d), asg[i] as Assignment))]);
}
