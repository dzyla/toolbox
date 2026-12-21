import type { Science } from '@/app/components/SciencePanel';

export const SCIENCE: Science = {
  title: 'Plasmid editing, mapping, restriction analysis, and ORF prediction',
  formulas: [
    'θ(bp) = (position / length) × 360°',
    'GC(%) = (count(G) + count(C)) / total_bases × 100',
    'ORF length (aa) = (stop_position - start_position) / 3',
    'Edit of bases [s, e) by n bases: positions < s are unchanged, positions >= e move by n - (e - s), a feature spanning an insertion grows, a cut feature end moves to the edit boundary, and a feature wholly inside the replaced bases is removed',
    'Restriction cut: top-strand cut = site start + offset; bottom-strand cut offset from REBASE; fragments of a circular digest = number of cuts',
  ],
  assumptions: [
    'Coordinates are 1-indexed, starting from base 1 to the full plasmid length N.',
    'Circular topology wraps seamlessly across the origin (0/N bp boundary) for restriction cleavage and ORFs.',
    'Standard genetic code (NCBI translation table 1) is used for translation with ATG initiation.',
    'Restriction sites use the REBASE commercial enzyme list bundled with the app; methylation sensitivity (Dam, Dcm, CpG), star activity, buffer compatibility and partial digests are not modelled. The gel is a schematic with migration proportional to log(size).',
    'Feature detection matches a small library of short exact sequences on both strands. It will miss variants and long elements; check every annotation against your own reference.',
    'Editing never guesses: ambiguity codes are accepted, anything else is rejected, and an edit that removes features says so and can be undone.',
  ],
  references: [
    { text: 'SnapGene Molecular Biology Reference: Designing and Annotating Plasmids', url: 'https://www.snapgene.com/resources/plasmid-files' },
    { text: 'NEB Restriction Enzyme Database (REBASE)', url: 'http://rebase.neb.com/rebase/rebase.html' },
  ],
  verified: '2026-12-21',
};
