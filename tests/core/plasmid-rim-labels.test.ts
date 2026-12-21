import { describe, expect, it } from 'vitest';
import { layoutRimLabels, tickStep } from '@/tools/plasmid/rim-labels';

const O = { cx: 0, cy: 0, ringRadius: 200, labelRadius: 220, lineHeight: 13 };

describe('rim label layout', () => {
  it('never lets two labels in one column overlap, however crowded', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ id: `e${i}`, angle: 0.02 * i, text: `Enz${i}` })); // all within 46 degrees
    const out = layoutRimLabels(items, O);
    for (const side of [1, -1] as const) {
      const ys = out.filter(l => l.side === side).map(l => l.anchor.y).sort((a, b) => a - b);
      for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(13 - 1e-9);
    }
    expect(out.length).toBe(40);
  });
  it('sends right-half cuts to the right column and keeps order', () => {
    const out = layoutRimLabels([{ id: 'a', angle: 0.5, text: 'A' }, { id: 'b', angle: 1.2, text: 'B' }, { id: 'c', angle: 4.5, text: 'C' }], O);
    const by = new Map(out.map(l => [l.id, l]));
    expect(by.get('a')!.side).toBe(1);
    expect(by.get('c')!.side).toBe(-1);
    expect(by.get('a')!.anchor.y).toBeLessThan(by.get('b')!.anchor.y);
    expect(by.get('a')!.anchor.x).toBeGreaterThan(0);
    expect(by.get('c')!.anchor.x).toBeLessThan(0);
  });
  it('anchors the leader line on the ring at the cut angle', () => {
    const [l] = layoutRimLabels([{ id: 'a', angle: Math.PI / 2, text: 'A' }], O);
    expect(l!.rim.x).toBeCloseTo(200);
    expect(l!.rim.y).toBeCloseTo(0);
  });
  it('picks readable scale steps', () => {
    expect(tickStep(5910)).toBe(500);
    expect(tickStep(2686)).toBe(200);
    expect(tickStep(100000)).toBe(10000);
    expect(tickStep(10)).toBe(1);
  });
});
