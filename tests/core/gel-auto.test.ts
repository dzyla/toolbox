import { describe, expect, it } from 'vitest';
import { detectLadder } from '@/core/gel/auto';
import { autoLanes } from '@/core/gel/lanes';
import { demoGel } from '@/core/gel/synthetic';
import { detectPolarity } from '@/core/gel/quant';
import laddersData from '@/data/ladders.json';

const ladders = laddersData.ladders as { id: string; name: string; kind: 'protein' | 'dna'; sizes: number[] }[];

describe('automatic ladder detection', () => {
  it('finds the ladder lane and preset of the demo gel', () => {
    const { plane } = demoGel();
    const pol = detectPolarity(plane);
    const lanes = autoLanes(plane, { x: 0, y: 0, w: plane.width, h: plane.height }, pol);
    const r = detectLadder(plane, lanes, pol, ladders);
    expect(r).not.toBeNull();
    expect(r!.laneIndex).toBe(0);
    expect(r!.kind).toBe('protein');
    expect(r!.matched).toBeGreaterThanOrEqual(8);
    expect(r!.confidence).toBe('high');
    expect(ladders.find(l => l.id === r!.ladderId)!.sizes).toEqual([250, 150, 100, 75, 50, 37, 25, 20, 15, 10]);
  });
  it('returns null when there is nothing to match', () => {
    const { plane } = demoGel();
    expect(detectLadder(plane, [], 'dark', ladders)).toBeNull();
    expect(detectLadder(plane, [{ id: 'a', x: 5, y0: 0, y1: 10, width: 4, tilt: 0 } as never], 'dark', [])).toBeNull();
  });
});
