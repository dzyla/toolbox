/**
 * Plasmid verification: align sequencing reads (or a full-length construct) to a reference plasmid, call
 * substitutions and indels, and report what they do to each coding feature. Pure functions, no I/O.
 *
 * Alignment is a banded local alignment (match +2, mismatch -3, gap -5) seeded by k-mer diagonals, tried on both
 * strands and across the origin of circular plasmids. Local alignment clips poor-quality read ends, which is what
 * a Sanger trace needs.
 */
import type { Annotation, PlasmidDocument } from './model';
import { locationSequence } from './coordinates';
import { translateDNA } from './index';

export interface ReadInput { name: string; seq: string }

export interface ReadAlignment {
  name: string;
  aligned: boolean;
  reason?: string;
  strand: 1 | -1;
  /** Zero-based half-open range on the reference (may wrap past the origin; `refEnd` is then > length). */
  refStart: number; refEnd: number;
  readStart: number; readEnd: number; readLength: number;
  matches: number; mismatches: number; insertions: number; deletions: number;
  identity: number;
  /** Fraction of the read that aligned (the rest was clipped as low quality or foreign). */
  alignedFraction: number;
}

export type VariantKind = 'sub' | 'ins' | 'del';
export interface VariantEffect { feature: string; featureId: string; type: string; consequence: string; detail?: string }
export interface Variant {
  kind: VariantKind;
  /** Zero-based reference position (for an insertion: the base the insertion sits in front of). */
  pos: number;
  ref: string; alt: string;
  /** Reads that call it away from the read ends. */
  support: number;
  reads: string[];
  /** Every supporting call lies within `edgeBases` of a read end, so it is probably a basecalling artefact. */
  edgeOnly: boolean;
  effects: VariantEffect[];
}

export interface FeatureCoverage {
  id: string; name: string; type: string; start: number; end: number; length: number;
  covered: number; meanDepth: number; variants: number;
  verdict: 'verified' | 'variant' | 'partial' | 'uncovered';
}

export interface CheckReport {
  length: number;
  reads: ReadAlignment[];
  depth: Int32Array;
  variants: Variant[];
  features: FeatureCoverage[];
  gaps: { start: number; end: number }[];
  coveredFraction: number;
}

const K = 11;
const MATCH = 2, MISMATCH = -3, GAP = -5;
const BAND = 40;
export const EDGE_BASES = 25;

const COMP: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A', N: 'N' };
const revcomp = (s: string) => { let o = ''; for (let i = s.length - 1; i >= 0; i--) o += COMP[s[i]!] ?? 'N'; return o; };
const clean = (s: string) => s.toUpperCase().replace(/U/g, 'T').replace(/[^A-Z]/g, '').replace(/[^ACGT]/g, 'N');

/** Parse FASTA records, or treat unlabelled text as a single read. */
export function parseReads(text: string): ReadInput[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (!trimmed.includes('>')) return [{ name: 'read 1', seq: clean(trimmed) }].filter(r => r.seq.length >= 20);
  return trimmed.split(/^>/m).map(block => block.trim()).filter(Boolean).map((block, i) => {
    const nl = block.indexOf('\n');
    const header = (nl === -1 ? block : block.slice(0, nl)).trim();
    return { name: header.split(/\s+/)[0] || `read ${i + 1}`, seq: clean(nl === -1 ? '' : block.slice(nl + 1)) };
  }).filter(r => r.seq.length >= 20);
}

interface Hit { score: number; ops: string; refStart: number; readStart: number; readEnd: number; refEnd: number }

