import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PlasmidDocument } from '@/core/plasmid/model';
import { groupSites } from '@/core/plasmid/enzymes';
import type { DocumentRestrictionSite } from '@/core/plasmid/analysis';
import { complement, gcContent } from '@/core/nucleic/sequence';
import { tmBasic, tmWallace } from '@/core/nucleic/tm';
import { reverseComplementSeq } from '@/core/plasmid/edit';
import type { Selection } from './selection';
import { LINE, annotationFrame, buildRows, findQuery, frameCodons, rowAtOffset, rowHeight, type Frame } from './sequence-layout';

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
}

type TranslateMode = 'off' | 'selected' | Frame;
const GUTTER = 64;
const FONT = 13;
const BASE_KEYS = /^[acgtnrykmswbdhv]$/i;
const BTN = 'rounded border border-slate-300 px-2 py-1 text-xs focus-visible:outline-2 disabled:opacity-40 dark:border-slate-600';

function ranges(sel: { start: number; end: number } | undefined, L: number, circular: boolean) {
  if (!sel || sel.start === sel.end) return [] as { start: number; end: number }[];
  if (sel.start < sel.end) return [{ start: sel.start, end: sel.end }];
  return circular ? [{ start: sel.start, end: L }, { start: 0, end: sel.end }] : [{ start: sel.end, end: sel.start }];
}

