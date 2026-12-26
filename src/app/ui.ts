/** Small DOM helpers. */
export { describeVerdict } from '../core/verdict.ts';

export function $(sel: string): HTMLElement {
  const e = document.querySelector<HTMLElement>(sel);
  if (!e) throw new Error(`Missing element ${sel}`);
  return e;
}

export function el(
  tag: string,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

export const fmtInt = (n: number): string => n.toLocaleString('en-US');
export const fmtDeg = (r: number, d = 2): string => `${((r * 180) / Math.PI).toFixed(d)}°`;
