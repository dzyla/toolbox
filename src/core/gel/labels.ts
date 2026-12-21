/**
 * Band label layout for the gel tool. One pure function places every size / mass label so that it does not cover
 * a band (or another label), joins it to its band with a leader line when it has to sit away from it, and applies the
 * user's manual moves, renames and hides. The on-screen overlay, the PNG, the SVG and the print output all draw
 * the same result, so a label dragged on screen is exactly where it lands in the export.
 */
import type { Lane } from './types';

export interface LabelBand {
  key: string;
  laneId: string;
  kind: 'size' | 'mass';
  text: string;
  /** Band centre, image pixels from the top of the image. */
  y: number;
  /** Half the band's height, so the label stays clear of the whole band, not only its centre line. */
  halfH?: number;
}
export interface BandMark { laneId: string; y: number; halfH?: number }
export interface LabelOverride { dx?: number; dy?: number; text?: string; hidden?: boolean }

export interface PlacedLabel {
  key: string;
  laneId: string;
  kind: 'size' | 'mass';
  text: string;
  autoText: string;
  /** Top-left of the label box in image pixels (may be negative or beyond the image: margin labels). */
  x: number; y: number; w: number; h: number;
  /** Where the leader line starts: the lane edge at the band's height. */
  anchorX: number; anchorY: number;
  leader: boolean;
  moved: boolean;
  hidden: boolean;
  side: 'left' | 'right';
  fontSize: number;
}

export interface LayoutInput {
  lanes: Lane[];
  items: LabelBand[];
  /** Every band, so labels also avoid bands that are not themselves labelled. */
  marks?: BandMark[];
  overrides?: Record<string, LabelOverride>;
  imageWidth: number;
  imageHeight: number;
  fontSize?: number;
  /** Margin (image px) outside the image that labels may use. */
  margin?: number;
}

interface Rect { x0: number; y0: number; x1: number; y1: number }
const hit = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Label font size in image pixels: it grows with the image so it stays legible on large scans. */
export const labelFontSize = (imageWidth: number) => Math.max(12, Math.round(imageWidth / 48));
/** Space outside the image reserved for margin labels. */
export const labelMargin = (imageWidth: number) => Math.max(70, Math.round(imageWidth * 0.16));

export function textWidth(text: string, fontSize: number): number {
  return Math.ceil(text.length * fontSize * 0.58 + fontSize * 0.9);
}

