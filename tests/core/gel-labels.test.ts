import { describe, expect, it } from 'vitest';
import { drawLabelsOnCanvas, labelExtent, labelsToSvg, layoutGelLabels, type LabelBand } from '@/core/gel/labels';
import type { Lane } from '@/core/gel/types';

const lane = (id: string, x: number, width = 40): Lane => ({ id, x, y0: 20, y1: 460, width, tilt: 0 } as Lane);
// Eight dense lanes like the demo gel: sample bands at the same heights in every lane.
const lanes = Array.from({ length: 8 }, (_, i) => lane(`L${i}`, 40 + i * 80));
const items: LabelBand[] = lanes.flatMap(l => [{ key: `${l.id}:a`, laneId: l.id, kind: 'size' as const, text: '42.0 kDa', y: 200 }, { key: `${l.id}:b`, laneId: l.id, kind: 'size' as const, text: '28.0 kDa', y: 240 }]);
const base = { lanes, items, marks: items.map(i => ({ laneId: i.laneId, y: i.y })), imageWidth: 640, imageHeight: 480 };
const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('gel label layout', () => {
  it('never covers a band or another label', () => {
    const out = layoutGelLabels(base);
    expect(out).toHaveLength(16);
    for (const l of out) {
      for (const m of base.marks) {
        const lb = lanes.find(x => x.id === m.laneId)!;
        const band = { x: lb.x - lb.width / 2, y: m.y - 5, w: lb.width, h: 10 };
        expect(overlaps(l, band), `${l.key} covers a band in ${m.laneId}`).toBe(false);
      }
    }
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) expect(overlaps(out[i]!, out[j]!), `${out[i]!.key} overlaps ${out[j]!.key}`).toBe(false);
  });

  it('puts a label right beside its band when there is room and joins distant ones with a leader', () => {
    const one = layoutGelLabels({ lanes: [lane('A', 100)], items: [{ key: 'k', laneId: 'A', kind: 'size', text: '50 kDa', y: 150 }], imageWidth: 640, imageHeight: 480 })[0]!;
    expect(one.leader).toBe(false);
    expect(Math.abs(one.y + one.h / 2 - 150)).toBeLessThan(1);
    const crowded = layoutGelLabels(base).filter(l => l.leader);
    expect(crowded.length).toBeGreaterThan(0);
  });

  it('applies manual moves, renames and hides, and reports the margin it needs', () => {
    const auto = layoutGelLabels(base).find(l => l.key === 'L3:a')!;
    const out = layoutGelLabels({ ...base, overrides: { 'L3:a': { dx: 12, dy: -30, text: 'target' }, 'L3:b': { hidden: true } } });
    const moved = out.find(l => l.key === 'L3:a')!;
    expect(moved.text).toBe('target');
    expect(moved.autoText).toBe('42.0 kDa');
    expect(moved.moved).toBe(true);
    expect(moved.y).toBeCloseTo(auto.y - 30, 5);
    expect(out.find(l => l.key === 'L3:b')!.hidden).toBe(true);
    const ext = labelExtent(layoutGelLabels({ lanes: [lane('A', 20)], items: [{ key: 'k', laneId: 'A', kind: 'size', text: '250 kDa', y: 100 }], imageWidth: 640, imageHeight: 480 }), 640);
    expect(ext.left).toBeGreaterThanOrEqual(0);
  });

  it('is deterministic and survives zero or one lane', () => {
    expect(layoutGelLabels(base)).toEqual(layoutGelLabels(base));
    expect(layoutGelLabels({ ...base, lanes: [], items: [] })).toEqual([]);
  });

  it('renders SVG and canvas output for the same labels', () => {
    const out = layoutGelLabels({ ...base, overrides: { 'L0:a': { text: 'a<b' } } });
    const svg = labelsToSvg(out, 64, 64);
    expect(svg).toContain('a&lt;b');
    expect(svg.match(/<text/g)!.length).toBe(16);
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, p) => (typeof p === 'string' && p !== 'roundRect' ? (..._a: unknown[]) => { calls.push(p); } : undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
    drawLabelsOnCanvas(ctx, out);
    expect(calls.filter(c => c === 'fillText')).toHaveLength(16);
  });
});
