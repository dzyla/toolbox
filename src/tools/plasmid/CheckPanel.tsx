import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Annotation, PlasmidDocument } from '@/core/plasmid/model';
import { checkPlasmid, parseReads, variantLabel, type CheckReport, type Variant } from '@/core/plasmid/check';
import { copyText } from './clipboard';
import type { Selection } from './selection';

const BTN = 'rounded border border-slate-300 px-3 py-1.5 text-sm focus-visible:outline-2 disabled:opacity-40 dark:border-slate-600';
const TH = 'px-2 py-1 text-left text-xs font-semibold text-slate-600 dark:text-slate-300';
const TD = 'px-2 py-1 text-xs';

const VERDICT: Record<string, { text: string; cls: string }> = {
  verified: { text: '✔ verified', cls: 'text-emerald-800 dark:text-emerald-300' },
  variant: { text: '⚠ has variant', cls: 'text-red-800 dark:text-red-300' },
  partial: { text: '◐ partly covered', cls: 'text-amber-800 dark:text-amber-300' },
  uncovered: { text: '– not covered', cls: 'text-slate-600 dark:text-slate-400' },
};

function reportText(doc: PlasmidDocument, r: CheckReport): string {
  const real = r.variants.filter(v => !v.edgeOnly);
  return [
    `Plasmid check: ${doc.name} (${r.length.toLocaleString()} bp, ${doc.topology})`,
    `Reads aligned: ${r.reads.filter(x => x.aligned).length}/${r.reads.length}; coverage ${(r.coveredFraction * 100).toFixed(1)}%`,
    `Variants: ${real.length}${r.variants.length > real.length ? ` (+${r.variants.length - real.length} only at read ends)` : ''}`,
    ...real.map(v => `  ${variantLabel(v)} (${v.support} read${v.support === 1 ? '' : 's'})${v.effects.length ? ' → ' + v.effects.map(e => `${e.feature}: ${e.consequence}${e.detail ? ` ${e.detail}` : ''}`).join('; ') : ''}`),
    'Features:',
    ...r.features.map(f => `  ${f.name} (${f.type}) ${((f.covered / Math.max(1, f.length)) * 100).toFixed(0)}% covered, mean depth ${f.meanDepth.toFixed(1)}: ${VERDICT[f.verdict]!.text.replace(/^\S+ /, '')}`),
    r.gaps.length ? `Uncovered: ${r.gaps.slice(0, 10).map(g => `${g.start + 1}–${g.end}`).join(', ')}${r.gaps.length > 10 ? ', …' : ''}` : 'Uncovered: none',
  ].join('\n');
}

function CoverageStrip({ report, onPick }: { report: CheckReport; onPick: (start: number, end: number) => void }) {
  const W = 1000, H = 54, L = report.length;
  const bins = Math.min(250, L);
  const max = Math.max(1, ...report.depth);
  const bars = Array.from({ length: bins }, (_, b) => {
    const from = Math.floor((b * L) / bins), to = Math.max(from + 1, Math.floor(((b + 1) * L) / bins));
    let m = 0; for (let p = from; p < to; p++) m = Math.max(m, report.depth[p]!);
    return { x: (b * W) / bins, w: W / bins + 0.5, h: (m / max) * 34 };
  });
  const x = (p: number) => (p / L) * W;
  return <svg viewBox={`0 0 ${W} ${H}`} class="w-full" role="img" aria-label={`Read coverage along ${L.toLocaleString()} bp; peak depth ${max}`}
    onClick={e => { const r = e.currentTarget.getBoundingClientRect(); const p = Math.floor(((e.clientX - r.left) / r.width) * L); onPick(p, Math.min(L, p + 1)); }}>
    <rect x="0" y="0" width={W} height="40" fill="#f1f5f9" class="dark:fill-slate-800" />
    {bars.map((b, i) => b.h > 0 && <rect key={i} x={b.x} y={40 - b.h} width={b.w} height={b.h} fill="#0f766e" />)}
    {report.variants.filter(v => !v.edgeOnly).map(v => <rect key={`${v.kind}${v.pos}${v.alt}`} x={x(v.pos) - 1.5} y="0" width="3" height="46" fill="#dc2626"><title>{variantLabel(v)}</title></rect>)}
    <text x="0" y="52" font-size="10" class="fill-slate-600 dark:fill-slate-400">1</text>
    <text x={W} y="52" font-size="10" text-anchor="end" class="fill-slate-600 dark:fill-slate-400">{L.toLocaleString()} bp · red = variant · height = read depth</text>
  </svg>;
}

