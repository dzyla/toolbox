import { useMemo } from 'preact/hooks';
import { formatSize, formatMass } from '@/core/gel/calibration';
import { labelFontSize, labelMargin, layoutGelLabels, type LabelBand, type LabelOverride, type PlacedLabel } from '@/core/gel/labels';
import { massFlagSuffix } from '../analysis';
import type { GelCore, GelLadders, GelAnalysis } from '../workspace';

/** Band labels: automatic placement clear of the bands, plus the user's moves, renames and hides. */
export function useGelLabels(core: GelCore, ladders: GelLadders, analysis: GelAnalysis) {
  const { labelOverrides, setLabelOverrides, selectedLabelKey, setSelectedLabelKey, plane, s, showMwLabels, lanes } = core;
  const { activeLadder } = ladders;
  const { allLanesAnalysis, calibration, massCalibration } = analysis;

  const placedLabels: PlacedLabel[] = useMemo(() => {
    if (!plane) return [];
    const items: LabelBand[] = [];
    const marks: { laneId: string; y: number; halfH: number }[] = [];
    for (const item of allLanesAnalysis) {
      for (const m of item.metrics) {
        if (m.peakY === undefined) continue;
        const y = item.lane.y0 + m.peakY;
        const halfH = Math.max(3, Math.min(14, ((m.y1 ?? m.peakY + 6) - (m.y0 ?? m.peakY - 6)) / 2));
        marks.push({ laneId: item.lane.id, y, halfH });
        if (showMwLabels && calibration && m.sizeEst) items.push({ key: `${item.lane.id}|${m.bandId}|size`, laneId: item.lane.id, kind: 'size', text: formatSize(m.sizeEst, activeLadder.kind), y, halfH });
        if (s.showMassLabels && massCalibration && m.massEst !== null) items.push({ key: `${item.lane.id}|${m.bandId}|mass`, laneId: item.lane.id, kind: 'mass', text: formatMass(m.massEst, massCalibration.unit) + massFlagSuffix(m.massFlags), y, halfH });
      }
    }
    return layoutGelLabels({ lanes, items, marks, overrides: labelOverrides, imageWidth: plane.width, imageHeight: plane.height });
  }, [plane, lanes, allLanesAnalysis, showMwLabels, calibration, activeLadder, s.showMassLabels, massCalibration, labelOverrides]);

  const labelFont = plane ? labelFontSize(plane.width) : 10;
  const labelMarginPx = plane ? labelMargin(plane.width) : 70;

  const patchLabel = (key: string, patch: LabelOverride) => setLabelOverrides(prev => {
    const next: LabelOverride = { ...prev[key], ...patch };
    if (!next.dx) delete next.dx;
    if (!next.dy) delete next.dy;
    if (!next.text) delete next.text;
    if (!next.hidden) delete next.hidden;
    const out = { ...prev };
    if (Object.keys(next).length) out[key] = next; else delete out[key];
    return out;
  });
  const resetLabel = (key: string) => setLabelOverrides(prev => { const out = { ...prev }; delete out[key]; return out; });
  const resetAllLabels = () => { setLabelOverrides({}); setSelectedLabelKey(''); };
  const changedLabelCount = Object.keys(labelOverrides).length;
  const selectedLabel = placedLabels.find(l => l.key === selectedLabelKey);

  return { placedLabels, labelFont, labelMarginPx, patchLabel, resetLabel, resetAllLabels, changedLabelCount, selectedLabel, selectedLabelKey, setSelectedLabelKey };
}
export type GelLabels = ReturnType<typeof useGelLabels>;
