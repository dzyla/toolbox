import { useRef } from 'preact/hooks';
import type { PlasmidDocument } from '@/core/plasmid/model';
import { reverseComplementDocument, reverseComplementSeq, rotateOrigin, setTopology } from '@/core/plasmid/edit';
import type { DetectSets } from '@/core/plasmid/protein-features';
import { copyText } from './clipboard';
import type { Selection } from './selection';

const TRIGGER = 'cursor-pointer list-none rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium focus-visible:outline-2 dark:border-slate-600';
const PANEL = 'absolute right-0 z-40 mt-1 w-72 space-y-1 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-xl dark:border-slate-600 dark:bg-slate-800';
const ITEM = 'block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 focus-visible:outline-2 disabled:opacity-40 dark:hover:bg-slate-700';

function useMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  return { ref, close: () => { if (ref.current) ref.current.open = false; } };
}

/** Whole-plasmid operations that are one click away: reverse, set origin, topology, copy the whole sequence. */
export function PlasmidMenu({ document, caret, selection, onChange, onNotice }: {
  document: PlasmidDocument; caret: number; selection?: Selection;
  onChange: (next: PlasmidDocument, label: string) => void; onNotice: (message: string) => void;
}) {
  const { ref, close } = useMenu();
  const circular = document.topology === 'circular';
  const origin = selection && selection.start !== selection.end ? selection.start : caret;
  const act = (fn: () => void) => () => { try { fn(); } catch (cause) { onNotice(cause instanceof Error ? cause.message : 'That could not be done.'); } close(); };
  const copy = (text: string, what: string) => void copyText(text).then(ok => onNotice(ok ? `Copied ${what}.` : 'Copy was blocked by the browser.'));
  return <details ref={ref} class="relative">
    <summary class={TRIGGER}>Plasmid ▾</summary>
    <div class={PANEL} role="menu" aria-label="Plasmid operations">
      <button role="menuitem" class={ITEM} onClick={act(() => { onChange(reverseComplementDocument(document), 'Reverse-complement plasmid'); onNotice('Reversed the plasmid: sequence and every feature were flipped to the other strand.'); })}>Reverse-complement the whole plasmid</button>
      <button role="menuitem" class={ITEM} disabled={!circular || origin <= 0 || origin >= document.sequence.length} onClick={act(() => { onChange(rotateOrigin(document, origin), `Set origin at ${origin + 1}`); onNotice(`Origin moved: base ${origin + 1} is now base 1.`); })}>Set origin at {selection && selection.start !== selection.end ? 'selection start' : 'cursor'} (base {origin + 1})</button>
      <button role="menuitem" class={ITEM} onClick={act(() => { const t = circular ? 'linear' : 'circular'; onChange(setTopology(document, t), `Make ${t}`); onNotice(`Plasmid is now ${t}.`); })}>Make {circular ? 'linear' : 'circular'}</button>
      <hr class="my-1 border-slate-200 dark:border-slate-600" />
      <button role="menuitem" class={ITEM} onClick={act(() => copy(document.sequence, `${document.sequence.length.toLocaleString()} bp`))}>Copy whole sequence</button>
      <button role="menuitem" class={ITEM} onClick={act(() => copy(reverseComplementSeq(document.sequence), 'the reverse complement'))}>Copy whole reverse complement</button>
      <button role="menuitem" class={ITEM} onClick={act(() => copy(`>${document.name}\n${document.sequence.replace(/(.{70})/g, '$1\n').trim()}\n`, 'FASTA'))}>Copy as FASTA</button>
    </div>
  </details>;
}

/** Show or hide whole feature types on the maps and in the sequence view. */
export function ShowMenu({ counts, hidden, onToggle, onAll }: { counts: [string, number][]; hidden: Set<string>; onToggle: (type: string) => void; onAll: (show: boolean) => void }) {
  return <details class="relative">
    <summary class={TRIGGER}>Show ▾{hidden.size ? ` (${hidden.size} hidden)` : ''}</summary>
    <div class={PANEL} role="group" aria-label="Feature types to show">
      <div class="flex gap-3 pb-1 text-xs"><button class="underline" onClick={() => onAll(true)}>Show all</button><button class="underline" onClick={() => onAll(false)}>Hide all</button></div>
      {counts.length === 0 && <p class="text-xs text-slate-600 dark:text-slate-400">No features yet.</p>}
      <div class="max-h-64 overflow-auto">
        {counts.map(([type, n]) => <label key={type} class="flex items-center gap-2 rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-700"><input type="checkbox" checked={!hidden.has(type)} onChange={() => onToggle(type)} />{type}<span class="ml-auto text-xs text-slate-500 dark:text-slate-400">{n}</span></label>)}
      </div>
    </div>
  </details>;
}

const SET_LABELS: { key: keyof DetectSets; label: string; hint: string }[] = [
  { key: 'dna', label: 'DNA elements', hint: 'promoters, origins, resistance genes, primer sites' },
  { key: 'tags', label: 'Protein tags', hint: 'His, FLAG, HA, Myc, Strep, V5 …' },
  { key: 'large', label: 'Fusion partners & reporters', hint: 'GFP, mCherry, MBP, GST, SUMO …' },
  { key: 'sites', label: 'Cleavage & targeting sites', hint: 'furin, caspase, sortase, NLS, KDEL' },
  { key: 'topology', label: 'Signal peptide & TM candidates', hint: 'heuristic, off by default' },
];

/** Choose which kinds of feature automatic annotation looks for, then run it. */
export function DetectMenu({ sets, onSets, auto, onAuto, onRun }: { sets: DetectSets; onSets: (s: DetectSets) => void; auto: boolean; onAuto: (v: boolean) => void; onRun: () => void }) {
  const { ref, close } = useMenu();
  return <details ref={ref} class="relative">
    <summary class={TRIGGER}>Detect features ▾</summary>
    <div class={`${PANEL} w-80`} role="group" aria-label="Feature detection">
      <p class="text-xs text-slate-600 dark:text-slate-400">Find these kinds of feature (DNA elements, and protein features inside every open reading frame):</p>
      {SET_LABELS.map(s => <label key={s.key} class="flex items-start gap-2 rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-700"><input class="mt-1" type="checkbox" checked={sets[s.key]} onChange={e => onSets({ ...sets, [s.key]: e.currentTarget.checked })} /><span>{s.label}<span class="block text-xs text-slate-600 dark:text-slate-400">{s.hint}</span></span></label>)}
      <label class="flex items-center gap-2 px-2 pt-1"><input type="checkbox" checked={auto} onChange={e => onAuto(e.currentTarget.checked)} />Run automatically when I open a sequence</label>
      <button class="mt-2 w-full rounded-lg bg-blue-700 px-3 py-1.5 font-medium text-white" onClick={() => { onRun(); close(); }}>Detect now</button>
    </div>
  </details>;
}
