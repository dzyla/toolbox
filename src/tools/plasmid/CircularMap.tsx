import { useEffect, useRef, useState } from 'preact/hooks';
import { useControllableFlag } from './controllable';
import type { Annotation, PlasmidDocument } from '@/core/plasmid/model';
import type { DocumentOrf, DocumentRestrictionSite } from '@/core/plasmid/analysis';
import { annotationSegments, assignAnnotationLanes } from './map-layout';
import { groupSites } from '@/core/plasmid/enzymes';
import { layoutRimLabels, tickStep } from './rim-labels';
import type { Selection } from './selection';

export interface CircularMapProps {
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
  /** Enlarges enzyme labels for small panes. */
  labelScale?: number;
  /** Hides the side selection card (the workspace shows it elsewhere). */
  hideSelectionRail?: boolean;
}

const INK = '#172554';
const COBALT = '#2563eb';
const TEAL = '#0f766e';
const AMBER = '#d97706';
const SLATE = '#64748b';
const TAU = Math.PI * 2;
const INTERACTIVE_CLASS = 'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#d97706] focus-visible:[&>path]:stroke-[#d97706] focus-visible:[&>path]:stroke-[3] focus-visible:[&>line]:stroke-[#d97706] focus-visible:[&>line]:stroke-[3]';

function point(center: number, radius: number, angle: number) {
  return { x: center + radius * Math.cos(angle), y: center + radius * Math.sin(angle) };
}

function angleFor(position: number, length: number) {
  return ((position / Math.max(1, length)) * TAU) - Math.PI / 2;
}

function displayPosition(position: number) {
  return (position + 1).toLocaleString();
}

function displayRange(start: number, end: number, topology: PlasmidDocument['topology']) {
  // Canonical intervals are zero-based and half-open: [0, 861) is shown as 1–861.
  const range = `${displayPosition(start)}–${end.toLocaleString()}`;
  return topology === 'circular' && start > end ? `${range} (wraps origin)` : range;
}

function activate(event: KeyboardEvent, callback: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    callback();
  }
}

function strandLabel(strand: Annotation['location']['strand']) {
  if (strand === -1) return 'reverse';
  if (strand === 0) return 'unstranded';
  return 'forward';
}

function arcPath(center: number, start: number, end: number, length: number, inner: number, outer: number, strand: 1 | -1 | 0) {
  const startAngle = angleFor(start, length);
  const endAngle = angleFor(end, length);
  const spanRadians = Math.max(TAU / Math.max(1, length), ((end - start) / Math.max(1, length)) * TAU);
  const middle = (inner + outer) / 2;
  const arrow = strand === 0 ? 0 : Math.min(spanRadians / 4, 0.10);
  // Arc flags must describe the visible body after the arrowhead is removed.
  const large = spanRadians - arrow > Math.PI ? 1 : 0;
  const forwardEnd = endAngle - arrow;
  const reverseStart = startAngle + arrow;

  if (strand === 0) {
    const a = point(center, inner, startAngle);
    const b = point(center, inner, endAngle);
    const c = point(center, outer, endAngle);
    const d = point(center, outer, startAngle);
    return `M ${a.x} ${a.y} A ${inner} ${inner} 0 ${large} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A ${outer} ${outer} 0 ${large} 0 ${d.x} ${d.y} Z`;
  }

  if (strand === -1) {
    const tip = point(center, middle, startAngle);
    const a = point(center, inner, reverseStart);
    const b = point(center, inner, endAngle);
    const c = point(center, outer, endAngle);
    const d = point(center, outer, reverseStart);
    return `M ${tip.x} ${tip.y} L ${a.x} ${a.y} A ${inner} ${inner} 0 ${large} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A ${outer} ${outer} 0 ${large} 0 ${d.x} ${d.y} Z`;
  }

  const a = point(center, inner, startAngle);
  const b = point(center, inner, forwardEnd);
  const tip = point(center, middle, endAngle);
  const c = point(center, outer, forwardEnd);
  const d = point(center, outer, startAngle);
  return `M ${a.x} ${a.y} A ${inner} ${inner} 0 ${large} 1 ${b.x} ${b.y} L ${tip.x} ${tip.y} L ${c.x} ${c.y} A ${outer} ${outer} 0 ${large} 0 ${d.x} ${d.y} Z`;
}

