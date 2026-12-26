/**
 * Exact rigid folding of a single vertex, used to check the simulation.
 *
 * Going once around a vertex, the rotations about its creases must undo each
 * other (Belcastro & Hull, "Modelling the folding of paper into three
 * dimensions using affine transformations", 2002):
 *
 *     R(c1, ρ1) · R(c2, ρ2) · … · R(cn, ρn) = I
 *
 * where ci are the crease directions in the flat sheet and ρi the fold
 * angles (valley positive). For a degree-4 vertex this leaves one degree of
 * freedom; given ρ1 we solve for the rest by Newton's method, following the
 * branch continuously from the flat sheet.
 */
type M3 = number[]; // row-major 3×3

function rot(axis: readonly [number, number], a: number): M3 {
  const [x, y] = axis;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  // Rodrigues with axis (x, y, 0).
  return [t * x * x + c, t * x * y, s * y, t * x * y, t * y * y + c, -s * x, -s * y, s * x, c];
}

function mul(A: M3, B: M3): M3 {
  const C = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += (A[3 * i + k] as number) * (B[3 * k + j] as number);
      C[3 * i + j] = s;
    }
  return C;
}

/** Product of rotations about creases at the given in-plane angles. */
export function loopProduct(creaseAngles: readonly number[], rho: readonly number[]): M3 {
  let M: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  creaseAngles.forEach((phi, i) => {
    M = mul(M, rot([Math.cos(phi), Math.sin(phi)], rho[i] as number));
  });
  return M;
}

/** How far a rotation matrix is from the identity, as a rotation-vector residual. */
function residual(M: M3): [number, number, number] {
  return [
    ((M[7] as number) - (M[5] as number)) / 2,
    ((M[2] as number) - (M[6] as number)) / 2,
    ((M[3] as number) - (M[1] as number)) / 2,
  ];
}

export function closureError(creaseAngles: readonly number[], rho: readonly number[]): number {
  const r = residual(loopProduct(creaseAngles, rho));
  return Math.hypot(r[0], r[1], r[2]);
}

/**
 * Fold angles of a degree-4 vertex for a given first fold angle, following
 * the branch whose signs at small folds are `signs` (e.g. V M M M → [1,-1,-1,-1]).
 */
export function degree4Branch(
  creaseAngles: readonly number[],
  rho1: number,
  signs: readonly number[],
  steps = 200,
): number[] {
  if (creaseAngles.length !== 4) throw new RangeError('A degree-4 vertex has four creases.');
  // Newton on the three free fold angles, with crease `fix` held at `value`.
  const solve = (fix: number, value: number, guess: number[]): number[] => {
    const r = [...guess];
    r[fix] = value;
    const free = [0, 1, 2, 3].filter((k) => k !== fix);
    for (let it = 0; it < 60; it++) {
      const f = residual(loopProduct(creaseAngles, r));
      if (Math.hypot(...f) < 1e-15) break;
      const J: number[][] = [[], [], []];
      free.forEach((k, col) => {
        const h = 1e-7;
        const rp = [...r];
        rp[k] = (rp[k] as number) + h;
        const fp = residual(loopProduct(creaseAngles, rp));
        for (let q = 0; q < 3; q++) (J[q] as number[])[col] = ((fp[q] as number) - (f[q] as number)) / h;
      });
      const d = solve3(
        J,
        f.map((x) => -x),
      );
      free.forEach((k, col) => (r[k] = (r[k] as number) + (d[col] as number)));
    }
    return r;
  };
  // Two branches cross at the flat sheet, so find a point a little way out
  // (one crease at 10°) on the branch with the requested signs, by Newton
  // from several sign-pattern seeds, then follow it by continuation in ρ1.
  const dir = (rho1 === 0 ? 1 : Math.sign(rho1)) * (signs[0] ? Math.sign(signs[0]) : 1);
  const want = signs.map((sg) => Math.sign(sg) * dir);
  const ten = (10 * Math.PI) / 180;
  let found: number[] | null = null;
  search: for (let fix = 0; fix < 4; fix++) {
    for (const scale of [1, 0.5, 2, 0.25, 4, 0.1, 10]) {
      const guess = want.map((sg, k) => (k === fix ? sg * ten : sg * ten * scale));
      const r = solve(fix, (want[fix] as number) * ten, guess);
      if (closureError(creaseAngles, r) < 1e-12 && r.every((x, k) => Math.sign(x) === want[k])) {
        found = r;
        break search;
      }
    }
  }
  if (!found) throw new Error('No rigid folding branch with those mountain-valley signs.');
  let rho = found;
  const from = rho[0] as number;
  for (let s = 1; s <= steps; s++) rho = solve(0, from + ((rho1 - from) * s) / steps, rho);
  return rho;
}

function solve3(J: number[][], b: number[]): number[] {
  const A = J.map((row, i) => [...row, b[i] as number]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++)
      if (Math.abs(A[r]?.[col] as number) > Math.abs(A[piv]?.[col] as number)) piv = r;
    [A[col], A[piv]] = [A[piv] as number[], A[col] as number[]];
    const p = A[col]?.[col] as number;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = (A[r]?.[col] as number) / p;
      for (let k = col; k < 4; k++)
        (A[r] as number[])[k] = (A[r]?.[k] as number) - f * (A[col]?.[k] as number);
    }
  }
  return [0, 1, 2].map((i) => (A[i]?.[3] as number) / (A[i]?.[i] as number));
}