function bestDiagonal(refExt: string, read: string): { diag: number; votes: number } | null {
  const index = new Map<string, number[]>();
  for (let j = 0; j + K <= read.length; j++) {
    const kmer = read.slice(j, j + K);
    if (kmer.includes('N')) continue;
    const list = index.get(kmer);
    if (list) list.push(j); else index.set(kmer, [j]);
  }
  const votes = new Map<number, number>();
  for (let i = 0; i + K <= refExt.length; i++) {
    const list = index.get(refExt.slice(i, i + K));
    if (!list) continue;
    for (const j of list) { const bucket = Math.floor((i - j) / BAND); votes.set(bucket, (votes.get(bucket) ?? 0) + 1); }
  }
  let bestBucket = 0, best = 0;
  for (const [bucket, count] of votes) {
    const total = count + (votes.get(bucket - 1) ?? 0) + (votes.get(bucket + 1) ?? 0);
    if (total > best) { best = total; bestBucket = bucket; }
  }
  if (best < 4) return null;
  return { diag: bestBucket * BAND + Math.floor(BAND / 2), votes: best };
}

function bandedLocal(refExt: string, read: string, diag: number): Hit | null {
  const m = read.length, w = 2 * BAND + 1;
  const score = new Int32Array((m + 1) * w);
  const trace = new Uint8Array((m + 1) * w); // 0 stop, 1 diag, 2 up (insertion in read), 3 left (deletion from read)
  let best = 0, bj = 0, bk = 0;
  for (let j = 1; j <= m; j++) {
    for (let k = 0; k < w; k++) {
      const i = j + diag - BAND + k; // 1-based reference index
      if (i < 1 || i > refExt.length) continue;
      const a = refExt[i - 1]!, b = read[j - 1]!;
      const s = a === 'N' || b === 'N' ? 0 : a === b ? MATCH : MISMATCH;
      let v = 0, t = 0;
      const d = score[(j - 1) * w + k]! + s; // (j-1, i-1) shares k
      if (d > v) { v = d; t = 1; }
      if (k + 1 < w) { const u = score[(j - 1) * w + k + 1]! + GAP; if (u > v) { v = u; t = 2; } } // (j-1, i)
      if (k > 0) { const l = score[j * w + k - 1]! + GAP; if (l > v) { v = l; t = 3; } } // (j, i-1)
      score[j * w + k] = v; trace[j * w + k] = t;
      if (v > best) { best = v; bj = j; bk = k; }
    }
  }
  if (best < 30) return null;
  let j = bj, k = bk, ops = '';
  const endRef = bj + diag - BAND + bk;
  while (j > 0 && trace[j * w + k] !== 0) {
    const t = trace[j * w + k]!;
    const i = j + diag - BAND + k;
    if (t === 1) { ops += refExt[i - 1] === read[j - 1] ? '=' : refExt[i - 1] === 'N' || read[j - 1] === 'N' ? '=' : 'X'; j--; }
    else if (t === 2) { ops += 'I'; j--; k++; }
    else { ops += 'D'; k--; }
  }
  const startRef = j + diag - BAND + k; // zero-based index of first aligned ref base
  return { score: best, ops: ops.split('').reverse().join(''), refStart: startRef, refEnd: endRef, readStart: j, readEnd: bj };
}

interface Called { aln: ReadAlignment; variants: { kind: VariantKind; pos: number; ref: string; alt: string; edge: boolean }[]; cover: number[] }

