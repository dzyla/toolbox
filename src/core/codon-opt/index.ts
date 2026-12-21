/**
 * Protein -> DNA codon optimizer.
 *
 * A Viterbi search picks one synonymous codon per residue. The score is the log of the codon's
 * relative adaptiveness (w = freq / max synonymous freq, Sharp & Li 1987) in "max" mode, or the log of its
 * host usage fraction plus Gumbel noise in "usage-matched" mode (a perturb-and-MAP sample that follows the
 * host's own codon distribution, so several seeds give diverse variants). The search state is the previous two
 * codons, so forbidden motifs up to 9 nt (both strands, including across codon boundaries) and homopolymer
 * runs are excluded exactly. A local-GC window and the 5' start region are then repaired by greedy synonymous
 * swaps. The result is always re-translated and compared with the input protein.
 * Pure functions, no DOM.
 */
import { IUPAC, reverseComplement, translate } from '@/core/nucleic/sequence';
import { foldQuickRna } from '@/core/sequence-annotator/rna-structure';
import { hostRareCodons, hostTable, type CodonHost } from './hosts';

export { CODON_HOSTS, hostInfo, hostLabel, type CodonHost } from './hosts';

export type Strategy = 'max' | 'usage-matched';
export type StopCodon = 'TAA' | 'TGA' | 'TAG' | 'none' | 'host';

export interface OptimizeOptions {
  host: CodonHost;
  strategy?: Strategy;
  /** Seed for the usage-matched strategy (any integer). */
  seed?: number;
  /** DNA motifs (IUPAC allowed, 3-9 nt) to keep out of the sequence on both strands. */
  avoidMotifs?: string[];
  /** Longest allowed run of one base; 0 turns the check off. Default 5. */
  maxHomopolymer?: number;
  /** Local GC window in nt and the accepted GC range (fractions). */
  gcWindow?: number;
  gcMin?: number;
  gcMax?: number;
  /** Codons used less than this fraction of the time for their residue are not offered. Default 0.1. */
  minFraction?: number;
  /** Prepend Met when the protein does not start with it. Default false. */
  addStart?: boolean;
  stop?: StopCodon;
  /** Try to lower base pairing in the first 48 nt (a heuristic for start-codon accessibility). Default true. */
  openStart?: boolean;
}

export interface ProteinCheck { protein: string; errors: string[]; warnings: string[] }

const AA = new Set('ACDEFGHIKLMNPQRSTVWY');
export const MAX_MOTIF = 9;

/** Cleans pasted/FASTA protein text: drops the header, spaces and one trailing stop. */
export function cleanProtein(raw: string): ProteinCheck {
  const errors: string[] = [], warnings: string[] = [];
  let body = raw.replace(/^>.*$/gm, '').replace(/\s+/g, '').toUpperCase().replace(/[0-9]/g, '');
  if (body.endsWith('*')) { body = body.slice(0, -1); warnings.push('Trailing stop (*) removed; the stop codon is chosen separately.'); }
  if (!body) { errors.push('Enter a protein sequence.'); return { protein: '', errors, warnings }; }
  const bad = [...new Set([...body].filter(c => !AA.has(c)))];
  if (bad.length) errors.push(`Only the 20 standard amino-acid letters are accepted; found ${bad.slice(0, 6).join(', ')}.`);
  if (body.length > 5000) errors.push('Sequences above 5,000 residues are not supported.');
  return { protein: errors.length ? '' : body, errors, warnings };
}

/** Expands an IUPAC motif into plain DNA strings (empty when too degenerate or invalid). */
export function expandMotif(motif: string, cap = 256): string[] {
  let out = [''];
  for (const ch of motif.toUpperCase()) {
    const opts = IUPAC[ch];
    if (!opts) return [];
    out = out.flatMap(p => [...opts].map(o => p + o));
    if (out.length > cap) return [];
  }
  return out;
}

