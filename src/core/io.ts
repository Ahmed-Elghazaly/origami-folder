/**
 * Reading and writing crease patterns.
 *
 *  - FOLD (.fold): the JSON format by Erik Demaine, Jason Ku and Robert Lang.
 *  - ORIPA (.opx) and its line format (.cp): type 1 boundary, 2 mountain, 3 valley,
 *    4 flat (Flat-Folder's reading of the format).
 *  - SVG: lines, polylines and paths of straight segments; red = mountain, blue =
 *    valley, grey = flat, black = boundary (the convention Flat-Folder and
 *    Origami Simulator use), anything else unassigned.
 */
import { fromLines, toLines, type Assignment, type CreasePattern, type Line } from './cp.ts';
import type { Vec } from './geom.ts';
import { planarize } from './planar.ts';

export class ImportError extends Error {}

const ASSIGN: ReadonlySet<string> = new Set(['B', 'M', 'V', 'F', 'U']);

interface FoldJson {
  file_spec?: number;
  file_creator?: string;
  file_author?: string;
  file_title?: string;
  frame_title?: string;
  vertices_coords?: number[][];
  edges_vertices?: number[][];
  edges_assignment?: string[];
  edges_foldAngle?: (number | null)[];
  faces_vertices?: number[][];
  file_frames?: FoldJson[];
}

export interface Imported {
  cp: CreasePattern;
  title: string;
  author: string;
  /** Set when the file's edges overlapped or crossed and had to be rebuilt. */
  repaired?: { edgesBefore: number; edgesAfter: number };
}

/**
 * A FOLD file is meant to be a planar graph already, so it is used as it is,
 * with its own faces. Some real files are not: one crease drawn on top of the
 * paper edge, two edges crossing without a vertex. Folding such a file as it
 * stands gives faces that disagree about where the paper goes. This finds
 * those files (any edge split, merged or crossed at a tolerance of a
 * billionth of the paper) and rebuilds them from their lines, where the
 * boundary wins any overlap.
 */
export function repairNonPlanar(cp: CreasePattern): {
  cp: CreasePattern;
  repaired?: { edgesBefore: number; edgesAfter: number };
} {
  const used = new Set<number>();
  for (const [u, v] of cp.edges) used.add(u).add(v);
  let size = 0;
  for (const i of used) {
    const p = cp.vertices[i] as Vec;
    size = Math.max(size, Math.abs(p[0]), Math.abs(p[1]));
  }
  const eps = Math.max(size, 1) * 1e-9;
  const segs = cp.edges.map(([u, v]) => ({ a: cp.vertices[u] as Vec, b: cp.vertices[v] as Vec }));
  const g = planarize(segs, eps);
  if (g.points.length === used.size && g.edges.length === cp.edges.length) return { cp };
  const fixed = fromLines(toLines(cp));
  return { cp: fixed, repaired: { edgesBefore: cp.edges.length, edgesAfter: fixed.edges.length } };
}

export function parseFold(text: string): Imported {
  let j: FoldJson;
  try {
    j = JSON.parse(text) as FoldJson;
  } catch {
    throw new ImportError('This .fold file is not valid JSON.');
  }
  // Use the first frame that has a crease pattern.
  let src: FoldJson = j;
  if (!j.vertices_coords && j.file_frames) src = j.file_frames.find((f) => f.vertices_coords) ?? j;
  const V = src.vertices_coords;
  const E = src.edges_vertices;
  if (!Array.isArray(V) || !Array.isArray(E))
    throw new ImportError('The .fold file has no vertices_coords or edges_vertices.');
  const vertices: Vec[] = V.map((p, i) => {
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y))
      throw new ImportError(`Vertex ${i} has no usable coordinates.`);
    return [x, y];
  });
  const edges = E.map((e, i) => {
    const u = Number(e[0]);
    const v = Number(e[1]);
    if (!(u >= 0 && u < vertices.length && v >= 0 && v < vertices.length) || u === v)
      throw new ImportError(`Edge ${i} points at a vertex that doesn't exist.`);
    return [u, v] as [number, number];
  });
  const assignments = edges.map((_, i) => {
    const a = (src.edges_assignment?.[i] ?? 'U').toUpperCase();
    if (a === 'C') return 'B'; // cut edges act as boundary
    if (a === 'J') return 'F'; // join: not folded
    return (ASSIGN.has(a) ? a : 'U') as Assignment;
  });
  const raw: CreasePattern = { vertices, edges, assignments };
  const { cp, repaired } = repairNonPlanar(raw);
  if (!repaired && Array.isArray(src.faces_vertices) && src.faces_vertices.length > 0) {
    cp.faces = src.faces_vertices.map((f) => f.map(Number));
  }
  const out: Imported = {
    cp,
    title: j.file_title ?? j.frame_title ?? '',
    author: j.file_author ?? '',
  };
  if (repaired) out.repaired = repaired;
  return out;
}