/** Path along a circle (clockwise) for text; the lower half is drawn the other way round so letters stay upright. */
function textArc(center: number, radius: number, start: number, end: number, length: number) {
  const a = angleFor(start, length), b = angleFor(end, length);
  const mid = (a + b) / 2;
  const lower = Math.sin(mid) > 0; // SVG y grows downward: positive sine is the lower half
  const p = (angle: number) => point(center, radius, angle);
  const large = b - a > Math.PI ? 1 : 0;
  return lower ? `M ${p(b).x} ${p(b).y} A ${radius} ${radius} 0 ${large} 0 ${p(a).x} ${p(a).y}` : `M ${p(a).x} ${p(a).y} A ${radius} ${radius} 0 ${large} 1 ${p(b).x} ${p(b).y}`;
}

function annotationColor(annotation: Annotation) {
  return annotation.color || (annotation.type.toLowerCase().includes('cds') ? COBALT : TEAL);
}

function selectionLabel(document: PlasmidDocument, selection?: Selection, custom?: string) {
  if (!selection) return { name: 'No selection', range: 'Choose an annotation, ORF, or restriction site.' };
  const annotation = document.annotations.find(item => item.id === selection.annotationId);
  return {
    name: annotation?.name || custom || 'Map selection',
    range: `${displayRange(selection.start, selection.end, document.topology)} bp`,
  };
}

