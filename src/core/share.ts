/**
 * A crease pattern in a link: the pattern's lines packed as JSON, deflated
 * where the browser can (CompressionStream), and written in base64url after
 * `#p=`. Nothing leaves the page: the pattern travels in the part of the
 * address after `#`, which browsers don't send to the server.
 *
 * Format: `z` + base64url(deflate-raw(json)) or `j` + base64url(json), where
 * json is {"t": title, "v": [[x, y], …], "e": [[u, v], …], "a": "BMV…"}.
 */
import type { Assignment, CreasePattern } from './cp.ts';
import type { Vec } from './geom.ts';
import { repairNonPlanar } from './io.ts';

/** Links longer than this are refused when read (a real pattern packs far smaller). */
const MAX_CHARS = 400_000;
const MAX_VERTICES = 50_000;

export class ShareError extends Error {}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const body = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(body).arrayBuffer());
}

/** Round to 10 significant decimals of the paper size: far below anything that matters, and short. */
function round(x: number): number {
  return Math.round(x * 1e10) / 1e10;
}

export async function encodePattern(cp: CreasePattern, title: string): Promise<string> {
  const json = JSON.stringify({
    t: title.slice(0, 200),
    v: cp.vertices.map((p) => [round(p[0]), round(p[1])]),
    e: cp.edges,
    a: cp.assignments.join(''),
  });
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream !== 'undefined') {
    try {
      return 'z' + toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw')));
    } catch {
      /* fall through to plain */
    }
  }
  return 'j' + toBase64Url(bytes);
}

export async function decodePattern(code: string): Promise<{ cp: CreasePattern; title: string }> {
  if (code.length > MAX_CHARS) throw new ShareError('This link is too long to be a crease pattern.');
  let bytes: Uint8Array;
  try {
    bytes = fromBase64Url(code.slice(1));
    if (code.startsWith('z')) {
      if (typeof DecompressionStream === 'undefined')
        throw new ShareError('This browser can’t unpack the link. Try a recent Chrome, Safari or Firefox.');
      bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    } else if (!code.startsWith('j')) throw new ShareError('This doesn’t look like a Foldwise link.');
  } catch (e) {
    if (e instanceof ShareError) throw e;
    throw new ShareError('This link is damaged: part of it may be missing.');
  }
  let j: { t?: unknown; v?: unknown; e?: unknown; a?: unknown };
  try {
    j = JSON.parse(new TextDecoder().decode(bytes)) as typeof j;
  } catch {
    throw new ShareError('This link is damaged: part of it may be missing.');
  }
  if (!Array.isArray(j.v) || !Array.isArray(j.e) || typeof j.a !== 'string' || j.v.length > MAX_VERTICES)
    throw new ShareError('This link doesn’t hold a crease pattern.');
  const vertices: Vec[] = j.v.map((p: unknown) => {
    const q = (Array.isArray(p) ? p : []) as unknown[];
    const x = Number(q[0]);
    const y = Number(q[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ShareError('This link has a broken vertex.');
    return [x, y];
  });
  const edges = j.e.map((e: unknown) => {
    const q = (Array.isArray(e) ? e : []) as unknown[];
    const u = Number(q[0]);
    const v = Number(q[1]);
    if (
      !Number.isInteger(u) ||
      !Number.isInteger(v) ||
      u < 0 ||
      v < 0 ||
      u >= vertices.length ||
      v >= vertices.length ||
      u === v
    )
      throw new ShareError('This link has a broken edge.');
    return [u, v] as [number, number];
  });
  const a = j.a;
  if (a.length !== edges.length || !/^[BMVFU]*$/.test(a))
    throw new ShareError('This link has a broken edge.');
  const assignments = a.split('') as Assignment[];
  const title = typeof j.t === 'string' ? j.t.slice(0, 200) : '';
  return { cp: repairNonPlanar({ vertices, edges, assignments }).cp, title };
}
