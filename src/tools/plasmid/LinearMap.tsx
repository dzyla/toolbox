import { useControllableFlag } from './controllable';
import type { Annotation, PlasmidDocument } from '@/core/plasmid/model';
import type { DocumentOrf, DocumentRestrictionSite } from '@/core/plasmid/analysis';
import { useEffect, useRef, useState } from 'preact/hooks';
import { annotationSegments, assignAnnotationLanes } from './map-layout';
import { barColors } from './colors';
import { tickStep } from './rim-labels';
import type { Selection } from './selection';

export interface LinearMapProps {
  document: PlasmidDocument;
  selection?: Selection;
  onSelect: (selection: Selection) => void;
  orfs?: DocumentOrf[];
  restrictionSites?: DocumentRestrictionSite[];
  /** Optional controlled overlay toggles; without them the map keeps its own (both start on). */
  showRestrictions?: boolean;
  onShowRestrictionsChange?: (show: boolean) => void;
  showOrfs?: boolean;
  onShowOrfsChange?: (show: boolean) => void;
  /** Names a selection that is not a feature (for example a junction) in the selection panel. */
  selectionLabel?: string;
  hideSelectionRail?: boolean;
  labelScale?: number;
}

const COBALT = '#2563eb';
const TEAL = '#0f766e';
const AMBER = '#d97706';
const LEFT = 56;
const WIDTH = 808;
const INTERACTIVE_CLASS = 'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#d97706] focus-visible:[&>path]:stroke-[#d97706] focus-visible:[&>path]:stroke-[3] focus-visible:[&>line]:stroke-[#d97706] focus-visible:[&>line]:stroke-[3]';

function displayPosition(position: number) {
  return (position + 1).toLocaleString();
}

function chevron(x: number, y: number, width: number, height: number, strand: 1 | -1 | 0) {
  if (strand === 0) return `M ${x} ${y} h ${width} v ${height} h ${-width} Z`;
  const head = Math.min(12, Math.max(4, width * 0.35));
  if (width <= head + 2) return `M ${x} ${y} h ${width} v ${height} h ${-width} Z`;
  return strand === -1
    ? `M ${x + width} ${y} L ${x + head} ${y} L ${x} ${y + height / 2} L ${x + head} ${y + height} L ${x + width} ${y + height} Z`
    : `M ${x} ${y} L ${x + width - head} ${y} L ${x + width} ${y + height / 2} L ${x + width - head} ${y + height} L ${x} ${y + height} Z`;
}

function strandLabel(strand: Annotation['location']['strand']) {
  if (strand === -1) return 'reverse';
  if (strand === 0) return 'unstranded';
  return 'forward';
}

function color(annotation: Annotation) {
  return annotation.color || (annotation.type.toLowerCase().includes('cds') ? COBALT : TEAL);
}

function selectionLabel(document: PlasmidDocument, selection?: Selection, custom?: string) {
  if (!selection) return { name: 'No selection', range: 'Choose an annotation, ORF, or restriction site.' };
  const annotation = document.annotations.find(item => item.id === selection.annotationId);
  const wrapped = document.topology === 'circular' && selection.start > selection.end ? ' (wraps origin)' : '';
  return { name: annotation?.name || custom || 'Map selection', range: `${displayPosition(selection.start)}–${selection.end.toLocaleString()} bp${wrapped}` };
}

function activate(event: KeyboardEvent, callback: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    callback();
  }
}

