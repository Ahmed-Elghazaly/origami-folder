/**
 * Draws the exact flat-folded shape from the overlap cells and their solved
 * layer stacks: what you'd see looking down on the folded paper (or up at
 * it), or an x-ray that shades each cell by how many layers it has.
 */
import type { Vec } from '../core/geom.ts';
import type { Summary } from '../core/summary.ts';
import { COLORS } from './palette.ts';

export type FoldedMode = 'top' | 'bottom' | 'xray';

export class FoldedView {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private s: Summary | null = null;
  mode: FoldedMode = 'top';
  /** Faces to tint (explanation). */
  highlight = new Set<number>();
  hoverCell = -1;
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private mirror = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas');
    this.ctx = ctx;
  }

  set(summary: Summary | null): void {
    this.s = summary;
  }

  private layout(points: Vec[]): void {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of points) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
    const pad = Math.max(18, Math.min(w, h) * 0.07);
    const sw = Math.max(x1 - x0, 1e-9);
    const sh = Math.max(y1 - y0, 1e-9);
    this.scale = Math.min((w - 2 * pad) / sw, (h - 2 * pad) / sh);
    this.mirror = this.mode === 'bottom';
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    this.ox = w / 2 - (this.mirror ? -cx : cx) * this.scale;
    this.oy = h / 2 + cy * this.scale;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private tx(p: Vec): Vec {
    return [this.ox + (this.mirror ? -p[0] : p[0]) * this.scale, this.oy - p[1] * this.scale];
  }

  /** The cell under a pointer, or −1. */
  cellAt(clientX: number, clientY: number): number {
    const s = this.s;
    if (!s?.overlap) return -1;
    const r = this.canvas.getBoundingClientRect();
    const sx = clientX - r.left;
    const sy = clientY - r.top;
    const x = (sx - this.ox) / this.scale;
    const p: Vec = [this.mirror ? -x : x, (this.oy - sy) / this.scale];
    const pts = s.overlap.points;
    for (let i = 0; i < s.overlap.cells.length; i++) {
      const poly = (s.overlap.cells[i] as number[]).map((k) => pts[k] as Vec);
      if (inside(p, poly)) return i;
    }
    return -1;
  }

  draw(): void {
    const s = this.s;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!s?.overlap || !s.folded) return;
    const ov = s.overlap;
    this.layout(ov.points);
    const flip = s.folded.faceFlip;
    const stacks = s.stacks;
    const xray = this.mode === 'xray' || !stacks;
    const maxLayers = Math.max(1, ...ov.cellFaces.map((f) => f.length));
    const visible = (ci: number): number => {
      if (!stacks) return -1;
      const st = stacks[ci];
      if (!st || st.length === 0) return -1;
      return this.mode === 'bottom' ? (st[0] as number) : (st[st.length - 1] as number);
    };
    // Cells.
    ov.cells.forEach((cell, ci) => {
      const faces = ov.cellFaces[ci] as number[];
      if (faces.length === 0) return;
      ctx.beginPath();
      cell.forEach((k, i) => {
        const p = this.tx(ov.points[k] as Vec);
        if (i === 0) ctx.moveTo(p[0], p[1]);
        else ctx.lineTo(p[0], p[1]);
      });
      ctx.closePath();
      if (xray) {
        const t = faces.length / maxLayers;
        ctx.fillStyle = `rgba(29, 34, 48, ${(0.08 + 0.62 * t).toFixed(3)})`;
      } else {
        const f = visible(ci);
        // Seen from above, a face that wasn't flipped shows its front; from below, its back.
        const front = (flip[f] ?? false) === (this.mode === 'bottom');
        ctx.fillStyle = front ? COLORS.paperFront : COLORS.paperBack;
      }
      ctx.fill();
      if (faces.some((f) => this.highlight.has(f))) {
        ctx.fillStyle = 'rgba(226, 98, 75, 0.35)';
        ctx.fill();
      }
      if (ci === this.hoverCell) {
        ctx.fillStyle = 'rgba(47, 111, 219, 0.18)';
        ctx.fill();
      }
    });
    // Edges: in x-ray all of them; otherwise only where the visible face changes.
    ctx.lineCap = 'round';
    for (const seg of ov.segments) {
      const a = this.tx(ov.points[seg.p[0]] as Vec);
      const b = this.tx(ov.points[seg.p[1]] as Vec);
      let draw = true;
      if (!xray) {
        const l = seg.left >= 0 ? visible(seg.left) : -1;
        const r = seg.right >= 0 ? visible(seg.right) : -1;
        draw = l !== r;
      }
      if (!draw) continue;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.strokeStyle = xray ? 'rgba(255,255,255,0.55)' : 'rgba(29,34,48,0.85)';
      ctx.lineWidth = xray ? 0.8 : 1.4;
      ctx.stroke();
    }
  }
}

function inside(p: Vec, poly: Vec[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Vec;
    const b = poly[j] as Vec;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
