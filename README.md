# Bio-Bench

Free, open-source lab tools that show their work: calculators, protein and DNA tools,
binding and alignment, gel analysis, and a study-design planner. Runs entirely in your
browser, installs as an app on phones and laptops, works offline, and keeps your projects
on your device.

**Live app:** https://dzyla.github.io/toolbox/

## Why
- Every result carries its formula, assumptions and references.
- Methods & Assurance records each tool's stated method scope and software evidence.
- Reference-value fixtures apply only where a tool is labelled reference-tested; documented and review-required workflows state their different evidence and limits.
- No accounts, no tokens, no tracking, no server.
- AGPL-3.0: anyone can use, host and improve it; hosted forks must stay open.

## Status
Rebuild in progress (see `docs/roadmap.md` for the backlog). The original tools were audited on 2026-09-02
(`docs/science-audit-2026-09-02.md`); calculations are being ported into `src/core` with
tool-specific tests and methods records. Reference-value fixtures are used where the
Methods & Assurance status says reference-tested. The design is in
`docs/superpowers/specs/2026-09-02-bio-bench-rebuild-design.md`. The frozen originals
are kept in `legacy/` for reference only and are not deployed.

## Develop
```bash
npm install
npm run dev
npm test
```
See `CONTRIBUTING.md` for the science rules and how to add a tool.

## Methods, assurance, and study design

Use **Methods & Assurance** in the app to find each tool's method scope and software
evidence. It distinguishes source-tested methods from documented methods and workflows
that require review; these labels are not experimental, assay, or clinical certification.

**Experimental Design & Power Planner** provides local planning estimates for two
independent groups. Its outputs aid study planning and do not replace assay validation,
protocol controls, or a statistical analysis plan.

## Cloning hub

Load a vector and inserts once, then design NEBuilder / Gibson assemblies, In-Fusion
clonings, restriction-ligation clonings and Q5 amino-acid mutations (`Y127F, H443T`).
You get primers, a bench protocol from your stock concentrations and the finished
construct as a map and GenBank file. Designs follow the NEBuilder, Takara In-Fusion, NEB
ligation and NEBaseChanger rules and are checked against reference outputs from those
tools; `docs/cloning-hub.md` states what is verified and where results differ.

## Plasmid editor

The Plasmid Editor & Map opens pasted raw DNA, FASTA, and GenBank records, plus FASTA,
GenBank, and SnapGene sequence files. Projects saved from this workspace stay in the
browser's local storage on the device; they are not uploaded or synchronized.

- **Map and sequence side by side.** The default Split view shows the circular (or linear) map next to the sequence editor, so selecting on one highlights the other. Features, Enzymes, Primers, Edit, Analysis and History open as panels below; File ▾ holds open, save and export.
- **Fast plasmid processing.** The Plasmid ▾ menu reverse-complements the whole plasmid (features flip with it), sets the origin at the cursor or selection, makes it linear or circular, and copies the whole sequence, its reverse complement or FASTA. Detect features ▾ chooses what automatic annotation looks for: DNA elements, protein tags (His, FLAG, HA, Myc, Strep …), fusion partners and reporters (GFP, mCherry, MBP, GST, SUMO), cleavage and targeting sites, and signal-peptide/TM candidates; protein features are found inside every ORF with the Protein workbench's definitions and mapped back to DNA, on either strand. Show ▾ hides or shows whole feature types. The sequence view draws each ORF's protein along the DNA, and the ORFs panel and the selection bar copy the protein of an ORF, feature or selection (in the displayed reading frame).
- **Check a plasmid against sequencing.** The Check panel (open by default) aligns pasted or uploaded Sanger/Nanopore reads (FASTA or raw DNA, forward or reverse, across the origin) to the plasmid, calls substitutions and indels, names the protein consequence for coding features (missense, nonsense, synonymous, frameshift), shows per-feature coverage and uncovered gaps, flags calls that sit only at read ends, can mark variants on the map, and copies a text report. Everything runs in the browser; `.ab1` traces are not read directly, so export FASTA base calls.
- **Copy like SnapGene.** Select by dragging (it auto-scrolls), double-click a feature or enzyme label, or Shift+arrows. Ctrl+C copies the DNA, Ctrl+Shift+C the reverse complement; Copy ▾ and the right-click menu add complement, FASTA, translation and the GenBank range, plus cut, paste, delete and reverse-complement of the selection. A toast confirms each copy.
- **Edit the sequence.** Unlock editing in the sequence pane, then type bases, paste DNA, cut, delete, or use the Edit tab (insert DNA, insert a protein as a codon-optimized CDS, set the origin, reverse-complement a region or the whole plasmid, circular/linear). Features keep pointing at the same bases through every edit, including across the origin; undo, redo and a History tab restore any earlier version.
- **Read it like a sequence file.** Both strands, translation in any frame or in the frame of the selected feature, feature bars, enzyme cut labels, a ruler, find on both strands, and a status line with length, GC and Tm of the selection.
- **Restriction analysis.** The full REBASE commercial enzyme set (isoschizomers grouped), unique 6+ cutters on the maps by default, a filterable enzyme table, and a virtual digest with a schematic gel.
- **Features and primers.** Detect exact short elements (tags, protease sites, promoters, sequencing primer sites), add primers by their 3'-anchored binding sites, and promote predicted ORFs to CDS annotations explicitly.
- **Maps.** Circular map with leader-line enzyme labels that never overlap, feature names along the arcs and a bp scale; linear map; SVG export.

Download the current document as GenBank or FASTA. SnapGene files can be imported, but native SnapGene export is not available.

## Codon optimizer

Back-translate a protein into DNA for E. coli, human, mouse, CHO, S. cerevisiae, Pichia, S. pombe, Drosophila, Sf9, C. elegans, zebrafish, Xenopus, Arabidopsis, tobacco or B. subtilis (Kazusa usage tables). Designs hold local GC limits, keep chosen restriction sites and motifs out on both strands, limit homopolymers and open the start region, and are offered as one highest-CAI design plus usage-matched variants to test. Every design is translated back and checked against the input.

## Citing
See `CITATION.cff`; GitHub shows a "Cite this repository" button.

## License
Code: AGPL-3.0-only (`LICENSE`). Data files under `src/data/`: CC-BY-SA-4.0 (`LICENSE-DATA`). Derivatives of both code and data must stay open source under the same terms.