export function SequenceEditor({ document, selection, onSelect, onClear, onEdit, onUndo, onRedo, sites, onCaret }: SequenceEditorProps) {
  const L = document.sequence.length;
  const circular = document.topology === 'circular';
  const viewport = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const [chW, setChW] = useState(7.8);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [editable, setEditable] = useState(false);
  const [rowMode, setRowMode] = useState<'auto' | number>('auto');
  const [mode, setMode] = useState<TranslateMode>('selected');
  const [showComplement, setShowComplement] = useState(true);
  const [anchor, setAnchor] = useState(0);
  const [caret, setCaret] = useState(0);
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const [goto, setGoto] = useState('1');
  const [hint, setHint] = useState('');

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

  const perRow = rowMode === 'auto' ? Math.max(20, Math.floor((((width || 900) - GUTTER - 16) / chW) / 10) * 10) : rowMode;

  const frame: Frame | null = useMemo(() => {
    if (mode === 'off') return null;
    if (mode !== 'selected') return mode;
    const a = document.annotations.find(x => x.id === selection?.annotationId);
    return (a && annotationFrame(a, L)) || 1;
  }, [mode, selection?.annotationId, document.annotations, L]);
  const codons = useMemo(() => (frame ? frameCodons(document.sequence, frame) : []), [document.sequence, frame]);
  const groups = useMemo(() => groupSites(sites), [sites]);
  const cuts = useMemo(() => groups.map(g => ({ position: g.cutPosition, text: g.names.slice(0, 2).join('/'), bold: g.cutCount === 1 })), [groups]);
  const rows = useMemo(() => buildRows({ length: L, perRow, annotations: document.annotations, cuts, codons }), [L, perRow, document.annotations, cuts, codons]);
  const heights = useMemo(() => rows.map(r => rowHeight(r, showComplement, !!frame)), [rows, showComplement, frame]);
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

  function onPointerDown(event: JSX.TargetedPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const bar = (event.target as HTMLElement).closest<HTMLElement>('[data-annotation-id]');
    if (bar) {
      const a = document.annotations.find(x => x.id === bar.dataset.annotationId);
      if (a) {
        const segs = a.location.segments;
        onSelect({ start: segs[0]!.start, end: segs[segs.length - 1]!.end, source: 'sequence', annotationId: a.id });
        setAnchor(segs[0]!.start); setCaret(segs[segs.length - 1]!.end);
        viewport.current?.focus();
        return;
      }
    }
    viewport.current?.focus();
    const pos = posFromPointer(event);
    dragging.current = true;
    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* not capturable */ }
    setRange(event.shiftKey ? anchor : pos, pos);
  }
  function onPointerMove(event: JSX.TargetedPointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    setRange(anchor, posFromPointer(event));
  }
  const endDrag = () => { dragging.current = false; };

  function edit(start: number, end: number, insert: string, label: string): boolean {
    if (!editable) { setHint('Editing is locked. Press "Unlock editing" to change the sequence.'); return false; }
    const ok = onEdit({ start, end, insert, label });
    if (ok) { const c = start + insert.length; setAnchor(c); setCaret(c); setHint(''); onClear(); }
    return ok;
  }

  function onKeyDown(event: JSX.TargetedKeyboardEvent<HTMLDivElement>) {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    if (mod) {
      const k = key.toLowerCase();
      if (k === 'a') { event.preventDefault(); setRange(0, L); }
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

  function onPaste(event: ClipboardEvent) {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!text.trim()) return;
    if (hasRange) edit(lo, hi, text, 'Paste over selection'); else edit(caret, caret, text, 'Paste');
  }
  function onCopy(event: ClipboardEvent) {
    if (!selText) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', selText);
  }
  function onCut(event: ClipboardEvent) {
    if (!selText) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', selText);
    edit(lo, hi, '', 'Cut selection');
  }

  function jump(index: number) {
    if (!hits.length) return;
    const i = ((index % hits.length) + hits.length) % hits.length;
    setHit(i);
    const h = hits[i]!;
    setRange(h.start, h.end);
    scrollToPos(h.start);
  }

  const onHit = hits[hit] && sel && sel.start === hits[hit]!.start && sel.end === hits[hit]!.end;
  const nextHit = () => jump(onHit ? hit + 1 : hit);
  const prevHit = () => jump(onHit ? hit - 1 : hit);
  const selTm = selText.length >= 8 && selText.length <= 80 && /^[ACGT]+$/.test(selText) ? (selText.length >= 14 ? tmBasic(selText).tm : tmWallace(selText).tm) : null;
  const caretOnRow = (i: number) => !hasRange && rows.length > 0 && (caret === L ? i === rows.length - 1 : caret >= rows[i]!.start && caret < rows[i]!.end);

  return <section aria-label="Sequence editor" class="space-y-2">
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" aria-pressed={editable} class={`${BTN} ${editable ? 'bg-amber-100 dark:bg-amber-900' : ''}`} onClick={() => { setEditable(v => !v); setHint(''); }}>{editable ? 'Lock editing' : 'Unlock editing'}</button>
      <label class="text-xs">Translate <select aria-label="Translation display" class={BTN} value={String(mode)} onChange={e => { const v = e.currentTarget.value; setMode(v === 'off' || v === 'selected' ? v : (Number(v) as Frame)); }}>
        <option value="selected">Selected feature</option><option value="off">Hidden</option>
        {[1, 2, 3, -1, -2, -3].map(f => <option key={f} value={f}>{f > 0 ? `Frame +${f}` : `Frame ${f}`}</option>)}
      </select></label>
      <label class="text-xs">Bases per row <select aria-label="Bases per row" class={BTN} value={String(rowMode)} onChange={e => setRowMode(e.currentTarget.value === 'auto' ? 'auto' : Number(e.currentTarget.value))}>
        <option value="auto">Fit width</option>{[30, 60, 90, 120].map(n => <option key={n} value={n}>{n}</option>)}
      </select></label>
      <label class="flex items-center gap-1 text-xs"><input type="checkbox" checked={showComplement} onChange={e => setShowComplement(e.currentTarget.checked)} />Complement strand</label>
      <form class="flex items-center gap-1 text-xs" onSubmit={e => { e.preventDefault(); const v = Number(goto); if (Number.isInteger(v) && v >= 1 && v <= L) { setRange(v - 1, v - 1); scrollToPos(v - 1); } }}>
        <label>Go to <input aria-label="Go to coordinate" type="number" min={1} max={L} class={`${BTN} w-20`} value={goto} onInput={e => setGoto(e.currentTarget.value)} /></label><button type="submit" class={BTN}>Go</button>
      </form>
      <span class="flex items-center gap-1 text-xs">
        <input aria-label="Find sequence" type="search" placeholder="Find (both strands)" class={`${BTN} w-40`} value={query} onInput={e => { setQuery(e.currentTarget.value); setHit(0); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.shiftKey ? prevHit : nextHit)(); } }} />
        <button type="button" class={BTN} disabled={!hits.length} onClick={prevHit} aria-label="Previous match">‹</button>
        <button type="button" class={BTN} disabled={!hits.length} onClick={nextHit} aria-label="Next match">›</button>
        <span aria-live="polite">{query.trim().length >= 2 ? `${hits.length} match${hits.length === 1 ? '' : 'es'}` : ''}</span>
      </span>
    </div>
    <p class="text-xs text-slate-600 dark:text-slate-400" aria-live="polite" data-testid="sequence-status">
      {hasRange ? `${selText.length.toLocaleString()} bp selected (${lo + 1}–${hi || L})${selText && /^[ACGTRYSWKMBDHVN]+$/.test(selText) ? ` · ${(gcContent(selText) * 100).toFixed(1)}% GC` : ''}${selTm ? ` · Tm ${selTm.toFixed(1)} °C` : ''}` : `Caret before base ${caret + 1} of ${L.toLocaleString()}`}
      {frame ? ` · translating frame ${frame > 0 ? '+' : ''}${frame}` : ''}
      {editable ? ' · editing unlocked: type A, C, G, T, paste, or press Backspace/Delete' : ' · editing locked'}
    </p>
    {hint && <p role="alert" class="text-xs text-amber-700 dark:text-amber-400">{hint}</p>}
    <div ref={viewport} data-testid="plasmid-sequence-viewport" role="textbox" aria-multiline="true" aria-readonly={!editable} aria-label="Sequence editor" tabIndex={0}
      class="relative h-[34rem] overflow-auto rounded-lg border border-slate-200 bg-white font-mono outline-none focus-visible:ring-2 focus-visible:ring-accent-500 dark:border-slate-700 dark:bg-slate-900"
      style={{ fontSize: `${FONT}px`, lineHeight: `${LINE}px`, touchAction: 'pan-y' }}
      onScroll={e => setScrollTop(e.currentTarget.scrollTop)}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
      onKeyDown={onKeyDown} onPaste={onPaste as never} onCopy={onCopy as never} onCut={onCut as never}>
      <span ref={probe} aria-hidden="true" class="invisible absolute left-0 top-0 whitespace-pre">AAAAAAAAAA</span>
      <div style={{ height: `${total}px`, position: 'relative', minWidth: `${GUTTER + perRow * chW + 24}px` }}>
        {rows.slice(first, last + 1).map((row, k) => {
          const i = first + k;
          const n = row.end - row.start;
          const stripY = LINE * (1 + row.labelLevels);
          const transY = stripY + LINE * (showComplement ? 2 : 1);
          const barY = transY + (frame ? LINE : 0) + 4;
          const rowSel = selected.map(s => ({ a: Math.max(s.start, row.start), b: Math.min(s.end, row.end) })).filter(s => s.b > s.a);
          const rowHits = hits.map(h => ({ a: Math.max(h.start, row.start), b: Math.min(h.end, row.end) })).filter(s => s.b > s.a);
          return <div key={row.start} data-row={i} data-sequence-row={row.start} style={{ position: 'absolute', top: `${tops[i]}px`, left: 0, right: 0, height: `${heights[i]}px` }}>
            <div class="absolute text-[10px] text-slate-500 dark:text-slate-400" style={{ left: '4px', top: `${stripY}px` }}>{row.start + 1}</div>
            <div class="absolute" style={{ left: `${GUTTER}px`, top: 0 }}>
              {Array.from({ length: Math.floor((row.end - 1) / 10) - Math.floor(row.start / 10) + 1 }, (_, t) => {
                const pos = (Math.floor(row.start / 10) + t) * 10 + 10;
                return pos > row.start && pos <= row.end ? <span key={pos} class="absolute text-[10px] text-slate-400" style={{ left: `${(pos - row.start) * chW}px`, transform: 'translateX(-100%)', top: 0 }}>{pos}</span> : null;
              })}
              {row.labels.map(l => <div key={`${l.text}-${l.position}`} aria-hidden="true" class="absolute whitespace-nowrap text-[10px]" style={{ left: `${l.col * chW}px`, top: `${(1 + l.level) * LINE}px`, fontWeight: l.bold ? 700 : 400, color: '#1e3a8a' }}>
                <span class="absolute w-px bg-slate-400" style={{ left: 0, top: '13px', height: `${(row.labelLevels - l.level) * LINE - 13 + 3}px` }} />
                <span style={{ paddingLeft: '2px' }}>{l.text}</span>
              </div>)}
              {rowSel.map(s => <div key={s.a} class="absolute bg-accent-300/70 dark:bg-accent-700/60" style={{ left: `${(s.a - row.start) * chW}px`, width: `${(s.b - s.a) * chW}px`, top: `${stripY}px`, height: `${LINE * (showComplement ? 2 : 1)}px` }} />)}
              {rowHits.map(s => <div key={`h${s.a}`} class="absolute bg-yellow-300/70" style={{ left: `${(s.a - row.start) * chW}px`, width: `${(s.b - s.a) * chW}px`, top: `${stripY}px`, height: `${LINE * (showComplement ? 2 : 1)}px` }} />)}
              <div class="absolute whitespace-pre text-slate-900 dark:text-slate-100" style={{ top: `${stripY}px`, left: 0 }} data-testid={i === 0 ? 'sequence-row-top' : undefined}>{document.sequence.slice(row.start, row.end)}</div>
              {showComplement && <div class="absolute whitespace-pre text-slate-400" style={{ top: `${stripY + LINE}px`, left: 0 }}>{comp.slice(row.start, row.end)}</div>}
              {caretOnRow(i) && <div aria-hidden="true" class="absolute w-0.5 animate-pulse bg-accent-600" style={{ left: `${(caret - row.start) * chW - 1}px`, top: `${stripY}px`, height: `${LINE * (showComplement ? 2 : 1)}px` }} />}
              {frame && [...row.aa].map(([col, aa]) => <span key={col} class={`absolute text-[11px] ${aa === '*' ? 'font-bold text-rose-600' : aa === 'M' ? 'font-bold text-emerald-600' : 'text-teal-700 dark:text-teal-300'}`} style={{ left: `${col * chW}px`, top: `${transY}px` }}>{aa}</span>)}
              {row.bars.map(b => {
                const arrowR = b.strand === 1 && !b.contRight, arrowL = b.strand === -1 && !b.contLeft;
                const clip = arrowR ? 'polygon(0 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 0 100%)' : arrowL ? 'polygon(8px 0, 100% 0, 100% 100%, 8px 100%, 0 50%)' : undefined;
                return <div key={`${b.id}-${b.col}`} data-annotation-id={b.id} title={`${b.name} (${b.type})`} role="button" aria-label={`Feature ${b.name}`}
                  class="absolute cursor-pointer overflow-hidden whitespace-nowrap px-1 text-[10px] leading-[15px] text-white"
                  style={{ left: `${b.col * chW}px`, width: `${b.width * chW}px`, top: `${barY + b.lane * LINE}px`, height: '15px', background: b.color, clipPath: clip, textAlign: arrowL ? 'right' : 'left' }}>{b.name}</div>;
              })}
            </div>
            <span class="sr-only">{`Bases ${row.start + 1} to ${row.start + n}`}</span>
          </div>;
        })}
      </div>
    </div>
    <div class="flex flex-wrap gap-2 text-xs">
      <button type="button" class={BTN} disabled={!hasRange} onClick={() => void navigator.clipboard?.writeText(selText)}>Copy selection</button>
      <button type="button" class={BTN} disabled={!hasRange} onClick={() => void navigator.clipboard?.writeText(reverseComplementSeq(selText))}>Copy reverse complement</button>
      <span class="text-slate-500 dark:text-slate-400">Drag to select, Shift+click or Shift+arrows to extend, Ctrl+A selects all, Ctrl+Z undoes.</span>
    </div>
  </section>;
}
