import type { GelWorkspace } from './workspace';

/** One-line result of the automatic analysis, with a way to run it again. */
export function AutoBanner({ g }: { g: GelWorkspace }) {
  const { autoReport, lanes, handleAutoAnalyze, plane, allLanesAnalysis } = g;
  if (!plane) return null;
  const bandCount = allLanesAnalysis.reduce((n, a) => n + a.metrics.length, 0);
  const found = autoReport && autoReport !== 'none' ? autoReport : null;
  const unit = found?.kind === 'dna' ? 'bp' : 'kDa';
  return (
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-accent-200 bg-accent-50 px-3 py-1.5 text-xs text-slate-700 dark:border-accent-900 dark:bg-accent-950/40 dark:text-slate-200" data-testid="auto-banner">
      <span class="font-semibold">Auto</span>
      <span>
        {lanes.length} lane{lanes.length === 1 ? '' : 's'} · {bandCount} band{bandCount === 1 ? '' : 's'}
        {found
          ? <> · ladder in <strong>lane {found.laneIndex + 1}</strong>: {found.ladderName} ({found.matched}/{found.total} bands{found.confidence === 'high' ? '' : `, ${found.confidence} confidence`}; size unit {unit})</>
          : autoReport === 'none' ? <> · no ladder recognised — choose the ladder lane and preset on the left</> : null}
      </span>
      <button type="button" onClick={handleAutoAnalyze} class="ml-auto rounded border border-accent-300 bg-white px-2 py-0.5 font-medium text-accent-700 hover:bg-accent-100 dark:border-accent-800 dark:bg-slate-900 dark:text-accent-300 dark:hover:bg-slate-800" title="Re-detect lanes, bands, ladder lane and ladder preset from the image">
        Re-run auto-analysis
      </button>
    </div>
  );
}
