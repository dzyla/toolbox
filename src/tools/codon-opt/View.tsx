import { useMemo, useState } from 'preact/hooks';
import { ActionBar } from '@/app/components/ActionBar';
import { SciencePanel, scienceText } from '@/app/components/SciencePanel';
import { ToolLayout } from '@/app/components/ToolLayout';
import { CODON_HOSTS, cleanProtein, hostInfo, hostLabel, identity, optimizeVariants, type CodonHost, type OptimizeOptions, type OptimizeResult } from '@/core/codon-opt';
import { ENZYMES, translate } from '@/core/nucleic/sequence';
import { DEFAULT_ENZYME_NAMES } from '@/core/silent-sites';
import { useDraftText } from '@/lib/drafts';
import { downloadText } from '@/lib/export';
import { navigate } from '@/app/router';
import { cdsDocument } from '@/core/plasmid/from-cds';
import { saveProject } from '@/lib/projects';
import { newId } from '@/lib/id';
import { SCIENCE } from './science';

const EXAMPLE = '>GFP\nMSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTFSYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITHGMDELYK';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900';
const SITE = new Map(ENZYMES.map(e => [e.name, e.site]));
const NAMES = [...new Set(ENZYMES.map(e => e.name))].sort((a, b) => a.localeCompare(b));
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function dnaToProtein(raw: string): string | null {
  const body = raw.replace(/^>.*$/gm, '').replace(/\s+/g, '').toUpperCase();
  if (body.length >= 9 && /^[ACGTU]+$/.test(body)) return translate(body.replace(/U/g, 'T'), 1, 1).replace(/\*+$/, '');
  return null;
}

function fasta(name: string, dna: string) {
  return `>${name}\n${dna.match(/.{1,70}/g)?.join('\n') ?? ''}\n`;
}

