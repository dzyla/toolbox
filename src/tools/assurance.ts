import type { ToolId } from './registry';

export type AssuranceStatus = 'reference-tested' | 'method-documented' | 'review-required';

export interface ToolAssurance {
  status: AssuranceStatus;
  reviewed: string;
  scope: string;
  verification: string;
}

const reviewed = '2026-09-11';

/**
 * Method-level assurance for the registered Bio-Bench tools. These statuses
 * describe software-method evidence, not wet-lab, assay, or clinical validity.
 */
export const ASSURANCE: Record<ToolId, ToolAssurance> = {
  'study-design': { status: 'reference-tested', reviewed, scope: 'Planning estimates for independent two-group, paired, and balanced one-way ANOVA sample size, power, and detectable effect (exact noncentral t and F).', verification: 'Independent noncentral-t fixtures, closed-form identities, published Cohen/G*Power designs, seeded Monte Carlo checks, and UI tests cover supported designs; software checks do not validate experiments or assays.' },
  'method-comparison': { status: 'method-documented', reviewed, scope: 'Bland-Altman bias, 95% limits of agreement with confidence intervals, percent and log variants, and a proportional-bias check.', verification: 'Core tests cover hand-computed fixtures and tabulated t critical values for the published formulas.' },
  molarity: { status: 'method-documented', reviewed, scope: 'Molarity, mass-concentration, and C1V1 dilution arithmetic.', verification: 'Calculator behavior tests cover representative inputs.' },
  buffers: { status: 'reference-tested', reviewed: '2026-10-01', scope: 'Buffer recipes from declared stocks, solids and hydrate forms, plus buffer pH design (titrate or mix acid and base forms), temperature-dependent pKa, Davies ionic-strength correction and the predicted pH at a working temperature.', verification: 'Reference fixtures: Tris pH 8.0 at 25 °C reads 8.588 at 4 °C, 0.1 M phosphate pH 7.0 is about 61 % dibasic as in the standard table, HEPES and Tris titrant equivalents from closed-form speciation, Davies and speciation identities, plus audited supplier molecular-weight fixtures. Software checks do not replace calibrating a pH meter.' },
  centrifuge: { status: 'reference-tested', reviewed, scope: 'RPM/RCF conversion and rotor k-factor timing calculations.', verification: 'Rotor preset and conversion fixtures exercise the core formulas.' },
  'master-mix': { status: 'method-documented', reviewed, scope: 'Reaction master-mix scaling with configurable excess and dead volume.', verification: 'Calculator behavior tests cover representative reaction setups.' },
  'ammonium-sulfate': { status: 'method-documented', reviewed, scope: 'Ammonium-sulfate mass estimates for specified saturation cuts; the sequence-based cut window is an uncalibrated heuristic.', verification: 'Calculator behavior tests cover temperature and cut selection.' },
  cryoem: { status: 'method-documented', reviewed, scope: 'Cryo-EM sampling, box-size, dose, and CTF planning calculations, plus FSC curve import with resolution read-out at 0.143 and 0.5 (curves are imported, not computed; column auto-detection for non-RELION text is heuristic).', verification: 'Interface tests cover representative planning inputs and displays; FSC parsing and threshold crossing are tested against analytic curves and RELION-format fixtures, not against real cryoSPARC exports.' },
  fitting: { status: 'method-documented', reviewed, scope: 'Curve fitting for declared 4PL, linear, kinetic, and exponential models.', verification: 'Component tests cover model selection and fitted-result rendering.' },
  sec: { status: 'review-required', reviewed, scope: 'Chromatography calibration, trace review, gradient planning, and UV-Vis calculations.', verification: 'Core and UI tests preserve explicit review gates for exploratory workflows.' },
  diafiltration: { status: 'method-documented', reviewed, scope: 'Diafiltration volume cycles and dialysis kinetic estimates.', verification: 'Interface tests cover mode changes and representative simulations.' },
  dsf: { status: 'method-documented', reviewed, scope: 'Thermal-shift derivative, Boltzmann-fit, and delta-Tm calculations.', verification: 'Core and UI tests cover representative thermal-shift fixtures.' },
  detergent: { status: 'method-documented', reviewed, scope: 'CMC, micelle mass, and protein-detergent-complex sizing estimates.', verification: 'Core tests cover representative detergent calculations.' },
  protein: { status: 'method-documented', reviewed, scope: 'Protein sequence composition, molecular mass, pI, and digest analysis.', verification: 'Core tests cover sequence-analysis behavior and edge cases.' },
  structure: { status: 'reference-tested', reviewed: '2026-10-25', scope: 'mmCIF and PDB parsing, full and modelled sequence extraction with modified-residue parents, FASTA export, interface residues and coordinate metrics; 3D rendering by Mol*.', verification: 'Reference fixtures from RCSB (1UBQ, 3KZ5 label/auth chains and unmodelled ends, 4HHB entities and ligands, 1L2Y models, a selenomethionine entry) with CIF/PDB parity and synthetic contact geometry; Mol* rendering is UI-tested only.' },
  'protein-conc': { status: 'method-documented', reviewed, scope: 'Protein concentration conversions from absorbance and declared coefficients.', verification: 'Calculator behavior tests cover representative concentration inputs.' },
  nucleic: { status: 'method-documented', reviewed, scope: 'Nucleic-acid concentration, mass, copy-number, and melting estimates.', verification: 'Core tests cover sequence and concentration calculation behavior.' },
  sequence: { status: 'review-required', reviewed, scope: 'Sequence viewing, editing, annotation, and local format transformations.', verification: 'Interface tests cover editing behavior, not biological interpretation.' },
  plasmid: { status: 'method-documented', reviewed: '2026-12-21', scope: 'Plasmid sequence editing with feature tracking (insert, delete, replace, origin change, reverse complement), maps, ORFs, restriction mapping with the full REBASE commercial set, virtual digest, short-element feature detection, primer binding sites, and GenBank import/export.', verification: 'Core tests check that edits keep every feature on the same bases (including across the origin), undo restores the original, restriction sites match REBASE patterns on both strands and across the origin, digest fragments sum to the plasmid length, and primer sites are exact 3-prime matches. Feature detection finds only exact short library matches; it does not replace curated annotation.' },
  cloning: { status: 'reference-tested', reviewed: '2026-09-28', scope: 'In-silico NEBuilder/Gibson, In-Fusion, restriction-ligation and amino-acid SDM design, with primers, bench protocols and product sequences. Golden Gate is an amounts-and-cycling calculator only. NEBaseChanger designs that place the change inside the primer, and Takara gene-specific primer lengths, are not reproduced exactly.', verification: 'NEBuilder primers, Tm, Ta and products match 220 reference designs; the NEB Tm calculation matches 5,220 reference values; In-Fusion homology extensions match 9 Takara designs exactly; NEBaseChanger 5′-tail primers match 8 designs; digests match Biopython on two plasmids. Reference outputs are stored under tests/fixtures. Software checks do not validate wet-lab performance.' },
  'rare-codons': { status: 'review-required', reviewed, scope: 'Codon-use summaries, pause clusters, and expression-strain suggestions.', verification: 'Interface tests cover displayed heuristics; expression outcomes need review.' },
  'codon-opt': { status: 'method-documented', reviewed: '2026-12-21', scope: 'Back-translation of a protein into host-tuned DNA: CAI, local GC window, excluded motifs, homopolymer limit, start-region pairing and usage-matched variants (Kazusa usage tables).', verification: 'Core tests check that every design translates back to the input protein for four hosts, that forbidden motifs (IUPAC, both strands, across codon boundaries) and GC windows are held, determinism per seed and distribution of usage-matched designs. Expression outcomes are not validated.' },
  align: { status: 'reference-tested', reviewed, scope: 'Pairwise global and local sequence alignment with declared scoring matrices.', verification: 'Core alignment fixtures verify expected scoring and alignment results.' },
  'seq-matrix': { status: 'method-documented', reviewed, scope: 'Multi-sequence identity, similarity, conservation, and matrix visualization.', verification: 'Component tests cover representative matrix and heatmap behavior.' },
  binding: { status: 'method-documented', reviewed, scope: 'Equilibrium binding fractions, Kd, Hill, and Cheng-Prusoff calculations.', verification: 'Core tests cover representative equilibrium calculation cases.' },
  primers: { status: 'reference-tested', reviewed, scope: 'Primer thermodynamics, 3-prime stability, hairpin, dimer, and Ta estimates.', verification: 'SantaLucia reference-value fixtures exercise thermodynamic calculations.' },
  qpcr: { status: 'method-documented', reviewed, scope: 'Cq table processing, standard-curve checks, and relative-expression calculations.', verification: 'Core tests cover representative qPCR calculation fixtures.' },
  'silent-sites': { status: 'method-documented', reviewed, scope: 'Single-nucleotide synonymous changes that destroy or create restriction sites in a coding sequence.', verification: 'Core tests cover hand-built cases and a brute-force cross-check against an independent restriction-site scanner.' },
  tags: { status: 'reference-tested', reviewed, scope: 'Protease cleavage, affinity-tag, and virtual SDS-PAGE sequence simulations.', verification: 'Literature-pinned protease and tag fixtures exercise the scientific core.' },
  gel: { status: 'method-documented', reviewed, scope: 'Gel and blot annotation, ladder-assisted sizing, and densitometry workflows.', verification: 'Core transform and export tests cover image-processing behavior.' },
  measure: { status: 'method-documented', reviewed, scope: 'Calibrated image distance and area measurement from user-defined scale.', verification: 'Interface tests cover calibration and coordinate-rescaling behavior.' },
  flow: { status: 'method-documented', reviewed: '2026-10-27', scope: 'List-mode FCS 2.0/3.0/3.1 reading for many files at once (parameters matched by $PnN), spillover compensation, linear/log/arcsinh display scales, overlay and per-sample plots, range/rectangle/polygon/split gates shared across samples, per-sample population statistics, and gate definitions as versioned JSON. Logicle scaling, correlated modes and multi-data-set files are not supported.', verification: 'Core tests round-trip generated FCS files (integer, float, double, both byte orders, escaped delimiters, compensation), check gate and statistic values against hand-computed populations, evaluate one gate tree on files with different column orders, and round-trip and validate gate JSON. Not validated against instrument-vendor software.' },
  colonies: { status: 'method-documented', reviewed, scope: 'On-device colony marking, counting, and calibrated plate-density summaries.', verification: 'Core SI-unit fixtures and interface tests cover counting workflows.' },
  hemocytometer: { status: 'method-documented', reviewed, scope: 'Hemocytometer cell-count, viability, and seeding-density calculations.', verification: 'Calculator behavior tests cover representative counting inputs.' },
  tally: { status: 'method-documented', reviewed, scope: 'Named manual counters with user-set limits and totals.', verification: 'Interface tests cover counter state and limit behavior.' },
  plate: { status: 'method-documented', reviewed, scope: 'Multi-well layout, serial dilution, normalization, and curve-fit planning.', verification: 'Component tests cover representative plate layout and analysis flows.' },
  'plate-reader': { status: 'method-documented', reviewed, scope: 'Plate-reader matrix parsing, blanking, QC, normalization, and fit export.', verification: 'Core and UI tests cover representative plate-reader fixtures.' },
  culture: { status: 'method-documented', reviewed, scope: 'Cell-culture passaging, seeding, growth, and harvest timing estimates.', verification: 'Interface tests cover presets, regression, and predictor behavior.' },
  timers: { status: 'method-documented', reviewed, scope: 'Browser-local countdown, stopwatch, and multi-timer timekeeping.', verification: 'Interface tests cover timer controls and state transitions.' },
  protocols: { status: 'method-documented', reviewed, scope: 'Stepwise protocol checklists with browser-local timer support.', verification: 'Interface tests cover protocol and timer interaction behavior.' },
  colors: { status: 'reference-tested', reviewed, scope: 'Scientific palette generation, color-vision simulation, contrast, and export.', verification: 'Published color-science and WCAG anchor fixtures exercise the core.' },
  'unit-converter': { status: 'method-documented', reviewed, scope: 'Laboratory and customary-unit conversions across declared dimensions.', verification: 'Core and UI tests cover representative conversion fixtures.' },
};

export function assuranceFor(toolId: string): ToolAssurance {
  const assurance = ASSURANCE[toolId];
  if (!assurance) throw new Error(`No assurance record is registered for tool "${toolId}".`);
  return assurance;
}

export function assuranceSummary(): Record<AssuranceStatus, number> {
  return Object.values(ASSURANCE).reduce<Record<AssuranceStatus, number>>(
    (total, record) => ({ ...total, [record.status]: total[record.status] + 1 }),
    { 'reference-tested': 0, 'method-documented': 0, 'review-required': 0 },
  );
}