function motifSet(motifs: string[]): { set: Set<string>; lengths: number[]; skipped: string[] } {
  const set = new Set<string>(), skipped: string[] = [];
  for (const m of motifs) {
    const t = m.trim().toUpperCase().replace(/U/g, 'T');
    if (t.length < 3 || t.length > MAX_MOTIF) { skipped.push(m); continue; }
    const vs = expandMotif(t);
    if (!vs.length) { skipped.push(m); continue; }
    for (const v of vs) { set.add(v); set.add(reverseComplement(v)); }
  }
  return { set, lengths: [...new Set([...set].map(s => s.length))], skipped };
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GC = (s: string) => { let n = 0; for (const c of s) if (c === 'G' || c === 'C') n++; return n; };

interface Cand { codon: string; w: number; fraction: number }

function candidates(host: CodonHost, minFraction: number): Map<string, Cand[]> {
  const table = hostTable(host);
  const byAa = new Map<string, { codon: string; f: number; fraction: number }[]>();
  for (const [codon, e] of Object.entries(table)) {
    const list = byAa.get(e.aa) ?? [];
    list.push({ codon, f: e.frequencyPerThousand, fraction: e.fraction });
    byAa.set(e.aa, list);
  }
  const out = new Map<string, Cand[]>();
  for (const [aa, list] of byAa) {
    const fmax = Math.max(...list.map(x => x.f));
    const kept = list.filter(x => x.fraction >= minFraction);
    const use = (kept.length ? kept : [list.reduce((a, b) => (b.f > a.f ? b : a))]);
    out.set(aa, use.sort((a, b) => b.f - a.f).map(x => ({ codon: x.codon, w: Math.max(x.f / fmax, 0.01), fraction: Math.max(x.fraction, 0.001) })));
  }
  return out;
}

/** Number of forbidden motif hits whose last base falls in the last `fresh` bases of `s`. */
function motifHits(s: string, ms: { set: Set<string>; lengths: number[] }, fresh: number): number {
  let hits = 0;
  for (const L of ms.lengths) {
    for (let end = s.length; end > s.length - fresh && end >= L; end--) if (ms.set.has(s.slice(end - L, end))) hits++;
  }
  return hits;
}

function longestRunEndingIn(s: string, fresh: number): number {
  let best = 0, run = 0;
  for (let i = 0; i < s.length; i++) {
    run = i > 0 && s[i] === s[i - 1] ? run + 1 : 1;
    if (i >= s.length - fresh && run > best) best = run;
  }
  return best;
}

const VIOLATION = 1000;

export interface OptimizeReport {
  host: CodonHost;
  strategy: Strategy;
  seed?: number;
  length: number;
  codons: number;
  cai: number;
  gc: number;
  gc3: number;
  /** Lowest and highest GC fraction over all full windows. */
  gcWindowMin: number;
  gcWindowMax: number;
  gcWindowViolations: number;
  rareCodons: number;
  longestHomopolymer: number;
  motifHits: { motif: string; position: number }[];
  /** Repeated 12-mers on the top strand (copies beyond the first). */
  repeated12mers: number;
  /** Base pairs in the first 48 nt from the quick maximum-pair fold (not an energy). */
  startPairs: number;
  warnings: string[];
}

export interface OptimizeResult {
  dna: string;
  /** Protein as encoded (with the added Met when requested). */
  protein: string;
  report: OptimizeReport;
}

/** CAI of an in-frame DNA string against a host (geometric mean of w over sense codons, Met/Trp excluded). */
export function codonAdaptationIndex(dna: string, host: CodonHost): number {
  const table = hostTable(host);
  const fmax = new Map<string, number>();
  for (const e of Object.values(table)) fmax.set(e.aa, Math.max(fmax.get(e.aa) ?? 0, e.frequencyPerThousand));
  let sum = 0, n = 0;
  for (let i = 0; i + 3 <= dna.length; i += 3) {
    const e = table[dna.slice(i, i + 3)];
    if (!e || e.aa === '*' || e.aa === 'M' || e.aa === 'W') continue;
    sum += Math.log(Math.max(e.frequencyPerThousand / fmax.get(e.aa)!, 0.01)); n++;
  }
  return n ? Math.exp(sum / n) : 1;
}

export function measure(dna: string, opts: OptimizeOptions, ms = motifSet(opts.avoidMotifs ?? [])): Omit<OptimizeReport, 'strategy' | 'seed' | 'warnings'> {
  const host = opts.host;
  const win = Math.min(opts.gcWindow ?? 50, dna.length);
  const lo = opts.gcMin ?? 0.35, hi = opts.gcMax ?? 0.65;
  let wMin = 1, wMax = 0, viol = 0;
  if (win > 0) {
    let g = GC(dna.slice(0, win));
    for (let i = 0; i + win <= dna.length; i++) {
      if (i > 0) g += (dna[i + win - 1] === 'G' || dna[i + win - 1] === 'C' ? 1 : 0) - (dna[i - 1] === 'G' || dna[i - 1] === 'C' ? 1 : 0);
      const f = g / win;
      wMin = Math.min(wMin, f); wMax = Math.max(wMax, f);
      if (f < lo - 1e-9 || f > hi + 1e-9) viol++;
    }
  }
  const hits: { motif: string; position: number }[] = [];
  for (const L of ms.lengths) for (let i = 0; i + L <= dna.length; i++) { const s = dna.slice(i, i + L); if (ms.set.has(s)) hits.push({ motif: s, position: i + 1 }); }
  hits.sort((a, b) => a.position - b.position);
  let run = 0, longest = 0;
  for (let i = 0; i < dna.length; i++) { run = i > 0 && dna[i] === dna[i - 1] ? run + 1 : 1; longest = Math.max(longest, run); }
  const seen = new Map<string, number>();
  let rep = 0;
  for (let i = 0; i + 12 <= dna.length; i++) { const k = dna.slice(i, i + 12); const c = (seen.get(k) ?? 0) + 1; seen.set(k, c); if (c > 1) rep++; }
  let gc3 = 0, codons = 0, rare = 0;
  const rareSet = hostRareCodons(host);
  for (let i = 0; i + 3 <= dna.length; i += 3) { codons++; const c = dna.slice(i, i + 3); if (c[2] === 'G' || c[2] === 'C') gc3++; if (rareSet.has(c)) rare++; }
  return {
    host, length: dna.length, codons,
    cai: codonAdaptationIndex(dna, host),
    gc: dna.length ? GC(dna) / dna.length : 0,
    gc3: codons ? gc3 / codons : 0,
    gcWindowMin: wMax >= wMin ? wMin : 0, gcWindowMax: wMax, gcWindowViolations: viol,
    rareCodons: rare, longestHomopolymer: longest, motifHits: hits, repeated12mers: rep,
    startPairs: dna.length >= 12 ? foldQuickRna(dna.slice(0, 48)).pairCount : 0,
  };
}

export function optimizeProtein(proteinIn: string, options: OptimizeOptions): OptimizeResult {
  const check = cleanProtein(proteinIn);
  if (check.errors.length) throw new Error(check.errors[0]);
  let protein = check.protein;
  const warnings = [...check.warnings];
  if (options.addStart && protein[0] !== 'M') { protein = `M${protein}`; warnings.push('Met added at the start.'); }
  else if (protein[0] !== 'M') warnings.push('The protein does not start with Met; the DNA has no start codon unless you add one.');

  const strategy = options.strategy ?? 'max';
  const minFraction = options.minFraction ?? 0.1;
  const hp = options.maxHomopolymer ?? 5;
  if (hp !== 0 && (hp < 3 || hp > 8)) throw new Error('Longest allowed homopolymer must be 0 (off) or between 3 and 8.');
  const ms = motifSet(options.avoidMotifs ?? []);
  for (const s of ms.skipped) warnings.push(`Motif "${s}" skipped: motifs must be 3-${MAX_MOTIF} nt of valid, not-too-degenerate IUPAC bases.`);
  const cands = candidates(options.host, minFraction);
  const rng = mulberry32(options.seed ?? 1);
  const gumbel = () => -Math.log(-Math.log(Math.max(rng(), 1e-12)));

  const stopChoice: StopCodon = options.stop ?? 'host';
  const stops = hostTable(options.host);
  const hostStop = Object.entries(stops).filter(([, e]) => e.aa === '*').sort((a, b) => b[1].fraction - a[1].fraction)[0]![0];
  const stopCodon = stopChoice === 'none' ? '' : stopChoice === 'host' ? hostStop : stopChoice;

  const layers: Cand[][] = [...protein].map(aa => cands.get(aa)!);
  const noise: number[][] = layers.map(l => l.map(() => (strategy === 'usage-matched' ? gumbel() : 0)));
  const base = (i: number, j: number) => {
    const c = layers[i]![j]!;
    // Met and Trp have one codon, so their score never matters.
    return strategy === 'max' ? Math.log(c.w) : Math.log(c.fraction) + noise[i]![j]!;
  };

  // Viterbi over (choice at i-1, choice at i-2); ctx strings are rebuilt from back-pointers via the stored codons.
  interface Node { score: number; prev: Node | null; j: number; seq: string }
  let beam = new Map<string, Node>([['', { score: 0, prev: null, j: -1, seq: '' }]]);
  for (let i = 0; i < layers.length; i++) {
    const next = new Map<string, Node>();
    for (const [, node] of beam) {
      const ctx = node.seq; // last 6 nt (or fewer)
      for (let j = 0; j < layers[i]!.length; j++) {
        const codon = layers[i]![j]!.codon;
        const s = ctx + codon;
        let pen = 0;
        if (ms.lengths.length) pen += VIOLATION * motifHits(s, ms, 3);
        if (hp && longestRunEndingIn(s, 3) > hp) pen += VIOLATION;
        const score = node.score + base(i, j) - pen;
        const key = s.slice(-6);
        const cur = next.get(key);
        if (!cur || score > cur.score) next.set(key, { score, prev: node, j, seq: key });
      }
    }
    beam = next;
  }
  let best: Node | undefined;
  for (const n of beam.values()) if (!best || n.score > best.score) best = n;
  const idx: number[] = [];
  for (let n: Node | null = best!; n && n.prev; n = n.prev) idx.push(n.j);
  idx.reverse();
  const choice = idx.slice();

  const lo = options.gcMin ?? 0.35, hi = options.gcMax ?? 0.65;
  const win = options.gcWindow ?? 50;

  const build = () => choice.map((j, i) => layers[i]![j]!.codon).join('') + stopCodon;
  let dna = build();

  // Penalty of the whole sequence; local re-evaluation is used for swaps (see localCost).
  const localCost = (codonsDna: string, from: number, to: number) => {
    // cost over nt range [from, to) of `codonsDna`: motifs, homopolymers and GC windows touching it
    let c = 0;
    const a = Math.max(0, from - MAX_MOTIF), b = Math.min(codonsDna.length, to + MAX_MOTIF);
    const seg = codonsDna.slice(a, b);
    if (ms.lengths.length) for (const L of ms.lengths) for (let i = 0; i + L <= seg.length; i++) if (ms.set.has(seg.slice(i, i + L))) c += VIOLATION;
    if (hp) { let run = 0; for (let i = 0; i < seg.length; i++) { run = i > 0 && seg[i] === seg[i - 1] ? run + 1 : 1; if (run === hp + 1) c += VIOLATION; } }
    const w = Math.min(win, codonsDna.length);
    if (w > 0) {
      const ws = Math.max(0, from - w + 1), we = Math.min(codonsDna.length - w, to - 1);
      if (we >= ws) {
        let g = GC(codonsDna.slice(ws, ws + w));
        for (let i = ws; i <= we; i++) {
          if (i > ws) g += (codonsDna[i + w - 1] === 'G' || codonsDna[i + w - 1] === 'C' ? 1 : 0) - (codonsDna[i - 1] === 'G' || codonsDna[i - 1] === 'C' ? 1 : 0);
          const f = g / w;
          c += 100 * (Math.max(0, lo - f) + Math.max(0, f - hi));
        }
      }
    }
    return c;
  };

  const trySwap = (i: number, withStart: boolean): boolean => {
    const cur = choice[i]!;
    const pos = i * 3;
    const before = localCost(dna, pos, pos + 3) + (withStart ? 0.5 * foldPairs(dna) : 0) - base2(i, cur);
    let bestJ = cur, bestCost = before;
    for (let j = 0; j < layers[i]!.length; j++) {
      if (j === cur) continue;
      const alt = dna.slice(0, pos) + layers[i]![j]!.codon + dna.slice(pos + 3);
      const cost = localCost(alt, pos, pos + 3) + (withStart ? 0.5 * foldPairs(alt) : 0) - base2(i, j);
      if (cost < bestCost - 1e-9) { bestCost = cost; bestJ = j; }
    }
    if (bestJ === cur) return false;
    choice[i] = bestJ; dna = build();
    return true;
  };
  const base2 = (i: number, j: number) => (strategy === 'max' ? Math.log(layers[i]![j]!.w) : Math.log(layers[i]![j]!.fraction));
  const foldPairs = (d: string) => foldQuickRna(d.slice(0, 48)).pairCount;

  // GC-window repair: visit codons in violating windows until no swap helps.
  for (let pass = 0; pass < 40; pass++) {
    const m = measure(dna, options, ms);
    if (!m.gcWindowViolations && !m.motifHits.length) break;
    let changed = false;
    const bad = new Set<number>();
    const w = Math.min(win, dna.length);
    let g = GC(dna.slice(0, w));
    for (let s = 0; s + w <= dna.length; s++) {
      if (s > 0) g += (dna[s + w - 1] === 'G' || dna[s + w - 1] === 'C' ? 1 : 0) - (dna[s - 1] === 'G' || dna[s - 1] === 'C' ? 1 : 0);
      const f = g / w;
      if (f < lo - 1e-9 || f > hi + 1e-9) for (let k = Math.floor(s / 3); k <= Math.floor((s + w - 1) / 3) && k < choice.length; k++) bad.add(k);
    }
    for (const h of m.motifHits) for (let k = Math.floor((h.position - 1) / 3); k <= Math.floor((h.position - 2 + h.motif.length) / 3) && k < choice.length; k++) bad.add(k);
    for (const i of bad) if (layers[i]!.length > 1 && trySwap(i, false)) changed = true;
    if (!changed) break;
  }

  if (options.openStart ?? true) {
    for (let round = 0; round < 3; round++) {
      let changed = false;
      for (let i = 1; i < Math.min(16, choice.length); i++) if (layers[i]!.length > 1 && trySwap(i, true)) changed = true;
      if (!changed) break;
    }
  }

  const finalProtein = translate(dna, 1, 1).replace(/\*$/, '');
  if (finalProtein !== protein) throw new Error('Internal error: the optimized DNA does not translate back to the input protein.');

  const m = measure(dna, options, ms);
  if (m.motifHits.length) warnings.push(`${m.motifHits.length} forbidden motif hit${m.motifHits.length > 1 ? 's' : ''} could not be removed with the allowed codons.`);
  if (m.gcWindowViolations) warnings.push(`${m.gcWindowViolations} ${win}-nt window${m.gcWindowViolations > 1 ? 's' : ''} stay outside ${Math.round(lo * 100)}-${Math.round(hi * 100)}% GC; the protein's composition limits this.`);
  if (hp && m.longestHomopolymer > hp) warnings.push(`A run of ${m.longestHomopolymer} identical bases could not be avoided.`);
  return { dna, protein, report: { ...m, strategy, seed: strategy === 'usage-matched' ? options.seed ?? 1 : undefined, warnings } };
}

export interface VariantSet { variants: OptimizeResult[] }

/** One "max" design plus usage-matched samples; identical designs are dropped. */
export function optimizeVariants(protein: string, options: OptimizeOptions, count = 4): VariantSet {
  const out: OptimizeResult[] = [optimizeProtein(protein, { ...options, strategy: 'max' })];
  const seen = new Set(out.map(v => v.dna));
  for (let s = 1; out.length < count && s <= count * 4; s++) {
    const v = optimizeProtein(protein, { ...options, strategy: 'usage-matched', seed: s });
    if (!seen.has(v.dna)) { seen.add(v.dna); out.push(v); }
  }
  return { variants: out };
}

/** Fraction of identical bases between two equal-length designs. */
export function identity(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let same = 0;
  for (let i = 0; i < n; i++) if (a[i] === b[i]) same++;
  return n ? same / n : 0;
}
