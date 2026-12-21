import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { PRESET_PLASMIDS, calculateGC } from '@/core/plasmid';
import { legacyPlasmidToDocument } from '@/core/plasmid/legacy';
import { findDocumentOrfs, findDocumentRestrictionSites } from '@/core/plasmid/analysis';
import type { PlasmidDocument } from '@/core/plasmid/model';
import { getProject, saveProject } from '@/lib/projects';
import { downloadSvg } from '@/lib/export';
import { newId } from '@/lib/id';
import type { ToolProps } from '@/tools/registry';
import { SciencePanel } from '@/app/components/SciencePanel';
import { initialWorkspace, selectRange, clearSelection, undoWorkspace, redoWorkspace, applyDocumentEdit, restoreVersion, type Selection } from './workspace';
import { replaceRange, reverseComplementRange, reverseComplementSeq } from '@/core/plasmid/edit';
import { copyText } from './clipboard';
import { newFeatures } from '@/core/plasmid/features';
import { DEFAULT_SETS, detectProteinFeatures, sameFeature, type DetectSets } from '@/core/plasmid/protein-features';
import { DetectMenu, PlasmidMenu, ShowMenu } from './QuickTools';
import { OrfPanel } from './OrfPanel';
import { addAnnotation } from '@/core/plasmid/document';
import { ImportToolbar } from './ImportToolbar';
import { CircularMap } from './CircularMap';
import { LinearMap } from './LinearMap';
import { SequenceEditor } from './SequenceEditor';
import { EnzymePanel, FeaturePanel, PrimerPanel, EditPanel, HistoryPanel, labelVersion, type EditRequest, type SiteFilter } from './Panels';
import { AnnotationTable } from './AnnotationTable';
import { AnnotationInspector } from './AnnotationInspector';
import { CheckPanel } from './CheckPanel';
import { AnalysisPanel } from './AnalysisPanel';
import { SCIENCE } from './science';
import { restoreDocument } from './restore';

const VIEWS = ['Split view', 'Circular map', 'Linear map', 'Sequence'] as const;
type View = typeof VIEWS[number];
const PANELS = ['Check', 'ORFs', 'Features', 'Enzymes', 'Primers', 'Edit', 'Analysis', 'History'] as const;
type Panel = typeof PANELS[number];