/** Canonical-document circular plasmid renderer with a stable selection rail. */
export function CircularMap({ document, selection, onSelect, orfs = [], restrictionSites = [], showRestrictions: restrictionsProp, onShowRestrictionsChange, showOrfs: orfsProp, onShowOrfsChange, selectionLabel: customLabel, labelScale = 1, hideSelectionRail = false }: CircularMapProps) {
  const [showOrfs, toggleOrfs] = useControllableFlag(orfsProp, onShowOrfsChange, true);
  const [showRestrictions, toggleRestrictions] = useControllableFlag(restrictionsProp, onShowRestrictionsChange, true);
  const [zoom, setZoom] = useState(1);
  const pane = useRef<HTMLDivElement>(null);
  const panDrag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const zoomBy = (factor: number, clientX?: number, clientY?: number) => {
    const el = pane.current;
    const next = Math.max(1, Math.min(6, +(zoom * factor).toFixed(3)));
    if (!el || next === zoom) { setZoom(next); return; }
    const rect = el.getBoundingClientRect();
    const fx = ((clientX ?? rect.left + rect.width / 2) - rect.left + el.scrollLeft) / el.scrollWidth;
    const fy = ((clientY ?? rect.top + rect.height / 2) - rect.top + el.scrollTop) / el.scrollHeight;
    setZoom(next);
    requestAnimationFrame(() => {
      el.scrollLeft = fx * el.scrollWidth - (clientX ?? rect.left + rect.width / 2) + rect.left;
      el.scrollTop = fy * el.scrollHeight - (clientY ?? rect.top + rect.height / 2) + rect.top;
    });
  };
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 1.25 : 0.8, event.clientX, event.clientY);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });
  const length = document.sequence.length;
  const lanes = assignAnnotationLanes(document.annotations, length, document.topology);
  const laneCount = Math.max(1, ...Array.from(lanes.values()).map(lane => lane + 1));
  const annotationOuter = 185 + (laneCount - 1) * 18;
  // Reserve separate radial bands for derived layers even when a layer is hidden.
  const orfInner = annotationOuter + 20;
  const orfOuter = orfInner + 7;
  const restrictionInner = orfOuter + 18;
  const restrictionOuter = restrictionInner + 25;
  const mapRadius = restrictionOuter + 30;
  const center = mapRadius + 20;
  const mapSize = center * 2;
  const margin = Math.round(215 * labelScale);
  const groups = groupSites(restrictionSites);
  const rim = showRestrictions ? layoutRimLabels(
    groups.map((g, i) => ({ id: String(i), angle: ((g.cutPosition / Math.max(1, length)) * TAU + TAU) % TAU, text: `${g.names.slice(0, 3).join(' · ')}${g.names.length > 3 ? ' …' : ''} (${(g.cutPosition + 1).toLocaleString()})` })),
    { cx: center, cy: center, ringRadius: restrictionInner, labelRadius: restrictionOuter + 24, lineHeight: Math.round(15 * labelScale) },
  ) : [];
  const step = tickStep(length);
  const ticks = Array.from({ length: Math.floor((length - 1) / step) + 1 }, (_, i) => i * step).filter(p => p < length);
  const status = selectionLabel(document, selection, customLabel);
  const rangeSegments = selection && !selection.annotationId && selection.start !== selection.end
    ? (selection.start < selection.end ? [{ start: selection.start, end: selection.end }] : [{ start: selection.start, end: length }, { start: 0, end: selection.end }].filter(part => part.end > part.start))
    : [];
  const selectAnnotation = (annotation: Annotation) => {
    const segments = annotationSegments(annotation);
    onSelect({
      start: segments[0]!.start,
      end: segments[segments.length - 1]!.end,
      source: 'map',
      annotationId: annotation.id,
    });
  };

  return (
    <section class={`grid gap-4 ${hideSelectionRail ? '' : '2xl:grid-cols-[minmax(0,1fr)_15rem]'}`} aria-label="Circular plasmid map workspace">
      <div class="min-w-0 rounded-xl border border-slate-200 bg-[#f8fafc] p-3 dark:border-slate-700 dark:bg-slate-950">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span class="font-semibold text-[#172554] dark:text-slate-100">Circular annotation map</span>
          <div class="flex flex-wrap items-center gap-3">
            <span class="flex items-center gap-1.5" role="group" aria-label="Map zoom">
              <button type="button" aria-label="Zoom out" class="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40 dark:border-slate-600" disabled={zoom <= 1} onClick={() => zoomBy(0.8)}>−</button>
              <button type="button" aria-label="Zoom in" class="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40 dark:border-slate-600" disabled={zoom >= 6} onClick={() => zoomBy(1.25)}>+</button>
              <button type="button" class="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40 dark:border-slate-600" disabled={zoom === 1} onClick={() => setZoom(1)}>Fit</button>
              <span class="font-mono" aria-live="polite">{zoom.toFixed(1)}×</span>
            </span>
            <label class="flex items-center gap-1.5"><input type="checkbox" checked={showRestrictions} onChange={toggleRestrictions} /> Restriction sites</label>
            <label class="flex items-center gap-1.5"><input type="checkbox" checked={showOrfs} onChange={toggleOrfs} /> Predicted ORFs</label>
          </div>
        </div>
        <div ref={pane} tabIndex={zoom > 1 ? 0 : undefined} role={zoom > 1 ? 'group' : undefined} aria-label={zoom > 1 ? 'Zoomed circular map, scrollable' : undefined} class={`overflow-auto ${zoom > 1 ? 'max-h-[75vh] cursor-grab' : ''}`}
          onPointerDown={e => { if (zoom <= 1 || (e.target as Element).closest('[role="button"]')) return; const el = e.currentTarget; panDrag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }; el.setPointerCapture?.(e.pointerId); }}
          onPointerMove={e => { const d = panDrag.current; if (!d) return; e.currentTarget.scrollLeft = d.left - (e.clientX - d.x); e.currentTarget.scrollTop = d.top - (e.clientY - d.y); }}
          onPointerUp={() => { panDrag.current = null; }} onPointerCancel={() => { panDrag.current = null; }}>
        <svg viewBox={`${-margin} 0 ${mapSize + 2 * margin} ${mapSize}`} style={{ width: `${zoom * 100}%`, maxWidth: `${980 * zoom}px` }} class="mx-auto block select-none" role="img" aria-label={`Circular map of ${document.name}`}>
          <circle cx={center} cy={center} r="166" fill="#fff" stroke="#cbd5e1" stroke-width="2" />
          <circle cx={center} cy={center} r="150" fill="none" stroke="#e2e8f0" stroke-width="12" />

          {document.annotations.flatMap(annotation => annotationSegments(annotation).map((segment, index) => {
            const lane = lanes.get(annotation.id) ?? 0;
            const inner = 172 + lane * 18;
            const selected = selection?.annotationId === annotation.id;
            const range = displayRange(segment.start, segment.end, document.topology);
            const label = `${annotation.name}, ${range} bp, ${strandLabel(annotation.location.strand)} strand`;
            return (
              <g key={`${annotation.id}-${index}`} role="button" tabIndex={0} aria-label={label} onClick={() => selectAnnotation(annotation)} onKeyDown={event => activate(event, () => selectAnnotation(annotation))} class={INTERACTIVE_CLASS}>
                <path d={arcPath(center, segment.start, segment.end, length, inner, inner + 13, annotation.location.strand)} fill={annotationColor(annotation)} stroke={selected ? AMBER : '#fff'} stroke-width={selected ? 3 : 1}>
                  <title>{label}</title>
                </path>
              </g>
            );
          }))}

          {document.annotations.map(annotation => {
            const seg = [...annotationSegments(annotation)].sort((x, y) => (y.end - y.start) - (x.end - x.start))[0];
            if (!seg) return null;
            const arcPx = ((seg.end - seg.start) / Math.max(1, length)) * TAU * 128;
            const name = annotation.name;
            if (arcPx < name.length * 6 + 8) return null;
            const id = `plasmid-arc-${annotation.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
            return <g key={`label-${annotation.id}`} aria-hidden="true" pointer-events="none">
              <path id={id} d={textArc(center, 128, seg.start, seg.end, length)} fill="none" />
              <text font-size="11" font-weight="600" fill={annotationColor(annotation)}><textPath href={`#${id}`} startOffset="50%" text-anchor="middle">{name}</textPath></text>
            </g>;
          })}

          {showOrfs && orfs.flatMap(orf => orf.location.segments.map((segment, index) => {
            const range = displayRange(segment.start, segment.end, document.topology);
            const label = `Predicted ORF ${orf.frame > 0 ? `+${orf.frame}` : orf.frame}, ${range} bp, ${strandLabel(orf.strand)} strand`;
            const selectOrf = () => onSelect({ start: orf.location.segments[0]!.start, end: orf.location.segments[orf.location.segments.length - 1]!.end, source: 'analysis', annotationId: orf.id });
            return <g key={`${orf.id}-${index}`} role="button" tabIndex={0} aria-label={label} onClick={selectOrf} onKeyDown={event => activate(event, selectOrf)} class={INTERACTIVE_CLASS}><path d={arcPath(center, segment.start, segment.end, length, orfInner, orfOuter, orf.strand)} fill={TEAL} opacity="0.72"><title>{label}</title></path></g>;
          }))}

          {ticks.map(position => {
            const angle = angleFor(position, length);
            const a = point(center, 166, angle), b = point(center, 160, angle), t = point(center, 150, angle);
            return <g key={position} aria-hidden="true"><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={SLATE} stroke-width="1" /><text x={t.x} y={t.y} text-anchor="middle" dominant-baseline="middle" font-size="9" fill={SLATE}>{position === 0 ? '1' : position.toLocaleString()}</text></g>;
          })}

          {showRestrictions && groups.map((group, index) => {
            const label = rim.find(l => l.id === String(index));
            if (!label) return null;
            const first = group.sites[0]!;
            const selectSite = () => onSelect({ start: first.start, end: first.end, source: 'analysis' });
            const unique = group.cutCount === 1;
            return <g key={`${first.id}`} role="button" tabIndex={0} aria-label={`${group.names[0]}, cut at ${displayPosition(group.cutPosition)} bp`} onClick={selectSite} onKeyDown={event => activate(event, selectSite)} class={INTERACTIVE_CLASS}>
              <polyline points={`${label.rim.x},${label.rim.y} ${label.elbow.x},${label.elbow.y} ${label.anchor.x - label.side * 4},${label.anchor.y}`} fill="none" stroke="#94a3b8" stroke-width="0.8" />
              <text x={label.anchor.x} y={label.anchor.y} dominant-baseline="middle" text-anchor={label.side === 1 ? 'start' : 'end'} font-size={12.5 * labelScale} font-weight={unique ? 700 : 500} fill={INK}>{label.text}</text>
              <title>{group.names.join(', ')} cut at {displayPosition(group.cutPosition)} bp{group.cutCount > 1 ? ` (${group.cutCount} sites)` : ' (unique)'}</title>
            </g>;
          })}

          {selection && rangeSegments.length > 0 && <g role="img" aria-label={`Selected range ${displayRange(selection.start, selection.end, document.topology)} bp`}>
            <title>{`Selected range ${displayRange(selection.start, selection.end, document.topology)} bp`}</title>
            {rangeSegments.map(part => <path key={part.start} d={arcPath(center, part.start, part.end, length, 158, 170, 0)} fill={AMBER} stroke={AMBER} stroke-width="2" />)}
            {(() => { const middle = selection.start < selection.end ? (selection.start + selection.end) / 2 : ((selection.start + selection.end + length) / 2) % length; const tick = point(center, 138, angleFor(middle, length)); return <text x={tick.x} y={tick.y} text-anchor="middle" dominant-baseline="middle" font-size="11" font-weight="700" fill={INK}>{displayPosition(selection.start)}</text>; })()}
          </g>}

          <text x={center} y={center - 18} text-anchor="middle" font-size="18" font-weight="700" fill={INK}>{document.name}</text>
          <text x={center} y={center + 5} text-anchor="middle" font-size="12" font-family="monospace" fill={SLATE}>{length.toLocaleString()} bp</text>
          <text x={center} y={center + 27} text-anchor="middle" font-size="11" fill={SLATE}>{document.topology}</text>
        </svg>
        </div>
      </div>

      {!hideSelectionRail && <aside data-testid="plasmid-selection" aria-live="polite" class="min-h-24 rounded-xl border border-[#cbd5e1] bg-white p-4 text-sm shadow-sm dark:border-slate-700 dark:bg-slate-900 2xl:w-60">
        <p class="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Selection</p>
        <p class="font-semibold text-[#172554] dark:text-slate-100">{status.name}</p>
        <p class="mt-1 font-mono text-xs text-slate-600 dark:text-slate-400">{status.range}</p>
      </aside>}
    </section>
  );
}
