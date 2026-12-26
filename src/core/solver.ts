/**
 * The layer solver: finds and counts every valid stacking order.
 *
 * Deciding whether a crease pattern folds flat is NP-hard in general (Bern &
 * Hayes 1996; the proof's gap was closed by Akitaya et al. 2016), so there is
 * no fast exact method for every input. This is a careful exhaustive search,
 * which is exact when it finishes:
 *
 *  1. Fix the orders the creases decide, and propagate: each constraint has a
 *     precomputed table that, for any partial assignment of its pairs, says
 *     whether it is already broken and which pairs are now forced.
 *  2. Split what is left into independent groups (no live constraint joins
 *     two groups), so the number of states is the product of their counts.
 *  3. Count each group by depth-first search with the same propagation.
 */
import { allowed, Kind, pairsOf, pairKey, type Constraint, type ConstraintSystem } from './constraints.ts';

const ARITY: Record<Kind, number> = { 0: 6, 1: 2, 2: 2, 3: 3 };

/** For each kind: per base-3 code, -1 broken, -2 always satisfied, or implied (position, value) pairs. */
interface Table {
  status: Int8Array; // -1 conflict, -2 dead, 0 alive (maybe with implications)
  implied: (Int8Array | null)[]; // flattened [pos, val, pos, val, …]
}

let TABLES: Table[] | null = null;

function buildTables(): Table[] {
  const out: Table[] = [];
  for (const kind of [Kind.TacoTaco, Kind.TacoTortilla, Kind.TortillaTortilla, Kind.Transitivity] as Kind[]) {
    const n = ARITY[kind];
    const size = 3 ** n;
    const full: boolean[] = new Array<boolean>(size).fill(false);
    // Which complete assignments are allowed.
    const vals = new Array<number>(n).fill(0);
    for (let code = 0; code < size; code++) {
      let c = code;
      let complete = true;
      for (let p = 0; p < n; p++) {
        vals[p] = c % 3;
        c = Math.floor(c / 3);
        if (vals[p] === 0) complete = false;
      }
      if (complete) full[code] = allowed(kind, vals);
    }
    const status = new Int8Array(size);
    const implied: (Int8Array | null)[] = new Array<Int8Array | null>(size).fill(null);
    for (let code = 0; code < size; code++) {
      let c = code;
      const known: number[] = [];
      for (let p = 0; p < n; p++) {
        known.push(c % 3);
        c = Math.floor(c / 3);
      }
      const free = known.flatMap((v, p) => (v === 0 ? [p] : []));
      // Enumerate completions.
      const seenVal = free.map(() => 0); // bitmask of values seen in valid completions
      let anyValid = false;
      let allValid = true;
      for (let m = 0; m < 1 << free.length; m++) {
        let cc = code;
        free.forEach((p, t) => (cc += (((m >> t) & 1) + 1) * 3 ** p));
        if (full[cc]) {
          anyValid = true;
          free.forEach((_, t) => ((seenVal[t] as number) |= 1 << ((m >> t) & 1)));
        } else allValid = false;
      }
      if (!anyValid) {
        status[code] = -1;
        continue;
      }
      if (allValid) {
        status[code] = -2;
        continue;
      }
      const imp: number[] = [];
      free.forEach((p, t) => {
        const s = seenVal[t] as number;
        if (s === 1) imp.push(p, 1);
        else if (s === 2) imp.push(p, 2);
      });
      status[code] = 0;
      implied[code] = imp.length ? Int8Array.from(imp) : null;
    }
    out.push({ status, implied });
  }
  return out;
}

function tables(): Table[] {
  TABLES ??= buildTables();
  return TABLES;
}

export interface Component {
  vars: number[];
  count: number;
  capped: boolean;
  /** Up to `keep` solutions, each the values of `vars` in order. */
  solutions: Uint8Array[];
}

export interface SolveResult {
  ok: boolean;
  /** Values after the creases are fixed and propagated. */
  base: Uint8Array;
  components: Component[];
  /** Exact product of component counts, as a decimal string, when no component was capped. */
  states: string;
  capped: boolean;
  /** When the creases alone force a contradiction: the constraint that broke. */
  conflict: Constraint | null;
  /** True when the time budget ran out before the search finished. */
  timedOut: boolean;
}