/** Canonical-document linear renderer that preserves compound annotation segments. Zoom with the buttons, Ctrl+wheel or the slider; drag empty space to pan. */
export function LinearMap({ document, selection, onSelect, orfs = [], restrictionSites = [], showRestrictions: restrictionsProp, onShowRestrictionsChange, showOrfs: orfsProp, onShowOrfsChange, selectionLabel: customLabel, hideSelectionRail = false }: LinearMapProps) {
  const [showOrfs, toggleOrfs] = useControllableFlag(orfsProp, onShowOrfsChange, true);
  const [showRestrictions, toggleRestrictions] = useControllableFlag(restrictionsProp, onShowRestrictionsChange, true);
  const length = document.sequence.length;
  const [view, setView] = useState({ start: 0, end: length });
  useEffect(() => setView({ start: 0, end: length }), [document.id, length]);
  const span = Math.max(10, Math.min(view.end - view.start, length));
  const vs = Math.max(0, Math.min(view.start, length - span));
  const ve = vs + span;
  const zoomed = span < length - 1;
  const setWindow = (start: number, width: number) => {
    const w = Math.max(Math.min(40, length), Math.min(length, width));
    const s = Math.max(0, Math.min(start, length - w));
    setView({ start: s, end: s + w });
  };
  const zoomAt = (factor: number, focus = (vs + ve) / 2) => {
    const w = span * factor;
    const ratio = (focus - vs) / span;
    setWindow(focus - ratio * w, w);
  };
  const x = (position: number) => LEFT + ((position - vs) / span) * WIDTH;
  const lanes = assignAnnotationLanes(document.annotations, length, document.topology);
  const status = selectionLabel(document, selection, customLabel);
  const rangeSegments = selection && !selection.annotationId && selection.start !== selection.end
    ? (selection.start < selection.end ? [{ start: selection.start, end: selection.end }] : [{ start: selection.start, end: length }, { start: 0, end: selection.end }].filter(part => part.end > part.start))
    : [];
  const selectAnnotation = (annotation: Annotation) => {
    const segments = annotationSegments(annotation);
    onSelect({ start: segments[0]!.start, end: segments[segments.length - 1]!.end, source: 'map', annotationId: annotation.id });
  };

  // Restriction labels: greedy rows so names never collide; whatever cannot be placed stays a tick until you zoom in.
  const visibleSites = showRestrictions ? restrictionSites.filter(s => s.cutPosition >= vs && s.cutPosition <= ve).sort((a, b) => a.cutPosition - b.cutPosition) : [];
  const rowEnds: number[] = [];
  const placed = visibleSites.map(site => {
    const w = site.enzyme.length * 7.4 + 8;
    const left = x(site.cutPosition) - 2;
    let row = rowEnds.findIndex(end => end <= left);
    if (row === -1 && rowEnds.length < 4) { rowEnds.push(0); row = rowEnds.length - 1; }
    if (row !== -1) rowEnds[row] = left + w;
    return { site, row, left };
  });
  const siteRows = Math.max(1, rowEnds.length);
  const rulerY = 38;
  const siteTop = rulerY + 8;
  const featureTop = siteTop + siteRows * 16 + 10;
  const laneCount = Math.max(1, ...Array.from(lanes.values()).map(lane => lane + 1));
  const orfTop = featureTop + laneCount * 30 + 8;
  const orfBand = showOrfs && orfs.length ? 28 : 0;
  const height = orfTop + orfBand + 16;

  const step = tickStep(span, 7);
  const ticks: number[] = [];
  for (let t = Math.ceil(vs / step) * step; t <= ve; t += step) ticks.push(t);

  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const bp = vs + (((event.clientX - rect.left) / rect.width) * 920 - LEFT) / WIDTH * span;
      zoomAt(event.deltaY < 0 ? 0.8 : 1.25, Math.max(vs, Math.min(ve, bp)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });
  const drag = useRef<{ x: number; start: number } | null>(null);
  const onDown = (event: PointerEvent) => {
    if ((event.target as Element).closest('[role="button"]') || !zoomed) return;
    drag.current = { x: event.clientX, start: vs };
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
  };
  const onMove = (event: PointerEvent) => {
    if (!drag.current) return;
    const rect = svgRef.current!.getBoundingClientRect();
    const dbp = ((event.clientX - drag.current.x) / rect.width) * 920 / WIDTH * span;
    setWindow(drag.current.start - dbp, span);
  };
  const BTN = 'rounded border border-slate-300 px-2 py-0.5 text-xs focus-visible:outline-2 disabled:opacity-40 dark:border-slate-600';
  const seg = (a: number, b: number) => ({ x1: Math.max(LEFT, x(a)), x2: Math.min(LEFT + WIDTH, x(b)) });

  return (
    <section class={`grid gap-4 ${hideSelectionRail ? '' : 'lg:grid-cols-[minmax(0,1fr)_15rem]'}`} aria-label="Linear plasmid map workspace">
      <div class="min-w-0 rounded-xl border border-slate-200 bg-[#f8fafc] p-3 dark:border-slate-700 dark:bg-slate-950">
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300">
          <span class="font-semibold text-[#172554] dark:text-slate-100">Linear annotation map</span>
          <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Map zoom">
            <button type="button" class={BTN} aria-label="Zoom out" onClick={() => zoomAt(1.6)} disabled={!zoomed}>−</button>
            <button type="button" class={BTN} aria-label="Zoom in" onClick={() => zoomAt(0.625)} disabled={span <= Math.min(40, length)}>+</button>
            <button type="button" class={BTN} onClick={() => setView({ start: 0, end: length })} disabled={!zoomed}>Fit</button>
            <button type="button" class={BTN} disabled={!selection || selection.start === selection.end || selection.start > selection.end} onClick={() => { const pad = Math.max(10, (selection!.end - selection!.start) * 0.15); setWindow(selection!.start - pad, selection!.end - selection!.start + pad * 2); }}>Zoom to selection</button>
            <span class="font-mono" aria-live="polite">{Math.round(vs + 1).toLocaleString()}–{Math.round(ve).toLocaleString()} bp · {(length / span).toFixed(1)}×</span>
            <label class="flex items-center gap-1.5"><input type="checkbox" checked={showRestrictions} onChange={toggleRestrictions} /> Restriction sites</label>
            <label class="flex items-center gap-1.5"><input type="checkbox" checked={showOrfs} onChange={toggleOrfs} /> Predicted ORFs</label>
          </div>
        </div>
        <svg ref={svgRef} viewBox={`0 0 920 ${height}`} class={`w-full select-none ${zoomed ? 'cursor-grab' : ''}`} role="img" aria-label={`Linear map of ${document.name}`} onPointerDown={onDown as never} onPointerMove={onMove as never} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
          <defs><clipPath id="linear-map-clip"><rect x={LEFT - 6} y="0" width={WIDTH + 12} height={height} /></clipPath></defs>
          <line x1={LEFT} x2={LEFT + WIDTH} y1={rulerY} y2={rulerY} stroke="#94a3b8" stroke-width="2" />
          {ticks.map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={rulerY - 5} y2={rulerY} stroke="#94a3b8" /><text x={x(t)} y={rulerY - 10} text-anchor="middle" font-size="12" font-family="monospace" class="fill-slate-600 dark:fill-slate-400">{t === 0 ? 1 : t.toLocaleString()}</text></g>)}
          <g clip-path="url(#linear-map-clip)">
            {selection && rangeSegments.map(part => { const r = seg(part.start, part.end); return r.x2 > r.x1 ? <rect key={part.start} x={r.x1} y={rulerY - 2} width={Math.max(3, r.x2 - r.x1)} height={height - rulerY - 8} fill={AMBER} opacity="0.16" stroke={AMBER} stroke-width="1"><title>{`Selected range ${displayPosition(selection.start)}–${selection.end.toLocaleString()} bp`}</title></rect> : null; })}

            {placed.map(({ site, row, left }) => <g key={site.id} role="button" tabIndex={0} aria-label={`${site.enzyme}, cut at ${displayPosition(site.cutPosition)} bp`} onClick={() => onSelect({ start: site.start, end: site.end, source: 'analysis' })} onKeyDown={event => activate(event, () => onSelect({ start: site.start, end: site.end, source: 'analysis' }))} class={INTERACTIVE_CLASS}>
              <line x1={x(site.cutPosition)} x2={x(site.cutPosition)} y1={rulerY} y2={row === -1 ? rulerY + 8 : siteTop + row * 16 + 2} stroke="#1e3a8a" stroke-width="1" class="dark:stroke-blue-300" />
              {row !== -1 && <text x={left + 3} y={siteTop + row * 16 + 12} font-size="12" font-weight="600" class="fill-blue-900 dark:fill-blue-200">{site.enzyme}</text>}
              <title>{site.enzyme} cut at {displayPosition(site.cutPosition)} bp</title></g>)}

            {document.annotations.flatMap(annotation => annotationSegments(annotation).map((segment, index) => {
              if (segment.end < vs || segment.start > ve) return null;
              const lane = lanes.get(annotation.id) ?? 0;
              const y = featureTop + lane * 30;
              const start = x(segment.start);
              const width = Math.max(3, x(segment.end) - start);
              const range = `${displayPosition(segment.start)}–${segment.end.toLocaleString()}`;
              const label = `${annotation.name}, ${range} bp, ${strandLabel(annotation.location.strand)} strand`;
              const selected = selection?.annotationId === annotation.id;
              const { background, color: ink } = barColors(color(annotation));
              const visible = Math.min(start + width, LEFT + WIDTH) - Math.max(start, LEFT);
              const fits = Math.floor((visible - 12) / 7.6);
              const text = annotation.name.length <= fits ? annotation.name : fits >= 5 ? `${annotation.name.slice(0, fits - 1)}…` : '';
              return <g key={`${annotation.id}-${index}`} role="button" tabIndex={0} aria-label={label} onClick={() => selectAnnotation(annotation)} onKeyDown={event => activate(event, () => selectAnnotation(annotation))} class={INTERACTIVE_CLASS}>
                <path d={chevron(start, y, width, 24, annotation.location.strand)} fill={background} stroke={selected ? AMBER : '#fff'} stroke-width={selected ? 3 : 1}><title>{label}</title></path>
                {text && <text x={Math.max(start, LEFT) + visible / 2} y={y + 16} text-anchor="middle" font-size="13" font-weight="700" fill={ink}>{text}</text>}
              </g>;
            }))}

            {showOrfs && orfs.flatMap(orf => orf.location.segments.map((segment, index) => {
              if (segment.end < vs || segment.start > ve) return null;
              const range = `${displayPosition(segment.start)}–${segment.end.toLocaleString()}`;
              const label = `Predicted ORF ${orf.frame > 0 ? `+${orf.frame}` : orf.frame}, ${range} bp, ${strandLabel(orf.strand)} strand`;
              const selectOrf = () => onSelect({ start: orf.location.segments[0]!.start, end: orf.location.segments[orf.location.segments.length - 1]!.end, source: 'analysis', annotationId: orf.id });
              return <g key={`${orf.id}-${index}`} role="button" tabIndex={0} aria-label={label} onClick={selectOrf} onKeyDown={event => activate(event, selectOrf)} class={INTERACTIVE_CLASS}><path d={chevron(x(segment.start), orfTop + (orf.strand === -1 ? 14 : 0), Math.max(3, x(segment.end) - x(segment.start)), 10, orf.strand)} fill={TEAL} opacity="0.6"><title>{label}</title></path></g>;
            }))}
          </g>
          {zoomed && <text x={LEFT} y={height - 3} font-size="10" class="fill-slate-600 dark:fill-slate-400">Drag to pan · Ctrl+scroll to zoom</text>}
        </svg>
        {zoomed && <input type="range" aria-label="Pan map" class="mt-1 w-full" min={0} max={Math.max(1, length - span)} step={1} value={vs} onInput={event => setWindow(Number(event.currentTarget.value), span)} />}
      </div>
      {!hideSelectionRail && <aside data-testid="plasmid-selection" aria-live="polite" class="min-h-24 rounded-xl border border-[#cbd5e1] bg-white p-4 text-sm shadow-sm dark:border-slate-700 dark:bg-slate-900 lg:w-60">
        <p class="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Selection</p>
        <p class="font-semibold text-[#172554] dark:text-slate-100">{status.name}</p>
        <p class="mt-1 font-mono text-xs text-slate-600 dark:text-slate-400">{status.range}</p>
      </aside>}
    </section>
  );
}
