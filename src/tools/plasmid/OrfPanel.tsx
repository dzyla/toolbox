import { useState } from 'preact/hooks';
import type { DocumentOrf } from '@/core/plasmid/analysis';
import type { Annotation, PlasmidDocument } from '@/core/plasmid/model';
import { locationSequence } from '@/core/plasmid/coordinates';
import { copyText } from './clipboard';
import type { Selection } from './selection';

const BTN = 'rounded border border-slate-300 px-2 py-1 text-xs focus-visible:outline-2 disabled:opacity-40 dark:border-slate-600';
const TH = 'px-2 py-1 text-left text-xs font-semibold text-slate-600 dark:text-slate-300';
const TD = 'px-2 py-1 text-xs align-top';

/** Open reading frames with one-click select, copy protein, copy DNA and "add as CDS". */
export function OrfPanel({ document, orfs, onSelect, onAdd }: { document: PlasmidDocument; orfs: DocumentOrf[]; onSelect: (s: Selection) => void; onAdd: (a: Annotation[], label: string) => void }) {
  const [note, setNote] = useState('');
  const sorted = [...orfs].sort((a, b) => b.lengthAa - a.lengthAa);
  const copy = (text: string, what: string) => void copyText(text).then(ok => setNote(ok ? `Copied ${what}.` : 'Copy was blocked by the browser.'));
  const covered = (o: DocumentOrf) => document.annotations.some(a => a.type.toLowerCase() === 'cds' && a.location.strand === o.strand && a.location.segments.some(x => o.location.segments.some(y => x.start < y.end && y.start < x.end)));
  return <section aria-label="Open reading frames" class="space-y-3">
    <div><h3 class="font-semibold">Open reading frames</h3><p class="text-xs text-slate-600 dark:text-slate-400">ORFs of at least the size set above, both strands, across the origin. Longest first. The sequence view shows each ORF's protein along the DNA (View ▾ → Translate changes this); click an ORF here to jump to it.</p></div>
    {note && <p role="status" class="text-xs text-emerald-800 dark:text-emerald-300">{note}</p>}
    {sorted.length === 0 ? <p class="text-sm text-slate-600 dark:text-slate-400">No ORFs at this size. Lower the minimum ORF size.</p> : <div class="overflow-x-auto"><table class="w-full" aria-label="ORFs">
      <thead><tr><th class={TH}>Location</th><th class={TH}>Strand</th><th class={TH}>Length</th><th class={TH}>Protein</th><th class={TH}>Actions</th></tr></thead>
      <tbody>{sorted.map(o => <tr key={o.id} class="border-t border-slate-200 dark:border-slate-700">
        <td class={TD}><button class="font-mono underline" onClick={() => onSelect({ start: o.start, end: o.end, source: 'analysis', annotationId: o.id })}>{o.start + 1}–{o.end}</button></td>
        <td class={TD}>{o.strand === 1 ? 'forward' : 'reverse'} · frame {o.frame > 0 ? '+' : ''}{o.frame}</td>
        <td class={TD}>{o.lengthAa} aa · {o.lengthBp} bp{!o.completeStart || !o.completeStop ? ` (${!o.completeStart ? 'no start' : ''}${!o.completeStart && !o.completeStop ? ', ' : ''}${!o.completeStop ? 'no stop' : ''})` : ''}</td>
        <td class={`${TD} max-w-[18rem] break-all font-mono`}>{o.protein.slice(0, 40)}{o.protein.length > 40 ? '…' : ''}</td>
        <td class={TD}><div class="flex flex-wrap gap-1">
          <button class={BTN} onClick={() => copy(o.protein.replace(/\*$/, ''), `${o.lengthAa} aa protein`)}>Copy protein</button>
          <button class={BTN} onClick={() => { try { copy(locationSequence(document.sequence, o.location), `${o.lengthBp} bp CDS`); } catch { setNote('Could not read this ORF.'); } }}>Copy DNA</button>
          <button class={BTN} disabled={covered(o)} title={covered(o) ? 'Already annotated as a CDS' : ''} onClick={() => onAdd([{ id: `cds-${o.id}-${Date.now()}`, name: `ORF ${o.lengthAa} aa`, type: 'CDS', location: o.location, qualifiers: { translation: [o.protein.replace(/\*$/, '')] }, color: '#2563eb', source: 'manual' }], `Annotate ORF ${o.start + 1}–${o.end} as CDS`)}>Add as CDS</button>
        </div></td>
      </tr>)}</tbody></table></div>}
  </section>;
}