export default function PlasmidView({ projectId }: ToolProps) {
  const [workspace, setWorkspace] = useState(() => initialWorkspace(legacyPlasmidToDocument(PRESET_PLASMIDS[0]!)));
  const [view, setView] = useState<View>('Split view');
  const [splitMap, setSplitMap] = useState<'circular' | 'linear'>('circular');
  const [panel, setPanel] = useState<Panel | null>('Check');
  const [autoAnnotate, setAutoAnnotate] = useState(true);
  const [sets, setSets] = useState<DetectSets>(DEFAULT_SETS);
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(new Set());
  const [localProjectId, setLocalProjectId] = useState<string | undefined>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [minOrfAa, setMinOrfAa] = useState(50);
  const [maxOrfAa, setMaxOrfAa] = useState(0);
  const [restrictionFilter, setRestrictionFilter] = useState<SiteFilter | 'unique6'>('unique6');
  const [customEnzymes, setCustomEnzymes] = useState<string[]>(['EcoRI', 'BamHI', 'HindIII', 'XhoI', 'NdeI', 'NcoI']);
  const [caret, setCaret] = useState(0);
  const [showOrfs, setShowOrfs] = useState(true);
  const mapRef = useRef<HTMLDivElement>(null);
  const openGeneration = useRef(0);
  const document = workspace.document;

  useEffect(() => {
    setLocalProjectId(undefined);
    if (!projectId) return;
    let active = true;
    const generation = ++openGeneration.current;
    void getProject(projectId).then(project => {
      if (!active || generation !== openGeneration.current) return;
      if (!project || project.toolId !== 'plasmid') throw new Error('The requested plasmid project was not found.');
      setWorkspace(initialWorkspace(restoreDocument(project.state)));
      setLocalProjectId(project.id);
      setError('');
      setNotice(`Restored local project: ${project.name}.`);
    }).catch(cause => {
      if (active && generation === openGeneration.current) setError(cause instanceof Error ? cause.message : 'Could not restore this project.');
    });
    return () => { active = false; };
  }, [projectId]);

  // Ctrl+C anywhere in the workspace (for example after clicking a map feature) copies the selected DNA.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'c') return;
      if ((event.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (globalThis.getSelection?.()?.toString()) return;
      const sel = workspace.selection;
      if (!sel || sel.start === sel.end) return;
      const seq = workspace.document.sequence;
      const piece = sel.start < sel.end ? seq.slice(sel.start, sel.end) : seq.slice(sel.start) + seq.slice(0, sel.end);
      event.preventDefault();
      void copyText(event.shiftKey ? reverseComplementSeq(piece) : piece).then(ok => setNotice(ok ? `Copied ${piece.length.toLocaleString()} bp${event.shiftKey ? ' (reverse complement)' : ''}.` : 'Copy was blocked by the browser.'));
    };
    globalThis.document.addEventListener('keydown', onKey);
    return () => globalThis.document.removeEventListener('keydown', onKey);
  }, [workspace.selection, workspace.document]);

  // Selection never changes these dependencies or the displayed prediction set.
  const orfs = useMemo(() => findDocumentOrfs(document, { minLengthAa: minOrfAa, maxLengthAa: maxOrfAa }), [document, minOrfAa, maxOrfAa]);
  const sites = useMemo(() => findDocumentRestrictionSites(document), [document]);
  const filteredSites = useMemo(() => sites.filter(site => restrictionFilter === 'all'
    || (restrictionFilter === 'unique6' && site.cutCount === 1 && site.recognitionSeq.replace(/N/g, '').length >= 6)
    || (restrictionFilter === 'unique' && site.cutCount === 1)
    || (restrictionFilter === 'dual' && site.cutCount === 2)
    || (restrictionFilter === 'custom' && customEnzymes.includes(site.enzyme))), [sites, restrictionFilter, customEnzymes]);
  const shownDocument = useMemo(() => (hiddenTypes.size ? { ...document, annotations: document.annotations.filter(a => !hiddenTypes.has(a.type)) } : document), [document, hiddenTypes]);
  const typeCounts = useMemo(() => { const m = new Map<string, number>(); for (const a of document.annotations) m.set(a.type, (m.get(a.type) ?? 0) + 1); return [...m].sort((x, y) => y[1] - x[1]); }, [document]);
  const onSelect = (selection: Selection) => setWorkspace(current => selectRange(current, selection));

  const commit = (next: PlasmidDocument, label: string) => setWorkspace(current => applyDocumentEdit(current, labelVersion(next, label)));
  /** Runs one sequence edit (typing, paste, insert) and reports what happened to features. */
  const performEdit = (req: EditRequest): boolean => {
    try {
      const r = replaceRange(workspace.document, req.start, req.end, req.insert);
      let next = r.document;
      if (req.annotation && req.insert) {
        const a = req.annotation;
        const start = req.start + (a.offset ?? 0);
        next = addAnnotation(next, { id: `manual-${newId()}`, name: a.name, type: a.type, color: a.color, qualifiers: a.qualifiers, source: 'manual', location: { strand: a.strand, segments: [{ start, end: req.start + req.insert.length }] } });
      }
      commit(next, req.label);
      setError('');
      setNotice(`${req.label}.${r.removed.length ? ` ${r.removed.length} feature${r.removed.length > 1 ? 's' : ''} lay inside the replaced bases and ${r.removed.length > 1 ? 'were' : 'was'} removed (${r.removed.slice(0, 3).map(x => x.name).join(', ')}). Undo restores them.` : ''}`);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The edit could not be applied.');
      return false;
    }
  };
  const withDetected = (doc: PlasmidDocument): { doc: PlasmidDocument; added: number } => {
    try {
      const dna = sets.dna ? newFeatures(doc) : [];
      const protein = detectProteinFeatures(doc, findDocumentOrfs(doc, { minLengthAa: 30 }), sets)
        .filter(p => !dna.some(d => sameFeature(d, p)));
      let d = doc;
      for (const a of [...dna, ...protein]) { try { d = addAnnotation(d, { ...a, source: 'detected' }); } catch { /* duplicate id: already present */ } }
      return { doc: d, added: d.annotations.length - doc.annotations.length };
    } catch { return { doc, added: 0 }; }
  };
  const openDocument = (next: PlasmidDocument) => {
    ++openGeneration.current;
    const { doc, added } = autoAnnotate ? withDetected(next) : { doc: next, added: 0 };
    setWorkspace(initialWorkspace(doc));
    setLocalProjectId(undefined);
    setError('');
    setNotice(`Loaded ${next.name} with ${next.annotations.length} preserved annotations${added ? ` and ${added} auto-detected feature${added > 1 ? 's' : ''} (Undo removes them)` : ''}.`);
  };
  const detectNow = () => {
    const { doc, added } = withDetected(document);
    if (!added) { setNotice('No new standard features were found.'); return; }
    commit(doc, `Auto-annotate ${added} features`);
    setNotice(`Added ${added} detected feature${added > 1 ? 's' : ''}. Undo removes them.`);
  };
  const saveLocal = async () => {
    const generation = openGeneration.current;
    const id = localProjectId ?? newId();
    await saveProject({ id, toolId: 'plasmid', name: document.name, version: 2, state: { schemaVersion: 2, document } });
    if (generation !== openGeneration.current) return;
    setLocalProjectId(id);
    setNotice(`Saved ${document.name} locally. It is available from Recent projects.`);
  };
  const exportSvg = () => {
    const svg = mapRef.current?.querySelector('svg');
    if (!svg) throw new Error('Open a circular or linear map to export SVG.');
    downloadSvg(svg, `${document.name}_plasmid_map.svg`);
  };

  const undo = () => setWorkspace(undoWorkspace);
  const redo = () => setWorkspace(redoWorkspace);
  const mapKind = view === 'Circular map' ? 'circular' : view === 'Linear map' ? 'linear' : splitMap;
  const split = view === 'Split view';
  const mapNode = view === 'Sequence' ? null : mapKind === 'circular'
    ? <CircularMap document={shownDocument} selection={workspace.selection} onSelect={onSelect} orfs={showOrfs ? orfs : []} restrictionSites={filteredSites} labelScale={split ? 1.25 : 1} hideSelectionRail={split} />
    : <LinearMap document={shownDocument} selection={workspace.selection} onSelect={onSelect} orfs={showOrfs ? orfs : []} restrictionSites={filteredSites} hideSelectionRail={split} />;
  const sequenceNode = view === 'Circular map' || view === 'Linear map' ? null
    : <SequenceEditor document={shownDocument} selection={workspace.selection} onSelect={onSelect} onClear={() => setWorkspace(clearSelection)} onEdit={performEdit} onUndo={undo} onRedo={redo} sites={filteredSites} onCaret={setCaret} orfs={orfs}
      onAddFeature={f => { try { commit(addAnnotation(document, { id: newId(), name: f.name, type: f.type, location: { segments: [{ start: f.start, end: f.end }], strand: f.strand }, qualifiers: {}, source: 'manual' }), `Add feature ${f.name}`); setNotice(`Added feature ${f.name}.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add the feature.'); } }}
      onReverseComplement={(start, end) => { try { commit(reverseComplementRange(document, start, end), `Reverse-complement ${start + 1}–${end}`); setNotice(`Reverse-complemented ${start + 1}–${end}.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not reverse-complement.'); } }} />;

  const inspector = <div class="max-h-[32rem] overflow-y-auto" tabIndex={0} role="group" aria-label="Feature details"><AnnotationInspector workspace={workspace} onWorkspaceChange={setWorkspace} orfs={orfs} /></div>;
  const tabClass = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm focus-visible:outline-2 ${on ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`;
  return <section class="mx-auto max-w-[110rem] space-y-3 p-2 sm:p-4">
    <header class="flex flex-wrap items-baseline gap-x-4"><h1 class="text-xl font-bold sm:text-2xl">⭕ Plasmid Editor &amp; Map</h1><p class="text-sm text-slate-500 dark:text-slate-400">Edit, annotate, digest and export a plasmid. Everything stays on this device.</p></header>
    <div class="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900 sm:p-4">
      <ImportToolbar document={document} onOpen={openDocument} onSave={saveLocal} onUndo={undo} onRedo={redo}
        canUndo={workspace.history.past.length > 0} canRedo={workspace.history.future.length > 0}
        onExportSvg={exportSvg} canExportSvg={view !== 'Sequence'} notice={notice} error={error} onError={setError} />
      <section aria-label="Analysis settings" class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-950">
        <label class="flex items-center gap-2">Restriction sites<select class="rounded border border-slate-300 bg-transparent px-2 py-1" value={restrictionFilter} onChange={event => setRestrictionFilter(event.currentTarget.value as SiteFilter | 'unique6')}><option value="unique6">Unique 6+ cutters</option><option value="unique">All unique cutters</option><option value="dual">Dual cutters</option><option value="all">All sites</option><option value="custom">My enzyme list</option><option value="none">Hidden</option></select></label>
        <label class="flex items-center gap-2"><input type="checkbox" checked={showOrfs} onChange={event => setShowOrfs(event.currentTarget.checked)} />Predicted ORFs on maps</label>
        <label class="flex items-center gap-2">ORF size (aa) <input aria-label="Minimum ORF size (aa)" class="w-20 rounded border border-slate-300 bg-transparent px-2 py-1" type="number" min="1" value={minOrfAa} onInput={event => setMinOrfAa(Math.max(1, Math.floor(Number(event.currentTarget.value) || 1)))} /> to <input aria-label="Maximum ORF size (aa)" class="w-20 rounded border border-slate-300 bg-transparent px-2 py-1" type="number" min="0" value={maxOrfAa} onInput={event => setMaxOrfAa(Math.max(0, Math.floor(Number(event.currentTarget.value) || 0)))} /> <span class="text-xs text-slate-600 dark:text-slate-400">(0 = no maximum)</span></label>
        <p data-testid="plasmid-orf-summary" class="ml-auto font-mono text-sm">{orfs.length} ORFs · {calculateGC(document.sequence).toFixed(1)}% GC</p>
      </section>
      <div class="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Plasmid views" class="flex flex-wrap gap-2">
          {VIEWS.map(name => <button key={name} role="tab" aria-selected={view === name} class={tabClass(view === name)} onClick={() => setView(name)}>{name}</button>)}
        </div>
        {split && <span class="inline-flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700" role="group" aria-label="Map style">
          {(['circular', 'linear'] as const).map(k => <button key={k} type="button" aria-pressed={splitMap === k} class={`rounded-md px-2.5 py-1 text-xs ${splitMap === k ? 'bg-slate-200 dark:bg-slate-700' : ''}`} onClick={() => setSplitMap(k)}>{k === 'circular' ? 'Circular' : 'Linear'}</button>)}
        </span>}
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <PlasmidMenu document={document} caret={Math.min(caret, document.sequence.length)} selection={workspace.selection} onChange={commit} onNotice={setNotice} />
          <ShowMenu counts={typeCounts} hidden={hiddenTypes} onToggle={t => setHiddenTypes(cur => { const n = new Set(cur); if (n.has(t)) n.delete(t); else n.add(t); return n; })} onAll={show => setHiddenTypes(show ? new Set() : new Set(typeCounts.map(([t]) => t)))} />
          <DetectMenu sets={sets} onSets={setSets} auto={autoAnnotate} onAuto={setAutoAnnotate} onRun={detectNow} />
        </div>
      </div>
      <div class={split ? 'grid items-start gap-3 xl:grid-cols-2' : ''}>
        {mapNode && <div class={`min-w-0 space-y-3 ${split ? 'xl:sticky xl:top-2 xl:max-h-[calc(100vh-1rem)] xl:overflow-y-auto' : ''}`} tabIndex={split ? 0 : undefined} role={split ? 'group' : undefined} aria-label={split ? 'Map and feature details' : undefined}>
          <div ref={mapRef} class="min-w-0 select-none">{mapNode}</div>
          {split && inspector}
        </div>}
        {sequenceNode && <div class="min-w-0">{sequenceNode}</div>}
      </div>
      <div class={`grid items-start gap-3 ${split ? '' : 'xl:grid-cols-[minmax(0,1fr)_320px]'}`}>
        <div class="min-w-0 space-y-3">
          <div class="flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <div role="tablist" aria-label="Plasmid panels" class="flex flex-wrap gap-2">
              {PANELS.map(name => <button key={name} role="tab" aria-selected={panel === name} aria-controls="plasmid-panel" class={tabClass(panel === name)} onClick={() => setPanel(panel === name ? null : name)}>{name}</button>)}
            </div>
            {!panel && <span class="self-center text-xs text-slate-500 dark:text-slate-400">Choose a panel: features, enzymes and digest, primers, insert and transform tools, history.</span>}
          </div>
          {panel && <div id="plasmid-panel" role="tabpanel" class="min-w-0 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            {panel === 'Check' && <CheckPanel document={document} onSelect={onSelect} onAdd={(list, label) => { try { let d = document; for (const a of list) d = addAnnotation(d, a); commit(d, label); setNotice(`${label}.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add the variants.'); } }} />}
            {panel === 'ORFs' && <OrfPanel document={document} orfs={orfs} onSelect={onSelect} onAdd={(list, label) => { try { let d = document; for (const a of list) d = addAnnotation(d, a); commit(d, label); setNotice(`${label}.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add the feature.'); } }} />}
            {panel === 'Enzymes' && <EnzymePanel document={document} filter={restrictionFilter === 'unique6' ? 'unique' : restrictionFilter} onFilter={setRestrictionFilter} custom={customEnzymes} onCustom={setCustomEnzymes} onSelect={onSelect} />}
            {panel === 'Features' && <div class="space-y-6">
              <FeaturePanel document={document} onAdd={(list, label) => { try { let d = document; for (const a of list) d = addAnnotation(d, a); commit(d, label); setNotice(`${label}.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add features.'); } }} />
              <AnnotationTable document={document} selection={workspace.selection} onSelect={onSelect} />
            </div>}
            {panel === 'Primers' && <PrimerPanel document={document} onSelect={onSelect} onAdd={a => { try { commit(addAnnotation(document, a), `Add primer ${a.name}`); setNotice(`Added primer ${a.name}.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add the primer.'); } }} />}
            {panel === 'Edit' && <EditPanel document={document} selection={workspace.selection} caret={Math.min(caret, document.sequence.length)} onEdit={performEdit} onReplaceDocument={(d, label) => { commit(d, label); setNotice(`${label}.`); }} />}
            {panel === 'History' && <HistoryPanel workspace={workspace} onRestore={index => setWorkspace(current => restoreVersion(current, index))} />}
            {panel === 'Analysis' && <AnalysisPanel workspace={workspace} onWorkspaceChange={setWorkspace} orfs={orfs} restrictionSites={filteredSites} />}
          </div>}
        </div>
        {!split && inspector}
      </div>
    </div>
    <SciencePanel science={SCIENCE} />
  </section>;
}
