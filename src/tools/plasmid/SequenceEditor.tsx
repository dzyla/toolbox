import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PlasmidDocument } from '@/core/plasmid/model';
import { groupSites } from '@/core/plasmid/enzymes';
import type { DocumentOrf, DocumentRestrictionSite } from '@/core/plasmid/analysis';
import type { Annotation } from '@/core/plasmid/model';
import { COPY_LABELS, copyPayload, copyText, readClipboardText, type CopyKind } from './clipboard';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { barColors } from './colors';
import { translateDNA as translateDna } from '@/core/plasmid';
import { reverseComplementSeq } from '@/core/plasmid/edit';
import { complement, gcContent } from '@/core/nucleic/sequence';
import { tmBasic, tmWallace } from '@/core/nucleic/tm';
import type { Selection } from './selection';
import { LINE, annotationFrame, buildRows, findQuery, frameCodons, orfCodons, rowAtOffset, rowHeight, type Frame } from './sequence-layout';

export interface SequenceEditorProps {
  document: PlasmidDocument;
  selection?: Selection;
  onSelect: (selection: Selection) => void;
  onClear: () => void;
  /** Returns false when the edit was refused (the caller shows why). */
  onEdit: (edit: { start: number; end: number; insert: string; label: string }) => boolean;
  onUndo: () => void;
  onRedo: () => void;
  sites: DocumentRestrictionSite[];
  onCaret?: (position: number) => void;
  orfs?: DocumentOrf[];
  onReverseComplement?: (start: number, end: number) => void;
  onAddFeature?: (feature: { name: string; type: string; start: number; end: number; strand: 1 | -1 | 0 }) => void;
}

type TranslateMode = 'off' | 'selected' | 'orfs' | Frame;
const GUTTER = 64;
const FONT = 13;
const BASE_KEYS = /^[acgtnrykmswbdhv]$/i;
const BTN = 'rounded border border-slate-300 px-2 py-1 text-xs focus-visible:outline-2 disabled:opacity-40 dark:border-slate-600';

function ranges(sel: { start: number; end: number } | undefined, L: number, circular: boolean) {
  if (!sel || sel.start === sel.end) return [] as { start: number; end: number }[];
  if (sel.start < sel.end) return [{ start: sel.start, end: sel.end }];
  return circular ? [{ start: sel.start, end: L }, { start: 0, end: sel.end }] : [{ start: sel.end, end: sel.start }];
}