function alignRead(reference: string, circular: boolean, read: ReadInput): Called {
  const L = reference.length;
  const fail = (reason: string): Called => ({ aln: { name: read.name, aligned: false, reason, strand: 1, refStart: 0, refEnd: 0, readStart: 0, readEnd: 0, readLength: read.seq.length, matches: 0, mismatches: 0, insertions: 0, deletions: 0, identity: 0, alignedFraction: 0 }, variants: [], cover: [] });
  const refExt = circular ? reference + reference.slice(0, Math.min(L, read.seq.length + 2 * BAND)) : reference;
  let chosen: { strand: 1 | -1; seq: string; hit: Hit } | null = null;
  for (const strand of [1, -1] as const) {
    const seq = strand === 1 ? read.seq : revcomp(read.seq);
    const seed = bestDiagonal(refExt, seq);
    if (!seed) continue;
    const hit = bandedLocal(refExt, seq, seed.diag);
    if (hit && (!chosen || hit.score > chosen.hit.score)) chosen = { strand, seq, hit };
  }
  if (!chosen) return fail('No match to this plasmid (checked both strands).');
  const { strand, seq, hit } = chosen;
  let i = hit.refStart, j = hit.readStart;
  let matches = 0, mismatches = 0, insertions = 0, deletions = 0;
  const variants: Called['variants'] = [];
  const cover: number[] = [];
  const edgeNear = (readPos: number) => readPos < EDGE_BASES || readPos >= seq.length - EDGE_BASES;
  // Report edge proximity relative to the read as sequenced (not as reverse-complemented).
  const edge = (jj: number) => edgeNear(strand === 1 ? jj : seq.length - 1 - jj);
  for (let p = 0; p < hit.ops.length;) {
    const op = hit.ops[p]!;
    if (op === '=' || op === 'X') {
      cover.push(i % L);
      if (op === '=') matches++;
      else {
        mismatches++;
        variants.push({ kind: 'sub', pos: i % L, ref: refExt[i]!, alt: seq[j]!, edge: edge(j) });
      }
      i++; j++; p++;
    } else if (op === 'I') {
      let q = p; while (hit.ops[q] === 'I') q++;
      const run = q - p;
      insertions += run;
      variants.push({ kind: 'ins', pos: i % L, ref: '', alt: seq.slice(j, j + run), edge: edge(j) || edge(j + run - 1) });
      j += run; p = q;
    } else {
      let q = p; while (hit.ops[q] === 'D') q++;
      const run = q - p;
      deletions += run;
      variants.push({ kind: 'del', pos: i % L, ref: refExt.slice(i, i + run), alt: '', edge: edge(j) });
      i += run; p = q;
    }
  }
  const aligned = matches + mismatches;
  return {
    aln: {
      name: read.name, aligned: true, strand, refStart: hit.refStart, refEnd: hit.refEnd, readStart: hit.readStart, readEnd: hit.readEnd,
      readLength: read.seq.length, matches, mismatches, insertions, deletions,
      identity: aligned ? matches / (aligned + insertions + deletions) : 0, alignedFraction: (hit.readEnd - hit.readStart) / Math.max(1, read.seq.length),
    },
    variants, cover,
  };
}

function effectsOf(doc: PlasmidDocument, v: { kind: VariantKind; pos: number; ref: string; alt: string }): VariantEffect[] {
  const out: VariantEffect[] = [];
  for (const a of doc.annotations) {
    const flat: number[] = [];
    for (const s of a.location.segments) for (let p = s.start; p < s.end; p++) flat.push(p);
    const covers = v.kind === 'del' ? flat.some(p => p >= v.pos && p < v.pos + v.ref.length) : flat.includes(v.pos);
    if (!covers) continue;
    const coding = /^(cds|gene|resistance|orf|tag|mat_peptide|reporter)$/i.test(a.type) && flat.length % 3 === 0;
    if (!coding) { out.push({ feature: a.name, featureId: a.id, type: a.type, consequence: 'inside feature' }); continue; }
    const order = a.location.strand === -1 ? [...flat].reverse() : flat;
    const index = new Map(order.map((p, i) => [p, i] as const));
    let dna: string;
    try { dna = locationSequence(doc.sequence, a.location); } catch { continue; }
    const base = (b: string) => (a.location.strand === -1 ? revcomp(b) : b);
    if (v.kind !== 'sub') {
      const n = v.kind === 'ins' ? v.alt.length : v.ref.length;
      out.push({ feature: a.name, featureId: a.id, type: a.type, consequence: n % 3 === 0 ? 'in-frame indel' : 'frameshift', detail: `${v.kind === 'ins' ? '+' : '−'}${n} bp` });
      continue;
    }
    const idx = index.get(v.pos);
    if (idx === undefined) continue;
    const codon = Math.floor(idx / 3), within = idx % 3;
    const refCodon = dna.slice(codon * 3, codon * 3 + 3);
    if (refCodon.length < 3) continue;
    const altCodon = refCodon.slice(0, within) + base(v.alt) + refCodon.slice(within + 1);
    const r = translateDNA(refCodon), t = translateDNA(altCodon);
    const hgvs = `p.${r}${codon + 1}${t}`;
    out.push({
      feature: a.name, featureId: a.id, type: a.type,
      consequence: r === t ? 'synonymous' : t === '*' ? 'nonsense' : r === '*' ? 'stop-loss' : 'missense',
      detail: `${refCodon}→${altCodon} ${hgvs.replace('*', '*')}`,
    });
  }
  return out;
}

