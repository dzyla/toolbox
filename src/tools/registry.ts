import type { ComponentType } from 'preact';

export type Category = 'calculators' | 'sequences' | 'gels' | 'counting' | 'plates' | 'timing' | 'figures';
export interface ToolProps { projectId?: string }
export interface ToolMeta {
  id: string; name: string; category: Category; icon: string; blurb: string;
  keywords: string[]; /** True only when the tool saves to and reopens from the projects store (`/p/:id`). */ hasProjects?: boolean; status?: 'ready' | 'porting' | 'planned';
  /** Research preview: surfaced on the home page and the tool page so visitors know before they use it. */
  preview?: string;
  load?: () => Promise<{ default: ComponentType<ToolProps> }>;
}

/** Identifier used by the tool registry and its cross-tool metadata indexes. */
export type ToolId = ToolMeta['id'];

export const CATEGORIES: Record<Category, { label: string; blurb: string; order: number }> = {
  calculators: { label: 'Calculators', blurb: 'Molarity, buffers, centrifuge, mixes', order: 1 },
  sequences:   { label: 'Sequences & Proteins', blurb: 'Protein parameters, DNA tools, alignment, binding', order: 2 },
  gels:        { label: 'Gels & Images', blurb: 'Annotate, quantify, measure', order: 3 },
  counting:    { label: 'Counting', blurb: 'Colonies, cells, tallies', order: 4 },
  plates:      { label: 'Plates & Culture', blurb: 'Layouts, seeding, passaging', order: 5 },
  timing:      { label: 'Timing & Protocols', blurb: 'Timers and step-by-step protocols', order: 6 },
  figures:     { label: 'Figures', blurb: 'Colours and export helpers', order: 7 },
};

