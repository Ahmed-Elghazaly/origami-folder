/**
 * The page: editor on the left, folded result in the middle, the analysis on
 * the right. Every change to the pattern is analysed in a worker; the 3D
 * simulation runs on the page, a slice of steps per animation frame.
 */
import { buildGraph, squarePaper, fromLines, type Assignment, type CreasePattern } from '../core/cp.ts';
import { addLine, eraseEdge, flipEdge, History, nearestEdge, nearestVertex, snap } from '../core/edit.ts';
import type { Vec } from '../core/geom.ts';
import { importFile, ImportError, toCp, toFold, toSvg } from '../core/io.ts';
import { entry, LIBRARY, type LibraryEntry } from '../core/library.ts';
import type { VertexReport } from '../core/local.ts';
import type { Summary } from '../core/summary.ts';
import { CpView, drawThumbnail } from '../render/cpView.ts';
import { FoldedView, type FoldedMode } from '../render/foldedView.ts';
import { View3D } from '../render/view3d.ts';
import { buildModel } from '../sim/model.ts';
import { STIFFNESS_PRESETS } from '../sim/presets.ts';
import { Simulation, type SimParams } from '../sim/simulate.ts';
import { AnalysisClient } from './client.ts';
import { $, describeVerdict, el, fmtDeg, fmtInt } from './ui.ts';

type Tool = 'M' | 'V' | 'F' | 'flip' | 'erase' | 'inspect';

const STIFFNESS: Record<string, SimParams> = STIFFNESS_PRESETS;

const SAVE_KEY = 'foldwise:pattern';

export class App {
  private history: History;
  private title = '';
  private meta: LibraryEntry | null = null;
  private tool: Tool = 'M';
  private cpView: CpView;
  private flatView: FoldedView;
  private view3d: View3D;
  private client = new AnalysisClient();
  private summary: Summary | null = null;
  private analysing = 0;
  private sim: Simulation | null = null;
  private targetPercent = 0;
  private playing = false;
  private playDir = 1;
  private drag: { start: Vec; pointerId: number } | null = null;
  private root: number | undefined = undefined;
  private focusIssue = -1;
  private state = 0;
  private tab: '3d' | 'flat' = '3d';
  private raf = 0;
  private dirty3d = true;

  constructor() {
    this.cpView = new CpView($('#cp-canvas') as HTMLCanvasElement);
    this.flatView = new FoldedView($('#flat-canvas') as HTMLCanvasElement);
    this.view3d = new View3D($('#three-wrap'));
    if (!this.view3d.ok) {
      const msg = $('#three-msg');
      msg.hidden = false;
      msg.textContent =
        'This browser can’t show 3D (WebGL is off). The “Folded flat” view still shows the exact folded shape.';
    }
    const initial = this.loadSaved() ?? (entry('crane') as LibraryEntry);
    this.history = new History(initial.build());
    this.setMeta(initial);
    this.bind();
    this.buildLibrary();
    this.onPatternChanged(true);
    this.loop();
  }

  // ---- State ----

  private get cp(): CreasePattern {
    return this.history.current;
  }

  private setMeta(e: LibraryEntry | null, title?: string): void {
    this.meta = e;
    this.title = e ? e.title : (title ?? 'Untitled');
    $('#cp-title').textContent = this.title;
    const info = $('#pattern-info');
    info.replaceChildren();
    if (e) {
      info.append(
        el('h3', {}, e.title),
        el('div', { class: 'credit' }, `Design: ${e.credit}. ${e.source}.`),
        el('p', {}, e.blurb),
      );
    } else {
      info.append(el('h3', {}, this.title), el('div', { class: 'credit' }, 'Your own pattern.'));
    }
  }

