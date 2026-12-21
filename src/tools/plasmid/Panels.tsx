import { useMemo, useState } from 'preact/hooks';
import type { Annotation, PlasmidDocument } from '@/core/plasmid/model';
import { ENZYME_BY_NAME, enzymeSummaries, mapRestrictionSites, virtualDigest } from '@/core/plasmid/enzymes';
import { newFeatures, findPrimerSites, primerSiteToAnnotation, type PrimerSite } from '@/core/plasmid/features';
import { cleanDnaInput, reverseComplementRange, reverseComplementDocument, rotateOrigin } from '@/core/plasmid/edit';
import { CODON_HOSTS, optimizeProtein, cleanProtein, type CodonHost } from '@/core/codon-opt';
import { translate } from '@/core/nucleic/sequence';
import enzymeData from '@/data/restriction-enzymes.json';
import laddersData from '@/data/ladders.json';
import type { Selection } from './selection';
import { versionList, type WorkspaceState } from './workspace';

const BTN = 'rounded border border-slate-300 px-3 py-1.5 text-sm focus-visible:outline-2 disabled:opacity-40 dark:border-slate-600';
const FIELD = 'w-full rounded border border-slate-300 bg-transparent px-2 py-1.5 text-sm dark:border-slate-600';
const SUPPLIERS = enzymeData._suppliers as Record<string, string>;

export interface EditRequest {
  start: number; end: number; insert: string; label: string;
  /** Feature to add over the inserted bases (after `offset` leading bases, e.g. a Kozak prefix). */
  annotation?: { name: string; type: string; strand: 1 | -1 | 0; qualifiers: Record<string, string[]>; color?: string; offset?: number };
}

export type SiteFilter = 'unique' | 'dual' | 'all' | 'none' | 'custom';

/* ------------------------------ Enzymes ------------------------------ */
export function EnzymePanel({ document, filter, onFilter, custom, onCustom, onSelect }: {
  document: PlasmidDocument; filter: SiteFilter; onFilter: (f: SiteFilter) => void;
  custom: string[]; onCustom: (names: string[]) => void; onSelect: (s: Selection) => void;
}) {
  const [query, setQuery] = useState('');
  const [cutFilter, setCutFilter] = useState<'any' | '0' | '1' | '2' | '3+'>('1');
  const [digest, setDigest] = useState<string[]>([]);
  const summaries = useMemo(() => enzymeSummaries(document), [document]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return summaries.filter(r => (cutFilter === 'any' || (cutFilter === '3+' ? r.cuts >= 3 : r.cuts === Number(cutFilter)))
      && (!q || r.enzyme.toLowerCase().includes(q) || r.site.toLowerCase().includes(q))).slice(0, 300);
  }, [summaries, query, cutFilter]);
  const toggle = (list: string[], set: (n: string[]) => void, n: string) => set(list.includes(n) ? list.filter(x => x !== n) : [...list, n]);
  return <section aria-label="Restriction enzymes" class="space-y-4">
    <div class="flex flex-wrap items-end gap-3 text-sm">
      <label>Show on maps <select aria-label="Restriction sites shown" class={BTN} value={filter} onChange={e => onFilter(e.currentTarget.value as SiteFilter)}>
        <option value="unique">Unique cutters</option><option value="dual">Dual cutters</option><option value="all">All sites</option><option value="custom">My enzyme list ({custom.length})</option><option value="none">Hidden</option>
      </select></label>
      <label>Cuts <select aria-label="Cut count filter" class={BTN} value={cutFilter} onChange={e => setCutFilter(e.currentTarget.value as typeof cutFilter)}><option value="any">Any</option><option value="0">Non-cutters</option><option value="1">Once</option><option value="2">Twice</option><option value="3+">3 or more</option></select></label>
      <label>Search <input aria-label="Search enzymes" class={BTN} value={query} placeholder="Name or site" onInput={e => setQuery(e.currentTarget.value)} /></label>
      <span class="text-xs text-slate-500 dark:text-slate-400">{rows.length} enzymes listed (REBASE commercial set, {summaries.length} total)</span>
    </div>
    <div class="max-h-96 overflow-auto rounded border border-slate-200 dark:border-slate-700">
      <table aria-label="Enzyme table" class="w-full text-left text-sm">
        <thead class="sticky top-0 bg-white dark:bg-slate-900"><tr class="border-b border-slate-200 dark:border-slate-700"><th class="p-2">Map</th><th>Digest</th><th>Enzyme</th><th>Site</th><th>Cuts</th><th>Cut at</th><th>End</th><th>Suppliers</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.enzyme} class="border-b border-slate-100 dark:border-slate-800">
          <td class="p-2"><input type="checkbox" aria-label={`Show ${r.enzyme} on maps`} checked={custom.includes(r.enzyme)} onChange={() => { toggle(custom, onCustom, r.enzyme); if (filter !== 'custom') onFilter('custom'); }} /></td>
          <td><input type="checkbox" aria-label={`Digest with ${r.enzyme}`} checked={digest.includes(r.enzyme)} onChange={() => toggle(digest, setDigest, r.enzyme)} /></td>
          <td class="font-medium">{r.enzyme}</td><td class="font-mono text-xs">{r.site}</td><td>{r.cuts}</td>
          <td class="font-mono text-xs">{r.positions.slice(0, 6).map((p, i) => <button key={i} type="button" class="mr-1 underline" onClick={() => onSelect({ start: Math.max(0, p - 1), end: Math.min(document.sequence.length, p + 1), source: 'analysis' })}>{p + 1}</button>)}{r.positions.length > 6 ? '…' : ''}</td>
          <td class="text-xs">{r.overhang.type === 'blunt' ? 'blunt' : `${r.overhang.length} nt ${r.overhang.type}`}</td>
          <td class="text-xs" title={r.suppliers.split('').map(c => SUPPLIERS[c]).filter(Boolean).join(', ')}>{r.suppliers}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <DigestPanel document={document} enzymes={digest} onClear={() => setDigest([])} />
  </section>;
}

