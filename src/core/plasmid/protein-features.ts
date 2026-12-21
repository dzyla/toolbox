/**
 * Protein-level feature detection for a plasmid: every ORF is translated, scanned with the Protein workbench
 * definitions (affinity and epitope tags, large fusion partners such as GFP or MBP, cleavage and localisation
 * sites, signal-peptide and transmembrane candidates), and each hit is mapped back to DNA coordinates.
 */
import { scanFeatures, signalPeptideCandidates, transmembraneCandidates, type ProteinFeature } from '@/core/protein/features';
import type { DocumentOrf } from './analysis';
import type { Annotation, PlasmidDocument } from './model';

export interface DetectSets {
  /** Promoters, origins, resistance genes, primer sites and other DNA elements. */
  dna: boolean;
  /** Short affinity / epitope tags (His, FLAG, HA, Myc, Strep ...). */
  tags: boolean;
  /** Large fusion partners and reporters (GFP, mCherry, MBP, GST, SUMO ...). */
  large: boolean;
  /** Protease cleavage and targeting sites (furin, caspase, sortase, NLS, KDEL ...). */
  sites: boolean;
  /** Signal-peptide and transmembrane candidates (heuristic). */
  topology: boolean;
}
export const DEFAULT_SETS: DetectSets = { dna: true, tags: true, large: true, sites: true, topology: false };

const SITE_MOTIF = /Furin|Caspase|Sortase|Tetracysteine|ER retention|Monopartite NLS/i;

const bases = (a: Annotation) => a.location.segments.reduce((n, s) => n + s.end - s.start, 0);
const shared = (a: Annotation, b: Annotation) => a.location.segments.reduce((n, x) => n + b.location.segments.reduce((m, y) => m + Math.max(0, Math.min(x.end, y.end) - Math.max(x.start, y.start)), 0), 0);
/** The same thing found twice: same strand (or unstranded) and mostly the same bases, or the same name overlapping. */
export function sameFeature(a: Annotation, b: Annotation): boolean {
  const o = shared(a, b);
  if (!o) return false;
  if (a.name.toLowerCase() === b.name.toLowerCase()) return true;
  if (a.location.strand !== 0 && b.location.strand !== 0 && a.location.strand !== b.location.strand) return false;
  return o / (bases(a) + bases(b) - o) >= 0.7;
}

/** DNA positions of an ORF in coding order (reverse-strand ORFs read from the right). */
function codingPositions(orf: DocumentOrf): number[] {
  const flat: number[] = [];
  for (const s of orf.location.segments) for (let p = s.start; p < s.end; p++) flat.push(p);
  return orf.strand === -1 ? flat.reverse() : flat;
}

function toSegments(positions: number[]): { start: number; end: number }[] {
  const sorted = [...positions].sort((a, b) => a - b);
  const out: { start: number; end: number }[] = [];
  for (const p of sorted) {
    const last = out[out.length - 1];
    if (last && last.end === p) last.end = p + 1; else out.push({ start: p, end: p + 1 });
  }
  return out;
}

const TYPE_OF: Record<string, string> = { tag: 'misc_feature', 'large-tag': 'misc_feature', motif: 'misc_feature', transmembrane: 'misc_feature', 'signal-peptide': 'sig_peptide' };

/** Protein features inside every ORF, as plasmid annotations on the DNA (already deduplicated against `document`). */
export function detectProteinFeatures(document: PlasmidDocument, orfs: DocumentOrf[], sets: DetectSets = DEFAULT_SETS): Annotation[] {
  const found: Annotation[] = [];
  const seen = new Set<string>();
  for (const orf of orfs) {
    const protein = orf.protein.replace(/\*$/, '');
    if (protein.length < 4) continue;
    const coding = codingPositions(orf);
    let hits: ProteinFeature[] = [];
    if (sets.tags || sets.large || sets.sites) {
      hits = scanFeatures(protein).filter(f => (f.kind === 'tag' && sets.tags) || (f.kind === 'large-tag' && sets.large) || (f.kind === 'motif' && sets.sites && SITE_MOTIF.test(f.name)));
    }
    if (sets.topology) hits = [...hits, ...signalPeptideCandidates(protein), ...transmembraneCandidates(protein)];
    for (const f of hits) {
      const from = (f.start - 1) * 3, to = f.end * 3;
      if (to > coding.length) continue;
      const segments = toSegments(coding.slice(from, to));
      if (!segments.length) continue;
      const strand = orf.strand;
      const key = `${f.name}:${strand}:${segments[0]!.start}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({
        id: `detected-protein-${f.name.replace(/\W+/g, '_')}-${strand > 0 ? 'f' : 'r'}-${segments[0]!.start + 1}`,
        name: f.name.replace(/\s*\(.*\)$/, '') || f.name, type: TYPE_OF[f.kind] ?? 'misc_feature', location: { strand, segments },
        qualifiers: { note: [[f.category, f.note, f.match ? `matches ${f.match}` : '', f.identity !== undefined ? `${Math.round(f.identity * 100)}% identity` : ''].filter(Boolean).join(' · ')] },
        color: f.color, source: 'detected', confidence: 'predicted',
      });
    }
  }
  return found
    .filter(d => !document.annotations.some(a => sameFeature(a, d)))
    .sort((a, b) => a.location.segments[0]!.start - b.location.segments[0]!.start);
}