export function SequenceEditor({ document, selection, onSelect, onClear, onEdit, onUndo, onRedo, sites, onCaret, orfs = [], onReverseComplement, onAddFeature }: SequenceEditorProps) {
  const L = document.sequence.length;
  const circular = document.topology === 'circular';
  const viewport = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const findBox = useRef<HTMLInputElement>(null);
  const gotoBox = useRef<HTMLInputElement>(null);
  const lastPointer = useRef({ x: 0, y: 0 });
  const autoScroll = useRef<ReturnType<typeof setInterval>>();
  const probe = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const dragAnchor = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const [chW, setChW] = useState(7.8);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [editable, setEditable] = useState(false);
  const [rowMode, setRowMode] = useState<'auto' | number>('auto');
  const [mode, setMode] = useState<TranslateMode>('orfs');
  const [showComplement, setShowComplement] = useState(true);
  const [anchor, setAnchor] = useState(0);
  const [caret, setCaret] = useState(0);
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const [goto, setGoto] = useState('1');
  const [hint, setHint] = useState('');
  const [toast, setToast] = useState('');
  const [naming, setNaming] = useState(false);
  const [featName, setFeatName] = useState('');
  const [featType, setFeatType] = useState('misc_feature');
  const [showOrfs, setShowOrfs] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[]; label: string } | null>(null);

  useLayoutEffect(() => {
    const el = viewport.current;
    const measure = () => {
      const w = probe.current?.getBoundingClientRect().width ?? 0;
      if (w > 0) setChW(w / 10);
      setWidth(el?.clientWidth ?? 0);
      setHeight(el?.clientHeight ?? 0);
    };
    measure();
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A selection made elsewhere (map, table) moves the caret and scrolls into view.
  useEffect(() => {
    if (selection && selection.source !== 'sequence' && selection.start !== selection.end) {
      setAnchor(selection.start); setCaret(selection.end);
      scrollToPos(selection.start);
    }
  }, [selection?.start, selection?.end, selection?.source]);
  useEffect(() => { setAnchor(a => Math.min(a, L)); setCaret(c => Math.min(c, L)); }, [L]);

  useEffect(() => { onCaret?.(caret); }, [caret]);

  const perRow = rowMode === 'auto' ? Math.max(20, Math.floor((((width || 900) - GUTTER - 120) / chW) / 10) * 10) : rowMode;

  const frame: Frame | null = useMemo(() => {
    if (mode === 'off' || mode === 'orfs') return null;
    if (mode !== 'selected') return mode;
    const a = document.annotations.find(x => x.id === selection?.annotationId);
    return (a && annotationFrame(a, L)) || 1;
  }, [mode, selection?.annotationId, document.annotations, L]);
  const codons = useMemo(() => (frame ? frameCodons(document.sequence, frame) : mode === 'orfs' ? orfCodons(orfs, L) : []), [document.sequence, frame, mode, orfs, L]);
  const showTrans = !!frame || (mode === 'orfs' && orfs.length > 0);
  const groups = useMemo(() => groupSites(sites), [sites]);
  const cuts = useMemo(() => groups.map(g => ({ position: g.cutPosition, text: g.names.slice(0, 2).join('/'), bold: g.cutCount === 1, start: g.start, end: g.end })), [groups]);
  const layoutAnnotations = useMemo<Annotation[]>(() => (showOrfs || mode === 'orfs' ? [...document.annotations, ...orfs.map(o => ({ id: o.id, name: `ORF ${o.lengthAa} aa ${o.strand === 1 ? '→' : '←'}`, type: 'ORF', color: '#14b8a6', location: o.location, qualifiers: {}, source: 'detected' as const }))] : document.annotations), [document.annotations, orfs, showOrfs, mode]);
  const rows = useMemo(() => buildRows({ length: L, perRow, annotations: layoutAnnotations, cuts, codons }), [L, perRow, layoutAnnotations, cuts, codons]);
  const heights = useMemo(() => rows.map(r => rowHeight(r, showComplement, showTrans)), [rows, showComplement, showTrans]);
  const tops = useMemo(() => heights.reduce<number[]>((acc, _h, i) => (i ? [...acc, acc[i - 1]! + heights[i - 1]!] : [0]), []), [heights]);
  const total = (tops[tops.length - 1] ?? 0) + (heights[heights.length - 1] ?? 0);
  const comp = useMemo(() => (showComplement ? complement(document.sequence) : ''), [document.sequence, showComplement]);
  const hits = useMemo(() => findQuery(document.sequence, query, circular), [document.sequence, query, circular]);

  const vh = height || 600;
  const first = rowAtOffset(tops, Math.max(0, scrollTop - 200));
  const last = rowAtOffset(tops, scrollTop + vh + 200);

  const sel = selection && selection.start !== selection.end ? selection : undefined;
  const selStart = sel ? sel.start : Math.min(anchor, caret);
  const selEnd = sel ? sel.end : Math.max(anchor, caret);
  const hasRange = !!sel || anchor !== caret;
  const selOrf = sel?.annotationId ? orfs.find(o => o.id === sel.annotationId) : undefined;
  const lo = sel && sel.start > sel.end ? sel.start : Math.min(selStart, selEnd);
  const hi = sel && sel.start > sel.end ? sel.end : Math.max(selStart, selEnd);
  const selected = ranges(hasRange ? { start: lo, end: hi } : undefined, L, circular);
  const selText = hasRange && lo <= hi ? document.sequence.slice(lo, hi) : hasRange ? document.sequence.slice(lo) + document.sequence.slice(0, hi) : '';

  function scrollToPos(pos: number) {
    const el = viewport.current;
    if (!el || !rows.length) return;
    const r = Math.min(rows.length - 1, Math.floor(Math.min(pos, L - 1) / perRow));
    const top = tops[r]!;
    if (top < el.scrollTop + 8 || top + heights[r]! > el.scrollTop + (el.clientHeight || 600)) {
      el.scrollTop = Math.max(0, top - 24);
      setScrollTop(el.scrollTop);
    }
  }

  function setRange(a: number, f: number) {
    setAnchor(a); setCaret(f);
    if (a === f) onClear(); else onSelect({ start: Math.min(a, f), end: Math.max(a, f), source: 'sequence' });
  }

  function posFromPointer(event: { clientX: number; clientY: number }) {
    const el = viewport.current!;
    const rect = el.getBoundingClientRect();
    const y = event.clientY - rect.top + el.scrollTop;
    const r = rowAtOffset(tops, y);
    const row = rows[r]!;
    const x = event.clientX - rect.left + el.scrollLeft - GUTTER;
    const col = Math.max(0, Math.min(row.end - row.start, Math.round(x / chW)));
    return row.start + col;
  }

  const focusInput = () => input.current?.focus({ preventScroll: true });

  function onPointerDown(event: JSX.TargetedPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    focusInput();
    {
      const el = viewport.current!;
      const rect = el.getBoundingClientRect();
      const y = event.clientY - rect.top + el.scrollTop;
      const r = rowAtOffset(tops, y);
      const row = rows[r];
      if (showTrans && row && mode === 'orfs') {
        const transTop = tops[r]! + LINE * (1 + row.labelLevels + (showComplement ? 2 : 1));
        if (y >= transTop && y < transTop + LINE) {
          const pos = Math.min(L - 1, Math.max(0, posFromPointer(event) - 1));
          const orf = orfs.filter(o => o.location.segments.some(sg => pos >= sg.start && pos < sg.end)).sort((a, b) => b.lengthAa - a.lengthAa)[0];
          if (orf) {
            const segs = orf.location.segments;
            onSelect({ start: segs[0]!.start, end: segs[segs.length - 1]!.end, source: 'sequence', annotationId: orf.id });
            setAnchor(segs[0]!.start); setCaret(segs[segs.length - 1]!.end);
            say(`ORF selected: ${orf.lengthAa} aa on the ${orf.strand === 1 ? 'forward' : 'reverse'} strand. Ctrl+Shift+P or "Copy protein" copies it.`);
            return;
          }
        }
      }
    }
    const bar = (event.target as HTMLElement).closest<HTMLElement>('[data-annotation-id]');
    if (bar) {
      const a = layoutAnnotations.find(x => x.id === bar.dataset.annotationId);
      if (a) {
        const segs = a.location.segments;
        onSelect({ start: segs[0]!.start, end: segs[segs.length - 1]!.end, source: 'sequence', annotationId: a.id });
        setAnchor(segs[0]!.start); setCaret(segs[segs.length - 1]!.end);
        return;
      }
    }
    const pos = posFromPointer(event);
    dragging.current = true;
    lastPointer.current = { x: event.clientX, y: event.clientY };
    clearInterval(autoScroll.current);
    // While the button is down near the top or bottom edge, keep scrolling so a selection can span many rows.
    autoScroll.current = setInterval(() => {
      const el = viewport.current;
      if (!el || !dragging.current) return;
      const rect = el.getBoundingClientRect();
      const { x, y } = lastPointer.current;
      const speed = y < rect.top + 32 ? -Math.min(40, rect.top + 32 - y) : y > rect.bottom - 32 ? Math.min(40, y - (rect.bottom - 32)) : 0;
      if (!speed) return;
      el.scrollTop += speed;
      setScrollTop(el.scrollTop);
      setRange(dragAnchor.current, posFromPointer({ clientX: x, clientY: y }));
    }, 40);
    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* not capturable */ }
    dragAnchor.current = event.shiftKey ? anchor : pos;
    setRange(dragAnchor.current, pos);
  }
  function onPointerMove(event: JSX.TargetedPointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    lastPointer.current = { x: event.clientX, y: event.clientY };
    setRange(dragAnchor.current, posFromPointer(event));
  }
  const endDrag = () => { dragging.current = false; clearInterval(autoScroll.current); focusInput(); };
  useEffect(() => () => clearInterval(autoScroll.current), []);

  /** The smallest feature covering a base. */
  function featureAt(pos: number): Annotation | undefined {
    return document.annotations
      .filter(a => a.location.segments.some(sg => pos >= sg.start && pos < sg.end))
      .sort((x, y) => span(x) - span(y))[0];
  }
  const span = (a: Annotation) => a.location.segments.reduce((n, sg) => n + sg.end - sg.start, 0);

  function onDoubleClick(event: JSX.TargetedMouseEvent<HTMLDivElement>) {
    const label = (event.target as HTMLElement).closest<HTMLElement>('[data-cut-start]');
    if (label) { setRange(Number(label.dataset.cutStart), Number(label.dataset.cutEnd)); return; }
    const pos = Math.min(L - 1, posFromPointer(event));
    const f = featureAt(pos);
    if (f) {
      const segs = f.location.segments;
      onSelect({ start: segs[0]!.start, end: segs[segs.length - 1]!.end, source: 'sequence', annotationId: f.id });
      setAnchor(segs[0]!.start); setCaret(segs[segs.length - 1]!.end);
    } else {
      const rowStart = Math.floor(pos / perRow) * perRow;
      setRange(rowStart, Math.min(L, rowStart + perRow));
    }
  }

  function say(message: string) {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2600);
  }
  /** Protein for the selection: the ORF or feature's own reading frame if one is selected, else the frame on display, else +1. */
  function selectedProtein(): string {
    const orf = sel?.annotationId ? orfs.find(o => o.id === sel.annotationId) : undefined;
    if (orf) return orf.protein.replace(/\*$/, '');
    const f = sel?.annotationId ? document.annotations.find(a => a.id === sel.annotationId) : undefined;
    if (f) {
      const dna = f.location.segments.map(x => document.sequence.slice(x.start, x.end)).join('');
      return translateDna(f.location.strand === -1 ? reverseComplementSeq(dna) : dna).replace(/\*$/, '');
    }
    const fr: Frame = frame ?? 1;
    return frameCodons(document.sequence, fr).filter(c => c.pos >= lo && c.pos + 3 <= (hi || L)).map(c => c.aa).join('').replace(/\*$/, '');
  }
  async function doCopy(kind: CopyKind) {
    if (!hasRange) { say('Select some sequence first.'); return; }
    try {
      const f = sel?.annotationId ? document.annotations.find(a => a.id === sel.annotationId) : undefined;
      if (kind === 'protein') {
        const aa = selectedProtein();
        if (!aa) throw new Error('Select at least 3 bases to translate.');
        say((await copyText(aa)) ? `Copied ${aa.replace(/\*$/, '').length.toLocaleString()} aa protein` : 'Copy was blocked by the browser.');
        return;
      }
      const { text, message } = copyPayload(kind, selText, { name: document.name, start: lo, end: hi || L, strand: f?.location.strand });
      say((await copyText(text)) ? message : 'Copy was blocked by the browser. Select the sequence in the box below the map and press Ctrl+C.');
    } catch (cause) { say(cause instanceof Error ? cause.message : 'Nothing to copy.'); }
  }

  function edit(start: number, end: number, insert: string, label: string): boolean {
    if (!editable) { setHint('Editing is locked. Press "Unlock editing" to change the sequence.'); return false; }
    const ok = onEdit({ start, end, insert, label });
    if (ok) { const c = start + insert.length; setAnchor(c); setCaret(c); setHint(''); onClear(); }
    return ok;
  }

  function onKeyDown(event: JSX.TargetedKeyboardEvent<HTMLTextAreaElement>) {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    if (mod) {
      const k = key.toLowerCase();
      if (k === 'a') { event.preventDefault(); setRange(0, L); }
      else if (k === 'c' && event.shiftKey) { event.preventDefault(); void doCopy('reverse-complement'); }
      else if (k === 'p' && event.shiftKey) { event.preventDefault(); void doCopy('protein'); }
      else if (k === 'f') { event.preventDefault(); findBox.current?.focus(); findBox.current?.select(); }
      else if (k === 'g') { event.preventDefault(); gotoBox.current?.focus(); gotoBox.current?.select(); }
      else if (k === 'z') { event.preventDefault(); if (event.shiftKey) onRedo(); else onUndo(); }
      else if (k === 'y') { event.preventDefault(); onRedo(); }
      return;
    }
    const move = (to: number) => {
      event.preventDefault();
      const t = Math.max(0, Math.min(L, to));
      if (event.shiftKey) setRange(anchor, t); else setRange(t, t);
      scrollToPos(t);
    };
    if (key === 'ArrowLeft') return move(hasRange && !event.shiftKey ? lo : caret - 1);
    if (key === 'ArrowRight') return move(hasRange && !event.shiftKey ? hi : caret + 1);
    if (key === 'ArrowUp') return move(caret - perRow);
    if (key === 'ArrowDown') return move(caret + perRow);
    if (key === 'Home') return move(event.ctrlKey ? 0 : Math.floor(caret / perRow) * perRow);
    if (key === 'End') return move(event.ctrlKey ? L : Math.min(L, (Math.floor(caret / perRow) + 1) * perRow));
    if (key === 'Escape') { setRange(caret, caret); return; }
    if (key === 'Backspace' || key === 'Delete') {
      event.preventDefault();
      if (hasRange) edit(lo, hi, '', 'Delete selection');
      else if (key === 'Backspace' && caret > 0) { if (edit(caret - 1, caret, '', 'Delete base')) { setAnchor(caret - 1); setCaret(caret - 1); } }
      else if (key === 'Delete' && caret < L) edit(caret, caret + 1, '', 'Delete base');
      return;
    }
    if (key.length === 1 && BASE_KEYS.test(key)) {
      event.preventDefault();
      if (hasRange) edit(lo, hi, key.toUpperCase(), 'Type base'); else edit(caret, caret, key.toUpperCase(), 'Type base');
    }
  }

  function pasteText(text: string) {
    if (!text.trim()) return;
    try {
      if (hasRange ? edit(lo, hi, text, 'Paste over selection') : edit(caret, caret, text, 'Paste')) say('Pasted');
    } catch (cause) { setHint(cause instanceof Error ? cause.message : 'That is not DNA.'); }
  }
  function onPaste(event: ClipboardEvent) {
    event.preventDefault();
    pasteText(event.clipboardData?.getData('text/plain') ?? '');
  }
  function onCopy(event: ClipboardEvent) {
    if (!selText) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', selText);
    say(`Copied ${selText.length.toLocaleString()} bp`);
  }
  function onCut(event: ClipboardEvent) {
    if (!selText) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', selText);
    if (edit(lo, hi, '', 'Cut selection')) say(`Cut ${selText.length.toLocaleString()} bp`);
  }

  function openMenu(event: JSX.TargetedMouseEvent<HTMLDivElement>) {
    event.preventDefault();
    focusInput();
    const pos = posFromPointer(event);
    const inside = hasRange && (lo <= hi ? pos >= lo && pos <= hi : pos >= lo || pos <= hi);
    if (!inside) setRange(pos, pos);
    const f = featureAt(Math.min(L - 1, pos));
    const items: MenuItem[] = [
      ...(['dna', 'reverse-complement', 'complement', 'fasta', 'protein'] as CopyKind[]).map(kind => ({ label: COPY_LABELS[kind], hint: kind === 'dna' ? 'Ctrl+C' : kind === 'reverse-complement' ? 'Ctrl+Shift+C' : undefined, disabled: !inside && !hasRange, onSelect: () => void doCopy(kind) })),
      { separator: true, label: 's1', onSelect: () => {} },
      { label: 'Cut', hint: 'Ctrl+X', disabled: !editable || !(inside || hasRange), onSelect: () => { if (edit(lo, hi, '', 'Cut selection')) { void copyText(selText); say(`Cut ${selText.length.toLocaleString()} bp`); } } },
      { label: 'Paste', hint: 'Ctrl+V', disabled: !editable, onSelect: () => void readClipboardText().then(t => (t ? pasteText(t) : say('Press Ctrl+V to paste; the browser did not allow reading the clipboard.'))) },
      { label: 'Delete', hint: 'Del', disabled: !editable || !(inside || hasRange), onSelect: () => void edit(lo, hi, '', 'Delete selection') },
      ...(onReverseComplement ? [{ label: 'Reverse-complement selection', disabled: !editable || !(inside || hasRange), onSelect: () => onReverseComplement(lo, hi) }] : []),
      { separator: true, label: 's2', onSelect: () => {} },
      ...(f ? [{ label: `Select feature "${f.name}"`, onSelect: () => { const segs = f.location.segments; onSelect({ start: segs[0]!.start, end: segs[segs.length - 1]!.end, source: 'sequence', annotationId: f.id }); setAnchor(segs[0]!.start); setCaret(segs[segs.length - 1]!.end); } }] : []),
      { label: 'Select all', hint: 'Ctrl+A', onSelect: () => setRange(0, L) },
    ];
    setMenu({ x: event.clientX, y: event.clientY, items, label: 'Sequence actions' });
  }

  function jump(index: number) {
    if (!hits.length) return;
    const i = ((index % hits.length) + hits.length) % hits.length;
    setHit(i);
    const h = hits[i]!;
    setRange(h.start, h.end);
    scrollToPos(h.start);
  }

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.value = selText;
    if (selText && globalThis.document?.activeElement === el) el.select();
  }, [selText]);

  const onHit = hits[hit] && sel && sel.start === hits[hit]!.start && sel.end === hits[hit]!.end;
  const nextHit = () => jump(onHit ? hit + 1 : hit);
  const prevHit = () => jump(onHit ? hit - 1 : hit);
  const selTm = selText.length >= 8 && selText.length <= 80 && /^[ACGT]+$/.test(selText) ? (selText.length >= 14 ? tmBasic(selText).tm : tmWallace(selText).tm) : null;
  const caretOnRow = (i: number) => !hasRange && rows.length > 0 && (caret === L ? i === rows.length - 1 : caret >= rows[i]!.start && caret < rows[i]!.end);

  const copyItems = (): MenuItem[] => (['dna', 'reverse-complement', 'complement', 'fasta', 'protein', 'genbank-range'] as CopyKind[]).map(kind => ({ label: COPY_LABELS[kind], hint: kind === 'dna' ? 'Ctrl+C' : kind === 'reverse-complement' ? 'Ctrl+Shift+C' : undefined, disabled: !hasRange, onSelect: () => void doCopy(kind) }));

  return <section aria-label="Sequence editor" class="space-y-2">
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" aria-pressed={editable} class={`${BTN} ${editable ? 'bg-amber-100 dark:bg-amber-900' : ''}`} onClick={() => { setEditable(v => !v); setHint(''); focusInput(); }}>{editable ? 'Lock editing' : 'Unlock editing'}</button>
      <button type="button" class={`${BTN} font-medium`} aria-haspopup="menu" disabled={!hasRange} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, items: copyItems(), label: 'Copy options' }); }}>Copy ▾</button>
      <span class="flex items-center gap-1 text-xs">
        <input ref={findBox} aria-label="Find sequence" type="search" placeholder="Find (Ctrl+F)" class={`${BTN} w-36`} value={query} onInput={e => { setQuery(e.currentTarget.value); setHit(0); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.shiftKey ? prevHit : nextHit)(); } }} />
        <button type="button" class={BTN} disabled={!hits.length} onClick={prevHit} aria-label="Previous match">‹</button>
        <button type="button" class={BTN} disabled={!hits.length} onClick={nextHit} aria-label="Next match">›</button>
        <span aria-live="polite">{query.trim().length >= 2 ? `${hits.length} match${hits.length === 1 ? '' : 'es'}` : ''}</span>
      </span>
      <details class="relative text-xs">
        <summary class={`${BTN} cursor-pointer list-none`}>View ▾</summary>
        <div class="fixed left-2 z-30 mt-1 max-h-[80vh] w-64 max-w-[92vw] space-y-2 overflow-auto sm:absolute sm:left-0 rounded-lg border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-600 dark:bg-slate-800">
          <label class="block">Translate <select aria-label="Translation display" class={`${BTN} w-full`} value={String(mode)} onChange={e => { const v = e.currentTarget.value; setMode(v === 'off' || v === 'selected' || v === 'orfs' ? v : (Number(v) as Frame)); }}>
            <option value="orfs">Protein of every ORF</option><option value="selected">Selected feature (else frame +1)</option><option value="off">Hidden</option>
            {[1, 2, 3, -1, -2, -3].map(f => <option key={f} value={f}>{f > 0 ? `Frame +${f}` : `Frame ${f}`}</option>)}
          </select></label>
          <label class="block">Bases per row <select aria-label="Bases per row" class={`${BTN} w-full`} value={String(rowMode)} onChange={e => setRowMode(e.currentTarget.value === 'auto' ? 'auto' : Number(e.currentTarget.value))}>
            <option value="auto">Fit width</option>{[30, 60, 90, 120].map(n => <option key={n} value={n}>{n}</option>)}
          </select></label>
          <label class="flex items-center gap-2"><input type="checkbox" checked={showComplement} onChange={e => setShowComplement(e.currentTarget.checked)} />Complement strand</label>
          <label class="flex items-center gap-2"><input type="checkbox" checked={showOrfs} onChange={e => setShowOrfs(e.currentTarget.checked)} />Show ORFs ({orfs.length})</label>
          <form class="flex items-center gap-1" onSubmit={e => { e.preventDefault(); const v = Number(goto); if (Number.isInteger(v) && v >= 1 && v <= L) { setRange(v - 1, v - 1); scrollToPos(v - 1); focusInput(); } }}>
            <label>Go to (Ctrl+G) <input ref={gotoBox} aria-label="Go to coordinate" type="number" min={1} max={L} class={`${BTN} w-20`} value={goto} onInput={e => setGoto(e.currentTarget.value)} /></label><button type="submit" class={BTN}>Go</button>
          </form>
        </div>
      </details>
    </div>
    <p class="flex h-6 items-center gap-2 text-xs text-slate-600 dark:text-slate-400" aria-live="polite" data-testid="sequence-status">
      <span class="min-w-0 flex-1 truncate">
      {hasRange ? `${selText.length.toLocaleString()} bp selected (${lo + 1}–${hi || L})${selText && /^[ACGTRYSWKMBDHVN]+$/.test(selText) ? ` · ${(gcContent(selText) * 100).toFixed(1)}% GC` : ''}${selTm ? ` · Tm ${selTm.toFixed(1)} °C` : ''}` : `Caret before base ${caret + 1} of ${L.toLocaleString()}`}
      {frame ? ` · translating frame ${frame > 0 ? '+' : ''}${frame}` : showTrans ? ` · protein shown for ${orfs.length} ORF${orfs.length === 1 ? '' : 's'}` : ''}
      {editable ? ' · editing unlocked' : ' · editing locked'}
