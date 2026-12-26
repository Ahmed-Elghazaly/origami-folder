/**
 * Draws the crease pattern and turns pointer positions into paper coordinates.
 */
import type { Assignment, CreasePattern } from '../core/cp.ts';
import type { Vec } from '../core/geom.ts';
import { COLORS } from './palette.ts';

export interface CpHighlights {
  badVertices: Set<number>;
  /** Vertex under focus (hover or selected issue). */
  focusVertex: number;
  focusEdges: Set<number>;
  /** Faces to tint (the explanation of a stacking failure). */
  faces: Set<number>;
  root: number;
  hoverEdge: number;
}

export interface Preview {
  a: Vec;
  b: Vec;
  assignment: Assignment;
}

export class CpView {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cp: CreasePattern | null = null;
  private faces: number[][] = [];
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private bbox: [number, number, number, number] = [0, 0, 1, 1];
  highlights: CpHighlights = {
    badVertices: new Set(),
    focusVertex: -1,
    focusEdges: new Set(),
    faces: new Set(),
    root: -1,
    hoverEdge: -1,
  };
  preview: Preview | null = null;
  snapMark: { p: Vec; kind: string } | null = null;
  grid = 8;
  /** Tint the face held still (only once the user has picked one). */
  showRoot = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas');
    this.ctx = ctx;
  }

  setPattern(cp: CreasePattern, faces: number[][]): void {
    this.cp = cp;
    this.faces = faces;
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
    if (!Number.isFinite(x0)) [x0, y0, x1, y1] = [0, 0, 1, 1];
    this.bbox = [x0, y0, x1, y1];
  }

  /** Pixels per paper unit (for hit radii). */
  get pxPerUnit(): number {
    return this.scale;
  }

  private layout(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const [x0, y0, x1, y1] = this.bbox;
    const pad = Math.max(16, Math.min(w, h) * 0.05);
    const sw = Math.max(x1 - x0, 1e-9);
    const sh = Math.max(y1 - y0, 1e-9);
    this.scale = Math.min((w - 2 * pad) / sw, (h - 2 * pad) / sh);
    this.ox = (w - sw * this.scale) / 2 - x0 * this.scale;
    this.oy = (h + sh * this.scale) / 2 + y0 * this.scale;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  toScreen(p: Vec): Vec {
    return [this.ox + p[0] * this.scale, this.oy - p[1] * this.scale];
  }

  toPaper(clientX: number, clientY: number): Vec {
    const r = this.canvas.getBoundingClientRect();
    const sx = clientX - r.left;
    const sy = clientY - r.top;
    return [(sx - this.ox) / this.scale, (this.oy - sy) / this.scale];
  }

  draw(): void {
    this.layout();
    const ctx = this.ctx;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    const cp = this.cp;
    if (!cp) return;
    // Paper.
    ctx.save();
    ctx.shadowColor = 'rgba(29,34,48,0.12)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = COLORS.sheet;
    for (const f of this.faces) this.pathPoly(f.map((i) => cp.vertices[i] as Vec));
    ctx.fill();
    ctx.restore();
    // Tinted faces.
    const hl = this.highlights;
    this.faces.forEach((f, i) => {
      if (!hl.faces.has(i) && (i !== hl.root || !this.showRoot)) return;
      ctx.beginPath();
      this.pathPoly(f.map((v) => cp.vertices[v] as Vec));
      ctx.fillStyle = hl.faces.has(i) ? 'rgba(226, 98, 75, 0.28)' : 'rgba(47, 111, 219, 0.08)';
      ctx.fill();
    });
    // Grid.
    if (this.grid > 0) {
      const [x0, y0, x1, y1] = this.bbox;
      ctx.strokeStyle = 'rgba(29,34,48,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < this.grid; i++) {
        const t = i / this.grid;
        if (t > x0 && t < x1) {
          const a = this.toScreen([t, y0]);
          const b = this.toScreen([t, y1]);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
        }
        if (t > y0 && t < y1) {
          const a = this.toScreen([x0, t]);
          const b = this.toScreen([x1, t]);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
        }
      }
      ctx.stroke();
    }
    // Lines, flat ones first.
    const order = cp.edges.map((_, k) => k).sort((a, b) => rank(cp.assignments[a]) - rank(cp.assignments[b]));
    for (const k of order) {
      const [u, v] = cp.edges[k] as [number, number];
      this.drawLine(
        cp.vertices[u] as Vec,
        cp.vertices[v] as Vec,
        cp.assignments[k] as Assignment,
        hl.focusEdges.has(k) ? 'focus' : k === hl.hoverEdge ? 'hover' : 'normal',
      );
    }
    if (this.preview) this.drawLine(this.preview.a, this.preview.b, this.preview.assignment, 'preview');
    // Vertices with problems.
    for (const v of hl.badVertices) {
      const p = this.toScreen(cp.vertices[v] as Vec);
      ctx.beginPath();
      ctx.arc(p[0], p[1], v === hl.focusVertex ? 11 : 8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(194, 54, 47, 0.18)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.bad;
      ctx.stroke();
    }
    if (hl.focusVertex >= 0 && !hl.badVertices.has(hl.focusVertex) && cp.vertices[hl.focusVertex]) {
      const p = this.toScreen(cp.vertices[hl.focusVertex] as Vec);
      ctx.beginPath();
      ctx.arc(p[0], p[1], 8, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.ink;
      ctx.stroke();
    }
    if (this.snapMark) {
      const p = this.toScreen(this.snapMark.p);
      ctx.beginPath();
      ctx.arc(p[0], p[1], this.snapMark.kind === 'free' ? 3 : 5, 0, Math.PI * 2);
      ctx.fillStyle = this.snapMark.kind === 'free' ? 'rgba(29,34,48,0.4)' : COLORS.ink;
      ctx.fill();
    }
  }

  private pathPoly(poly: Vec[]): void {
    const ctx = this.ctx;
    poly.forEach((p, i) => {
      const s = this.toScreen(p);
      if (i === 0) ctx.moveTo(s[0], s[1]);
      else ctx.lineTo(s[0], s[1]);
    });
    ctx.closePath();
  }

  private drawLine(a: Vec, b: Vec, asg: Assignment, mode: 'normal' | 'hover' | 'focus' | 'preview'): void {
    const ctx = this.ctx;
    const p = this.toScreen(a);
    const q = this.toScreen(b);
    if (mode === 'focus' || mode === 'hover') {
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
      ctx.strokeStyle = mode === 'focus' ? 'rgba(226, 98, 75, 0.45)' : 'rgba(29,34,48,0.15)';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.setLineDash([]);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
    ctx.lineCap = 'round';
    const st = lineStyle(asg);
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width;
    ctx.setLineDash(st.dash);
    ctx.globalAlpha = mode === 'preview' ? 0.6 : 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }
}

function rank(a: Assignment | undefined): number {
  return a === 'F' ? 0 : a === 'B' ? 3 : a === 'U' ? 1 : 2;
}

export function lineStyle(a: Assignment): { color: string; width: number; dash: number[] } {
  switch (a) {
    case 'M':
      return { color: COLORS.m, width: 2.2, dash: [] };
    case 'V':
      return { color: COLORS.v, width: 2.2, dash: [7, 4] };
    case 'F':
      return { color: COLORS.f, width: 1.1, dash: [] };
    case 'U':
      return { color: COLORS.u, width: 1.8, dash: [2, 4] };
    case 'B':
      return { color: COLORS.ink, width: 2, dash: [] };
  }
}

/** A small thumbnail of a pattern, for the library. */
export function drawThumbnail(canvas: HTMLCanvasElement, cp: CreasePattern): void {
  const dpr = window.devicePixelRatio || 1;
  const size = 64;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
  const s = (size - 8) / Math.max(x1 - x0, y1 - y0, 1e-9);
  const tx = (p: Vec): Vec => [4 + (p[0] - x0) * s, size - 4 - (p[1] - y0) * s];
  cp.edges.forEach(([u, v], k) => {
    const a = tx(cp.vertices[u] as Vec);
    const b = tx(cp.vertices[v] as Vec);
    const st = lineStyle(cp.assignments[k] as Assignment);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.strokeStyle = st.color;
    ctx.lineWidth = Math.max(0.8, st.width * 0.5);
    ctx.setLineDash(st.dash.map((d) => d * 0.5));
    ctx.stroke();
  });
}
