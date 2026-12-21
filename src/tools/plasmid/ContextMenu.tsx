import { useEffect, useRef } from 'preact/hooks';

export interface MenuItem { label: string; hint?: string; disabled?: boolean; onSelect: () => void; separator?: boolean }

/** A small keyboard-navigable popup menu. Closes on Escape, outside click, scroll and selection. */
export function ContextMenu({ x, y, items, onClose, label }: { x: number; y: number; items: MenuItem[]; onClose: () => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    first?.focus({ preventScroll: true });
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', key, true); window.removeEventListener('blur', onClose); };
  }, []);
  const left = Math.min(x, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 250);
  const top = Math.min(y, (typeof window !== 'undefined' ? window.innerHeight : 800) - items.length * 32 - 16);
  return <div ref={ref} role="menu" aria-label={label} class="fixed z-50 min-w-56 rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-xl dark:border-slate-600 dark:bg-slate-800" style={{ left: `${left}px`, top: `${top}px` }}>
    {items.map((item, i) => item.separator
      ? <hr key={i} class="my-1 border-slate-200 dark:border-slate-700" />
      : <button key={item.label} role="menuitem" type="button" disabled={item.disabled} onClick={() => { onClose(); item.onSelect(); }}
        class="flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none disabled:opacity-40 dark:hover:bg-slate-700 dark:focus-visible:bg-slate-700">
        <span>{item.label}</span>{item.hint && <span class="text-xs text-slate-400">{item.hint}</span>}
      </button>)}
  </div>;
}