export interface SolveOptions {
  /** Stop counting a component after this many solutions. */
  limit?: number;
  /** Solutions kept per component for browsing. */
  keep?: number;
  /** Give up after this many milliseconds (searches that time out are not exact). */
  timeBudgetMs?: number;
}

/** A compiled system: flat arrays the search can walk quickly. */
class Engine {
  readonly nVars: number;
  readonly cKind: Uint8Array;
  readonly cStart: Int32Array;
  readonly cVar: Int32Array;
  readonly cFlip: Uint8Array;
  readonly vStart: Int32Array;
  readonly vCons: Int32Array;
  readonly values: Uint8Array;
  readonly trail: Int32Array;
  trailLen = 0;
  conflictAt = -1;
  private readonly T = tables();
  private readonly queue: Int32Array;

  constructor(sys: ConstraintSystem) {
    const nf = sys.faceCount;
    this.nVars = sys.pairs.length;
    const nc = sys.constraints.length;
    this.cKind = new Uint8Array(nc);
    this.cStart = new Int32Array(nc + 1);
    let total = 0;
    sys.constraints.forEach((c, i) => {
      this.cKind[i] = c.kind;
      this.cStart[i] = total;
      total += ARITY[c.kind];
    });
    this.cStart[nc] = total;
    this.cVar = new Int32Array(total);
    this.cFlip = new Uint8Array(total);
    const deg = new Int32Array(this.nVars + 1);
    sys.constraints.forEach((c, i) => {
      const pairs = pairsOf(c);
      pairs.forEach(([x, y], p) => {
        const v = sys.pairIndex.get(pairKey(x, y, nf)) as number;
        const at = (this.cStart[i] as number) + p;
        this.cVar[at] = v;
        this.cFlip[at] = x < y ? 0 : 1;
        (deg[v] as number)++;
      });
    });
    this.vStart = new Int32Array(this.nVars + 1);
    for (let v = 0; v < this.nVars; v++) this.vStart[v + 1] = (this.vStart[v] as number) + (deg[v] as number);
    this.vCons = new Int32Array(this.vStart[this.nVars] as number);
    const fill = this.vStart.slice(0, this.nVars);
    for (let i = 0; i < nc; i++) {
      for (let at = this.cStart[i] as number; at < (this.cStart[i + 1] as number); at++) {
        const v = this.cVar[at] as number;
        this.vCons[(fill[v] as number)++] = i;
      }
    }
    this.values = new Uint8Array(this.nVars);
    this.trail = new Int32Array(this.nVars);
    this.queue = new Int32Array(this.nVars);
  }

  code(ci: number): number {
    let code = 0;
    let mul = 1;
    for (let at = this.cStart[ci] as number; at < (this.cStart[ci + 1] as number); at++) {
      const val = this.values[this.cVar[at] as number] as number;
      const r = val === 0 ? 0 : this.cFlip[at] ? 3 - val : val;
      code += r * mul;
      mul *= 3;
    }
    return code;
  }

  status(ci: number): number {
    return (this.T[this.cKind[ci] as number] as Table).status[this.code(ci)] as number;
  }

  /** Assign and propagate; on conflict undo this step's assignments and return false. */
  assign(v: number, val: number): boolean {
    const mark = this.trailLen;
    if (this.values[v] !== 0) return this.values[v] === val;
    this.values[v] = val;
    this.trail[this.trailLen++] = v;
    if (!this.propagateFrom(mark)) {
      this.undo(mark);
      return false;
    }
    return true;
  }

