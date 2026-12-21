/** Expression hosts for codon optimization: the four original tables plus model organisms from Kazusa. */
import extra from '@/data/codon-usage-extra.json';
import { HOST_CODON_USAGE, HOST_NAMES, HOST_RARE_CODONS, type CodonUsageEntry, type HostOrganism } from '@/core/rare-codons';

export type ExtraHost = keyof typeof extra.tables;
export type CodonHost = HostOrganism | ExtraHost;

export interface HostInfo { key: CodonHost; label: string; group: string; table: Record<string, CodonUsageEntry>; note?: string }

const cdsCount = (h: string) => Number(/: (\d+) CDS/.exec(h)?.[1] ?? 0);

const BASE: HostInfo[] = [
  { key: 'ecoli', label: 'Escherichia coli (K-12 / BL21)', group: 'Bacteria', table: HOST_CODON_USAGE.ecoli },
  { key: 'human', label: 'Homo sapiens (HEK293 / human cells)', group: 'Mammalian', table: HOST_CODON_USAGE.human },
  { key: 'yeast', label: 'Saccharomyces cerevisiae', group: 'Yeast', table: HOST_CODON_USAGE.yeast },
  { key: 'insect', label: 'Spodoptera frugiperda (Sf9 / baculovirus)', group: 'Insect', table: HOST_CODON_USAGE.insect },
];
const GROUP: Record<string, string> = {
  dmelanogaster: 'Insect', mouse: 'Mammalian', cho: 'Mammalian', pichia: 'Yeast', bsubtilis: 'Bacteria', athaliana: 'Plant',
  celegans: 'Animal model', zebrafish: 'Animal model', xenopus: 'Animal model', spombe: 'Yeast', tobacco: 'Plant',
};

export const CODON_HOSTS: HostInfo[] = [
  ...BASE,
  ...(Object.keys(extra.tables) as ExtraHost[]).map(key => {
    const n = cdsCount((extra.headers as Record<string, string>)[key] ?? '');
    return {
      key, label: (extra.labels as Record<string, string>)[key]!, group: GROUP[key] ?? 'Other',
      table: extra.tables[key] as Record<string, CodonUsageEntry>,
      note: n && n < 1000 ? `Only ${n} coding sequences in the source table; codon preferences are less reliable.` : undefined,
    };
  }),
];
const BY_KEY = new Map(CODON_HOSTS.map(h => [h.key, h]));

export function hostInfo(host: CodonHost): HostInfo {
  const h = BY_KEY.get(host);
  if (!h) throw new Error(`Unknown host: ${host}`);
  return h;
}
export const hostTable = (host: CodonHost) => hostInfo(host).table;
export const hostLabel = (host: CodonHost) => (host in HOST_NAMES ? hostInfo(host).label : hostInfo(host).label);

const derived = new Map<string, Set<string>>();
/** Rare codons: the curated sets for the original hosts; otherwise codons used under 10% for their residue (not the only codon of Met/Trp). */
export function hostRareCodons(host: CodonHost): Set<string> {
  if (host in HOST_RARE_CODONS) return HOST_RARE_CODONS[host as HostOrganism];
  let s = derived.get(host);
  if (!s) {
    s = new Set(Object.entries(hostTable(host)).filter(([, e]) => e.aa !== '*' && e.aa !== 'M' && e.aa !== 'W' && e.fraction < 0.1).map(([c]) => c));
    derived.set(host, s);
  }
  return s;
}
