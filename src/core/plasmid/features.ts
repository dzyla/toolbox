/**
 * Feature detection from a library of short, well-defined elements, and primer binding.
 * Only sequences that are short and exactly known are bundled; long elements (CMV, SV40, ori, AmpR full length)
 * are recognised from an imported file's own annotations rather than from sequences typed in from memory.
 */
import { tmBasic } from '@/core/nucleic/tm';
import { KNOWN_PLASMID_ELEMENTS, FEATURE_COLORS } from './index';
import type { Annotation, PlasmidDocument } from './model';
import { reverseComplementSeq } from './edit';

interface Element { name: string; type: string; pattern: string; color: string; note?: string }

const GENBANK_TYPE: Record<string, string> = { tag: 'misc_feature', promoter: 'promoter', terminator: 'terminator', regulatory: 'regulatory', resistance: 'CDS', cds: 'CDS', origin: 'rep_origin', mcs: 'misc_feature', misc: 'misc_feature' };

const EXTRA: Element[] = [
  { name: 'M13 fwd', type: 'primer_bind', pattern: 'GTAAAACGACGGCCAG', color: '#a855f7', note: 'M13 forward (-20) sequencing primer site' },
  { name: 'M13 rev', type: 'primer_bind', pattern: 'CAGGAAACAGCTATGAC', color: '#a855f7', note: 'M13 reverse sequencing primer site' },
  { name: 'CMV-F', type: 'primer_bind', pattern: 'CGCAAATGGGCGGTAGGCGTG', color: '#a855f7', note: 'CMV promoter forward sequencing primer site' },
  { name: 'BGH-rev', type: 'primer_bind', pattern: 'TAGAAGGCACAGTCGAGG', color: '#a855f7', note: 'bGH polyA reverse sequencing primer site' },
  { name: 'T7 terminator primer', type: 'primer_bind', pattern: 'GCTAGTTATTGCTCAGCGG', color: '#a855f7', note: 'T7 terminator sequencing primer site' },
  { name: 'SV40 NLS', type: 'misc_feature', pattern: 'CCAAAAAAGAAGAGAAAGGTA', color: '#0ea5e9', note: 'PKKKRKV nuclear localization signal' },
];

const LIBRARY: Element[] = [
  ...KNOWN_PLASMID_ELEMENTS.map(e => ({ name: e.name, type: GENBANK_TYPE[e.type] ?? 'misc_feature', pattern: e.pattern, color: FEATURE_COLORS[e.type] ?? '#6366f1', note: e.notes })),
  ...EXTRA,
];

/** Find library elements on both strands (circular documents wrap the origin). Positions are exact-pattern matches. */
export function detectFeatures(document: PlasmidDocument): Annotation[] {
  const L = document.sequence.length;
  const circular = document.topology === 'circular';
  const K = 160;
  const ext = circular ? document.sequence + document.sequence.slice(0, K) : document.sequence;
  const rcExt = reverseComplementSeq(ext);
  const found: Annotation[] = [];
  const seen = new Set<string>();
  for (const el of LIBRARY) {
    let re: RegExp;
    try { re = new RegExp(el.pattern, 'g'); } catch { continue; }
    for (const strand of [1, -1] as const) {
      const text = strand === 1 ? ext : rcExt;
      re.lastIndex = 0;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        const len = m[0].length;
        if (!len) { re.lastIndex++; continue; }
        const topStart = strand === 1 ? m.index : ext.length - m.index - len;
        re.lastIndex = m.index + 1;
        if (topStart >= L) continue;
        const end = topStart + len;
        const segments = end > L ? (circular ? [{ start: topStart, end: L }, { start: 0, end: end - L }] : null) : [{ start: topStart, end }];
        if (!segments) continue;
        const key = `${el.name}:${strand}:${topStart}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({
          id: `detected-${el.name.replace(/\W+/g, '_')}-${strand > 0 ? 'f' : 'r'}-${topStart + 1}`,
          name: el.name, type: el.type, location: { strand, segments },
          qualifiers: el.note ? { note: [el.note] } : {}, color: el.color, source: 'detected', confidence: 'predicted',
        });
      }
    }
  }
  return found.sort((a, b) => a.location.segments[0]!.start - b.location.segments[0]!.start);
}

const sameSpan = (a: Annotation, b: Annotation) => a.location.strand === b.location.strand
  && a.location.segments.length === b.location.segments.length
  && a.location.segments.every((s, i) => s.start === b.location.segments[i]!.start && s.end === b.location.segments[i]!.end);

/** Detected features that the document does not already carry (same span and strand, or same name overlapping). */
export function newFeatures(document: PlasmidDocument): Annotation[] {
  return detectFeatures(document).filter(d => !document.annotations.some(a => sameSpan(a, d) || (a.name.toLowerCase() === d.name.toLowerCase() && overlap(a, d))));
}
function overlap(a: Annotation, b: Annotation) {
  return a.location.segments.some(x => b.location.segments.some(y => x.start < y.end && y.start < x.end));
}

export interface PrimerSite {
  strand: 1 | -1;
  /** Zero-based half-open range of the bound part on the top strand. */
  start: number; end: number;
  /** Bases at the primer's 3' end that match. */
  matched: number;
  /** Unmatched 5' tail length. */
  tail: number;
  mismatchFree: boolean;
  tm: number;
}

/** Binding sites of a primer: exact match of at least `min3p` nt anchored at its 3' end (a 5' tail may hang off), both strands. */
export function findPrimerSites(document: PlasmidDocument, primerRaw: string, min3p = 12): PrimerSite[] {
  const primer = primerRaw.replace(/\s+/g, '').toUpperCase().replace(/U/g, 'T');
  if (!/^[ACGT]+$/.test(primer)) throw new Error('A primer may only contain A, C, G and T.');
  if (primer.length < min3p) throw new Error(`A primer needs at least ${min3p} bases.`);
  const L = document.sequence.length;
  const circular = document.topology === 'circular';
  const ext = circular ? document.sequence + document.sequence.slice(0, primer.length - 1) : document.sequence;
  const out: PrimerSite[] = [];
  const rc = reverseComplementSeq(primer);
  for (const strand of [1, -1] as const) {
    for (let len = primer.length; len >= min3p; len--) {
      const probe = strand === 1 ? primer.slice(primer.length - len) : rc.slice(0, len);
      let at = ext.indexOf(probe);
      const hits: number[] = [];
      while (at !== -1) { if (at < L) hits.push(at); at = ext.indexOf(probe, at + 1); }
      if (!hits.length) continue;
      for (const h of hits) {
        const bound = primer.slice(primer.length - len);
        out.push({ strand, start: h, end: h + len, matched: len, tail: primer.length - len, mismatchFree: len === primer.length, tm: tmBasic(bound).tm });
      }
      break;
    }
  }
  return out;
}

export function primerSiteToAnnotation(document: PlasmidDocument, name: string, primer: string, site: PrimerSite): Annotation {
  const L = document.sequence.length;
  const segments = site.end > L ? [{ start: site.start, end: L }, { start: 0, end: site.end - L }] : [{ start: site.start, end: site.end }];
  return {
    id: `primer-${name.replace(/\W+/g, '_')}-${site.strand > 0 ? 'f' : 'r'}-${site.start + 1}`,
    name, type: 'primer_bind', location: { strand: site.strand, segments },
    qualifiers: { note: [`${primer.toUpperCase()} · ${site.matched} nt matched at the 3' end${site.tail ? `, ${site.tail} nt 5' tail` : ''} · Tm ${site.tm.toFixed(1)} °C`] },
    color: '#a855f7', source: 'manual',
  };
}