  /** Propagate everything assigned since trail position `from`. */
  propagateFrom(from: number): boolean {
    let head = 0;
    let tail = 0;
    for (let t = from; t < this.trailLen; t++) this.queue[tail++] = this.trail[t] as number;
    while (head < tail) {
      const v = this.queue[head++] as number;
      for (let k = this.vStart[v] as number; k < (this.vStart[v + 1] as number); k++) {
        const ci = this.vCons[k] as number;
        const tab = this.T[this.cKind[ci] as number] as Table;
        const code = this.code(ci);
        const st = tab.status[code] as number;
        if (st === -1) {
          this.conflictAt = ci;
          return false;
        }
        const imp = tab.implied[code];
        if (!imp) continue;
        const base = this.cStart[ci] as number;
        for (let q = 0; q < imp.length; q += 2) {
          const at = base + (imp[q] as number);
          const w = this.cVar[at] as number;
          const want = this.cFlip[at] ? 3 - (imp[q + 1] as number) : (imp[q + 1] as number);
          const cur = this.values[w] as number;
          if (cur === 0) {
            this.values[w] = want;
            this.trail[this.trailLen++] = w;
            this.queue[tail++] = w;
          } else if (cur !== want) {
            this.conflictAt = ci;
            return false;
          }
        }
      }
    }
    return true;
  }

  undo(mark: number): void {
    while (this.trailLen > mark) this.values[this.trail[--this.trailLen] as number] = 0;
  }

  /** Independent groups of unassigned variables. */
  components(): number[][] {
    const parent = new Int32Array(this.nVars).map((_, i) => i);
    const find = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x] as number] as number;
        x = parent[x] as number;
      }
      return x;
    };
    const nc = this.cKind.length;
    for (let ci = 0; ci < nc; ci++) {
      if (this.status(ci) === -2) continue;
      let first = -1;
      for (let at = this.cStart[ci] as number; at < (this.cStart[ci + 1] as number); at++) {
        const v = this.cVar[at] as number;
        if (this.values[v] !== 0) continue;
        if (first < 0) first = v;
        else parent[find(v)] = find(first);
      }
    }
    const groups = new Map<number, number[]>();
    for (let v = 0; v < this.nVars; v++) {
      if (this.values[v] !== 0) continue;
      const r = find(v);
      const list = groups.get(r);
      if (list) list.push(v);
      else groups.set(r, [v]);
    }
    // Order each group breadth-first along constraints, so propagation bites early.
    return [...groups.values()].map((g) => this.bfsOrder(g)).sort((a, b) => a.length - b.length);
  }

  private bfsOrder(group: number[]): number[] {
    const inG = new Set(group);
    const seen = new Set<number>();
    const order: number[] = [];
    for (const s of group) {
      if (seen.has(s)) continue;
      seen.add(s);
      order.push(s);
      for (let h = order.length - 1; h < order.length; h++) {
        const v = order[h] as number;
        for (let k = this.vStart[v] as number; k < (this.vStart[v + 1] as number); k++) {
          const ci = this.vCons[k] as number;
          for (let at = this.cStart[ci] as number; at < (this.cStart[ci + 1] as number); at++) {
            const w = this.cVar[at] as number;
            if (inG.has(w) && !seen.has(w)) {
              seen.add(w);
              order.push(w);
            }
          }
        }
      }
    }
    return order;
  }

  /** Count solutions of one group by depth-first search. */
  count(
    group: number[],
    limit: number,
    keep: number,
    deadline: number,
  ): { count: number; solutions: Uint8Array[]; capped: boolean; timedOut: boolean } {
    const solutions: Uint8Array[] = [];
    let count = 0;
    let timedOut = false;
    let steps = 0;
    // Iterative DFS: stack of [index in group, trail mark, next value to try].
    const stackIdx: number[] = [];
    const stackMark: number[] = [];
    const stackVal: number[] = [];
    let idx = 0;
    const record = (): void => {
      count++;
      if (solutions.length < keep) solutions.push(Uint8Array.from(group, (v) => this.values[v] as number));
    };
    const descend = (): void => {
      while (idx < group.length && this.values[group[idx] as number] !== 0) idx++;
    };
    descend();
    if (idx === group.length) {
      record();
      return { count, solutions, capped: false, timedOut };
    }
    stackIdx.push(idx);
    stackMark.push(this.trailLen);
    stackVal.push(1);
    while (stackIdx.length > 0) {
      if (++steps % 2048 === 0 && performance.now() > deadline) {
        timedOut = true;
        break;
      }
      const top = stackIdx.length - 1;
      const i = stackIdx[top] as number;
      const mark = stackMark[top] as number;
      const val = stackVal[top] as number;
      this.undo(mark);
      if (val > 2) {
        stackIdx.pop();
        stackMark.pop();
        stackVal.pop();
        continue;
      }
      stackVal[top] = val + 1;
      if (!this.assign(group[i] as number, val)) continue;
      idx = i + 1;
      descend();
      if (idx === group.length) {
        record();
        if (count >= limit) break;
        continue;
      }
      stackIdx.push(idx);
      stackMark.push(this.trailLen);
      stackVal.push(1);
    }
    // Leave the engine as we found it.
    if (stackMark.length > 0) this.undo(stackMark[0] as number);
    return { count, solutions, capped: count >= limit && !timedOut, timedOut };
  }
}