const DNA_LADDERS = (laddersData.ladders as { id: string; name: string; kind: string; sizes: number[] }[]).filter(l => l.kind === 'dna');

function DigestPanel({ document, enzymes, onClear }: { document: PlasmidDocument; enzymes: string[]; onClear: () => void }) {
  const [ladderId, setLadderId] = useState('neb-1kb-plus');
  const result = useMemo(() => (enzymes.length ? virtualDigest(document, enzymes) : null), [document, enzymes]);
  const ladder = DNA_LADDERS.find(l => l.id === ladderId) ?? DNA_LADDERS[0]!;
  if (!result) return <p class="text-sm text-slate-500 dark:text-slate-400">Tick "Digest" beside one or more enzymes to cut the plasmid and see the fragments and a gel.</p>;
  const sizes = [...result.fragments.map(f => f.length), ...ladder.sizes];
  const max = Math.max(...sizes), min = Math.min(...sizes);
  const y = (bp: number) => 16 + ((Math.log(max) - Math.log(bp)) / Math.max(1e-9, Math.log(max) - Math.log(min))) * 200;
  return <div class="space-y-2" aria-label="Virtual digest">
    <div class="flex flex-wrap items-center gap-3 text-sm">
      <h3 class="font-semibold">Virtual digest: {enzymes.join(' + ')}</h3>
      <label>Ladder <select aria-label="Gel ladder" class={BTN} value={ladderId} onChange={e => setLadderId(e.currentTarget.value)}>{DNA_LADDERS.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      <button type="button" class={BTN} onClick={onClear}>Clear</button>
    </div>
    {!!result.uncut.length && <p class="text-xs text-amber-700 dark:text-amber-400">No site in this plasmid: {result.uncut.join(', ')}.</p>}
    <div class="flex flex-wrap items-start gap-6">
      <table aria-label="Digest fragments" class="text-sm"><thead><tr class="border-b"><th class="pr-4 text-left">#</th><th class="pr-4 text-left">Length</th><th class="pr-4 text-left">From</th><th class="text-left">To</th></tr></thead>
        <tbody>{[...result.fragments].sort((a, b) => b.length - a.length).map((f, i) => <tr key={`${f.start}-${f.end}`}><td class="pr-4">{i + 1}</td><td class="pr-4 font-mono">{f.length.toLocaleString()} bp</td><td class="pr-4 font-mono text-xs">{f.start + 1}{f.leftEnzyme ? ` (${f.leftEnzyme})` : ''}</td><td class="font-mono text-xs">{f.end}{f.rightEnzyme ? ` (${f.rightEnzyme})` : ''}</td></tr>)}</tbody></table>
      <svg role="img" aria-label="Simulated agarose gel" viewBox="0 0 190 232" class="h-56 w-48 rounded bg-slate-900">
        {[['Ladder', ladder.sizes, 40], ['Digest', result.fragments.map(f => f.length), 130]].map(([label, bands, x]) => <g key={label as string}>
          <text x={(x as number) + 14} y="11" font-size="8" fill="#cbd5e1" text-anchor="middle">{label as string}</text>
          {(bands as number[]).map((bp, i) => <g key={i}><rect x={(x as number) - 14} y={y(bp)} width="56" height="3" rx="1" fill={label === 'Ladder' ? '#94a3b8' : '#f8fafc'} />{label === 'Ladder' && <text x="22" y={y(bp) + 3} font-size="6" fill="#cbd5e1" text-anchor="end">{bp >= 1000 ? `${bp / 1000}k` : bp}</text>}</g>)}
        </g>)}
      </svg>
    </div>
    <p class="text-xs text-slate-500 dark:text-slate-400">Schematic gel: migration is drawn proportional to log(size). It does not model gel percentage, supercoiling or partial digests.</p>
  </div>;
}

/* ------------------------------ Features ------------------------------ */
export function FeaturePanel({ document, onAdd }: { document: PlasmidDocument; onAdd: (annotations: Annotation[], label: string) => void }) {
  const found = useMemo(() => newFeatures(document), [document]);
  const [shown, setShown] = useState(false);
  return <section aria-label="Feature detection" class="space-y-2">
    <div class="flex flex-wrap items-center gap-3">
      <h2 class="font-semibold">Detect common features</h2>
      <button type="button" class={BTN} onClick={() => setShown(s => !s)}>{shown ? 'Hide' : 'Find'} {found.length} not yet annotated</button>
      <button type="button" class={BTN} disabled={!found.length} onClick={() => onAdd(found, `Add ${found.length} detected features`)}>Add all</button>
    </div>
    <p class="text-xs text-slate-500 dark:text-slate-400">Matches exact short elements (tags, protease sites, T7/T3/SP6 promoters, lac operator, Kozak, RBS, sequencing primer sites, NLS) on both strands. Long elements such as CMV or ori are kept from the imported file rather than guessed.</p>
    {shown && <ul class="max-h-48 overflow-auto text-sm">{found.map(f => <li key={f.id} class="flex items-center justify-between gap-2 border-b border-slate-100 py-1 dark:border-slate-800">
      <span><span class="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: f.color }} /> {f.name} <span class="font-mono text-xs text-slate-500">{f.location.segments.map(s => `${s.start + 1}..${s.end}`).join(',')} {f.location.strand === -1 ? '(−)' : '(+)'}</span></span>
      <button type="button" class={BTN} onClick={() => onAdd([f], `Add ${f.name}`)}>Add</button></li>)}
      {!found.length && <li class="text-slate-500">Nothing new found.</li>}</ul>}
  </section>;
}

/* ------------------------------ Primers ------------------------------ */
export function PrimerPanel({ document, onAdd, onSelect }: { document: PlasmidDocument; onAdd: (a: Annotation) => void; onSelect: (s: Selection) => void }) {
  const [name, setName] = useState('Primer 1');
  const [seq, setSeq] = useState('');
  const [min, setMin] = useState(14);
  const state = useMemo((): { sites: PrimerSite[]; error: string } => {
    if (!seq.trim()) return { sites: [], error: '' };
    try { return { sites: findPrimerSites(document, seq, min), error: '' }; } catch (e) { return { sites: [], error: e instanceof Error ? e.message : 'Invalid primer.' }; }
  }, [document, seq, min]);
  return <section aria-label="Primers" class="space-y-3">
    <h2 class="font-semibold">Primer binding</h2>
    <div class="grid gap-2 sm:grid-cols-[12rem_1fr_8rem]">
      <label class="text-sm">Name<input aria-label="Primer name" class={FIELD} value={name} onInput={e => setName(e.currentTarget.value)} /></label>
      <label class="text-sm">Sequence 5′→3′<input aria-label="Primer sequence" class={`${FIELD} font-mono`} value={seq} placeholder="e.g. TAATACGACTCACTATAGGG" onInput={e => setSeq(e.currentTarget.value)} /></label>
      <label class="text-sm">Min 3′ match<input aria-label="Minimum 3-prime match" type="number" min={8} max={30} class={FIELD} value={min} onInput={e => setMin(Math.max(8, Math.min(30, Number(e.currentTarget.value) || 14)))} /></label>
    </div>
    {state.error && <p role="alert" class="text-sm text-rose-700 dark:text-rose-400">{state.error}</p>}
    {seq.trim() && !state.error && !state.sites.length && <p class="text-sm text-slate-500">No binding site with at least {min} matching bases at the 3′ end.</p>}
    <ul class="space-y-1 text-sm">{state.sites.map(s => <li key={`${s.strand}-${s.start}`} class="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-2 dark:border-slate-700">
      <button type="button" class="text-left underline" onClick={() => onSelect({ start: s.start, end: Math.min(s.end, document.sequence.length), source: 'analysis' })}>{s.strand === 1 ? 'Forward' : 'Reverse'} · {s.start + 1}–{s.end} · {s.matched} nt matched{s.tail ? ` + ${s.tail} nt tail` : ''} · Tm {s.tm.toFixed(1)} °C</button>
      <button type="button" class={BTN} onClick={() => onAdd(primerSiteToAnnotation(document, name.trim() || 'Primer', seq, s))}>Add as primer annotation</button></li>)}</ul>
    <p class="text-xs text-slate-500 dark:text-slate-400">Exact 3′-anchored matches only; Tm is the basic formula for the bound part, not a nearest-neighbour value (use the Primers tool for design).</p>
  </section>;
}

/* ------------------------------ Edit tools ------------------------------ */
export function EditPanel({ document, selection, caret, onEdit, onReplaceDocument }: {
  document: PlasmidDocument; selection?: Selection; caret: number;
  onEdit: (e: EditRequest) => boolean;
  onReplaceDocument: (d: PlasmidDocument, label: string) => void;
}) {
  const [dna, setDna] = useState('');
  const [dnaName, setDnaName] = useState('');
  const [protein, setProtein] = useState('');
  const [host, setHost] = useState<CodonHost>('human');
  const [cdsName, setCdsName] = useState('Insert CDS');
  const [kozak, setKozak] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const range = selection && selection.start !== selection.end ? { start: Math.min(selection.start, selection.end), end: Math.max(selection.start, selection.end) } : { start: caret, end: caret };
  const where = range.start === range.end ? `at the caret (before base ${range.start + 1})` : `over the selection (${range.start + 1}–${range.end})`;
  const guard = (fn: () => void) => { setError(''); setInfo(''); try { fn(); } catch (e) { setError(e instanceof Error ? e.message : 'The action failed.'); } };

  return <section aria-label="Edit tools" class="space-y-6">
    <div class="space-y-2">
      <h2 class="font-semibold">Insert DNA {where}</h2>
      <textarea aria-label="DNA to insert" rows={3} class={`${FIELD} font-mono text-xs`} value={dna} placeholder="Paste DNA or FASTA" onInput={e => setDna(e.currentTarget.value)} />
      <div class="flex flex-wrap items-end gap-2">
        <label class="text-sm">Annotate as (optional)<input aria-label="Insert feature name" class={FIELD} value={dnaName} onInput={e => setDnaName(e.currentTarget.value)} placeholder="feature name" /></label>
        <button type="button" class={`${BTN} bg-blue-700 text-white`} disabled={!dna.trim()} onClick={() => guard(() => {
          const clean = cleanDnaInput(dna);
          const ok = onEdit({ ...range, insert: clean, label: `Insert ${clean.length} bp`, ...(dnaName.trim() ? { annotation: { name: dnaName.trim(), type: 'misc_feature', strand: 1, qualifiers: {} } } : {}) });
          if (ok) { setDna(''); setInfo(`Inserted ${clean.length} bp.`); }
        })}>Insert DNA</button>
      </div>
    </div>
    <div class="space-y-2">
      <h2 class="font-semibold">Insert a protein as a codon-optimized CDS {where}</h2>
      <textarea aria-label="Protein to insert" rows={3} class={`${FIELD} font-mono text-xs`} value={protein} placeholder="Paste a protein or FASTA" onInput={e => setProtein(e.currentTarget.value)} />
      <div class="flex flex-wrap items-end gap-2">
        <label class="text-sm">Host <select aria-label="CDS host" class={FIELD} value={host} onChange={e => setHost(e.currentTarget.value as CodonHost)}>{CODON_HOSTS.map(h => <option key={h.key} value={h.key}>{h.label}</option>)}</select></label>
        <label class="text-sm">Name<input aria-label="CDS name" class={FIELD} value={cdsName} onInput={e => setCdsName(e.currentTarget.value)} /></label>
        <label class="flex items-center gap-1 text-sm"><input type="checkbox" checked={kozak} onChange={e => setKozak(e.currentTarget.checked)} />Add Kozak (GCCACC) before ATG</label>
        <button type="button" class={`${BTN} bg-blue-700 text-white`} disabled={!protein.trim()} onClick={() => guard(() => {
          const check = cleanProtein(protein);
          if (check.errors.length) throw new Error(check.errors[0]);
          const sites = [...new Set(mapRestrictionSites(document).filter(s => s.cutCount === 1).map(s => ENZYME_BY_NAME.get(s.enzyme)?.site ?? ''))].filter(s => s.length >= 4 && s.length <= 9 && !/[^ACGT]/.test(s));
          const r = optimizeProtein(check.protein, { host, addStart: true, avoidMotifs: sites.slice(0, 40) });
          const prefix = kozak && host !== 'ecoli' && host !== 'bsubtilis' ? 'GCCACC' : '';
          const insert = prefix + r.dna;
          const ok = onEdit({ ...range, insert, label: `Insert optimized CDS ${cdsName}`, annotation: { name: cdsName.trim() || 'CDS', type: 'CDS', strand: 1, qualifiers: { translation: [translate(r.dna, 1, 1).replace(/\*$/, '')], note: [`Codon-optimized for ${host}; CAI ${r.report.cai.toFixed(2)}`] }, offset: prefix.length } });
          if (ok) { setProtein(''); setInfo(`Inserted ${insert.length} bp (CAI ${r.report.cai.toFixed(2)}, GC ${(r.report.gc * 100).toFixed(0)}%). Sites of this vector's unique cutters were kept out of the CDS.`); }
        })}>Optimize and insert</button>
      </div>
    </div>
    <div class="space-y-2">
      <h2 class="font-semibold">Transform</h2>
      <div class="flex flex-wrap gap-2">
        <button type="button" class={BTN} disabled={document.topology !== 'circular'} onClick={() => guard(() => onReplaceDocument(rotateOrigin(document, range.start), `Set origin to base ${range.start + 1}`))}>Set origin at {range.start === range.end ? 'caret' : 'selection start'}</button>
        <button type="button" class={BTN} disabled={range.start === range.end} onClick={() => guard(() => onReplaceDocument(reverseComplementRange(document, range.start, range.end), `Reverse-complement ${range.start + 1}–${range.end}`))}>Reverse-complement selection</button>
        <button type="button" class={BTN} onClick={() => guard(() => onReplaceDocument(reverseComplementDocument(document), 'Reverse-complement plasmid'))}>Reverse-complement whole plasmid</button>
        <button type="button" class={BTN} onClick={() => guard(() => onReplaceDocument({ ...document, topology: document.topology === 'circular' ? 'linear' : 'circular' }, `Make ${document.topology === 'circular' ? 'linear' : 'circular'}`))}>Make {document.topology === 'circular' ? 'linear' : 'circular'}</button>
      </div>
      <label class="block text-sm">Plasmid name<input aria-label="Plasmid name" class={FIELD} value={document.name} onChange={e => { const v = e.currentTarget.value.trim(); if (v && v !== document.name) onReplaceDocument({ ...document, name: v }, `Rename to ${v}`); }} /></label>
    </div>
    {error && <p role="alert" class="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
    {info && <p role="status" class="text-sm text-teal-700 dark:text-teal-300">{info}</p>}
  </section>;
}

/* ------------------------------ History ------------------------------ */
const LABELS = new WeakMap<PlasmidDocument, string>();
export const labelVersion = (d: PlasmidDocument, label: string) => { LABELS.set(d, label); return d; };

export function describeChange(prev: PlasmidDocument, next: PlasmidDocument): string {
  const parts: string[] = [];
  const dl = next.sequence.length - prev.sequence.length;
  if (dl) parts.push(`${dl > 0 ? '+' : '−'}${Math.abs(dl)} bp`);
  else if (prev.sequence !== next.sequence) parts.push('sequence changed');
  const ids = new Set(prev.annotations.map(a => a.id));
  const nids = new Set(next.annotations.map(a => a.id));
  const added = next.annotations.filter(a => !ids.has(a.id)).map(a => a.name);
  const removed = prev.annotations.filter(a => !nids.has(a.id)).map(a => a.name);
  if (added.length) parts.push(`added ${added.slice(0, 3).join(', ')}${added.length > 3 ? ` +${added.length - 3}` : ''}`);
  if (removed.length) parts.push(`removed ${removed.slice(0, 3).join(', ')}${removed.length > 3 ? ` +${removed.length - 3}` : ''}`);
  return parts.join(' · ') || 'metadata only';
}

export function HistoryPanel({ workspace, onRestore }: { workspace: WorkspaceState; onRestore: (index: number) => void }) {
  const versions = versionList(workspace);
  return <section aria-label="History" class="space-y-2">
    <h2 class="font-semibold">Edit history <span class="text-xs font-normal text-slate-500">({versions.length} versions this session)</span></h2>
    <ol class="space-y-1 text-sm">{[...versions.keys()].reverse().map(i => {
      const d = versions[i]!;
      const current = i === versions.length - 1;
      return <li key={i} class={`flex flex-wrap items-center justify-between gap-2 rounded border p-2 ${current ? 'border-blue-400 bg-blue-50 dark:bg-blue-950' : 'border-slate-200 dark:border-slate-700'}`}>
        <span><span class="font-medium">{i === 0 ? 'Opened' : LABELS.get(d) ?? 'Edit'}</span> <span class="text-xs text-slate-500">{d.sequence.length.toLocaleString()} bp · {d.annotations.length} features{i > 0 ? ` · ${describeChange(versions[i - 1]!, d)}` : ''}</span></span>
        {current ? <span class="text-xs">current</span> : <button type="button" class={BTN} onClick={() => onRestore(i)}>Restore this version</button>}
      </li>;
    })}</ol>
  </section>;
}