export default function CodonOptView() {
  const [raw, setRaw] = useDraftText('codon-opt:seq', () => EXAMPLE);
  const [host, setHost] = useState<CodonHost>('ecoli');
  const [count, setCount] = useState(4);
  const [gcMin, setGcMin] = useState(35);
  const [gcMax, setGcMax] = useState(65);
  const [gcWindow, setGcWindow] = useState(50);
  const [hp, setHp] = useState(5);
  const [addStart, setAddStart] = useState(true);
  const [openStart, setOpenStart] = useState(true);
  const [stop, setStop] = useState<NonNullable<OptimizeOptions['stop']>>('host');
  const [avoid, setAvoid] = useState<string[]>(['EcoRI', 'BamHI', 'XhoI', 'NdeI']);
  const [extra, setExtra] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState(0);

  const input = useMemo(() => {
    const fromDna = dnaToProtein(raw);
    const check = cleanProtein(fromDna ?? raw);
    return { ...check, fromDna: fromDna !== null };
  }, [raw]);

  const motifs = useMemo(() => [...avoid.map(n => SITE.get(n)!).filter(Boolean), ...extra.split(/[\s,;]+/).filter(Boolean)], [avoid, extra]);
  const run = useMemo(() => {
    if (input.errors.length || !input.protein) return { error: input.errors[0] ?? 'Enter a protein sequence.' } as const;
    if (gcMin > gcMax) return { error: 'Minimum GC must not exceed maximum GC.' } as const;
    try {
      const t0 = performance.now();
      const set = optimizeVariants(input.protein, {
        host, avoidMotifs: motifs, gcMin: gcMin / 100, gcMax: gcMax / 100, gcWindow, maxHomopolymer: hp, addStart, stop, openStart,
      }, count);
      return { set, ms: performance.now() - t0 } as const;
    } catch (e) { return { error: e instanceof Error ? e.message : 'Optimization failed.' } as const; }
  }, [input, host, motifs, gcMin, gcMax, gcWindow, hp, addStart, stop, openStart, count]);

  const variants: OptimizeResult[] = 'set' in run && run.set ? run.set.variants : [];
  const sel = variants[Math.min(picked, variants.length - 1)];
  const label = (i: number, v: OptimizeResult) => (i === 0 ? 'A · highest CAI' : `${String.fromCharCode(65 + i)} · usage-matched, seed ${v.report.seed}`);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (q ? NAMES.filter(n => n.toLowerCase().includes(q) || (SITE.get(n) ?? '').toLowerCase().includes(q)) : NAMES).slice(0, 80);
  }, [search]);

  const summary = () => {
    if (!sel) return '';
    const r = sel.report;
    return [`Codon optimization for ${hostLabel(host)}`, `Design ${label(picked, sel)}`, `Length ${r.length} nt, CAI ${r.cai.toFixed(3)}, GC ${pct(r.gc)}, GC3 ${pct(r.gc3)}`, sel.dna, '', scienceText(SCIENCE)].join('\n');
  };

  return (
    <ToolLayout
      icon="🧬"
      title="Codon Optimizer"
      blurb="Back-translate a protein into DNA tuned for an expression host, with sites to avoid, local GC limits and several variants to test."
      wide
      inputs={
        <div class="space-y-4">
          <section>
            <div class="flex items-center justify-between">
              <h2 class="font-semibold">Protein (or a CDS to re-optimize)</h2>
              <button type="button" class="text-sm text-accent-700 underline dark:text-accent-300" onClick={() => setRaw(EXAMPLE, { persist: false })}>Load example</button>
            </div>
            <textarea aria-label="Protein sequence" rows={7} spellcheck={false} value={raw} onInput={e => setRaw((e.target as HTMLTextAreaElement).value)} class={`${field} mt-1 font-mono text-xs`} placeholder="Paste a protein, FASTA, or an in-frame DNA CDS" />
            {input.fromDna && <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">DNA detected: translated in frame 1 ({input.protein.length} aa) and re-designed.</p>}
            {input.errors.map(m => <p key={m} role="alert" class="mt-1 text-sm text-rose-700 dark:text-rose-400">{m}</p>)}
            {input.protein && <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">{input.protein.length} residues</p>}
          </section>
          <section class="grid grid-cols-2 gap-2">
            <label class="col-span-2 text-sm font-medium">Expression host
              <select aria-label="Expression host" class={`${field} mt-1`} value={host} onChange={e => setHost((e.target as HTMLSelectElement).value as CodonHost)}>
                {[...new Set(CODON_HOSTS.map(h => h.group))].map(g => <optgroup key={g} label={g}>{CODON_HOSTS.filter(h => h.group === g).map(h => <option key={h.key} value={h.key}>{h.label}</option>)}</optgroup>)}
              </select>
              {hostInfo(host).note && <span class="mt-1 block text-xs font-normal text-amber-700 dark:text-amber-400">{hostInfo(host).note}</span>}
            </label>
            <label class="text-sm font-medium">Variants<input aria-label="Number of variants" type="number" min={1} max={8} class={`${field} mt-1`} value={count} onInput={e => setCount(Math.min(8, Math.max(1, Math.floor(Number((e.target as HTMLInputElement).value) || 1))))} /></label>
            <label class="text-sm font-medium">Stop codon
              <select aria-label="Stop codon" class={`${field} mt-1`} value={stop} onChange={e => setStop((e.target as HTMLSelectElement).value as typeof stop)}>
                <option value="host">Host-preferred</option><option value="TAA">TAA</option><option value="TGA">TGA</option><option value="TAG">TAG</option><option value="none">None</option>
              </select>
            </label>
            <label class="text-sm font-medium">GC window (nt)<input aria-label="GC window" type="number" min={20} max={300} class={`${field} mt-1`} value={gcWindow} onInput={e => setGcWindow(Math.min(300, Math.max(20, Math.floor(Number((e.target as HTMLInputElement).value) || 50))))} /></label>
            <label class="text-sm font-medium">Longest base run<input aria-label="Longest homopolymer" type="number" min={0} max={8} class={`${field} mt-1`} value={hp} onInput={e => { const n = Math.floor(Number((e.target as HTMLInputElement).value) || 0); setHp(n === 0 ? 0 : Math.min(8, Math.max(3, n))); }} /></label>
            <label class="text-sm font-medium">GC min %<input aria-label="GC minimum percent" type="number" min={0} max={100} class={`${field} mt-1`} value={gcMin} onInput={e => setGcMin(Math.min(100, Math.max(0, Number((e.target as HTMLInputElement).value) || 0)))} /></label>
            <label class="text-sm font-medium">GC max %<input aria-label="GC maximum percent" type="number" min={0} max={100} class={`${field} mt-1`} value={gcMax} onInput={e => setGcMax(Math.min(100, Math.max(0, Number((e.target as HTMLInputElement).value) || 0)))} /></label>
            <label class="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={addStart} onChange={e => setAddStart((e.target as HTMLInputElement).checked)} />Add Met at the start if missing</label>
            <label class="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={openStart} onChange={e => setOpenStart((e.target as HTMLInputElement).checked)} />Reduce base pairing in the first 48 nt</label>
          </section>
          <section>
            <h2 class="font-semibold">Sites to avoid <span class="text-xs font-normal text-slate-500 dark:text-slate-400">({avoid.length} enzymes)</span></h2>
            <div class="mt-1 flex gap-3 text-xs">
              <button type="button" class="underline text-accent-700 dark:text-accent-300" onClick={() => setAvoid(DEFAULT_ENZYME_NAMES)}>Common cloning</button>
              <button type="button" class="underline text-accent-700 dark:text-accent-300" onClick={() => setAvoid([])}>Clear</button>
            </div>
            <input aria-label="Search enzymes" type="search" value={search} placeholder="Search name or site" onInput={e => setSearch((e.target as HTMLInputElement).value)} class={`${field} mt-1`} />
            <ul class="mt-2 max-h-44 overflow-y-auto rounded-lg border border-slate-200 p-1 dark:border-slate-700" aria-label="Enzyme list">
              {shown.map(n => (
                <li key={n}><label class="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
                  <input type="checkbox" checked={avoid.includes(n)} onChange={() => setAvoid(cur => (cur.includes(n) ? cur.filter(x => x !== n) : [...cur, n]))} />
                  <span class="font-medium">{n}</span><span class="font-mono text-xs text-slate-500 dark:text-slate-400">{SITE.get(n)}</span>
                </label></li>
              ))}
            </ul>
            <label class="mt-2 block text-sm font-medium">Other motifs (DNA, IUPAC, 3-9 nt)
              <input aria-label="Other motifs" class={`${field} mt-1 font-mono`} value={extra} placeholder="e.g. AATAAA ATTTA" onInput={e => setExtra((e.target as HTMLInputElement).value)} />
            </label>
          </section>
        </div>
      }
      results={
        <div class="space-y-4">
          {'error' in run && <p role="alert" class="text-sm text-rose-700 dark:text-rose-400">{run.error}</p>}
          {sel && (
            <>
              <div role="tablist" aria-label="Variants" class="flex flex-wrap gap-2">
                {variants.map((v, i) => (
                  <button key={v.dna} role="tab" type="button" aria-selected={i === Math.min(picked, variants.length - 1)} onClick={() => setPicked(i)}
                    class={`rounded-lg px-3 py-1.5 text-sm ${i === Math.min(picked, variants.length - 1) ? 'bg-accent-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>{label(i, v)}</button>
                ))}
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-left text-sm" aria-label="Variant comparison">
                  <thead><tr class="border-b border-slate-200 dark:border-slate-700"><th class="py-1 pr-3">Design</th><th class="pr-3">CAI</th><th class="pr-3">GC</th><th class="pr-3">GC3</th><th class="pr-3">GC window range</th><th class="pr-3">Rare codons</th><th class="pr-3">Longest run</th><th class="pr-3">Sites left</th><th class="pr-3">Start pairs</th><th>Identity to A</th></tr></thead>
                  <tbody>
                    {variants.map((v, i) => (
                      <tr key={v.dna} class="border-b border-slate-100 dark:border-slate-800">
                        <td class="py-1 pr-3 font-medium">{String.fromCharCode(65 + i)}</td><td class="pr-3">{v.report.cai.toFixed(3)}</td><td class="pr-3">{pct(v.report.gc)}</td><td class="pr-3">{pct(v.report.gc3)}</td>
                        <td class="pr-3">{pct(v.report.gcWindowMin)}–{pct(v.report.gcWindowMax)}</td><td class="pr-3">{v.report.rareCodons}</td><td class="pr-3">{v.report.longestHomopolymer}</td>
                        <td class="pr-3">{v.report.motifHits.length}</td><td class="pr-3">{v.report.startPairs}</td><td>{i === 0 ? '—' : pct(identity(v.dna, variants[0]!.dna))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {[...input.warnings, ...sel.report.warnings].map(w => <p key={w} class="text-xs text-amber-700 dark:text-amber-400">Note: {w}</p>)}
              <div>
                <div class="flex items-center justify-between">
                  <h2 class="font-semibold">Design {String.fromCharCode(65 + Math.min(picked, variants.length - 1))} · {sel.dna.length} nt</h2>
                  <span class="flex gap-3 text-sm">
                    <button type="button" class="underline text-accent-700 dark:text-accent-300" onClick={() => navigator.clipboard?.writeText(sel.dna)}>Copy DNA</button>
                    <button type="button" class="underline text-accent-700 dark:text-accent-300" onClick={() => downloadText(fasta(`optimized_${host}_${String.fromCharCode(65 + picked)}`, sel.dna), `optimized_${host}.fasta`)}>FASTA</button>
                    <button type="button" class="underline text-accent-700 dark:text-accent-300" onClick={() => {
                      const name = `Optimized ${hostLabel(host).split(' (')[0]!} CDS`;
                      const id = newId();
                      const document = cdsDocument(name, sel.dna, newId());
                      void saveProject({ id, toolId: 'plasmid', name, version: 2, state: { schemaVersion: 2, document } }).then(() => navigate({ name: 'tool', toolId: 'plasmid', projectId: id }));
                    }}>Open in plasmid editor</button>
                    <button type="button" class="underline text-accent-700 dark:text-accent-300" onClick={() => downloadText(variants.map((v, i) => fasta(`optimized_${host}_${String.fromCharCode(65 + i)}`, v.dna)).join(''), `optimized_${host}_all.fasta`)}>All FASTA</button>
                  </span>
                </div>
                <textarea readOnly aria-label="Optimized DNA" rows={8} value={sel.dna} class={`${field} mt-1 select-all font-mono text-[11px]`} />
              </div>
              <p class="text-xs text-slate-500 dark:text-slate-400">Codon scores predict expression only in part. Clone two or three variants and compare them at the bench. Sequence-verify every clone.</p>
            </>
          )}
        </div>
      }
      actions={<ActionBar onCopy={summary} />}
      science={<SciencePanel science={SCIENCE} />}
    />
  );
}