/** Lines as a crease pattern, keeping only the unique planarized structure. */
function linesToImported(lines: Line[], title: string): Imported {
  if (lines.length === 0) throw new ImportError('No lines found in the file.');
  const cp = fromLines(normalise(lines));
  ensureBoundary(cp);
  return { cp, title, author: '' };
}

/** Scale and move lines so the paper's bounding box is the unit square (keeping aspect). */
export function normalise(lines: Line[]): Line[] {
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
  const s = Math.max(x1 - x0, y1 - y0) || 1;
  const f = (p: Vec): Vec => [(p[0] - x0) / s, (p[1] - y0) / s];
  return lines.map((l) => ({ a: f(l.a), b: f(l.b), assignment: l.assignment }));
}

/** If a file has no boundary lines, use the bounding box as the paper's edge. */
function ensureBoundary(cp: CreasePattern): void {
  if (cp.assignments.includes('B')) return;
  // Mark edges that lie on the convex hull's bounding box sides as boundary.
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of cp.vertices) {
    x0 = Math.min(x0, p[0]);
    y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  }
  const tol = 1e-9 * Math.max(x1 - x0, y1 - y0, 1);
  cp.edges.forEach(([u, v], k) => {
    const a = cp.vertices[u] as Vec;
    const b = cp.vertices[v] as Vec;
    const on =
      (Math.abs(a[0] - x0) < tol && Math.abs(b[0] - x0) < tol) ||
      (Math.abs(a[0] - x1) < tol && Math.abs(b[0] - x1) < tol) ||
      (Math.abs(a[1] - y0) < tol && Math.abs(b[1] - y0) < tol) ||
      (Math.abs(a[1] - y1) < tol && Math.abs(b[1] - y1) < tol);
    if (on) cp.assignments[k] = 'B';
  });
}

export function parseCp(text: string, title = ''): Imported {
  const map: Record<string, Assignment> = { '0': 'U', '1': 'B', '2': 'M', '3': 'V', '4': 'F' };
  const lines: Line[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/);
    if (t.length < 5) continue;
    const nums = t.slice(1, 5).map(Number);
    if (nums.some((x) => !Number.isFinite(x))) continue;
    const [x1, y1, x2, y2] = nums as [number, number, number, number];
    // .cp files put y downward; flip so the pattern reads the same way up.
    lines.push({ a: [x1, -y1], b: [x2, -y2], assignment: map[t[0] as string] ?? 'U' });
  }
  return linesToImported(lines, title);
}

export function parseOpx(text: string, title = ''): Imported {
  const map: Record<string, Assignment> = { '0': 'F', '1': 'B', '2': 'M', '3': 'V', '4': 'U' };
  const lines: Line[] = [];
  const objRe = /<object\s+class="oripa\.OriLineProxy">([\s\S]*?)<\/object>/g;
  let m: RegExpExecArray | null;
  while ((m = objRe.exec(text))) {
    const body = m[1] ?? '';
    const get = (prop: string): number => {
      const r = new RegExp(`<void\\s+property="${prop}">\\s*<(?:double|int)>([^<]*)<`).exec(body);
      return r ? Number(r[1]) : 0;
    };
    const typeR = /<void\s+property="type">\s*<int>([^<]*)</.exec(body);
    const type = typeR ? (typeR[1] ?? '').trim() : '0';
    lines.push({ a: [get('x0'), -get('y0')], b: [get('x1'), -get('y1')], assignment: map[type] ?? 'F' });
  }
  return linesToImported(lines, title);
}

