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
import { replaceRange } from '@/core/plasmid/edit';
import { addAnnotation } from '@/core/plasmid/document';
import { ImportToolbar } from './ImportToolbar';
import { CircularMap } from './CircularMap';
import { LinearMap } from './LinearMap';
import { SequenceEditor } from './SequenceEditor';
import { EnzymePanel, FeaturePanel, PrimerPanel, EditPanel, HistoryPanel, labelVersion, type EditRequest, type SiteFilter } from './Panels';
import { AnnotationTable } from './AnnotationTable';
import { AnnotationInspector } from './AnnotationInspector';
import { AnalysisPanel } from './AnalysisPanel';
import { SCIENCE } from './science';
import { restoreDocument } from './restore';

const TABS = ['Circular map', 'Linear map', 'Sequence', 'Enzymes', 'Features', 'Primers', 'Edit', 'Analysis', 'History'] as const;
type Tab = typeof TABS[number];

export default function PlasmidView({ projectId }: ToolProps) {
  const [workspace, setWorkspace] = useState(() => initialWorkspace(legacyPlasmidToDocument(PRESET_PLASMIDS[0]!)));
  const [tab, setTab] = useState<Tab>('Circular map');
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

  // Selection never changes these dependencies or the displayed prediction set.
  const orfs = useMemo(() => findDocumentOrfs(document, { minLengthAa: minOrfAa, maxLengthAa: maxOrfAa }), [document, minOrfAa, maxOrfAa]);
  const sites = useMemo(() => findDocumentRestrictionSites(document), [document]);
  const filteredSites = useMemo(() => sites.filter(site => restrictionFilter === 'all'
    || (restrictionFilter === 'unique6' && site.cutCount === 1 && site.recognitionSeq.replace(/N/g, '').length >= 6)
    || (restrictionFilter === 'unique' && site.cutCount === 1)
    || (restrictionFilter === 'dual' && site.cutCount === 2)
    || (restrictionFilter === 'custom' && customEnzymes.includes(site.enzyme))), [sites, restrictionFilter, customEnzymes]);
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
  const openDocument = (next: PlasmidDocument) => {
    ++openGeneration.current;
    setWorkspace(initialWorkspace(next));
    setLocalProjectId(undefined);
    setError('');
    setNotice(`Loaded ${next.name} with ${next.annotations.length} preserved annotations.`);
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

  return <section class="mx-auto max-w-[92rem] space-y-4 p-3 sm:p-4">
    <header><h1 class="text-xl font-bold sm:text-2xl">⭕ Plasmid Editor &amp; Map</h1><p class="text-sm text-slate-500 dark:text-slate-400">Edit, annotate, digest and export a plasmid. Everything stays on this device.</p></header>
    <div class="space-y-4 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900 sm:p-4">
      <ImportToolbar document={document} onOpen={openDocument} onSave={saveLocal} onUndo={() => setWorkspace(undoWorkspace)} onRedo={() => setWorkspace(redoWorkspace)}
        canUndo={workspace.history.past.length > 0} canRedo={workspace.history.future.length > 0}
        onExportSvg={exportSvg} canExportSvg={tab === 'Circular map' || tab === 'Linear map'} notice={notice} error={error} onError={setError} />
      <section aria-label="Analysis settings" class="flex flex-wrap items-end gap-4 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-950">
        <label>Minimum ORF size (aa)<input class="block w-28 rounded border border-slate-300 bg-transparent px-2 py-1" type="number" min="1" value={minOrfAa} onInput={event => setMinOrfAa(Math.max(1, Math.floor(Number(event.currentTarget.value) || 1)))} /></label>
        <label>Maximum ORF size (aa)<input class="block w-28 rounded border border-slate-300 bg-transparent px-2 py-1" type="number" min="0" value={maxOrfAa} onInput={event => setMaxOrfAa(Math.max(0, Math.floor(Number(event.currentTarget.value) || 0)))} /></label>
        <span class="text-xs text-slate-500 dark:text-slate-400">Maximum 0 means unlimited</span>
        <label>Restriction sites<select class="block rounded border border-slate-300 bg-transparent px-2 py-1" value={restrictionFilter} onChange={event => setRestrictionFilter(event.currentTarget.value as SiteFilter | 'unique6')}><option value="unique6">Unique 6+ cutters</option><option value="unique">All unique cutters</option><option value="dual">Dual cutters</option><option value="all">All sites</option><option value="custom">My enzyme list</option><option value="none">Hidden</option></select></label>
        <label class="flex items-center gap-2"><input type="checkbox" checked={showOrfs} onChange={event => setShowOrfs(event.currentTarget.checked)} />Show predicted ORFs on maps</label>
        <p data-testid="plasmid-orf-summary" class="font-mono text-sm">{orfs.length} ORFs · {calculateGC(document.sequence).toFixed(1)}% GC</p>
      </section>
      <div role="tablist" aria-label="Plasmid views" class="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map(name => <button key={name} id={`plasmid-tab-${TABS.indexOf(name)}`} role="tab" aria-selected={tab === name} aria-controls="plasmid-panel" class={`rounded-lg px-3 py-2 text-sm focus-visible:outline-2 ${tab === name ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`} onClick={() => setTab(name)}>{name}</button>)}
      </div>
      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div id="plasmid-panel" role="tabpanel" aria-labelledby={`plasmid-tab-${TABS.indexOf(tab)}`} class="min-w-0" ref={mapRef}>
          {tab === 'Circular map' && <CircularMap document={document} selection={workspace.selection} onSelect={onSelect} orfs={showOrfs ? orfs : []} restrictionSites={filteredSites} />}
          {tab === 'Linear map' && <LinearMap document={document} selection={workspace.selection} onSelect={onSelect} orfs={showOrfs ? orfs : []} restrictionSites={filteredSites} />}
          {tab === 'Sequence' && <SequenceEditor document={document} selection={workspace.selection} onSelect={onSelect} onClear={() => setWorkspace(clearSelection)} onEdit={performEdit} onUndo={() => setWorkspace(undoWorkspace)} onRedo={() => setWorkspace(redoWorkspace)} sites={filteredSites} onCaret={setCaret} />}
          {tab === 'Enzymes' && <EnzymePanel document={document} filter={restrictionFilter === 'unique6' ? 'unique' : restrictionFilter} onFilter={setRestrictionFilter} custom={customEnzymes} onCustom={setCustomEnzymes} onSelect={onSelect} />}
          {tab === 'Features' && <div class="space-y-6">
            <FeaturePanel document={document} onAdd={(list, label) => { try { let d = document; for (const a of list) d = addAnnotation(d, a); commit(d, label); setNotice(`${label}.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add features.'); } }} />
            <AnnotationTable document={document} selection={workspace.selection} onSelect={onSelect} />
          </div>}
          {tab === 'Primers' && <PrimerPanel document={document} onSelect={onSelect} onAdd={a => { try { commit(addAnnotation(document, a), `Add primer ${a.name}`); setNotice(`Added primer ${a.name}.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add the primer.'); } }} />}
          {tab === 'Edit' && <EditPanel document={document} selection={workspace.selection} caret={Math.min(caret, document.sequence.length)} onEdit={performEdit} onReplaceDocument={(d, label) => { commit(d, label); setNotice(`${label}.`); }} />}
          {tab === 'History' && <HistoryPanel workspace={workspace} onRestore={index => setWorkspace(current => restoreVersion(current, index))} />}
          {tab === 'Analysis' && <AnalysisPanel workspace={workspace} onWorkspaceChange={setWorkspace} orfs={orfs} restrictionSites={filteredSites} />}
        </div>
        <div class="max-h-[40rem] overflow-y-auto"><AnnotationInspector workspace={workspace} onWorkspaceChange={setWorkspace} orfs={orfs} /></div>
      </div>
    </div>
    <SciencePanel science={SCIENCE} />
  </section>;
}