export function layoutGelLabels(input: LayoutInput): PlacedLabel[] {
  const fs = input.fontSize ?? labelFontSize(input.imageWidth);
  const margin = input.margin ?? labelMargin(input.imageWidth);
  const h = Math.round(fs * 1.5);
  const pad = Math.max(3, Math.round(fs * 0.3));
  const lanes = [...input.lanes].sort((a, b) => a.x - b.x);
  const laneBox = new Map(lanes.map((l, i) => [l.id, { l, i, x0: l.x - l.width / 2, x1: l.x + l.width / 2 }] as const));

  // Bands to keep clear: every band mark plus every labelled band.
  const protect: Rect[] = [];
  const addMark = (laneId: string, y: number, halfH = 5) => {
    const b = laneBox.get(laneId);
    if (b) protect.push({ x0: b.x0 - 1, x1: b.x1 + 1, y0: y - halfH - 2, y1: y + halfH + 2 });
  };
  for (const m of input.marks ?? []) addMark(m.laneId, m.y, m.halfH);
  for (const it of input.items) addMark(it.laneId, it.y, it.halfH);

  // Free horizontal room on each side of a lane (outer sides get the margin).
  const room = (laneId: string, side: 'left' | 'right') => {
    const b = laneBox.get(laneId)!;
    const nb = lanes[b.i + (side === 'left' ? -1 : 1)];
    if (!nb) return side === 'left' ? b.x0 + margin : input.imageWidth - b.x1 + margin;
    return side === 'left' ? b.x0 - (nb.x + nb.width / 2) : nb.x - nb.width / 2 - b.x1;
  };

  const placed: PlacedLabel[] = [];
  const taken: Rect[] = [];
  const order = [...input.items].sort((a, b) => (laneBox.get(a.laneId)?.l.x ?? 0) - (laneBox.get(b.laneId)?.l.x ?? 0) || a.y - b.y);
  const marginSlots: { side: 'left' | 'right'; y: number }[] = [];

  for (const it of order) {
    const lb = laneBox.get(it.laneId);
    if (!lb) continue;
    const ov = input.overrides?.[it.key] ?? {};
    const text = ov.text?.trim() ? ov.text.trim() : it.text;
    const w = textWidth(text, fs);
    const pref: ('left' | 'right')[] = it.kind === 'mass' ? ['left', 'right'] : room(it.laneId, 'right') >= room(it.laneId, 'left') ? ['right', 'left'] : ['left', 'right'];
    const rectAt = (side: 'left' | 'right', dy: number): Rect => {
      const x0 = side === 'right' ? lb.x1 + pad : lb.x0 - pad - w;
      return { x0, x1: x0 + w, y0: it.y + dy - h / 2, y1: it.y + dy + h / 2 };
    };
    const inBounds = (r: Rect) => r.x0 >= -margin && r.x1 <= input.imageWidth + margin;
    let chosen: { side: 'left' | 'right'; dy: number; rect: Rect } | null = null;
    // Closest to the band first: same height on the preferred side, then nudged up and down, then the other side.
    search: for (let k = 0; k <= 5; k++) {
      for (const dy of k === 0 ? [0] : [k * h * 0.9, -k * h * 0.9]) {
        for (const side of pref) {
          const r = rectAt(side, dy);
          if (!inBounds(r) || protect.some(p => hit(p, r)) || taken.some(t => hit(t, r))) continue;
          chosen = { side, dy, rect: r };
          break search;
        }
      }
    }
    let leader = !!chosen && Math.abs(chosen.dy) > h * 0.75;
    let side: 'left' | 'right';
    let rect: Rect;
    if (chosen) {
      side = chosen.side; rect = chosen.rect;
    } else {
      // Nowhere clear next to the lane: park it in the outer margin and join it with a leader line.
      side = lb.l.x < input.imageWidth / 2 ? 'left' : 'right';
      let y = it.y;
      for (let tries = 0; tries < 60; tries++) {
        const x0 = side === 'right' ? input.imageWidth + pad * 2 : -pad * 2 - w;
        const r = { x0, x1: x0 + w, y0: y - h / 2, y1: y + h / 2 };
        if (!taken.some(t => hit(t, r)) && !marginSlots.some(s => s.side === side && Math.abs(s.y - y) < h)) { rect = r; marginSlots.push({ side, y }); break; }
        y += h;
      }
      rect = rect! ?? { x0: side === 'right' ? input.imageWidth + pad * 2 : -pad * 2 - w, x1: 0, y0: it.y - h / 2, y1: it.y + h / 2 };
      leader = true;
    }
    const dxMove = ov.dx ?? 0, dyMove = ov.dy ?? 0;
    const moved = dxMove !== 0 || dyMove !== 0;
    const finalRect = { x0: rect.x0 + dxMove, x1: rect.x1 + dxMove, y0: rect.y0 + dyMove, y1: rect.y1 + dyMove };
    if (!ov.hidden) taken.push({ x0: finalRect.x0 - 1, x1: finalRect.x1 + 1, y0: finalRect.y0, y1: finalRect.y1 });
    const anchorX = side === 'right' ? lb.x1 : lb.x0;
    const farFromBand = Math.hypot(Math.max(0, finalRect.x0 - anchorX, anchorX - finalRect.x1), Math.max(0, finalRect.y0 - it.y, it.y - finalRect.y1)) > pad * 3;
    placed.push({
      key: it.key, laneId: it.laneId, kind: it.kind, text, autoText: it.text,
      x: finalRect.x0, y: finalRect.y0, w, h, anchorX, anchorY: it.y,
      leader: leader || farFromBand, moved, hidden: !!ov.hidden, side, fontSize: fs,
    });
  }
  return placed;
}