  private loadSaved(): LibraryEntry | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const { title, cp } = JSON.parse(raw) as { title: string; cp: CreasePattern; id?: string };
      const id = (JSON.parse(raw) as { id?: string }).id;
      const lib = id ? entry(id) : undefined;
      if (lib) return lib;
      return {
        id: 'saved',
        title,
        credit: 'You',
        source: 'Drawn here',
        blurb: '',
        build: () => cp,
        expect: { verdict: 'flat-foldable' },
        group: 'Traditional',
      };
    } catch {
      return null;
    }
  }

  private save(): void {
    try {
      localStorage.setItem(
        SAVE_KEY,
        JSON.stringify({
          title: this.title,
          cp: this.cp,
          ...(this.meta && this.meta.id !== 'saved' ? { id: this.meta.id } : {}),
        }),
      );
    } catch {
      /* storage may be unavailable in a sandboxed frame */
    }
  }

  private commit(cp: CreasePattern): void {
    if (cp === this.cp) return;
    this.history.push(cp);
    if (this.meta) this.setMeta(null, `${this.meta.title} (edited)`);
    this.onPatternChanged(false);
  }

  private onPatternChanged(resetFold: boolean): void {
    this.root = undefined;
    this.cpView.showRoot = false;
    this.state = 0;
    this.focusIssue = -1;
    this.updateUndo();
    this.save();
    this.cpView.setPattern(this.cp, []);
    this.cpView.highlights.badVertices = new Set();
    this.cpView.highlights.faces = new Set();
    this.cpView.highlights.focusEdges = new Set();
    this.drawCp();
    this.rebuildSim(resetFold);
    void this.analyse();
  }

  private async analyse(): Promise<void> {
    const ticket = ++this.analysing;
    this.setVerdictPending();
    const cp = this.cp;
    let s: Summary;
    try {
      s = await this.client.analyze(cp, this.root);
    } catch (e) {
      if (ticket !== this.analysing) return;
      this.showVerdict('bad', 'Couldn’t analyse this pattern', String(e));
      return;
    }
    if (ticket !== this.analysing) return;
    this.summary = s;
    this.cpView.setPattern(cp, s.graph.faces);
    this.cpView.highlights.badVertices = new Set(s.badVertices);
    this.cpView.highlights.faces = new Set(s.explanation?.faces ?? []);
    this.cpView.highlights.focusEdges = new Set(s.explanation?.creases ?? []);
    this.cpView.highlights.root = s.folded?.root ?? -1;
    this.flatView.highlight = new Set(s.explanation?.faces ?? []);
    this.flatView.set(s);
    this.renderAnalysis(s);
    this.drawCp();
    this.drawFlat();
  }

  // ---- Simulation ----

  private rebuildSim(resetFold: boolean): void {
    const g = buildGraph(this.cp);
    if (g.faces.length === 0) {
      this.sim = null;
      return;
    }
    const model = buildModel(g);
    const params = STIFFNESS[($('#stiffness') as HTMLSelectElement).value] ?? STIFFNESS.stiff;
    this.sim = new Simulation(model, params);
    if (resetFold) {
      this.targetPercent = 0;
      ($('#fold') as HTMLInputElement).value = '0';
      $('#fold-out').textContent = '0%';
    }
    this.sim.percent = this.targetPercent;
    this.view3d.setModel(model, g.assignments, g.edges);
    this.view3d.update(this.sim.x, this.sim.strain);
    this.dirty3d = true;
  }

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop);
    const sim = this.sim;
    if (!sim || !this.view3d.ok || this.tab !== '3d') return;
    if (this.playing) {
      let p = this.targetPercent + this.playDir * 0.004;
      if (p >= 1) {
        p = 1;
        this.playDir = -1;
      } else if (p <= 0) {
        p = 0;
        this.playDir = 1;
      }
      this.setFold(p, false);
    }
    // Ease the target so big slider jumps don't fling the paper.
    const d = this.targetPercent - sim.percent;
    sim.percent += Math.sign(d) * Math.min(Math.abs(d), 0.01);
    const t0 = performance.now();
    let ke = Infinity;
    let steps = 0;
    while (performance.now() - t0 < 9 && steps < 4000) {
      ke = sim.step(20);
      steps += 20;
    }
    if (ke > 1e-14 || Math.abs(d) > 0 || this.dirty3d) {
      this.view3d.update(sim.x, sim.strain);
      this.dirty3d = false;
    }
    this.view3d.tick();
  };

  private setFold(p: number, fromSlider: boolean): void {
    this.targetPercent = p;
    if (!fromSlider) ($('#fold') as HTMLInputElement).value = String(Math.round(p * 100));
    $('#fold-out').textContent = `${Math.round(p * 100)}%`;
  }

  // ---- Drawing ----

  private drawCp(): void {
    this.cpView.grid = Number(($('#grid') as HTMLSelectElement).value);
    this.cpView.draw();
  }

  private drawFlat(): void {
    const s = this.summary;
    const msg = $('#flat-msg');
    if (!s) return;
    if (!s.overlap || !s.folded) {
      msg.hidden = false;
      msg.textContent =
        s.geometryProblem ??
        (s.verdict === 'empty'
          ? 'Draw a pattern to see it folded.'
          : 'Fix the vertices marked in red first: until every vertex can fold, there is no flat shape to draw.');
    } else if (!s.stacks) {
      msg.hidden = true;
    } else msg.hidden = true;
    this.flatView.draw();
    const stepper = $('#state-stepper');
    const n = s.browsable;
    stepper.hidden = !s.stacks;
    $('#state-label').textContent = s.stacks
      ? `State ${this.state + 1} of ${n < Number(s.states) ? `${fmtInt(n)} shown (${s.states})` : s.states}`
      : '';
    ($('#state-prev') as HTMLButtonElement).disabled = this.state <= 0;
    ($('#state-next') as HTMLButtonElement).disabled = this.state >= n - 1;
  }

  // ---- Analysis panel ----

  private setVerdictPending(): void {
    const v = $('#verdict');
    v.className = 'verdict pending';
    $('#verdict-title').textContent = 'Checking…';
  }

  private showVerdict(kind: 'ok' | 'bad' | 'warn' | 'pending', title: string, sub: string): void {
    $('#verdict').className = `verdict ${kind}`;
    $('#verdict-title').textContent = title;
    $('#verdict-sub').textContent = sub;
  }

  private renderAnalysis(s: Summary): void {
    const d = describeVerdict(s);
    this.showVerdict(d.kind, d.title, d.sub);
    // Checks, in order.
    const checks = $('#checks');
    checks.replaceChildren();
    for (const c of d.checks) {
      checks.append(
        el(
          'li',
          {},
          el(
            'span',
            { class: `mark ${c.state}` },
            c.state === 'ok' ? '✓' : c.state === 'bad' ? '✕' : c.state === 'warn' ? '!' : '–',
          ),
          el('span', {}, el('span', { class: 'what' }, c.title), el('span', { class: 'detail' }, c.detail)),
        ),
      );
    }
    // Issues: one card per bad vertex (first 12).
    const issues = $('#issues');
    issues.replaceChildren();
    const bad = s.vertices.filter((v) => v.issues.length > 0);
    bad.slice(0, 12).forEach((v, i) => {
      const warn =
        v.issues.every((x) => x.kind === 'kawasaki') && Math.abs(v.kawasaki) / 2 < (0.1 * Math.PI) / 180;
      const card = el(
        'button',
        { class: `issue${warn ? ' warn' : ''}`, type: 'button' },
        el('b', {}, `Vertex at (${fmtCoord(s.graph.vertices[v.vertex] as Vec)})`),
        ...v.issues.map((x) => el('div', {}, x.text)),
      );
      card.addEventListener('mouseenter', () => {
        this.focusVertex(v);
      });
      card.addEventListener('focus', () => {
        this.focusVertex(v);
      });
      card.addEventListener('click', () => {
        this.focusVertex(v, i);
      });
      issues.append(card);
    });
    if (bad.length > 12)
      issues.append(
        el('div', { class: 'more' }, `…and ${bad.length - 12} more vertices, all marked in red.`),
      );
    if (s.explanation) {
      issues.append(
        el(
          'div',
          { class: 'issue' },
          el('b', {}, `These ${s.explanation.faces.length} faces can’t be stacked`),
          el(
            'div',
            {},
            'Shaded on both drawings. Every vertex passes its own tests, but no order of these layers keeps the paper from passing through itself' +
              (s.explanation.minimal
                ? ', and dropping any one of them makes the rest stackable.'
                : '. (The search for a smaller set ran out of time.)'),
          ),
        ),
      );
    }
    // Numbers.
    const stats = $('#stats');
    stats.replaceChildren();
    const row = (k: string, v: string): void => {
      stats.append(el('dt', {}, k), el('dd', {}, v));
    };
    const creases = s.graph.assignments.filter((a) => a === 'M' || a === 'V' || a === 'U').length;
    row('Creases (edges)', fmtInt(creases));
    row('Faces', fmtInt(s.graph.faces.length));
    row('Interior vertices', fmtInt(s.vertices.length));
    if (s.overlap) {
      row('Overlap cells', fmtInt(s.overlap.cells.length));
      row('Overlapping face pairs', fmtInt(s.variables));
      row(
        'Taco-taco / taco-tortilla',
        `${fmtInt(s.constraintCounts[0] ?? 0)} / ${fmtInt(s.constraintCounts[1] ?? 0)}`,
      );
      row(
        'Tortilla-tortilla / transitivity',
        `${fmtInt(s.constraintCounts[2] ?? 0)} / ${fmtInt(s.constraintCounts[3] ?? 0)}`,
      );
      row('Valid stacking orders', s.timedOut ? 'search timed out' : s.states + (s.statesCapped ? '+' : ''));
      row('Most layers at one point', fmtInt(Math.max(0, ...s.overlap.cellFaces.map((f) => f.length))));
    }
    if (s.worstKawasaki > 0) row('Worst Kawasaki miss', fmtDeg(s.worstKawasaki, 4));
    const total = Object.values(s.timings).reduce((a, b) => a + b, 0);
    row('Analysis time', `${total < 10 ? total.toFixed(1) : Math.round(total)} ms`);
  }

  private focusVertex(v: VertexReport, issue = -1): void {
    this.focusIssue = issue;
    this.cpView.highlights.focusVertex = v.vertex;
    this.cpView.highlights.focusEdges = new Set(v.issues.flatMap((i) => i.edges));
    this.drawCp();
  }

  // ---- Library ----

  private buildLibrary(): void {
    const list = $('#library-list');
    const groups = [...new Set(LIBRARY.map((e) => e.group))];
    for (const g of groups) {
      list.append(el('h3', {}, g));
      const grid = el('div', { class: 'lib-grid' });
      for (const e of LIBRARY.filter((x) => x.group === g)) {
        const c = document.createElement('canvas');
        const btn = el(
          'button',
          { class: 'lib-item', type: 'button', 'data-id': e.id },
          c,
          el('div', {}, el('b', {}, e.title), el('span', {}, e.credit)),
        );
        btn.addEventListener('click', () => {
          this.loadEntry(e);
          ($('#library') as HTMLDialogElement).close();
        });
        grid.append(btn);
        requestAnimationFrame(() => {
          drawThumbnail(c, e.build());
        });
      }
      list.append(grid);
    }
  }

  loadEntry(e: LibraryEntry): void {
    ($('#stiffness') as HTMLSelectElement).value = e.paper ?? 'stiff';
    this.history = new History(e.build());
    this.setMeta(e);
    this.onPatternChanged(true);
  }

  private loadPattern(cp: CreasePattern, title: string): void {
    this.history = new History(cp);
    this.setMeta(null, title);
    this.onPatternChanged(true);
  }

  // ---- Events ----

  private updateUndo(): void {
    ($('#btn-undo') as HTMLButtonElement).disabled = !this.history.canUndo;
    ($('#btn-redo') as HTMLButtonElement).disabled = !this.history.canRedo;
  }

  private setTool(t: Tool): void {
    this.tool = t;
    document
      .querySelectorAll<HTMLButtonElement>('#tools .tool')
      .forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    const hints: Record<Tool, string> = {
      M: 'Drag to draw a mountain fold. Lines snap to the grid, to vertices and to 22.5° angles.',
      V: 'Drag to draw a valley fold. Lines snap to the grid, to vertices and to 22.5° angles.',
      F: 'Drag to draw a line that stays flat (a pre-crease or a reference line).',
      flip: 'Click a crease to swap mountain and valley.',
      erase: 'Click a crease to erase it.',
      inspect: 'Point at a vertex to see its angles. Click a face to hold it still while the paper folds.',
    };
    $('#cp-hint').textContent = hints[t];
  }

  private bind(): void {
    document.querySelectorAll<HTMLButtonElement>('#tools .tool').forEach((b) => {
      b.addEventListener('click', () => {
        this.setTool(b.dataset.tool as Tool);
      });
    });
    $('#grid').addEventListener('change', () => {
      this.drawCp();
    });
    $('#btn-undo').addEventListener('click', () => {
      if (this.history.undo()) this.onPatternChanged(false);
    });
    $('#btn-redo').addEventListener('click', () => {
      if (this.history.redo()) this.onPatternChanged(false);
    });
    $('#btn-new').addEventListener('click', () => {
      this.loadPattern(fromLines(squarePaper()), 'Blank square');
    });
    $('#btn-library').addEventListener('click', () => {
      ($('#library') as HTMLDialogElement).showModal();
    });
    $('#btn-help').addEventListener('click', () => {
      ($('#help') as HTMLDialogElement).showModal();
    });
    const fileInput = $('#file-input') as HTMLInputElement;
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      void f.text().then((text) => {
        try {
          const im = importFile(f.name, text);
          this.loadPattern(im.cp, im.title || f.name);
          if (im.repaired)
            $('#cp-hint').textContent =
              `Some edges in this file overlapped or crossed, so the pattern was rebuilt from its lines (${fmtInt(im.repaired.edgesBefore)} edges became ${fmtInt(im.repaired.edgesAfter)}). Where a crease lay on the paper edge, the edge was kept.`;
        } catch (e) {
          this.showVerdict(
            'bad',
            'Couldn’t open that file',
            e instanceof ImportError ? e.message : String(e),
          );
        }
        fileInput.value = '';
      });
    });
    const exportBtn = $('#btn-export');
    const menu = $('#export-menu');
    exportBtn.addEventListener('click', () => {
      menu.hidden = !menu.hidden;
      exportBtn.setAttribute('aria-expanded', String(!menu.hidden));
    });
    document.addEventListener('click', (ev) => {
      if (!(ev.target instanceof Node) || (!menu.contains(ev.target) && ev.target !== exportBtn))
        menu.hidden = true;
    });
    menu.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.addEventListener('click', () => {
        menu.hidden = true;
        this.export(b.dataset.export as 'fold' | 'svg' | 'cp');
      });
    });
    // Tabs.
    const tabs: ['3d' | 'flat', string, string][] = [
      ['3d', '#tab-3d', '#panel-3d'],
      ['flat', '#tab-flat', '#panel-flat'],
    ];
    for (const [name, tab] of tabs) {
      $(tab).addEventListener('click', () => {
        this.tab = name;
        for (const [n2, t2, p2] of tabs) {
          $(t2).classList.toggle('active', n2 === name);
          $(t2).setAttribute('aria-selected', String(n2 === name));
          $(p2).hidden = n2 !== name;
        }
        if (name === 'flat') this.drawFlat();
        else this.dirty3d = true;
      });
    }
    document.querySelectorAll<HTMLButtonElement>('.seg').forEach((b) => {
      b.addEventListener('click', () => {
        this.flatView.mode = b.dataset.view as FoldedMode;
        document.querySelectorAll<HTMLButtonElement>('.seg').forEach((x) => {
          x.classList.toggle('active', x === b);
          x.setAttribute('aria-checked', String(x === b));
        });
        this.drawFlat();
      });
    });
    $('#state-prev').addEventListener('click', () => void this.showState(this.state - 1));
    $('#state-next').addEventListener('click', () => void this.showState(this.state + 1));
    // 3D controls.
    const fold = $('#fold') as HTMLInputElement;
    fold.addEventListener('input', () => {
      this.playing = false;
      $('#btn-play').textContent = '▶';
      this.setFold(Number(fold.value) / 100, true);
    });
    $('#btn-play').addEventListener('click', () => {
      this.playing = !this.playing;
      if (this.playing && this.targetPercent >= 1) this.playDir = -1;
      $('#btn-play').textContent = this.playing ? '❚❚' : '▶';
    });
    $('#stiffness').addEventListener('change', () => {
      const p = STIFFNESS[($('#stiffness') as HTMLSelectElement).value];
      if (p && this.sim) this.sim.setParams(p);
    });
    $('#show-strain').addEventListener('change', () => {
      this.view3d.showStrain = ($('#show-strain') as HTMLInputElement).checked;
      this.dirty3d = true;
    });
    $('#btn-reset-view').addEventListener('click', () => {
      this.view3d.resetCamera();
    });
    // Editor pointer.
    const canvas = this.cpView.canvas;
    canvas.addEventListener('pointerdown', (ev) => {
      this.onDown(ev);
    });
    canvas.addEventListener('pointermove', (ev) => {
      this.onMove(ev);
    });
    canvas.addEventListener('pointerup', (ev) => {
      this.onUp(ev);
    });
    canvas.addEventListener('pointercancel', () => {
      this.drag = null;
      this.cpView.preview = null;
      this.drawCp();
    });
    canvas.addEventListener('pointerleave', () => {
      if (this.drag) return;
      this.cpView.snapMark = null;
      this.cpView.highlights.hoverEdge = -1;
      $('#cp-tip').hidden = true;
      this.drawCp();
    });
    const flat = this.flatView.canvas;
    flat.addEventListener('pointermove', (ev) => {
      const c = this.flatView.cellAt(ev.clientX, ev.clientY);
      const tip = $('#flat-tip');
      if (c !== this.flatView.hoverCell) {
        this.flatView.hoverCell = c;
        this.flatView.draw();
      }
      const s = this.summary;
      if (c < 0 || !s?.overlap) {
        tip.hidden = true;
        return;
      }
      const n = (s.overlap.cellFaces[c] as number[]).length;
      tip.textContent = `${n} layer${n === 1 ? '' : 's'} of paper here`;
      this.placeTip(tip, flat, ev);
    });
    flat.addEventListener('pointerleave', () => {
      $('#flat-tip').hidden = true;
      this.flatView.hoverCell = -1;
      this.flatView.draw();
    });
    window.addEventListener('resize', () => {
      this.drawCp();
      this.drawFlat();
      this.dirty3d = true;
    });
    window.addEventListener('keydown', (ev) => {
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement) return;
      if (document.querySelector('dialog[open]')) return;
      const k = ev.key.toLowerCase();
      if ((ev.ctrlKey || ev.metaKey) && k === 'z') {
        ev.preventDefault();
        if (ev.shiftKey ? this.history.redo() : this.history.undo()) this.onPatternChanged(false);
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const map: Record<string, Tool> = { m: 'M', v: 'V', f: 'F', x: 'flip', e: 'erase', i: 'inspect' };
      const t = map[k];
      if (t) this.setTool(t);
    });
  }

  private async showState(k: number): Promise<void> {
    const s = this.summary;
    if (!s || k < 0 || k >= s.browsable) return;
    const stacks = await this.client.stacks(k);
    if (!stacks || this.summary !== s) return;
    this.state = k;
    s.stacks = stacks;
    this.flatView.set(s);
    this.drawFlat();
  }

  private radius(): number {
    return 14 / this.cpView.pxPerUnit;
  }

  private onDown(ev: PointerEvent): void {
    const p = this.cpView.toPaper(ev.clientX, ev.clientY);
    if (this.tool === 'M' || this.tool === 'V' || this.tool === 'F') {
      const s = snap(this.cp, p, { grid: this.cpView.grid, radius: this.radius() });
      this.drag = { start: s.p, pointerId: ev.pointerId };
      this.cpView.canvas.setPointerCapture(ev.pointerId);
      this.cpView.preview = { a: s.p, b: s.p, assignment: this.tool };
      this.drawCp();
      ev.preventDefault();
      return;
    }
    if (this.tool === 'flip' || this.tool === 'erase') {
      const k = nearestEdge(this.cp, p, this.radius());
      if (k < 0) return;
      this.commit(this.tool === 'flip' ? flipEdge(this.cp, k) : eraseEdge(this.cp, k));
      return;
    }
    // Inspect: pick the face under the pointer to hold still.
    const s = this.summary;
    if (!s) return;
    const fi = s.graph.faces.findIndex((f) =>
      insidePoly(
        p,
        f.map((v) => s.graph.vertices[v] as Vec),
      ),
    );
    if (fi >= 0) {
      this.root = fi;
      this.cpView.showRoot = true;
      void this.client.analyze(this.cp, fi).then((sum) => {
        this.summary = sum;
        this.cpView.highlights.root = fi;
        this.flatView.set(sum);
        this.renderAnalysis(sum);
        this.drawCp();
        this.drawFlat();
      });
    }
  }

  private onMove(ev: PointerEvent): void {
    const p = this.cpView.toPaper(ev.clientX, ev.clientY);
    const tip = $('#cp-tip');
    if (this.drag) {
      const s = snap(this.cp, p, { grid: this.cpView.grid, radius: this.radius(), from: this.drag.start });
      this.cpView.preview = { a: this.drag.start, b: s.p, assignment: this.tool as Assignment };
      this.cpView.snapMark = s;
      this.drawCp();
      return;
    }
    if (this.tool === 'M' || this.tool === 'V' || this.tool === 'F') {
      this.cpView.snapMark = snap(this.cp, p, { grid: this.cpView.grid, radius: this.radius() });
      this.cpView.highlights.hoverEdge = -1;
    } else if (this.tool === 'flip' || this.tool === 'erase') {
      this.cpView.snapMark = null;
      this.cpView.highlights.hoverEdge = nearestEdge(this.cp, p, this.radius());
    }
    // Vertex details on hover.
    const v = nearestVertex(this.cp, p, this.radius());
    const rep = this.summary?.vertices.find(
      (r) => r.vertex === v && this.summary?.graph.vertices[v] === this.cp.vertices[v],
    );
    if (rep && rep.creases.length > 0 && (this.tool === 'inspect' || rep.issues.length > 0)) {
      tip.textContent = vertexTip(rep);
      this.placeTip(tip, this.cpView.canvas, ev);
      this.cpView.highlights.focusVertex = v;
    } else {
      tip.hidden = true;
      if (this.focusIssue < 0) this.cpView.highlights.focusVertex = -1;
    }
    this.drawCp();
  }

  private onUp(ev: PointerEvent): void {
    if (this.drag?.pointerId !== ev.pointerId) return;
    const p = this.cpView.toPaper(ev.clientX, ev.clientY);
    const s = snap(this.cp, p, { grid: this.cpView.grid, radius: this.radius(), from: this.drag.start });
    const start = (this.drag as { start: Vec }).start;
    this.drag = null;
    this.cpView.preview = null;
    this.cpView.snapMark = null;
    if (this.tool === 'M' || this.tool === 'V' || this.tool === 'F')
      this.commit(addLine(this.cp, start, s.p, this.tool));
    this.drawCp();
  }

  private placeTip(tip: HTMLElement, canvas: HTMLElement, ev: PointerEvent): void {
    const r = canvas.getBoundingClientRect();
    tip.hidden = false;
    const x = ev.clientX - r.left + 14;
    const y = ev.clientY - r.top + 14;
    tip.style.left = `${Math.min(x, r.width - tip.offsetWidth - 6)}px`;
    tip.style.top = `${Math.min(y, r.height - tip.offsetHeight - 6)}px`;
  }

  private export(kind: 'fold' | 'svg' | 'cp'): void {
    const name =
      (this.title || 'pattern')
        .replace(/[^\w\- ]+/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .toLowerCase() || 'pattern';
    const text =
      kind === 'fold'
        ? toFold(
            this.cp,
            { title: this.title, ...(this.meta ? { author: this.meta.credit } : {}) },
            this.summary?.graph.faces,
          )
        : kind === 'svg'
          ? toSvg(this.cp)
          : toCp(this.cp);
    const type = kind === 'svg' ? 'image/svg+xml' : kind === 'fold' ? 'application/json' : 'text/plain';
    const filename = `${name}.${kind}`;
    // Inside Claude's page viewer, downloads go through its own save prompt.
    const host = (window as unknown as { claude?: { use: (n: string) => Promise<unknown> } }).claude;
    if (host) {
      void host
        .use('downloads')
        .then(async (d) => {
          if (!d) throw new Error('unavailable');
          await (d as { save: (f: { filename: string; data: string }) => Promise<unknown> }).save({
            filename,
            data: text,
          });
        })
        .catch(() => {
          $('#cp-hint').textContent =
            'This page’s frame didn’t allow the download. Saving works in the full app.';
        });
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  /** For the browser tests: the editor's coordinate transform. */
  cpViewForTests(): CpView {
    return this.cpView;
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
  }
}

function fmtCoord(p: Vec): string {
  return `${p[0].toFixed(3)}, ${p[1].toFixed(3)}`;
}

function vertexTip(r: VertexReport): string {
  const sec = r.sectors.map((s) => fmtDeg(s, 2)).join(', ');
  const lines = [
    `${r.creases.length} creases: ${r.mountains} M, ${r.valleys} V${r.unassigned ? `, ${r.unassigned} unassigned` : ''}`,
    `Angles: ${sec}`,
  ];
  if (r.creases.length % 2 === 0 && r.creases.length > 0) {
    let even = 0;
    r.sectors.forEach((s, i) => (even += i % 2 === 0 ? s : 0));
    lines.push(`Alternate sums: ${fmtDeg(even, 3)} and ${fmtDeg(2 * Math.PI - even, 3)}`);
  }
  lines.push(r.issues.length === 0 ? 'Folds flat on its own.' : (r.issues[0]?.text ?? ''));
  return lines.join('\n');
}

function insidePoly(p: Vec, poly: Vec[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Vec;
    const b = poly[j] as Vec;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