</span>
      {toast && <strong class="flex-none rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100" role="status" data-testid="copy-toast">{toast}</strong>}
    </p>
    <div class="h-[2.75rem]">
    {!hasRange && <p class="flex h-[2.75rem] items-center rounded-lg border border-dashed border-slate-300 px-3 text-xs text-slate-600 dark:border-slate-600 dark:text-slate-400" data-testid="selection-hint">Select bases to copy, translate or annotate them. Click the amino-acid row to select a whole ORF.</p>}
    {hasRange && <div role="toolbar" aria-label="Selection actions" data-testid="selection-bar" class="flex h-[2.75rem] flex-nowrap items-center gap-2 overflow-x-auto whitespace-nowrap rounded-lg border border-accent-500/40 bg-sky-50 px-2 text-xs dark:bg-slate-800">
      <strong>{selText.length.toLocaleString()} bp</strong>
      <button type="button" class={BTN} onClick={() => void doCopy('dna')}>Copy</button>
      <button type="button" class={BTN} onClick={() => void doCopy('reverse-complement')}>Copy rev. comp.</button>
      <button type="button" class={BTN} onClick={() => void doCopy('protein')}>{selOrf ? `Copy protein (${selOrf.lengthAa} aa)` : 'Copy translation'}</button>
      {onReverseComplement && <button type="button" class={BTN} disabled={!editable} title={editable ? '' : 'Unlock editing first'} onClick={() => onReverseComplement(lo, hi)}>Reverse-complement</button>}
      <button type="button" class={BTN} disabled={!editable} title={editable ? '' : 'Unlock editing first'} onClick={() => void edit(lo, hi, '', 'Delete selection')}>Delete</button>
      {onAddFeature && !naming && <button type="button" class={`${BTN} font-medium`} onClick={() => { setNaming(true); setFeatName(''); }}>Add feature…</button>}
      {onAddFeature && naming && <form class="flex items-center gap-1" onSubmit={e => { e.preventDefault(); if (!featName.trim()) return; const f = sel?.annotationId ? document.annotations.find(a => a.id === sel.annotationId) : undefined; onAddFeature({ name: featName.trim(), type: featType, start: lo, end: hi || L, strand: f?.location.strand ?? 0 }); setNaming(false); say('Feature added'); }}>
        <input aria-label="Feature name" autoFocus class={`${BTN} w-32`} placeholder="Feature name" value={featName} onInput={e => setFeatName(e.currentTarget.value)} />
        <select aria-label="Feature type" class={BTN} value={featType} onChange={e => setFeatType(e.currentTarget.value)}>{['misc_feature', 'CDS', 'promoter', 'terminator', 'rep_origin', 'primer_bind', 'protein_bind', 'tag'].map(t => <option key={t}>{t}</option>)}</select>
        <button type="submit" class={BTN}>Add</button><button type="button" class={BTN} onClick={() => setNaming(false)}>Cancel</button>
      </form>}
    </div>}
    </div>
    {hint && <p role="alert" class="text-xs text-amber-700 dark:text-amber-400">{hint}</p>}
    <div ref={viewport} data-testid="plasmid-sequence-viewport"
      class="relative h-[min(34rem,62vh)] min-h-72 select-none overflow-auto rounded-lg border border-slate-200 bg-white font-mono outline-none focus-within:ring-2 focus-within:ring-accent-500 dark:border-slate-700 dark:bg-slate-900"
      style={{ fontSize: `${FONT}px`, lineHeight: `${LINE}px`, touchAction: 'pan-y' }}
      onScroll={e => setScrollTop(e.currentTarget.scrollTop)}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
      onDblClick={onDoubleClick} onContextMenu={openMenu}>
      <textarea ref={input} aria-label="Sequence input" aria-description="Sequence editor. Arrow keys move, Shift extends, Ctrl+C copies the selection." spellcheck={false} autocomplete="off" autocapitalize="off"
        class="pointer-events-none absolute left-0 top-0 h-px w-px resize-none overflow-hidden border-0 p-0 opacity-0"
        onKeyDown={onKeyDown} onPaste={onPaste as never} onCopy={onCopy as never} onCut={onCut as never} onFocus={e => { if (selText) e.currentTarget.select(); }} />
      <span ref={probe} aria-hidden="true" class="invisible absolute left-0 top-0 whitespace-pre">AAAAAAAAAA</span>
      <div style={{ height: `${total}px`, position: 'relative', minWidth: `${GUTTER + perRow * chW + 110}px` }}>
        {rows.slice(first, last + 1).map((row, k) => {
          const i = first + k;
          const n = row.end - row.start;
          const stripY = LINE * (1 + row.labelLevels);
          const transY = stripY + LINE * (showComplement ? 2 : 1);
          const barY = transY + (showTrans ? LINE : 0) + 4;
          const rowSel = selected.map(s => ({ a: Math.max(s.start, row.start), b: Math.min(s.end, row.end) })).filter(s => s.b > s.a);
          const rowHits = hits.map(h => ({ a: Math.max(h.start, row.start), b: Math.min(h.end, row.end) })).filter(s => s.b > s.a);
          return <div key={row.start} data-row={i} data-sequence-row={row.start} style={{ position: 'absolute', top: `${tops[i]}px`, left: 0, right: 0, height: `${heights[i]}px` }}>
            <div class="absolute text-[10px] text-slate-500 dark:text-slate-400" style={{ left: '4px', top: `${stripY}px` }}>{row.start + 1}</div>
            <div class="absolute" style={{ left: `${GUTTER}px`, top: 0 }}>
              {Array.from({ length: Math.floor((row.end - 1) / 10) - Math.floor(row.start / 10) + 1 }, (_, t) => {
                const pos = (Math.floor(row.start / 10) + t) * 10 + 10;
                return pos > row.start && pos <= row.end ? <span key={pos} class="absolute text-[10px] text-slate-600 dark:text-slate-400" style={{ left: `${(pos - row.start) * chW}px`, transform: 'translateX(-100%)', top: 0 }}>{pos}</span> : null;
              })}
              {row.labels.map(l => <div key={`${l.text}-${l.position}`} aria-hidden="true" data-cut-start={l.start !== undefined && l.end !== undefined && l.start < l.end ? l.start : undefined} data-cut-end={l.end} class="absolute cursor-pointer whitespace-nowrap text-[10px] text-blue-900 dark:text-blue-200" style={{ left: `${l.col * chW}px`, top: `${(1 + l.level) * LINE}px`, fontWeight: l.bold ? 700 : 400 }}>
                <span class="absolute w-px bg-slate-400" style={{ left: 0, top: '13px', height: `${(row.labelLevels - l.level) * LINE - 13 + 3}px` }} />
                <span style={{ paddingLeft: '2px' }}>{l.text}</span>
              </div>)}
              {rowSel.map(s => <div key={s.a} class="absolute bg-accent-200/70 dark:bg-accent-700/60" style={{ left: `${(s.a - row.start) * chW}px`, width: `${(s.b - s.a) * chW}px`, top: `${stripY}px`, height: `${LINE * (showComplement ? 2 : 1)}px` }} />)}
              {rowHits.map(s => <div key={`h${s.a}`} class="absolute bg-yellow-300/70" style={{ left: `${(s.a - row.start) * chW}px`, width: `${(s.b - s.a) * chW}px`, top: `${stripY}px`, height: `${LINE * (showComplement ? 2 : 1)}px` }} />)}
              <div class="absolute whitespace-pre text-slate-900 dark:text-slate-100" style={{ top: `${stripY}px`, left: 0 }} data-testid={i === 0 ? 'sequence-row-top' : undefined}>{document.sequence.slice(row.start, row.end)}</div>
              {showComplement && <div class="absolute whitespace-pre text-slate-600 dark:text-slate-400" style={{ top: `${stripY + LINE}px`, left: 0 }}>{comp.slice(row.start, row.end)}</div>}
              {caretOnRow(i) && <div aria-hidden="true" class="absolute w-0.5 animate-pulse bg-accent-600" style={{ left: `${(caret - row.start) * chW - 1}px`, top: `${stripY}px`, height: `${LINE * (showComplement ? 2 : 1)}px` }} />}
              {showTrans && [...row.aa].map(([col, aa]) => <span key={col} class={`absolute text-[11px] ${aa === '*' ? 'font-bold text-rose-600' : aa === 'M' ? 'font-bold text-emerald-600' : 'text-teal-700 dark:text-teal-300'}`} style={{ left: `${col * chW}px`, top: `${transY}px` }}>{aa}</span>)}
              {row.bars.map(b => {
                const arrowR = b.strand === 1 && !b.contRight, arrowL = b.strand === -1 && !b.contLeft;
                const clip = arrowR ? 'polygon(0 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 0 100%)' : arrowL ? 'polygon(8px 0, 100% 0, 100% 100%, 8px 100%, 0 50%)' : undefined;
                return <div key={`${b.id}-${b.col}`} data-annotation-id={b.id} title={`${b.name} · ${b.type} · ${b.col + row.start + 1}…${b.col + row.start + b.width}${b.contLeft || b.contRight ? ' (continues)' : ''} · ${b.strand === -1 ? 'reverse' : b.strand === 1 ? 'forward' : 'unstranded'}`} role="button" aria-label={`Feature ${b.name}`}
                  class="absolute cursor-pointer overflow-hidden whitespace-nowrap px-1 text-[10px] leading-[15px]"
                  style={{ left: `${b.col * chW}px`, width: `${b.width * chW}px`, top: `${barY + b.lane * LINE}px`, height: '15px', background: barColors(b.color).background, color: barColors(b.color).color, clipPath: clip, textAlign: arrowL ? 'right' : 'left' }}>{b.name}</div>;
              })}
            </div>
            <span class="sr-only">{`Bases ${row.start + 1} to ${row.start + n}`}</span>
          </div>;
        })}
      </div>
    </div>
    <p class="text-xs text-slate-500 dark:text-slate-400">Drag to select (it scrolls at the edges), double-click a feature to select it, right-click for copy options, Shift+click or Shift+arrows to extend, Ctrl+C copies, Ctrl+Shift+C copies the reverse complement, Ctrl+Shift+P the protein. Click the amino-acid row to select an ORF.</p>
    {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} label={menu.label} onClose={() => { setMenu(null); focusInput(); }} />}
  </section>;
}