export function CheckPanel({ document, onSelect, onAdd }: { document: PlasmidDocument; onSelect: (s: Selection) => void; onAdd: (annotations: Annotation[], label: string) => void }) {
  const [text, setText] = useState('');
  const [report, setReport] = useState<CheckReport | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { setReport(null); }, [document.sequence]);
  const real = useMemo(() => report?.variants.filter(v => !v.edgeOnly) ?? [], [report]);

  const run = () => {
    const reads = parseReads(text);
    if (!reads.length) { setNote('Paste at least one read (FASTA or raw DNA, 20+ bases).'); setReport(null); return; }
    setNote('');
    setReport(checkPlasmid(document, reads));
  };
  const loadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const parts: string[] = [];
    for (const f of Array.from(files)) {
      if (/\.ab1$/i.test(f.name)) { setNote(`${f.name}: .ab1 trace files are not read here. Export the base calls as FASTA from your sequencing provider.`); continue; }
      const t = await f.text();
      parts.push(t.includes('>') ? t : `>${f.name.replace(/\.[^.]+$/, '')}\n${t}`);
    }
    if (parts.length) { setText(parts.join('\n')); setNote(`Loaded ${parts.length} file${parts.length > 1 ? 's' : ''}.`); }
  };
  const pick = (start: number, end: number) => onSelect({ start, end, source: 'analysis' });
  const pickVariant = (v: Variant) => pick(v.pos, v.pos + Math.max(1, v.ref.length));
  const annotateVariants = () => {
    const list: Annotation[] = real.map((v, i) => ({
      id: `variant-${v.kind}-${v.pos}-${i}-${Date.now()}`, name: v.kind === 'sub' ? `${v.ref}${v.pos + 1}${v.alt}` : v.kind === 'ins' ? `ins${v.pos + 1}` : `del${v.pos + 1}`,
      type: 'variation', location: { strand: 0, segments: [{ start: v.pos, end: Math.min(document.sequence.length, v.pos + Math.max(1, v.ref.length)) }] },
      qualifiers: { note: [`${variantLabel(v)} seen in ${v.support} read(s)${v.effects.length ? `; ${v.effects.map(e => `${e.feature} ${e.consequence}`).join(', ')}` : ''}`] }, color: '#dc2626', source: 'manual',
    }));
    onAdd(list, `Mark ${list.length} variant${list.length === 1 ? '' : 's'} from sequencing`);
  };

  const aligned = report?.reads.filter(r => r.aligned).length ?? 0;
  return <section aria-label="Check plasmid" class="space-y-4">
    <div>
      <h3 class="font-semibold">Check against sequencing</h3>
      <p class="text-xs text-slate-600 dark:text-slate-400">Paste Sanger or Nanopore reads (FASTA or raw DNA), or a full-length consensus. Reads are aligned here in the browser on both strands, across the origin, and compared with <strong>{document.name}</strong>. Nothing is uploaded.</p>
    </div>
    <label class="block text-xs">Sequencing reads
      <textarea aria-label="Sequencing reads" class="mt-1 w-full rounded border border-slate-300 bg-transparent p-2 font-mono text-xs dark:border-slate-600" rows={5} spellcheck={false} placeholder={'>read_F\nACGT…\n>read_R\nACGT…'} value={text} onInput={e => setText(e.currentTarget.value)} />
    </label>
    <div class="flex flex-wrap items-center gap-3">
      <button type="button" class={`${BTN} bg-blue-700 text-white`} onClick={run} disabled={!text.trim()}>Check plasmid</button>
      <label class="text-xs">Open read files <input type="file" multiple accept=".fasta,.fa,.fna,.txt,.seq,.ab1" class="ml-1 max-w-[16rem] text-xs" onChange={e => { void loadFiles(e.currentTarget.files); e.currentTarget.value = ''; }} /></label>
      {report && <button type="button" class={BTN} onClick={() => { setReport(null); setText(''); setNote(''); }}>Clear</button>}
    </div>
    {note && <p role="status" class="text-xs text-slate-700 dark:text-slate-300">{note}</p>}

    {report && <div class="space-y-4" data-testid="check-report">
      <p class="flex flex-wrap gap-x-4 gap-y-1 text-sm" role="status">
        <span><strong>{aligned}</strong>/{report.reads.length} reads aligned</span>
        <span><strong>{(report.coveredFraction * 100).toFixed(1)}%</strong> of the plasmid covered</span>
        <span class={real.length ? 'text-red-800 dark:text-red-300' : 'text-emerald-800 dark:text-emerald-300'}><strong>{real.length}</strong> variant{real.length === 1 ? '' : 's'}{report.variants.length > real.length ? ` (+${report.variants.length - real.length} at read ends only)` : ''}</span>
        <button type="button" class="underline" onClick={() => void copyText(reportText(document, report)).then(ok => setNote(ok ? 'Report copied.' : 'Copy was blocked by the browser.'))}>Copy report</button>
      </p>
      <CoverageStrip report={report} onPick={pick} />

      {report.variants.length > 0 && <div class="overflow-x-auto">
        <div class="mb-1 flex items-center justify-between"><h4 class="text-sm font-semibold">Variants</h4>{real.length > 0 && <button type="button" class={BTN} onClick={annotateVariants}>Mark variants on the map</button>}</div>
        <table class="w-full" aria-label="Variants"><thead><tr><th class={TH}>Position</th><th class={TH}>Change</th><th class={TH}>Reads</th><th class={TH}>Effect</th></tr></thead>
          <tbody>{report.variants.map(v => <tr key={`${v.kind}${v.pos}${v.ref}${v.alt}`} class={`border-t border-slate-200 dark:border-slate-700 ${v.edgeOnly ? 'opacity-60' : ''}`}>
            <td class={TD}><button type="button" class="font-mono underline" onClick={() => pickVariant(v)}>{v.pos + 1}</button></td>
            <td class={`${TD} font-mono`}>{variantLabel(v).replace(/^\d+(–\d+)? /, '')}</td>
            <td class={TD}>{v.edgeOnly ? 'read end only (likely a basecalling artefact)' : `${v.support} (${v.reads.join(', ')})`}</td>
            <td class={TD}>{v.effects.length ? v.effects.map(e => <div key={e.featureId}><strong>{e.feature}</strong>: {e.consequence}{e.detail ? ` · ${e.detail}` : ''}</div>) : 'intergenic / unannotated'}</td>
          </tr>)}</tbody></table>
      </div>}

      <div class="overflow-x-auto">
        <h4 class="mb-1 text-sm font-semibold">Features</h4>
        <table class="w-full" aria-label="Feature coverage"><thead><tr><th class={TH}>Feature</th><th class={TH}>Type</th><th class={TH}>Covered</th><th class={TH}>Mean depth</th><th class={TH}>Result</th></tr></thead>
          <tbody>{report.features.map(f => <tr key={f.id} class="border-t border-slate-200 dark:border-slate-700">
            <td class={TD}><button type="button" class="underline" onClick={() => pick(f.start, f.end)}>{f.name}</button></td>
            <td class={TD}>{f.type}</td>
            <td class={TD}>{((f.covered / Math.max(1, f.length)) * 100).toFixed(0)}%</td>
            <td class={TD}>{f.meanDepth.toFixed(1)}×</td>
            <td class={`${TD} font-medium ${VERDICT[f.verdict]!.cls}`}>{VERDICT[f.verdict]!.text}</td>
          </tr>)}</tbody></table>
      </div>

      {report.gaps.length > 0 && <p class="text-xs text-slate-700 dark:text-slate-300">Not covered by any read: {report.gaps.slice(0, 8).map((g, i) => <span key={g.start}>{i ? ', ' : ''}<button type="button" class="underline" onClick={() => pick(g.start, g.end)}>{(g.start + 1).toLocaleString()}–{g.end.toLocaleString()}</button></span>)}{report.gaps.length > 8 ? ', …' : ''}</p>}

      <div class="overflow-x-auto">
        <h4 class="mb-1 text-sm font-semibold">Reads</h4>
        <table class="w-full" aria-label="Reads"><thead><tr><th class={TH}>Read</th><th class={TH}>Length</th><th class={TH}>Strand</th><th class={TH}>Aligned to</th><th class={TH}>Identity</th><th class={TH}>Aligned part</th></tr></thead>
          <tbody>{report.reads.map((r, i) => <tr key={`${r.name}${i}`} class="border-t border-slate-200 dark:border-slate-700">
            <td class={TD}>{r.name}</td><td class={TD}>{r.readLength.toLocaleString()}</td>
            {r.aligned ? <>
              <td class={TD}>{r.strand === 1 ? 'forward' : 'reverse'}</td>
              <td class={TD}><button type="button" class="font-mono underline" onClick={() => pick(r.refStart % report.length, Math.min(report.length, (r.refStart % report.length) + (r.refEnd - r.refStart)))}>{((r.refStart % report.length) + 1).toLocaleString()}–{(((r.refEnd - 1) % report.length) + 1).toLocaleString()}</button></td>
              <td class={TD}>{(r.identity * 100).toFixed(2)}% ({r.mismatches} mismatch{r.mismatches === 1 ? '' : 'es'}, {r.insertions + r.deletions} indel base{r.insertions + r.deletions === 1 ? '' : 's'})</td>
              <td class={TD}>{(r.alignedFraction * 100).toFixed(0)}%</td>
            </> : <td class={TD} colSpan={4}>{r.reason}</td>}
          </tr>)}</tbody></table>
      </div>
    </div>}
  </section>;
}
