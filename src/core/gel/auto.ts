/**
 * Automatic ladder identification. For every plausible lane and every known ladder preset, pair the lane's detected
 * bands with the preset's sizes (ladder-match.ts) and keep the combination that explains the lane best: a low
 * residual of the log-size fit, most of the preset's bands found, and a lane at the edge of the gel (where
 * ladders are normally loaded) preferred over an interior one when the fits are otherwise equal.
 */
import { detectBands, laneProfile, sampleLane } from './profile';
import { matchLadder, peakProminence, type LadderPeak } from './ladder-match';
import type { Lane, Plane, Polarity } from './types';

export interface AutoLadderCandidate { id: string; name?: string; sizes: number[]; kind?: 'protein' | 'dna' }
export interface AutoLadderResult {
  laneId: string;
  laneIndex: number;
  ladderId: string;
  ladderName: string;
  kind: 'protein' | 'dna';
  matched: number;
  total: number;
  /** Residual SD of the log10(size) fit (0.02 ≈ 5 % size error). */
  residualSD: number;
  confidence: 'high' | 'medium' | 'low';
}

export function detectLadder(plane: Plane, lanes: Lane[], polarity: Polarity, ladders: AutoLadderCandidate[], opts: { prominence?: number } = {}): AutoLadderResult | null {
  if (lanes.length === 0 || ladders.length === 0) return null;
  const order = [...lanes].sort((a, b) => a.x - b.x);
  let best: { score: number; res: AutoLadderResult } | null = null;
  order.forEach((lane, idx) => {
    let peaks: LadderPeak[];
    try {
      const prof = laneProfile(sampleLane(plane, lane, polarity));
      peaks = detectBands(prof, { minProminence: opts.prominence ?? 0.05 })
        .map(b => ({ y: b.index, prominence: peakProminence(prof, b.index, b.y0, b.y1) }));
    } catch { return; }
    if (peaks.length < 4) return;
    const edge = idx === 0 || idx === order.length - 1;
    for (const lad of ladders) {
      const usable = lad.sizes.filter(s => s > 0).length;
      // A lane with far more bands than the ladder has is a crowded sample lane, not the ladder.
      if (usable < 4 || peaks.length > usable + 4 || peaks.length < Math.min(usable, 4)) continue;
      const m = matchLadder(peaks, lad.sizes);
      if (!m || m.pairs.length < 4) continue;
      const coverage = m.pairs.length / usable;
      const used = m.pairs.length / peaks.length;
      const score = m.residualSD + 0.12 * (1 - coverage) + 0.06 * (1 - used) + (edge ? 0 : 0.015);
      if (!best || score < best.score - 1e-9) {
        const sd = m.residualSD;
        best = {
          score,
          res: {
            laneId: lane.id, laneIndex: lanes.findIndex(l => l.id === lane.id), ladderId: lad.id, ladderName: lad.name ?? lad.id,
            kind: lad.kind ?? 'protein', matched: m.pairs.length, total: usable, residualSD: sd,
            confidence: sd < 0.03 && coverage >= 0.8 && used >= 0.8 ? 'high' : sd < 0.06 && coverage >= 0.6 ? 'medium' : 'low',
          },
        };
      }
    }
  });
  return best ? (best as { res: AutoLadderResult }).res : null;
}
