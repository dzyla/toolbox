/**
 * Sequence editing for a PlasmidDocument. Every edit returns a new, validated document and moves, trims
 * or removes annotations so they keep pointing at the same bases. Coordinates are zero-based, half-open.
 */
import type { Segment } from './coordinates';
import type { Annotation, PlasmidDocument } from './model';
import { validateDocument } from './model';

const COMP: Record<string, string> = {
  A: 'T', T: 'A', G: 'C', C: 'G', N: 'N', R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K', B: 'V', V: 'B', D: 'H', H: 'D',
};
export function reverseComplementSeq(s: string): string {
  let out = '';
  for (let i = s.length - 1; i >= 0; i--) out += COMP[s[i]!] ?? 'N';
  return out;
}

/** Cleans pasted text (FASTA header, digits, spaces) into an uppercase IUPAC DNA string; throws on anything else. */
export function cleanDnaInput(raw: string): string {
  const body = raw.replace(/^>.*$/gm, '').replace(/[\s\d]/g, '').toUpperCase().replace(/U/g, 'T');
  if (/[^ACGTRYSWKMBDHVN]/.test(body)) throw new Error(`Not DNA: unexpected character "${/[^ACGTRYSWKMBDHVN]/.exec(body)![0]}".`);
  return body;
}

export interface EditResult {
  document: PlasmidDocument;
  /** Annotations that lay wholly inside replaced bases and were removed. */
  removed: Annotation[];
  /** Annotations cut at one end or expanded by an insertion. */
  changed: Annotation[];
}

function checked(document: PlasmidDocument): PlasmidDocument {
  const v = validateDocument(document);
  if (!v.valid) throw new Error(v.reason);
  return document;
}

function mapSegment(seg: Segment, s: number, e: number, n: number): Segment | null {
  const delta = n - (e - s);
  let a = seg.start, b = seg.end;
  if (s === e) {
    // Pure insertion at s: features starting at or after s move; a feature spanning s grows.
    if (a >= s) { a += delta; b += delta; } else if (b > s) b += delta;
  } else {
    if (b <= s) return seg;
    if (a >= e) { a += delta; b += delta; } else {
      const na = a <= s ? a : s + n;
      const nb = b >= e ? b + delta : s;
      a = na; b = nb;
    }
  }
  return a < b ? { start: a, end: b } : null;
}

/** Replace bases [start, end) with `insert` (empty = delete; start = end = pure insertion). */
export function replaceRange(document: PlasmidDocument, start: number, end: number, insert: string, opts: { removeFeaturesInside?: boolean } = {}): EditResult {
  const L = document.sequence.length;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > L) throw new Error('The range is outside the sequence.');
  if (start > end) {
    if (document.topology !== 'circular') throw new Error('The range start is after its end.');
    // Origin-spanning selection: rotate so it is contiguous, then edit.
    const rotated = rotateOrigin(document, start);
    // The edited region becomes the new origin; coordinates of every feature stay consistent.
    return replaceRange(rotated, 0, L - start + end, insert, opts);
  }
  const ins = cleanDnaInput(insert);
  const sequence = document.sequence.slice(0, start) + ins + document.sequence.slice(end);
  if (!sequence.length) throw new Error('A sequence cannot be empty.');
  const removed: Annotation[] = [], changed: Annotation[] = [], annotations: Annotation[] = [];
  for (const ann of document.annotations) {
    const segs = ann.location.segments.map(sg => mapSegment(sg, start, end, ins.length));
    const kept = segs.filter((x): x is Segment => x !== null);
    if (!kept.length) { removed.push(ann); continue; }
    const same = kept.length === segs.length && kept.every((k, i) => k.start === ann.location.segments[i]!.start && k.end === ann.location.segments[i]!.end);
    const moved = { ...ann, location: { ...ann.location, segments: kept } };
    if (!same && (start !== end || kept.some((k, i) => ann.location.segments[i] && k.end - k.start !== ann.location.segments[i]!.end - ann.location.segments[i]!.start))) changed.push(moved);
    annotations.push(moved);
  }
  return { document: checked({ ...document, sequence, annotations }), removed, changed };
}

export const insertBases = (d: PlasmidDocument, at: number, bases: string) => replaceRange(d, at, at, bases);
export const deleteRange = (d: PlasmidDocument, start: number, end: number) => replaceRange(d, start, end, '');

/** Rotate a circular sequence so base `origin` becomes base 0. Features that now cross the origin are split in two. */
export function rotateOrigin(document: PlasmidDocument, origin: number): PlasmidDocument {
  const L = document.sequence.length;
  if (document.topology !== 'circular') throw new Error('Only a circular sequence has a movable origin.');
  const o = ((origin % L) + L) % L;
  if (o === 0) return document;
  const sequence = document.sequence.slice(o) + document.sequence.slice(0, o);
  const annotations = document.annotations.map(ann => {
    const segments = ann.location.segments.flatMap(sg => {
      const a = (sg.start - o + L) % L, len = sg.end - sg.start;
      return a + len > L ? [{ start: a, end: L }, { start: 0, end: a + len - L }] : [{ start: a, end: a + len }];
    });
    return { ...ann, location: { ...ann.location, segments } };
  });
  return checked({ ...document, sequence, annotations });
}

/** Reverse-complement the whole molecule; annotations are mirrored and change strand. */
export function reverseComplementDocument(document: PlasmidDocument): PlasmidDocument {
  const L = document.sequence.length;
  const annotations = document.annotations.map(ann => ({
    ...ann,
    location: {
      strand: (ann.location.strand === 0 ? 0 : -ann.location.strand) as 0 | 1 | -1,
      segments: ann.location.segments.map(sg => ({ start: L - sg.end, end: L - sg.start })).reverse(),
    },
  }));
  return checked({ ...document, sequence: reverseComplementSeq(document.sequence), annotations });
}

/** Reverse-complement bases [start, end) in place. Features lying wholly inside are mirrored and change strand. */
export function reverseComplementRange(document: PlasmidDocument, start: number, end: number): PlasmidDocument {
  if (start >= end) throw new Error('Select a region to reverse-complement.');
  if (start < 0 || end > document.sequence.length) throw new Error('The range is outside the sequence.');
  const inside = (sg: Segment) => sg.start >= start && sg.end <= end;
  const annotations = document.annotations.map(ann => {
    if (!ann.location.segments.every(inside)) return ann;
    return {
      ...ann,
      location: {
        strand: (ann.location.strand === 0 ? 0 : -ann.location.strand) as 0 | 1 | -1,
        segments: ann.location.segments.map(sg => ({ start: start + end - sg.end, end: start + end - sg.start })).reverse(),
      },
    };
  });
  const sequence = document.sequence.slice(0, start) + reverseComplementSeq(document.sequence.slice(start, end)) + document.sequence.slice(end);
  return checked({ ...document, sequence, annotations });
}

/** Change the topology (circularize needs no features crossing the end, which a linear document cannot have). */
export function setTopology(document: PlasmidDocument, topology: PlasmidDocument['topology']): PlasmidDocument {
  return { ...document, topology };
}