function colourAssignment(stroke: string | null): Assignment {
  if (!stroke) return 'U';
  const s = stroke.trim().toLowerCase().replace(/\s+/g, '');
  if (['red', '#f00', '#ff0000', 'rgb(255,0,0)'].includes(s)) return 'M';
  if (['blue', '#00f', '#0000ff', 'rgb(0,0,255)'].includes(s)) return 'V';
  if (['gray', 'grey', '#808080', '#888', '#888888', 'rgb(128,128,128)'].includes(s)) return 'F';
  if (['black', '#000', '#000000', 'rgb(0,0,0)'].includes(s)) return 'B';
  return 'U';
}

/** SVG without a DOM parser (works in Node and workers): lines, polylines, polygons, rects and straight paths. */
export function parseSvg(text: string, title = ''): Imported {
  const lines: Line[] = [];
  const tagRe = /<(line|polyline|polygon|path|rect)\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
  const attr = (s: string, name: string): string | null => {
    const r = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(s);
    return r ? (r[2] ?? r[3] ?? '') : null;
  };
  const strokeOf = (s: string): string | null => {
    const st = attr(s, 'style');
    if (st) {
      const r = /stroke\s*:\s*([^;]+)/i.exec(st);
      if (r) return r[1] ?? null;
    }
    return attr(s, 'stroke');
  };
  while ((m = tagRe.exec(text))) {
    const tag = (m[1] ?? '').toLowerCase();
    const body = m[2] ?? '';
    const a = colourAssignment(strokeOf(body));
    const num = (n: string): number => Number(attr(body, n) ?? 0);
    if (tag === 'line') {
      lines.push({ a: [num('x1'), -num('y1')], b: [num('x2'), -num('y2')], assignment: a });
    } else if (tag === 'rect') {
      const x = num('x');
      const y = num('y');
      const w = num('width');
      const h = num('height');
      const p: Vec[] = [
        [x, -y],
        [x + w, -y],
        [x + w, -(y + h)],
        [x, -(y + h)],
      ];
      p.forEach((q, i) => lines.push({ a: q, b: p[(i + 1) % 4] as Vec, assignment: a === 'U' ? 'B' : a }));
    } else if (tag === 'polyline' || tag === 'polygon') {
      const pts = (attr(body, 'points') ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const p: Vec[] = [];
      for (let i = 0; i + 1 < pts.length; i += 2) p.push([pts[i] as number, -(pts[i + 1] as number)]);
      for (let i = 0; i + 1 < p.length; i++)
        lines.push({ a: p[i] as Vec, b: p[i + 1] as Vec, assignment: a });
      if (tag === 'polygon' && p.length > 2)
        lines.push({ a: p[p.length - 1] as Vec, b: p[0] as Vec, assignment: a });
    } else {
      for (const seg of pathSegments(attr(body, 'd') ?? '')) lines.push({ ...seg, assignment: a });
    }
  }
  return linesToImported(lines, title);
}

/** Straight-line path commands only (M, L, H, V, Z and their relative forms). */
function pathSegments(d: string): { a: Vec; b: Vec }[] {
  const out: { a: Vec; b: Vec }[] = [];
  const toks = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  let i = 0;
  let cmd = '';
  let cur: Vec = [0, 0];
  let start: Vec = [0, 0];
  const n = (): number => Number(toks[i++]);
  while (i < toks.length) {
    const t = toks[i] as string;
    if (/[a-zA-Z]/.test(t)) {
      cmd = t;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        out.push({ a: [cur[0], -cur[1]], b: [start[0], -start[1]] });
        cur = start;
      }
      continue;
    }
    let next: Vec;
    switch (cmd) {
      case 'M':
        next = [n(), n()];
        start = next;
        cur = next;
        cmd = 'L';
        continue;
      case 'm':
        next = [cur[0] + n(), cur[1] + n()];
        start = next;
        cur = next;
        cmd = 'l';
        continue;
      case 'L':
        next = [n(), n()];
        break;
      case 'l':
        next = [cur[0] + n(), cur[1] + n()];
        break;
      case 'H':
        next = [n(), cur[1]];
        break;
      case 'h':
        next = [cur[0] + n(), cur[1]];
        break;
      case 'V':
        next = [cur[0], n()];
        break;
      case 'v':
        next = [cur[0], cur[1] + n()];
        break;
      default:
        i++; // curves are not crease lines
        continue;
    }
    out.push({ a: [cur[0], -cur[1]], b: [next[0], -next[1]] });
    cur = next;
  }
  return out;
}