/** Align every read and build one report. */
export function checkPlasmid(doc: PlasmidDocument, reads: ReadInput[]): CheckReport {
  const L = doc.sequence.length;
  const circular = doc.topology === 'circular';
  const reference = doc.sequence.toUpperCase();
  const depth = new Int32Array(L);
  const alignments: ReadAlignment[] = [];
  const calls = new Map<string, Variant>();
  for (const read of reads) {
    const r = alignRead(reference, circular, read);
    alignments.push(r.aln);
    for (const p of r.cover) depth[p]!++;
    for (const v of r.variants) {
      const key = `${v.kind}:${v.pos}:${v.ref}:${v.alt}`;
      let cur = calls.get(key);
      if (!cur) { cur = { kind: v.kind, pos: v.pos, ref: v.ref, alt: v.alt, support: 0, reads: [], edgeOnly: true, effects: [] }; calls.set(key, cur); }
      if (!cur.reads.includes(read.name)) cur.reads.push(read.name);
      if (!v.edge) { cur.support++; cur.edgeOnly = false; }
    }
  }
  const variants = [...calls.values()].sort((a, b) => a.pos - b.pos);
  for (const v of variants) v.effects = effectsOf(doc, v);

  const features: FeatureCoverage[] = doc.annotations.map(a => {
    const flat: number[] = [];
    for (const s of a.location.segments) for (let p = s.start; p < s.end; p++) flat.push(p);
    const covered = flat.filter(p => depth[p]! > 0).length;
    const mean = flat.length ? flat.reduce((n, p) => n + depth[p]!, 0) / flat.length : 0;
    const set = new Set(flat);
    const real = variants.filter(v => !v.edgeOnly && (v.kind === 'del' ? flat.some(p => p >= v.pos && p < v.pos + v.ref.length) : set.has(v.pos)));
    const verdict = covered === 0 ? 'uncovered' : covered < flat.length ? 'partial' : real.length ? 'variant' : 'verified';
    const segs = a.location.segments;
    return { id: a.id, name: a.name, type: a.type, start: segs[0]!.start, end: segs[segs.length - 1]!.end, length: flat.length, covered, meanDepth: mean, variants: real.length, verdict };
  });

  const gaps: { start: number; end: number }[] = [];
  for (let p = 0; p < L;) {
    if (depth[p]! > 0) { p++; continue; }
    let q = p; while (q < L && depth[q] === 0) q++;
    gaps.push({ start: p, end: q }); p = q;
  }
  const coveredBases = L - gaps.reduce((n, g) => n + g.end - g.start, 0);
  return { length: L, reads: alignments, depth, variants, features, gaps, coveredFraction: L ? coveredBases / L : 0 };
}

export const variantLabel = (v: Variant) => v.kind === 'sub' ? `${v.pos + 1} ${v.ref}>${v.alt}` : v.kind === 'ins' ? `${v.pos + 1} ins ${v.alt}` : `${v.pos + 1}–${v.pos + v.ref.length} del ${v.ref}`;
export type { Annotation };