export function solveLayers(sys: ConstraintSystem, opts: SolveOptions = {}): SolveResult {
  const limit = opts.limit ?? 10_000;
  const keep = opts.keep ?? 64;
  const deadline = performance.now() + (opts.timeBudgetMs ?? Infinity);
  const eng = new Engine(sys);
  const empty = (conflict: Constraint | null): SolveResult => ({
    ok: false,
    base: eng.values.slice(),
    components: [],
    states: '0',
    capped: false,
    conflict,
    timedOut: false,
  });
  for (const [v, f] of sys.fixed) {
    if (f.value === 0) return empty(null);
    if (eng.values[v] === 0) {
      eng.values[v] = f.value;
      eng.trail[eng.trailLen++] = v;
    } else if (eng.values[v] !== f.value) return empty(null);
  }
  if (!eng.propagateFrom(0)) return empty(sys.constraints[eng.conflictAt] ?? null);
  // A constraint none of whose pairs were touched still needs one look.
  for (let ci = 0; ci < eng.cKind.length; ci++) {
    const st = eng.status(ci);
    if (st === -1) return empty(sys.constraints[ci] ?? null);
  }
  const base = eng.values.slice();
  const groups = eng.components();
  const components: Component[] = [];
  let product = 1n;
  let capped = false;
  let timedOut = false;
  for (const gvars of groups) {
    const r = eng.count(gvars, limit, keep, deadline);
    components.push({ vars: gvars, count: r.count, capped: r.capped, solutions: r.solutions });
    if (r.timedOut) {
      timedOut = true;
      break;
    }
    if (r.capped) capped = true;
    product *= BigInt(r.count);
    if (r.count === 0) break;
  }
  const ok = !timedOut && components.every((c) => c.count > 0);
  return {
    ok,
    base,
    components,
    states: timedOut ? '?' : ok ? product.toString() : '0',
    capped,
    conflict: null,
    timedOut,
  };
}

/** Is there any valid stacking? (Stops at the first.) */
export function satisfiable(sys: ConstraintSystem, timeBudgetMs = Infinity): boolean | null {
  const r = solveLayers(sys, { limit: 1, keep: 0, timeBudgetMs });
  if (r.timedOut) return null;
  return r.ok;
}

/** Values of every variable for state number k (mixed radix over the kept solutions). */
export function stateValues(r: SolveResult, k = 0): Uint8Array {
  const vals = r.base.slice();
  let rest = k;
  for (const c of r.components) {
    const n = Math.max(1, c.solutions.length);
    const pick = c.solutions[rest % n];
    rest = Math.floor(rest / n);
    if (!pick) continue;
    c.vars.forEach((v, i) => (vals[v] = pick[i] as number));
  }
  return vals;
}

/** How many states can be browsed (product of kept solutions, capped). */
export function browsableStates(r: SolveResult, cap = 1_000_000): number {
  let n = 1;
  for (const c of r.components) {
    n *= Math.max(1, c.solutions.length);
    if (n > cap) return cap;
  }
  return r.ok ? n : 0;
}