const palette = (kind: 'size' | 'mass') => (kind === 'mass' ? { fill: 'rgba(4,120,87,0.95)', line: '#047857' } : { fill: 'rgba(15,23,42,0.86)', line: '#334155' });

/** The point on a label box that its leader line should meet. */
export function leaderEnd(l: PlacedLabel): { x: number; y: number } {
  const cy = l.y + l.h / 2;
  if (l.anchorX <= l.x) return { x: l.x, y: Math.max(l.y + 2, Math.min(l.y + l.h - 2, l.anchorY)) };
  if (l.anchorX >= l.x + l.w) return { x: l.x + l.w, y: Math.max(l.y + 2, Math.min(l.y + l.h - 2, l.anchorY)) };
  return { x: l.anchorX, y: cy < l.anchorY ? l.y + l.h : l.y };
}

/** Draw labels onto a 2D canvas whose origin is the image's top-left (negative coordinates are the margin). */
export function drawLabelsOnCanvas(ctx: CanvasRenderingContext2D, labels: PlacedLabel[]): void {
  for (const l of labels) {
    if (l.hidden) continue;
    const c = palette(l.kind);
    ctx.save();
    if (l.leader) {
      const e = leaderEnd(l);
      ctx.strokeStyle = c.line; ctx.lineWidth = Math.max(1, l.fontSize / 10); ctx.beginPath(); ctx.moveTo(l.anchorX, l.anchorY); ctx.lineTo(e.x, e.y); ctx.stroke();
      ctx.fillStyle = c.line; ctx.beginPath(); ctx.arc(l.anchorX, l.anchorY, Math.max(1.5, l.fontSize / 6), 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = c.fill;
    const r = Math.max(2, l.fontSize / 5);
    ctx.beginPath(); ctx.roundRect?.(l.x, l.y, l.w, l.h, r); if (!ctx.roundRect) ctx.rect(l.x, l.y, l.w, l.h); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = `600 ${l.fontSize}px sans-serif`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.fillText(l.text, l.x + l.w / 2, l.y + l.h / 2 + 0.5);
    ctx.restore();
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** SVG fragment for the labels (coordinates offset by the image origin `ox, oy`). */
export function labelsToSvg(labels: PlacedLabel[], ox = 0, oy = 0): string {
  const out: string[] = [];
  for (const l of labels) {
    if (l.hidden) continue;
    const c = palette(l.kind);
    if (l.leader) {
      const e = leaderEnd(l);
      out.push(`<line x1="${ox + l.anchorX}" y1="${oy + l.anchorY}" x2="${ox + e.x}" y2="${oy + e.y}" stroke="${c.line}" stroke-width="${Math.max(1, l.fontSize / 10)}"/>`);
      out.push(`<circle cx="${ox + l.anchorX}" cy="${oy + l.anchorY}" r="${Math.max(1.5, l.fontSize / 6)}" fill="${c.line}"/>`);
    }
    out.push(`<rect x="${ox + l.x}" y="${oy + l.y}" width="${l.w}" height="${l.h}" rx="${Math.max(2, l.fontSize / 5)}" fill="${c.fill}"/>`);
    out.push(`<text x="${ox + l.x + l.w / 2}" y="${oy + l.y + l.h / 2 + l.fontSize * 0.35}" font-size="${l.fontSize}" font-weight="600" fill="#ffffff" text-anchor="middle">${esc(l.text)}</text>`);
  }
  return out.join('\n');
}

/** Horizontal extent of the labels beyond the image, so exports can add the margin they need. */
export function labelExtent(labels: PlacedLabel[], imageWidth: number): { left: number; right: number } {
  let left = 0, right = 0;
  for (const l of labels) { if (l.hidden) continue; left = Math.max(left, -l.x); right = Math.max(right, l.x + l.w - imageWidth); }
  return { left: Math.ceil(left), right: Math.ceil(right) };
}
