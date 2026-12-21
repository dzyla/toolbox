/** Restriction mapping against the full REBASE commercial set, isoschizomer grouping and virtual digests. */
import { ENZYMES, overhangOf, restrictionSites, type Enzyme } from '@/core/nucleic/sequence';
import type { Location } from './coordinates';
import type { PlasmidDocument } from './model';

export interface MappedSite {
  id: string;
  enzyme: string;
  recognitionSeq: string;
  /** Zero-based cleavage boundary on the top strand. */
  cutPosition: number;
  /** Zero-based cleavage boundary on the bottom strand, in top-strand coordinates. */
  cutBottom: number;
  /** Number of sites in the document for this enzyme. */
  cutCount: number;
  overhang: '5prime' | '3prime' | 'blunt';
  overhangLength: number;
  /** Zero-based half-open recognition coordinates; start > end when the site crosses the origin. */
  start: number;
  end: number;
  crossesOrigin: boolean;
  strand: '+' | '-';
  source: 'detected';
  confidence: 'predicted';
  location: Location;
  suppliers: string;
}

export const ENZYME_BY_NAME = new Map(ENZYMES.map(e => [e.name, e]));
const OVERHANG = { "5'": '5prime', "3'": '3prime', blunt: 'blunt' } as const;

let cache: { key: string; sites: MappedSite[] } | undefined;

/** All sites of all commercial enzymes (or the named ones). The full-set result is cached per sequence. */
export function mapRestrictionSites(document: PlasmidDocument, names?: string[]): MappedSite[] {
  const L = document.sequence.length;
  if (!L) return [];
  const circular = document.topology === 'circular';
  const full = !names;
  const key = `${circular ? 'c' : 'l'}:${document.sequence}`;
  if (full && cache?.key === key) return cache.sites;
  const enzymes: Enzyme[] = names ? names.map(n => ENZYME_BY_NAME.get(n)).filter((e): e is Enzyme => !!e) : ENZYMES;
  const raw = restrictionSites(document.sequence, enzymes, { circular });
  const counts = new Map<string, number>();
  for (const s of raw) counts.set(s.enzyme, (counts.get(s.enzyme) ?? 0) + 1);
  const out: MappedSite[] = raw.map((s, i) => {
    const start0 = s.position - 1;
    const len = s.site.length;
    const crosses = circular && start0 + len > L;
    const end = crosses ? start0 + len - L : start0 + len;
    const location: Location = crosses
      ? { strand: 1, segments: [{ start: start0, end: L }, { start: 0, end }] }
      : { strand: 1, segments: [{ start: start0, end }] };
    const cut = circular ? ((s.cutTop % L) + L) % L : s.cutTop;
    return {
      id: `${s.enzyme}-${s.position}-${s.strand}-${i}`,
      enzyme: s.enzyme,
      recognitionSeq: s.site,
      cutPosition: cut,
      cutBottom: circular ? ((s.cutBottom % L) + L) % L : s.cutBottom,
      cutCount: counts.get(s.enzyme)!,
      overhang: OVERHANG[s.overhang],
      overhangLength: s.overhangLength,
      start: start0, end, crossesOrigin: crosses, strand: s.strand,
      source: 'detected', confidence: 'predicted', location,
      suppliers: ENZYME_BY_NAME.get(s.enzyme)?.suppliers ?? '',
    };
  });
  if (full) cache = { key, sites: out };
  return out;
}

export interface EnzymeSummary { enzyme: string; site: string; cuts: number; overhang: ReturnType<typeof overhangOf>; suppliers: string; positions: number[] }

/** One row per enzyme, including enzymes that do not cut (cuts = 0). */
export function enzymeSummaries(document: PlasmidDocument): EnzymeSummary[] {
  const sites = mapRestrictionSites(document);
  const by = new Map<string, MappedSite[]>();
  for (const s of sites) by.set(s.enzyme, [...(by.get(s.enzyme) ?? []), s]);
  return ENZYMES.map(e => ({ enzyme: e.name, site: e.site, cuts: by.get(e.name)?.length ?? 0, overhang: overhangOf(e), suppliers: e.suppliers ?? '', positions: (by.get(e.name) ?? []).map(s => s.cutPosition) }));
}

export interface GroupableSite { enzyme: string; start: number; end: number; cutPosition: number; cutCount: number; recognitionSeq: string }
export interface SiteGroup<T extends GroupableSite = MappedSite> { names: string[]; cutPosition: number; start: number; end: number; cutCount: number; sites: T[] }

/** Isoschizomers with the same recognition position and cut are shown as one label (for example XhoI, PaeR7I). */
export function groupSites<T extends GroupableSite>(sites: T[]): SiteGroup<T>[] {
  const m = new Map<string, SiteGroup<T>>();
  for (const s of sites) {
    const k = `${s.start}:${s.cutPosition}:${s.recognitionSeq}`;
    const g = m.get(k);
    if (g) { g.names.push(s.enzyme); g.sites.push(s); } else m.set(k, { names: [s.enzyme], cutPosition: s.cutPosition, start: s.start, end: s.end, cutCount: s.cutCount, sites: [s] });
  }
  for (const g of m.values()) g.names.sort((a, b) => a.localeCompare(b));
  return [...m.values()].sort((a, b) => a.cutPosition - b.cutPosition);
}

export interface Fragment { start: number; end: number; length: number; leftEnzyme: string; rightEnzyme: string }

/** Fragments from cutting with several enzymes together. Circular molecules give as many fragments as cuts. */
export function virtualDigest(document: PlasmidDocument, enzymeNames: string[]): { fragments: Fragment[]; cuts: { enzyme: string; position: number }[]; uncut: string[] } {
  const L = document.sequence.length;
  const sites = mapRestrictionSites(document, enzymeNames);
  const cuts = sites.map(s => ({ enzyme: s.enzyme, position: s.cutPosition })).filter(c => document.topology === 'circular' || (c.position > 0 && c.position < L));
  const uncut = enzymeNames.filter(n => !sites.some(s => s.enzyme === n));
  const sorted = [...cuts].sort((a, b) => a.position - b.position);
  const frags: Fragment[] = [];
  if (!sorted.length) return { fragments: [{ start: 0, end: L, length: L, leftEnzyme: '', rightEnzyme: '' }], cuts, uncut };
  if (document.topology === 'circular') {
    sorted.forEach((c, i) => {
      const n = sorted[(i + 1) % sorted.length]!;
      const length = sorted.length === 1 ? L : (n.position - c.position + L) % L || L;
      frags.push({ start: c.position, end: n.position, length, leftEnzyme: c.enzyme, rightEnzyme: n.enzyme });
    });
  } else {
    const bounds = [{ position: 0, enzyme: '' }, ...sorted, { position: L, enzyme: '' }];
    for (let i = 0; i + 1 < bounds.length; i++) {
      const length = bounds[i + 1]!.position - bounds[i]!.position;
      if (length > 0) frags.push({ start: bounds[i]!.position, end: bounds[i + 1]!.position, length, leftEnzyme: bounds[i]!.enzyme, rightEnzyme: bounds[i + 1]!.enzyme });
    }
  }
  return { fragments: frags, cuts, uncut };
}
