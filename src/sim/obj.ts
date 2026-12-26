/**
 * The 3D shape as a Wavefront OBJ file, for 3D software or a slicer: one
 * vertex per paper vertex, centred, in paper units (the sheet's side is 1),
 * and the model's triangles as faces, wound so their normals face the side
 * the pattern is drawn on.
 */
import type { SimModel } from './model.ts';

export function toObj(model: SimModel, x: ArrayLike<number>, title: string): string {
  const n = model.n;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += x[3 * i] as number;
    cy += x[3 * i + 1] as number;
    cz += x[3 * i + 2] as number;
  }
  cx /= n || 1;
  cy /= n || 1;
  cz /= n || 1;
  const f = (v: number): string => (Math.abs(v) < 5e-13 ? '0' : v.toFixed(6));
  const lines = [
    `# ${title.replace(/[\r\n]+/g, ' ')}`,
    '# Made with Foldwise',
    `o ${title.replace(/\s+/g, '_') || 'paper'}`,
  ];
  for (let i = 0; i < n; i++)
    lines.push(
      `v ${f((x[3 * i] as number) - cx)} ${f((x[3 * i + 1] as number) - cy)} ${f((x[3 * i + 2] as number) - cz)}`,
    );
  for (const [a, b, c] of model.triangles) lines.push(`f ${a + 1} ${b + 1} ${c + 1}`);
  return lines.join('\n') + '\n';
}
