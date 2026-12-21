/** Pure layout for the sequence editor: rows, enzyme label levels, feature lanes and translation. */
import { translateCodon, codonTable } from '@/core/nucleic/sequence';
import { reverseComplementSeq } from '@/core/plasmid/edit';
import type { Annotation } from '@/core/plasmid/model';

export type Frame = 1 | 2 | 3 | -1 | -2 | -3;

export interface CutLabel { position: number; text: string; bold: boolean; /** Recognition site, so a double-click on the label can select it. */ start?: number; end?: number }
export interface PlacedLabel extends CutLabel { col: number; level: number }
export interface Bar { id: string; name: string; color: string; strand: 1 | -1 | 0; col: number; width: number; lane: number; contLeft: boolean; contRight: boolean; type: string }
export interface Row {
  start: number; end: number;
  labels: PlacedLabel[]; labelLevels: number;
  bars: Bar[]; lanes: number;
  /** Amino-acid letters keyed by column. */
  aa: Map<number, string>;
}

export interface LayoutInput {
  length: number; perRow: number;
  annotations: Annotation[];
  cuts: CutLabel[];
  codons: { pos: number; aa: string }[];
}

const CHAR = 0.62; // label width in sequence columns per character (labels are drawn smaller than the bases)

/** Codons of a reading frame mapped onto top-strand positions (the first base of each codon on the top strand). */
export function frameCodons(seq: string, frame: Frame): { pos: number; aa: string }[] {
  const table = codonTable(1);
  const L = seq.length;
  const out: { pos: number; aa: string }[] = [];
  if (frame > 0) {
    for (let i = frame - 1; i + 3 <= L; i += 3) out.push({ pos: i, aa: translateCodon(seq.slice(i, i + 3), table) });
  } else {
    const rc = reverseComplementSeq(seq);
    for (let j = -frame - 1; j + 3 <= L; j += 3) out.push({ pos: L - j - 3, aa: translateCodon(rc.slice(j, j + 3), table) });
  }
  return out;
}

/** Frame (and whether it applies) that reads a CDS annotation in its own direction. */
export function annotationFrame(a: Annotation, length: number): Frame | null {
  const segs = a.location.segments;
  if (!segs.length || a.location.strand === 0) return null;
  if (a.location.strand === 1) return ((segs[0]!.start % 3) + 1) as Frame;
  const end = segs[segs.length - 1]!.end;
  return (-(((length - end) % 3) + 1)) as Frame;
}

export function buildRows(input: LayoutInput): Row[] {
  const { length, perRow } = input;
  const rows: Row[] = [];
  const byRow = (pos: number) => Math.floor(pos / perRow);
  for (let start = 0; start < length; start += perRow) rows.push({ start, end: Math.min(length, start + perRow), labels: [], labelLevels: 0, bars: [], lanes: 0, aa: new Map() });

  // Enzyme labels: place on the row of the cut, then stack greedily so none overlap.
  const perRowCuts = new Map<number, CutLabel[]>();
  for (const c of input.cuts) {
    if (c.position < 0 || c.position > length) continue;
    const r = Math.min(rows.length - 1, byRow(Math.min(c.position, length - 1)));
    perRowCuts.set(r, [...(perRowCuts.get(r) ?? []), c]);
  }
  for (const [r, list] of perRowCuts) {
    const row = rows[r]!;
    const levelsEnd: number[] = [];
    for (const c of [...list].sort((a, b) => a.position - b.position)) {
      const col = c.position - row.start;
      const width = c.text.length * CHAR + 1;
      let level = levelsEnd.findIndex(e => e <= col);
      if (level < 0) { level = levelsEnd.length; levelsEnd.push(0); }
      levelsEnd[level] = col + width;
      row.labels.push({ ...c, col, level });
    }
    row.labelLevels = levelsEnd.length;
  }

  // Feature bars: clip every segment to each row it touches, then pack into lanes per row.
  const entries = input.annotations.flatMap(a => a.location.segments.map((sg, i) => ({ a, sg, i })));
  for (const row of rows) {
    const here = entries.filter(e => e.sg.start < row.end && e.sg.end > row.start).sort((x, y) => x.sg.start - y.sg.start || y.sg.end - x.sg.end);
    const laneEnd: number[] = [];
    for (const e of here) {
      const s = Math.max(e.sg.start, row.start), en = Math.min(e.sg.end, row.end);
      const lane = laneEnd.findIndex(x => x <= s);
      const useLane = lane < 0 ? laneEnd.length : lane;
      laneEnd[useLane] = en;
      row.bars.push({
        id: e.a.id, name: e.a.name, color: e.a.color ?? (e.a.type === 'CDS' ? '#2563eb' : '#0f766e'), strand: e.a.location.strand, type: e.a.type,
        col: s - row.start, width: en - s, lane: useLane, contLeft: e.sg.start < row.start, contRight: e.sg.end > row.end,
      });
    }
    row.lanes = laneEnd.length;
  }

  // Amino acids: letter in the middle column of each codon, kept on the row that holds that column.
  for (const c of input.codons) {
    const mid = c.pos + 1;
    if (mid < 0 || mid >= length) continue;
    const row = rows[byRow(mid)]!;
    row.aa.set(mid - row.start, c.aa);
  }
  return rows;
}