export const TOOLS: ToolMeta[] = [
  { id: 'study-design', name: 'Experimental Design & Power Planner', category: 'calculators', icon: '📐',
    blurb: 'Plan sample size, power, and detectable effect for two groups, paired samples, or a one-way ANOVA', keywords: ['study design', 'experimental design', 'sample size', 'power', 'cohen', 'effect size', 'dropout', 't-test', 'paired t-test', 'anova', 'one-way anova', 'cohen f'],
    status: 'ready', load: () => import('./study-design/View') },
  { id: 'method-comparison', name: 'Method Comparison (Bland–Altman)', category: 'calculators', icon: '📉',
    blurb: 'Bias, 95% limits of agreement and a difference plot for two measurement methods', keywords: ['bland altman', 'bland-altman', 'method comparison', 'agreement', 'limits of agreement', 'bias', 'assay comparison', 'two methods', 'difference plot'],
    status: 'ready', load: () => import('./method-comparison/View') },
  { id: 'molarity', name: 'Molarity & Dilution', category: 'calculators', icon: '⚖️',
    blurb: 'Mass, moles, concentration and C1V1 = C2V2', keywords: ['molarity', 'dilution', 'c1v1', 'mass', 'moles', 'mw', 'stock'],
    status: 'ready', load: () => import('./molarity/View') },
  { id: 'buffers', name: 'Buffer & Media Recipes', category: 'calculators', icon: '🧪',
    blurb: 'Recipes from stocks and solids, hydrates, presets', keywords: ['buffer', 'recipe', 'tae', 'pbs', 'hepes', 'tris', 'media'],
    status: 'ready', load: () => import('./buffers/View') },
  { id: 'centrifuge', name: 'Centrifuge', category: 'calculators', icon: '🌀',
    blurb: 'RPM ↔ RCF and k-factor', keywords: ['rpm', 'rcf', 'g force', 'rotor', 'k-factor', 'centrifuge'],
    status: 'ready', load: () => import('./centrifuge/View') },
  { id: 'master-mix', name: 'Master Mix', category: 'calculators', icon: '🧫',
    blurb: 'Reaction mixes with excess and dead volume', keywords: ['pcr', 'master mix', 'reaction'],
    status: 'ready', load: () => import('./master-mix/View') },
  { id: 'ammonium-sulfate', name: 'Ammonium Sulfate', category: 'calculators', icon: '🧂',
    blurb: 'Salt to add for a saturation cut', keywords: ['ammonium sulfate', 'precipitation', 'saturation', 'salting out'],
    status: 'ready', load: () => import('./ammonium-sulfate/View') },
  { id: 'cryoem', name: 'Cryo-EM', category: 'calculators', icon: '❄️',
    blurb: 'Pixel size, Nyquist, box sizes, CTF / Thon rings, 2D classes & 3D MRC viewer', keywords: ['cryo-em', 'nyquist', 'box size', 'pixel', 'em', 'ctf', 'thon rings', 'mrc', 'mrcs', 'dose', 'class averages'],
    status: 'ready', load: () => import('./cryoem/View') },
  { id: 'fitting', name: 'Curve Fitting', category: 'calculators', icon: '📈',
    blurb: 'Fit 4PL (EC50), linear, Michaelis-Menten, and exponential models', keywords: ['fit', 'curve', 'regression', 'logistic', '4pl', 'ic50', 'ec50', 'exponential', 'michaelis-menten', 'linear', 'r2', 'residuals'],
    status: 'ready', load: () => import('./fitting/View') },
  { id: 'sec', name: 'Chromatography Workbench', category: 'calculators', icon: '🧪',
    blurb: 'SEC calibration, ÅKTA chromatogram review, and method planning', keywords: ['sec', 'gel filtration', 'chromatography', 'superdex', 'superose', 'kav', 'stokes radius', 'molecular weight', 'fplc', 'akta', 'ion exchange'],
    status: 'ready', load: () => import('./sec/View') },
  { id: 'diafiltration', name: 'Ultrafiltration & Dialysis', category: 'calculators', icon: '🔄',
    blurb: 'Centrifugal spin concentrator cycles (DFV) and dialysis kinetics', keywords: ['diafiltration', 'ultrafiltration', 'dialysis', 'amicon', 'vivaspin', 'mwco', 'buffer exchange', 'desalting', 'dfv'],
    status: 'ready', load: () => import('./diafiltration/View') },
  { id: 'dsf', name: 'Thermal Shift (DSF)', category: 'calculators', icon: '🔥',
    blurb: 'Protein stability, Tm from dF/dT, Boltzmann fit, and ΔTm screening', keywords: ['dsf', 'thermal shift', 'tm', 'melting', 'stability', 'sypro', 'nanodsf', 'boltzmann', 'unfolding'],
    status: 'ready', load: () => import('./dsf/View') },
  { id: 'detergent', name: 'Detergent & Micelles', category: 'calculators', icon: '🫧',
    blurb: 'CMC, micelle MW, free/micellar concentration, and PDC sizing', keywords: ['detergent', 'micelle', 'cmc', 'membrane protein', 'ddm', 'lmng', 'og', 'chaps', 'dialysis'],
    status: 'ready', load: () => import('./detergent/View') },
  { id: 'protein', name: 'Protein Workbench', category: 'sequences', icon: '🧬',
    blurb: 'MW, pI, ε280, instability, digests, plots', keywords: ['protein', 'pi', 'extinction', 'protparam', 'mw', 'kda', 'digest'],
    status: 'ready', load: () => import('./protein/View') },
  { id: 'structure', name: '3D Structure Viewer', category: 'sequences', icon: '🧊',
    blurb: 'Mol* 3D viewer for mmCIF and PDB: RCSB fetch, drag-and-drop files, sequences linked to 3D, FASTA export, ligands and interface residues', keywords: ['structure', 'pdb', '3d', 'protein', 'molstar', 'alphafold', 'rcsb', 'mmcif', 'cif', 'fasta', 'interface'],
    status: 'ready', load: () => import('./structure/View') },
  { id: 'protein-conc', name: 'Protein Concentration', category: 'sequences', icon: '📏',
    blurb: 'A280 to mg/mL and µM', keywords: ['a280', 'concentration', 'nanodrop', 'bradford', 'bca'],
    status: 'ready', load: () => import('./protein-conc/View') },
  { id: 'nucleic', name: 'Nucleic Acids', category: 'sequences', icon: '🧫',
    blurb: 'ng/µL to nM, Tm, oligo mass', keywords: ['dna', 'rna', 'tm', 'primer', 'oligo', 'a260'],
    status: 'ready', load: () => import('./nucleic/View') },
  { id: 'sequence', name: 'Sequence Annotator', category: 'sequences', icon: '🔤',
    blurb: 'Select, colour, annotate, and analyse protein, DNA, and RNA sequences', keywords: ['sequence', 'fasta', 'annotation', 'viewer', 'protein', 'dna', 'rna'],
    status: 'ready', load: () => import('./sequence/View') },
  { id: 'plasmid', name: 'Plasmid Editor', category: 'sequences', icon: '⭕',
    blurb: 'SnapGene-style plasmid editor: edit the sequence, full restriction-enzyme map, features, primers, virtual digest and gel, codon-optimized inserts, GenBank in and out', keywords: ['plasmid', 'snapgene', 'map', 'circular', 'restriction', 'orf', 'vector', 'editor', 'genbank', 'digest', 'primer', 'feature', 'insert', 'sequence editor'],
    status: 'ready', hasProjects: true, load: () => import('./plasmid/View') },
  { id: 'cloning', name: 'Cloning Hub', category: 'sequences', icon: '🧬',
    blurb: 'Design NEBuilder / Gibson, In-Fusion, restriction-ligation and amino-acid mutagenesis (Y127F) cloning: primers, protocols and the finished construct',
    keywords: ['cloning', 'gibson', 'nebuilder', 'hifi', 'infusion', 'in-fusion', 'mutagenesis', 'sdm', 'kld', 'nebasechanger', 'base changer', 'restriction', 'digest', 'ligation', 'golden gate', 'assembly', 'primer', 'vector', 'insert', 'q5'],
    status: 'ready', hasProjects: true, load: () => import('./cloning/View') },
  { id: 'rare-codons', name: 'Rare Codon Optimizer', category: 'sequences', icon: '⚠️',
    blurb: 'Codon Adaptation Index (CAI), pause clusters, and Rosetta strain advisor', keywords: ['codon', 'rare codon', 'cai', 'expression', 'rosetta', 'bl21', 'synonymous', 'translation', 'pause'],
    status: 'ready', load: () => import('./rare-codons/View') },
  { id: 'codon-opt', name: 'Codon Optimizer', category: 'sequences', icon: '🧬',
    blurb: 'Protein to DNA for E. coli, human/CHO, yeast or insect cells: CAI, local GC, sites to avoid, start-region openness, several variants', keywords: ['codon', 'optimization', 'optimisation', 'optimizer', 'back-translate', 'protein to dna', 'reverse translate', 'cai', 'expression', 'gene synthesis', 'harmonization'],
    status: 'ready', load: () => import('./codon-opt/View') },
  { id: 'align', name: 'Alignment', category: 'sequences', icon: '🔗',
    blurb: 'Pairwise global and local alignment', keywords: ['alignment', 'blosum', 'needleman', 'smith-waterman', 'align'],
    status: 'ready', load: () => import('./align/View') },
  { id: 'seq-matrix', name: 'Sequence Identity Matrix', category: 'sequences', icon: '🧬',
    blurb: 'Multi-sequence identity & similarity matrix with heatmap, Clustal MSA, and conservation', keywords: ['matrix', 'identity', 'similarity', 'heatmap', 'msa', 'multiple sequence alignment', 'clustal', 'blosum62', 'phylogeny', 'pairwise', 'conservation'],
    status: 'ready', load: () => import('./seq-matrix/View') },
  { id: 'binding', name: 'Binding Calculator', category: 'sequences', icon: '🧲',
    blurb: 'Kd, complex fractions, cooperativity, Ki', keywords: ['kd', 'binding', 'affinity', 'cheng-prusoff', 'hill', 'ki'],
    status: 'ready', load: () => import('./binding/View') },
  { id: 'primers', name: 'Primer QC & PCR Suite', category: 'sequences', icon: '🧬',
    blurb: 'Thermodynamic Tm, 3′ stability, hairpins, dimers, and Ta (Taq & Q5)', keywords: ['primer', 'pcr', 'tm', 'hairpin', 'dimer', 'annealing', 'oligo', 'santalucia', 'q5', 'taq'],
    status: 'ready', load: () => import('./primers/View') },
  { id: 'qpcr', name: 'qPCR / RT-qPCR Analyzer', category: 'sequences', icon: '📈',
    blurb: 'Import Cq tables, check standard curves, and calculate relative expression', keywords: ['qpcr', 'rt-qpcr', 'qPCR', 'cq', 'ct', 'miqe', 'delta delta cq', 'ddcq', 'pfaffl', 'gene expression'],
    status: 'ready', load: () => import('./qpcr/View') },
  { id: 'silent-sites', name: 'Silent Restriction Sites', category: 'sequences', icon: '🔬',
    blurb: 'Single-nucleotide silent changes that destroy or create restriction sites in a CDS', keywords: ['silent', 'restriction', 'site', 'synonymous', 'mutation', 'enzyme', 'cds', 'remove site', 'domestication', 'golden gate'],
    status: 'ready', load: () => import('./silent-sites/View') },
  { id: 'tags', name: 'Tag & Cleavage Simulator', category: 'sequences', icon: '✂️',
    blurb: 'Protease cleavage (TEV, 3C, Thrombin), tag library, and virtual SDS-PAGE', keywords: ['tag', 'cleavage', 'protease', 'tev', 'prescission', 'thrombin', 'his6', 'gst', 'mbp', 'sumo', 'sds-page'],
    status: 'ready', load: () => import('./tags/View') },
  { id: 'gel', name: 'Gel / Blot', category: 'gels', icon: '🩻',
    blurb: 'Annotate lanes, ladders and bands; quantify', keywords: ['gel', 'blot', 'western', 'ladder', 'densitometry', 'band'],
    status: 'ready', hasProjects: true, load: () => import('./gel/View') },
  { id: 'measure', name: 'Image Measurer', category: 'gels', icon: '📐',
    blurb: 'Calibrate and measure distances and areas', keywords: ['measure', 'scale bar', 'distance', 'area', 'ruler'],
    status: 'ready', load: () => import('./measure/View') },
  { id: 'flow', name: 'Flow Cytometry (FCS)', category: 'counting', icon: '🧬',
    blurb: 'Open FCS files, plot events, draw gates, and read population statistics', keywords: ['flow', 'cytometry', 'fcs', 'facs', 'gate', 'gating', 'histogram', 'compensation', 'spillover', 'scatter', 'population'],
    status: 'ready', load: () => import('./flow/View') },
  { id: 'colonies', name: 'Colony Counter', category: 'counting', icon: '🔴',
    blurb: 'Count colonies from a plate photo or live from the phone camera, on device', keywords: ['colony', 'cfu', 'plate', 'count', 'plaque', 'camera', 'phone', 'live'],
    status: 'ready', load: () => import('./colonies/View') },
  { id: 'hemocytometer', name: 'Hemocytometer', category: 'counting', icon: '🔬',
    blurb: 'Cell counts, viability and seeding', keywords: ['hemocytometer', 'cells', 'viability', 'trypan', 'count'],
    status: 'ready', load: () => import('./hemocytometer/View') },
  { id: 'tally', name: 'Tally Counter', category: 'counting', icon: '🔢',
    blurb: 'Named counters with limits', keywords: ['counter', 'tally'],
    status: 'ready', load: () => import('./tally/View') },
  { id: 'plate', name: 'Plate Layout & Reader', category: 'plates', icon: '🟦',
    blurb: 'Multi-well plate designer & reader processor: 6 to 384 wells, serial dilutions, normalization & curve fits', keywords: ['plate', '96', '384', 'wells', 'layout', 'reader', 'tecan', 'biotek', 'bmg', 'elisa', 'heatmap'],
    status: 'ready', load: () => import('./plate/View') },
  { id: 'plate-reader', name: 'Plate Reader Processor', category: 'plates', icon: '📊',
    blurb: '96 & 384-well matrix parser, blanks, %CV, Z\', and curve fit export', keywords: ['plate reader', 'tecan', 'biotek', 'bmg', 'heatmap', 'z-prime', 'cv', 'normalization', '96-well', '384-well'],
    status: 'ready', load: () => import('./plate-reader/View') },
  { id: 'culture', name: 'Cell Culture', category: 'plates', icon: '🧫',
    blurb: 'Passaging and seeding density', keywords: ['cell culture', 'passage', 'seeding', 'confluence', 'doubling'],
    status: 'ready', load: () => import('./culture/View') },
  { id: 'timers', name: 'Timers', category: 'timing', icon: '⏱️',
    blurb: 'Multiple countdowns and a stopwatch', keywords: ['timer', 'stopwatch', 'countdown', 'alarm'],
    status: 'ready', load: () => import('./timers/View') },
  { id: 'protocols', name: 'Protocols', category: 'timing', icon: '📋',
    blurb: 'Step-by-step protocols with timers', keywords: ['protocol', 'steps', 'checklist'],
    status: 'ready', hasProjects: true, load: () => import('./protocols/View') },
  { id: 'colors', name: 'Figure Colours', category: 'figures', icon: '🎨',
    blurb: 'Palettes, colour-blind check, PyMOL export', keywords: ['colors', 'colours', 'palette', 'pymol', 'colorblind', 'viridis', 'matplotlib', 'contrast'],
    status: 'ready', load: () => import('./colors/View') },
  { id: 'unit-converter', name: 'Unit Converter', category: 'calculators', icon: '🔄',
    blurb: 'Lab and US volume, weight, size, area, energy, temperature, radiation and pressure', keywords: ['unit', 'converter', 'convert', 'energy', 'temperature', 'fahrenheit', 'celsius', 'gallon', 'pound', 'inch', 'btu', 'bq', 'curie', 'sievert', 'dose', 'psi', 'mmhg', 'atm', 'bar'],
    status: 'ready', load: () => import('./unit-converter/View') },
];

export function findTool(id: string): ToolMeta | undefined {
  if (id === 'gibson' || id === 'mutagenesis') {
    return TOOLS.find(t => t.id === 'cloning');
  }
  return TOOLS.find(t => t.id === id);
}

export function searchTools(query: string): ToolMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return TOOLS;
  return TOOLS.filter(t => t.name.toLowerCase().includes(q) || t.blurb.toLowerCase().includes(q) || t.keywords.some(k => k.includes(q)));
}

export function toolsByCategory(tools: ToolMeta[] = TOOLS) {
  return (Object.keys(CATEGORIES) as Category[])
    .sort((a, b) => CATEGORIES[a].order - CATEGORIES[b].order)
    .map(category => ({ category, ...CATEGORIES[category], tools: tools.filter(t => t.category === category) }))
    .filter(g => g.tools.length > 0);
}
