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

  /** Call once per animation frame: eases the camera and redraws if anything moved. */
  tick(): void {
    if (!this.renderer) return;
    this.controls?.update();
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const size = this.renderer.getSize(new Vector2());
    if (this.needsRender || size.x !== w || size.y !== h) this.render();
  }
}
