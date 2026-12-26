import { describe, expect, it } from 'vitest';

import { analyze } from '../src/core/analyze.ts';
import { entry } from '../src/core/library.ts';
import { birdBase } from '../src/core/patterns.ts';
import { decodePattern, encodePattern, ShareError } from '../src/core/share.ts';
import { buildGraph } from '../src/core/cp.ts';
import { buildModel } from '../src/sim/model.ts';
import { toObj } from '../src/sim/obj.ts';

describe('share links', () => {
  it('carry a pattern exactly, compressed, and the crane fits in a short link', async () => {
    const crane = (entry('crane') as NonNullable<ReturnType<typeof entry>>).build();
    const code = await encodePattern(crane, 'Crane');
    expect(code[0]).toBe('z');
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(2500);
    const back = await decodePattern(code);
    expect(back.title).toBe('Crane');
    const a = analyze(crane);
    const b = analyze(back.cp);
    expect(b.graph.faces.length).toBe(a.graph.faces.length);
    expect(b.solve?.states).toBe(a.solve?.states);
  });

  it('refuse damaged or foreign links with a reason', async () => {
    const good = await encodePattern(birdBase(), 'Bird');
    await expect(decodePattern(good.slice(0, good.length - 12))).rejects.toBeInstanceOf(ShareError);
    await expect(decodePattern('xAAAA')).rejects.toThrow(/doesn’t look like/);
    const bad = 'j' + Buffer.from(JSON.stringify({ v: [[0, 0]], e: [[0, 7]], a: 'B' })).toString('base64url');
    await expect(decodePattern(bad)).rejects.toThrow(/broken edge/);
    const nan = 'j' + Buffer.from(JSON.stringify({ v: [['x', 0]], e: [], a: '' })).toString('base64url');
    await expect(decodePattern(nan)).rejects.toThrow(/broken vertex/);
  });
});

describe('OBJ export', () => {
  it('writes every vertex and triangle, centred', () => {
    const m = buildModel(buildGraph(birdBase()));
    const obj = toObj(m, m.flat, 'Bird base');
    const v = obj.split('\n').filter((l) => l.startsWith('v '));
    const f = obj.split('\n').filter((l) => l.startsWith('f '));
    expect(v).toHaveLength(m.n);
    expect(f).toHaveLength(m.triangles.length);
    const xs = v.map((l) => Number(l.split(' ')[1]));
    expect(Math.abs(xs.reduce((s, x) => s + x, 0))).toBeLessThan(1e-5);
  });
});