export function importFile(name: string, text: string): Imported {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const title = name.replace(/\.[^.]+$/, '');
  let r: Imported;
  if (ext === 'fold' || ext === 'json') r = parseFold(text);
  else if (ext === 'cp') r = parseCp(text, title);
  else if (ext === 'opx') r = parseOpx(text, title);
  else if (ext === 'svg') r = parseSvg(text, title);
  else {
    // No known extension: tell the format from the contents.
    const head = text.trimStart().slice(0, 400);
    if (head.startsWith('{')) r = parseFold(text);
    else if (/<svg[\s>]/i.test(text.slice(0, 2000))) r = parseSvg(text, title);
    else if (head.includes('oripa')) r = parseOpx(text, title);
    else if (/^\s*[0-4]\s+-?[\d.]/.test(head)) r = parseCp(text, title);
    else throw new ImportError(`Files ending .${ext} aren't supported. Use .fold, .cp, .opx or .svg.`);
  }
  if (!r.title) r.title = title;
  return r;
}

export interface ExportMeta {
  title: string;
  author?: string;
}

export function toFold(cp: CreasePattern, meta: ExportMeta, faces?: number[][]): string {
  const json = {
    file_spec: 1.1,
    file_creator: 'Foldwise',
    file_author: meta.author ?? '',
    file_title: meta.title,
    file_classes: ['singleModel'],
    frame_classes: ['creasePattern'],
    frame_attributes: ['2D'],
    vertices_coords: cp.vertices.map((p) => [round(p[0]), round(p[1])]),
    edges_vertices: cp.edges,
    edges_assignment: cp.assignments,
    edges_foldAngle: cp.assignments.map((a) => (a === 'M' ? -180 : a === 'V' ? 180 : a === 'U' ? null : 0)),
    ...(faces ? { faces_vertices: faces } : {}),
  };
  return JSON.stringify(json, null, 1);
}

const round = (x: number): number => Math.round(x * 1e12) / 1e12;

export function toCp(cp: CreasePattern): string {
  const code: Record<Assignment, number> = { U: 0, B: 1, M: 2, V: 3, F: 4 };
  // ORIPA convention: 400 units square centred on the origin, y downward.
  return (
    cp.edges
      .map(([u, v], k) => {
        const a = cp.vertices[u] as Vec;
        const b = cp.vertices[v] as Vec;
        const f = (p: Vec): string => `${round(p[0] * 400 - 200)} ${round(200 - p[1] * 400)}`;
        return `${code[cp.assignments[k] as Assignment]} ${f(a)} ${f(b)}`;
      })
      .join('\n') + '\n'
  );
}

export function toSvg(cp: CreasePattern, size = 600): string {
  const colour: Record<Assignment, string> = {
    B: '#000000',
    M: '#FF0000',
    V: '#0000FF',
    F: '#808080',
    U: '#C000C0',
  };
  const pad = 10;
  const body = cp.edges
    .map(([u, v], k) => {
      const a = cp.vertices[u] as Vec;
      const b = cp.vertices[v] as Vec;
      const c = colour[cp.assignments[k] as Assignment];
      const x = (p: Vec): string => (pad + p[0] * size).toFixed(4);
      const y = (p: Vec): string => (pad + (1 - p[1]) * size).toFixed(4);
      return `<line x1="${x(a)}" y1="${y(a)}" x2="${x(b)}" y2="${y(b)}" stroke="${c}" stroke-width="1.5" style="stroke:${c}"/>`;
    })
    .join('\n  ');
  const s = size + 2 * pad;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">\n  ${body}\n</svg>\n`;
}
