import { describe, expect, it } from 'vitest';
import { annotationFrame, buildRows, findQuery, frameCodons, rowAtOffset, rowHeight } from '@/tools/plasmid/sequence-layout';
import type { Annotation } from '@/core/plasmid/model';

const ann = (id: string, start: number, end: number, strand: 1 | -1 = 1): Annotation => ({ id, name: id, type: 'CDS', location: { strand, segments: [{ start, end }] }, qualifiers: {}, source: 'manual' });

describe('frames and codons', () => {
  it('translates three forward frames and a reverse frame onto top-strand positions', () => {
    const seq = 'ATGGCCAAATAA';
    expect(frameCodons(seq, 1).map(c => c.aa).join('')).toBe('MAK*');
    expect(frameCodons(seq, 1).map(c => c.pos)).toEqual([0, 3, 6, 9]);
    expect(frameCodons(seq, 2).map(c => c.aa).join('')).toBe('WPN');
    const rev = frameCodons(seq, -1);
    expect(rev.map(c => c.aa).join('')).toBe('LFGH');
    expect(rev[0]!.pos).toBe(9);
  });
  it('gives the frame that reads a feature in its own direction', () => {
    expect(annotationFrame(ann('f', 4, 13), 30)).toBe(2);
    expect(annotationFrame(ann('r', 5, 14, -1), 30)).toBe(-((30 - 14) % 3 + 1));
    expect(annotationFrame({ ...ann('u', 0, 3), location: { strand: 0, segments: [{ start: 0, end: 3 }] } }, 30)).toBeNull();
  });
});

describe('row layout', () => {
  const base = { length: 200, perRow: 60 };
  it('splits sequence into rows and clips features across them', () => {
    const rows = buildRows({ ...base, annotations: [ann('a', 50, 130)], cuts: [], codons: [] });
    expect(rows.length).toBe(4);
    expect(rows[0]!.bars[0]).toMatchObject({ col: 50, width: 10, contRight: true, contLeft: false });
    expect(rows[1]!.bars[0]).toMatchObject({ col: 0, width: 60, contLeft: true, contRight: true });
    expect(rows[2]!.bars[0]).toMatchObject({ col: 0, width: 10, contLeft: true, contRight: false });
    expect(rows[3]!.bars.length).toBe(0);
  });
  it('puts overlapping features in separate lanes', () => {
    const rows = buildRows({ ...base, annotations: [ann('a', 0, 30), ann('b', 10, 40), ann('c', 40, 50)], cuts: [], codons: [] });
    const lanes = new Map(rows[0]!.bars.map(b => [b.name, b.lane]));
    expect(lanes.get('a')).toBe(0);
    expect(lanes.get('b')).toBe(1);
    expect(lanes.get('c')).toBe(0);
    expect(rows[0]!.lanes).toBe(2);
  });
  it('stacks enzyme labels so none overlap in a row', () => {
    const cuts = Array.from({ length: 6 }, (_, i) => ({ position: 10 + i * 2, text: `Enzyme${i}`, bold: true }));
    const rows = buildRows({ ...base, annotations: [], cuts, codons: [] });
    const labels = rows[0]!.labels;
    expect(rows[0]!.labelLevels).toBe(3);
    for (const a of labels) for (const b of labels) if (a !== b && a.level === b.level) expect(Math.abs(a.col - b.col)).toBeGreaterThanOrEqual(5);
  });
  it('places amino acids in the middle column of their codon', () => {
    const rows = buildRows({ ...base, annotations: [], cuts: [], codons: [{ pos: 0, aa: 'M' }, { pos: 57, aa: 'K' }] });
    expect(rows[0]!.aa.get(1)).toBe('M');
    expect(rows[0]!.aa.get(58)).toBe('K');
  });
  it('computes row heights and finds the row at a scroll offset', () => {
    const rows = buildRows({ ...base, annotations: [ann('a', 0, 30)], cuts: [{ position: 3, text: 'X', bold: false }], codons: [] });
    const h = rows.map(r => rowHeight(r, true, true));
    expect(h[0]).toBeGreaterThan(h[1]!);
    const tops = h.reduce<number[]>((acc, x, i) => (i ? [...acc, acc[i - 1]! + h[i - 1]!] : [0]), []);
    expect(rowAtOffset(tops, 0)).toBe(0);
    expect(rowAtOffset(tops, tops[2]! + 1)).toBe(2);
    expect(rowAtOffset(tops, 1e9)).toBe(rows.length - 1);
  });
});

describe('findQuery', () => {
  it('finds both strands and wraps on circular sequences', () => {
    const seq = 'TTCAAAAAAGGATCCAAAAGAA';
    expect(findQuery(seq, 'GAATTC', false)).toEqual([]);
    expect(findQuery(seq, 'GAATTC', true).map(h => h.start)).toEqual([19]);
    const rc = findQuery('AAAGGATCCTTTCCTAGGAAA', 'CCTAGG', false);
    expect(rc.length).toBe(1);
    expect(findQuery('CCAGTTTT', 'AAAACT', false)).toEqual([{ start: 2, end: 8, strand: -1 }]);
    expect(findQuery('AAAAGTTTT', 'x', false)).toEqual([]);
  });
});
