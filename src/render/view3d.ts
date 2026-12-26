/**
 * The 3D fold: the simulated sheet drawn with three.js, front and back in
 * different colours, creases drawn on top, and optional strain colouring.
 */
import {
  AmbientLight,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  FrontSide,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import type { Assignment } from '../core/cp.ts';
import { triangulate, type Vec } from '../core/geom.ts';
import type { SimModel } from '../sim/model.ts';
import { COLORS } from './palette.ts';

export class View3D {
  readonly ok: boolean;
  private renderer: WebGLRenderer | null = null;
  private scene = new Scene();
  private camera = new PerspectiveCamera(35, 1, 0.01, 100);
  private controls: OrbitControls | null = null;
  private geom = new BufferGeometry();
  private front: Mesh | null = null;
  private back: Mesh | null = null;
  private lines: LineSegments | null = null;
  private lineGeom = new BufferGeometry();
  private model: SimModel | null = null;
  private creaseEdges: { a: number; b: number; asg: Assignment }[] = [];
  private center = new Vector3();
  private readonly container: HTMLElement;
  showStrain = false;
  private needsRender = true;
  /** Until someone turns or zooms the view, keep the paper filling it. */
  private autoFit = true;
  private fitRadius = 0.75;
  /** The solved stack, drawn with its layers pulled apart, in place of the sheet. */
  private layers: Group | null = null;
  private layerSpread = 0;
  private layerTarget = 0;
  private layerCount = 1;
  private layerRadius = 0.75;
  private layerMeshes: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];

  constructor(container: HTMLElement) {
    this.container = container;
    let renderer: WebGLRenderer | null;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      renderer = null;
    }
    this.ok = renderer !== null;
    if (!renderer) return;
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      'Folded paper in 3D: drag to turn, pinch or scroll to zoom',
    );
    container.prepend(renderer.domElement);
    this.scene.add(new HemisphereLight(0xffffff, 0xd9cfbf, 1.4));
    this.scene.add(new AmbientLight(0xffffff, 0.35));
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(0.6, -0.8, 1.6);
    this.scene.add(key);
    const rim = new DirectionalLight(0xffffff, 0.6);
    rim.position.set(-1, 1, -1.2);
    this.scene.add(rim);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.addEventListener('change', () => (this.needsRender = true));
    this.controls.addEventListener('start', () => (this.autoFit = false));
    this.resetCamera();
  }

  resetCamera(): void {
    this.autoFit = true;
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(0.9, -1.5, 1.35).normalize().multiplyScalar(this.fitDistance(this.fitRadius));
    this.camera.lookAt(0, 0, 0);
    if (this.controls) {
      this.controls.target.set(0, 0, 0);
    }
    this.needsRender = true;
  }

  setModel(model: SimModel, assignments: Assignment[], edges: [number, number][]): void {
    this.model = model;
    const n = model.n;
    this.geom.dispose();
    this.geom = new BufferGeometry();
    this.geom.setAttribute('position', new BufferAttribute(new Float32Array(3 * n), 3));
    this.geom.setAttribute('color', new BufferAttribute(new Float32Array(3 * n).fill(1), 3));
    this.geom.setIndex(model.triangles.flat());
    const frontMat = new MeshStandardMaterial({
      color: new Color(COLORS.paperFront),
      side: FrontSide,
      roughness: 0.85,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      flatShading: true,
    });
    const backMat = new MeshStandardMaterial({
      color: new Color(COLORS.paperBack),
      side: BackSide,
      roughness: 0.8,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      flatShading: true,
    });
    for (const m of [this.front, this.back]) if (m) this.scene.remove(m);
    this.front = new Mesh(this.geom, frontMat);
    this.back = new Mesh(this.geom, backMat);
    this.scene.add(this.front, this.back);
    this.creaseEdges = edges.flatMap(([a, b], k) => {
      const asg = assignments[k] as Assignment;
      return asg === 'M' || asg === 'V' || asg === 'U' || asg === 'B' ? [{ a, b, asg }] : [];
    });
    this.lineGeom.dispose();
    this.lineGeom = new BufferGeometry();
    this.lineGeom.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(6 * this.creaseEdges.length), 3),
    );
    const col = new Float32Array(6 * this.creaseEdges.length);
    this.creaseEdges.forEach((e, i) => {
      const c = new Color(
        e.asg === 'M' ? COLORS.m : e.asg === 'V' ? COLORS.v : e.asg === 'U' ? COLORS.u : '#3a3f4d',
      );
      col.set([c.r, c.g, c.b, c.r, c.g, c.b], 6 * i);
    });
    this.lineGeom.setAttribute('color', new BufferAttribute(col, 3));
    if (this.lines) this.scene.remove(this.lines);
    this.lines = new LineSegments(
      this.lineGeom,
      new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }),
    );
    this.scene.add(this.lines);
  }

  /** Copy simulated positions in, centred on the sheet's centroid. */
  update(x: Float64Array, strain?: Float64Array): void {
    if (!this.model) return;
    const n = this.model.n;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      cx += x[3 * i] as number;
      cy += x[3 * i + 1] as number;
      cz += x[3 * i + 2] as number;
    }
    this.center.set(cx / n, cy / n, cz / n);
    const pos = this.geom.getAttribute('position') as BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < n; i++) {
      arr[3 * i] = (x[3 * i] as number) - this.center.x;
      arr[3 * i + 1] = (x[3 * i + 1] as number) - this.center.y;
      arr[3 * i + 2] = (x[3 * i + 2] as number) - this.center.z;
    }
    pos.needsUpdate = true;
    this.geom.computeVertexNormals();
    this.geom.computeBoundingSphere();
    const r = this.geom.boundingSphere?.radius ?? 0.75;
    this.fitRadius = r;
    if (this.autoFit) {
      // Ease the camera distance towards one that fits the paper.
      const want = this.fitDistance(r);
      const dir = this.camera.position.clone().sub(this.controls?.target ?? new Vector3());
      const d = dir.length();
      dir.normalize().multiplyScalar(d + (want - d) * 0.15);
      this.camera.position.copy((this.controls?.target ?? new Vector3()).clone().add(dir));
    }
    // Strain: worst bar strain at each node, red over 1%.
    const colors = this.geom.getAttribute('color') as BufferAttribute;
    const carr = colors.array as Float32Array;
    const mats = [this.front, this.back].map((m) => m?.material as MeshStandardMaterial | undefined);
    if (this.showStrain && strain) {
      const node = new Float32Array(n);
      this.model.bars.forEach((b, i) => {
        const s = Math.abs(strain[i] as number);
        node[b.a] = Math.max(node[b.a] as number, s);
        node[b.b] = Math.max(node[b.b] as number, s);
      });
      for (let i = 0; i < n; i++) {
        const t = Math.min(1, (node[i] as number) / 0.01);
        carr.set([1, 1 - 0.75 * t, 1 - 0.85 * t], 3 * i);
      }
      for (const m of mats)
        if (m && !m.vertexColors) {
          m.vertexColors = true;
          m.needsUpdate = true;
        }
    } else {
      for (const m of mats)
        if (m?.vertexColors) {
          m.vertexColors = false;
          m.needsUpdate = true;
        }
    }
    colors.needsUpdate = true;
    // Crease lines, nudged a hair along the normal so they sit on the paper.
    const lp = this.lineGeom.getAttribute('position') as BufferAttribute;
    const la = lp.array as Float32Array;
    this.creaseEdges.forEach((e, i) => {
      for (const [k, v] of [
        [0, e.a],
        [1, e.b],
      ] as const) {
        la[6 * i + 3 * k] = arr[3 * v] as number;
        la[6 * i + 3 * k + 1] = arr[3 * v + 1] as number;
        la[6 * i + 3 * k + 2] = arr[3 * v + 2] as number;
      }
    });
    lp.needsUpdate = true;
    this.needsRender = true;
  }

  private fitDistance(r: number): number {
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(this.camera.aspect, 0.3));
    return (Math.max(r, 0.05) / Math.sin(Math.min(vfov, hfov) / 2)) * 1.05;
  }

  render(): void {
    if (!this.renderer) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const size = this.renderer.getSize(new Vector2());
    if (size.x !== w || size.y !== h) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / Math.max(h, 1);
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
    this.needsRender = false;
  }

  /**
   * Show the exact flat-folded stack instead of the sheet: each overlap cell
   * drawn once per layer, at a height set by its place in the stack, so the
   * order the layer solver found can be seen from any side. Pass null to go
   * back to the sheet.
   */
  setLayers(
    data: {
      points: readonly Vec[];
      cells: readonly number[][];
      stacks: readonly number[][];
      faceFlip: readonly boolean[];
    } | null,
  ): void {
    if (this.layers) {
      this.scene.remove(this.layers);
      for (const m of this.layerMeshes) m.geometry.dispose();
      this.layerMeshes = [];
      this.layers = null;
    }
    const sheet = [this.front, this.back, this.lines];
    if (!data) {
      for (const m of sheet) if (m) m.visible = true;
      this.layerTarget = 0;
      this.needsRender = true;
      return;
    }
    const { points, cells, stacks, faceFlip } = data;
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
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    let r = 0;
    for (const p of points) r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cy));
    this.layerRadius = r || 0.5;
    const pos: number[] = [];
    const top: number[] = [];
    const bottom: number[] = [];
    const level: number[] = [];
    const front = new Color(COLORS.paperFront);
    const back = new Color(COLORS.paperBack);
    let most = 1;
    cells.forEach((cell, c) => {
      const stack = stacks[c] ?? [];
      most = Math.max(most, stack.length);
      const poly = cell.map((i) => points[i] as Vec);
      const tris = triangulate(poly);
      stack.forEach((f, i) => {
        // Seen from above, a face shows its front unless it was flipped; a little shading per
        // face keeps neighbouring faces of the same colour apart.
        const shade = 0.94 + 0.06 * (((f * 2654435761) >>> 0) / 4294967296);
        const up = (faceFlip[f] ? back : front).clone().multiplyScalar(shade);
        const down = (faceFlip[f] ? front : back).clone().multiplyScalar(shade);
        for (const [a, b, d] of tris) {
          for (const k of [a, b, d]) {
            const q = poly[k] as Vec;
            pos.push(q[0] - cx, q[1] - cy, 0);
            level.push(i);
            top.push(up.r, up.g, up.b);
            bottom.push(down.r, down.g, down.b);
          }
        }
      });
    });
    this.layerCount = most;
    const build = (
      colors: number[],
      side: typeof FrontSide | typeof BackSide,
    ): Mesh<BufferGeometry, MeshStandardMaterial> => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      g.userData.level = new Float32Array(level);
      return new Mesh(
        g,
        new MeshStandardMaterial({
          vertexColors: true,
          side,
          roughness: 0.85,
          metalness: 0,
          flatShading: true,
        }),
      );
    };
    this.layers = new Group();
    this.layerMeshes = [build(top, FrontSide), build(bottom, BackSide)];
    this.layers.add(...this.layerMeshes);
    this.scene.add(this.layers);
    for (const m of sheet) if (m) m.visible = false;
    this.layerSpread = 0;
    this.layerTarget = 1;
    this.applySpread();
  }

  get showingLayers(): boolean {
    return this.layers !== null;
  }

  /** Heights follow the spread, which eases in when the layers are shown. */
  private applySpread(): void {
    if (!this.layers) return;
    const gap = (this.layerRadius * 0.35) / Math.max(this.layerCount, 4);
    const mid = (this.layerCount - 1) / 2;
    for (const o of this.layerMeshes) {
      const g = o.geometry;
      const pos = g.getAttribute('position') as BufferAttribute;
      const lv = g.userData.level as Float32Array;
      const arr = pos.array as Float32Array;
      for (let k = 0; k < lv.length; k++) arr[3 * k + 2] = ((lv[k] as number) - mid) * gap * this.layerSpread;
      pos.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    }
    if (this.autoFit) {
      const want = this.fitDistance(this.layerRadius);
      const dir = this.camera.position.clone().sub(this.controls?.target ?? new Vector3());
      const d = dir.length();
      dir.normalize().multiplyScalar(d + (want - d) * 0.15);
      this.camera.position.copy((this.controls?.target ?? new Vector3()).clone().add(dir));
    }
    this.needsRender = true;
  }

  /** Call once per animation frame: eases the camera and redraws if anything moved. */
  tick(): void {
    if (!this.renderer) return;
    if (this.layers && Math.abs(this.layerTarget - this.layerSpread) > 1e-3) {
      this.layerSpread += (this.layerTarget - this.layerSpread) * 0.12;
      this.applySpread();
    }
    this.controls?.update();
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const size = this.renderer.getSize(new Vector2());
    if (this.needsRender || size.x !== w || size.y !== h) this.render();
  }
}
