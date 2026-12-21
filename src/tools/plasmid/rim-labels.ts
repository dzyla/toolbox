/** Label placement around a circular map: labels sit in two columns beside the ring and are joined to their cut by a leader line. */
export interface RimItem { id: string; /** Radians, 0 at the top, clockwise. */ angle: number; text: string }
export interface RimLabel { id: string; text: string; side: 1 | -1; rim: { x: number; y: number }; elbow: { x: number; y: number }; anchor: { x: number; y: number } }
export interface RimOptions { cx: number; cy: number; ringRadius: number; labelRadius: number; lineHeight: number }

function relax(ys: number[], gap: number, lo: number, hi: number): number[] {
  const out = ys.slice();
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i]!, i ? out[i - 1]! + gap : lo);
  for (let i = out.length - 1; i >= 0; i--) {
    const cap = i === out.length - 1 ? hi : out[i + 1]! - gap;
    out[i] = Math.min(out[i]!, cap);
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i]!, i ? out[i - 1]! + gap : lo);
  return out;
}

export function layoutRimLabels(items: RimItem[], o: RimOptions): RimLabel[] {
  const out: RimLabel[] = [];
  for (const side of [1, -1] as const) {
    const mine = items.filter(i => (Math.sin(i.angle) >= 0 ? 1 : -1) === side).map(i => ({ ...i, y: o.cy - o.labelRadius * Math.cos(i.angle) }));
    mine.sort((a, b) => a.y - b.y || (side === 1 ? a.angle - b.angle : b.angle - a.angle));
    const lo = o.cy - o.labelRadius - 12, hi = Math.max(lo + (mine.length - 1) * o.lineHeight, o.cy + o.labelRadius + 12);
    const ys = relax(mine.map(m => m.y), o.lineHeight, lo, hi);
    mine.forEach((m, i) => {
      const y = ys[i]!;
      const dy = Math.min(o.labelRadius, Math.abs(y - o.cy));
      const x = o.cx + side * (Math.sqrt(Math.max(0, o.labelRadius * o.labelRadius - dy * dy)) + 14);
      out.push({
        id: m.id, text: m.text, side,
        rim: { x: o.cx + o.ringRadius * Math.sin(m.angle), y: o.cy - o.ringRadius * Math.cos(m.angle) },
        elbow: { x: o.cx + (o.ringRadius + 12) * Math.sin(m.angle), y: o.cy - (o.ringRadius + 12) * Math.cos(m.angle) },
        anchor: { x, y },
      });
    });
  }
  return out;
}

/** A readable scale step (1, 2, 5 × 10^n bp) giving about `target` ticks. */
export function tickStep(length: number, target = 10): number {
  const raw = Math.max(1, length / target);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
}
