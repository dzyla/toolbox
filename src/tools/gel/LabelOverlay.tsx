import { useRef } from 'preact/hooks';
import { leaderEnd, type PlacedLabel } from '@/core/gel/labels';
import type { GelWorkspace } from './workspace';

/**
 * Band labels as a vector overlay on top of the gel canvas. Every label can be dragged (or nudged with the arrow
 * keys) off the bands it would otherwise hide; the same positions are used by the PNG, SVG and print exports.
 */
export function LabelOverlay({ g }: { g: GelWorkspace }) {
  const { plane, placedLabels, labelMarginPx, labelOverrides, patchLabel, resetLabel, selectedLabelKey, setSelectedLabelKey } = g;
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ key: string; x: number; y: number; dx: number; dy: number; scale: number; moved: boolean } | null>(null);
  if (!plane) return null;
  const m = labelMarginPx;
  const vbW = plane.width + 2 * m;
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;

  const down = (e: PointerEvent, l: PlacedLabel) => {
    const svg = svgRef.current;
    if (!svg) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const ov = labelOverrides[l.key];
    drag.current = { key: l.key, x: e.clientX, y: e.clientY, dx: ov?.dx ?? 0, dy: ov?.dy ?? 0, scale: svg.getBoundingClientRect().width / vbW || 1, moved: false };
    setSelectedLabelKey(l.key);
    e.stopPropagation();
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const ddx = (e.clientX - d.x) / d.scale, ddy = (e.clientY - d.y) / d.scale;
    if (!d.moved && Math.hypot(ddx, ddy) < 2) return;
    d.moved = true;
    patchLabel(d.key, { dx: Math.round((d.dx + ddx) * 10) / 10, dy: Math.round((d.dy + ddy) * 10) / 10 });
  };
  const up = () => { drag.current = null; };
  const key = (e: KeyboardEvent, l: PlacedLabel) => {
    const step = e.shiftKey ? 10 : 2;
    const ov = labelOverrides[l.key];
    const dx = ov?.dx ?? 0, dy = ov?.dy ?? 0;
    if (e.key === 'ArrowLeft') patchLabel(l.key, { dx: dx - step });
    else if (e.key === 'ArrowRight') patchLabel(l.key, { dx: dx + step });
    else if (e.key === 'ArrowUp') patchLabel(l.key, { dy: dy - step });
    else if (e.key === 'ArrowDown') patchLabel(l.key, { dy: dy + step });
    else if (e.key === 'Delete' || e.key === 'Backspace') patchLabel(l.key, { hidden: true });
    else if (e.key === 'Escape' || e.key === '0') resetLabel(l.key);
    else if (e.key === 'Enter' || e.key === ' ') setSelectedLabelKey(l.key);
    else return;
    e.preventDefault();
  };

  return (
    <svg
      ref={svgRef}
      data-testid="label-overlay"
      viewBox={`${-m} 0 ${vbW} ${plane.height}`}
      class="absolute top-0 h-full overflow-visible pointer-events-none"
      style={{ left: pct(-m, plane.width), width: pct(vbW, plane.width) }}
      aria-label="Band labels"
    >
      {placedLabels.filter(l => !l.hidden).map(l => {
        const e = leaderEnd(l);
        const sel = l.key === selectedLabelKey;
        const fill = l.kind === 'mass' ? 'rgba(4,120,87,0.95)' : 'rgba(15,23,42,0.86)';
        const line = l.kind === 'mass' ? '#047857' : '#334155';
        return (
          <g key={l.key}>
            {l.leader && (
              <g pointer-events="none">
                <line x1={l.anchorX} y1={l.anchorY} x2={e.x} y2={e.y} stroke={line} stroke-width={Math.max(1, l.fontSize / 10)} />
                <circle cx={l.anchorX} cy={l.anchorY} r={Math.max(1.5, l.fontSize / 6)} fill={line} />
              </g>
            )}
            <g
              role="button"
              tabIndex={0}
              aria-label={`${l.kind === 'mass' ? 'Mass' : 'Size'} label ${l.text}. Drag or use arrow keys to move, Delete to hide, Escape to reset.`}
              data-testid="band-label"
              data-label-key={l.key}
              data-moved={l.moved ? 'true' : 'false'}
              class="pointer-events-auto cursor-grab active:cursor-grabbing outline-none"
              onPointerDown={ev => down(ev as PointerEvent, l)}
              onPointerMove={ev => move(ev as PointerEvent)}
              onPointerUp={up}
              onPointerCancel={up}
              onDblClick={() => resetLabel(l.key)}
              onKeyDown={ev => key(ev as KeyboardEvent, l)}
              onFocus={() => setSelectedLabelKey(l.key)}
              style={{ touchAction: 'none' }}
            >
              <rect x={l.x} y={l.y} width={l.w} height={l.h} rx={Math.max(2, l.fontSize / 5)} fill={fill} stroke={sel ? '#38bdf8' : l.moved ? '#facc15' : 'none'} stroke-width={sel ? 2 : 1.5} />
              <text x={l.x + l.w / 2} y={l.y + l.h / 2 + l.fontSize * 0.35} font-size={l.fontSize} font-weight="600" fill="#ffffff" text-anchor="middle" style={{ userSelect: 'none' }}>{l.text}</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/** Controls for the selected label and for the label set as a whole. */
export function LabelBar({ g }: { g: GelWorkspace }) {
  const { placedLabels, selectedLabel, patchLabel, resetLabel, resetAllLabels, changedLabelCount, showMwLabels, setShowMwLabels, s, set, massCalibration } = g;
  const hiddenCount = placedLabels.filter(l => l.hidden).length;
  return (
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300 min-h-[2rem]" data-testid="label-bar">
      <label class="flex items-center gap-1 cursor-pointer">
        <input type="checkbox" checked={showMwLabels} onChange={e => setShowMwLabels((e.target as HTMLInputElement).checked)} class="rounded" />
        Size labels
      </label>
      {massCalibration && (
        <label class="flex items-center gap-1 cursor-pointer">
          <input type="checkbox" checked={s.showMassLabels} onChange={e => set({ showMassLabels: (e.target as HTMLInputElement).checked })} class="rounded" />
          Mass labels
        </label>
      )}
      {selectedLabel && !selectedLabel.hidden ? (
        <span class="flex items-center gap-1.5">
          <span class="text-slate-500 dark:text-slate-400">Label</span>
          <input
            type="text"
            aria-label="Label text"
            value={selectedLabel.text}
            maxLength={40}
            onInput={e => { const v = (e.target as HTMLInputElement).value; patchLabel(selectedLabel.key, { text: v === selectedLabel.autoText ? '' : v }); }}
            class="w-28 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs dark:border-slate-600 dark:bg-slate-800"
          />
          <button type="button" onClick={() => patchLabel(selectedLabel.key, { hidden: true })} class="rounded border border-slate-300 px-1.5 py-0.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">Hide</button>
          <button type="button" onClick={() => resetLabel(selectedLabel.key)} disabled={!g.labelOverrides[selectedLabel.key]} class="rounded border border-slate-300 px-1.5 py-0.5 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800">Reset</button>
        </span>
      ) : (
        <span class="text-slate-500 dark:text-slate-400">Drag a label off a band to move it.</span>
      )}
      {changedLabelCount > 0 && (
        <button type="button" onClick={resetAllLabels} class="rounded border border-slate-300 px-1.5 py-0.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">
          Reset labels ({changedLabelCount}{hiddenCount ? `, ${hiddenCount} hidden` : ''})
        </button>
      )}
    </div>
  );
}