export const LINE = 18;
/** Pixel height of a row: ruler + labels + both strands + optional translation + lanes + spacing. */
export function rowHeight(row: Row, showComplement: boolean, showTranslation: boolean): number {
  return LINE * (1 + row.labelLevels + (showComplement ? 2 : 1) + (showTranslation ? 1 : 0)) + row.lanes * LINE + 14;
}

/** First row index whose bottom edge is below `y` (offsets are cumulative tops). */
export function rowAtOffset(tops: number[], y: number): number {
  let lo = 0, hi = tops.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tops[mid]! <= y) lo = mid; else hi = mid - 1; }
  return lo;
}

/** Find occurrences of a query on both strands (IUPAC-free). Returns zero-based half-open ranges. */
export function findQuery(seq: string, queryRaw: string, circular: boolean): { start: number; end: number; strand: 1 | -1 }[] {
  const q = queryRaw.replace(/\s+/g, '').toUpperCase().replace(/U/g, 'T');
  if (q.length < 2 || /[^ACGT]/.test(q)) return [];
  const L = seq.length;
  const ext = circular ? seq + seq.slice(0, q.length - 1) : seq;
  const out: { start: number; end: number; strand: 1 | -1 }[] = [];
  const rc = reverseComplementSeq(q);
  for (const [probe, strand] of rc === q ? [[q, 1] as const] : [[q, 1] as const, [rc, -1] as const]) {
    for (let at = ext.indexOf(probe); at !== -1; at = ext.indexOf(probe, at + 1)) if (at < L) out.push({ start: at, end: Math.min(L, at + q.length), strand });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Amino acids for every open reading frame, ready to draw under the DNA. Longest ORFs win where two frames
 * would put letters in neighbouring columns. `protein[k]` belongs to the k-th codon from the ORF's 5' end.
 */
export function orfCodons(orfs: { location: { segments: { start: number; end: number }[] }; strand: 1 | -1; protein: string }[], length: number): { pos: number; aa: string }[] {
  const used = new Set<number>();
  const out: { pos: number; aa: string }[] = [];
  for (const orf of [...orfs].sort((a, b) => b.protein.length - a.protein.length)) {
    let flat: number[] = [];
    for (const s of orf.location.segments) for (let p = s.start; p < s.end; p++) flat.push(p);
    if (orf.strand === -1) flat = flat.reverse();
    for (let k = 0; k < orf.protein.length && 3 * k + 2 < flat.length; k++) {
      const mid = flat[3 * k + 1]!;
      if (mid < 0 || mid >= length || used.has(mid) || used.has(mid - 1) || used.has(mid + 1)) continue;
      used.add(mid);
      out.push({ pos: mid - 1, aa: orf.protein[k]! });
    }
  }
  return out;
}
