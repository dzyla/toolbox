import type { Science } from '@/app/components/SciencePanel';

export const SCIENCE: Science = {
  title: 'Codon Optimizer (protein to DNA)',
  formulas: [
    'w_k = f_k / max(f of the synonymous codons) ; relative adaptiveness (Sharp & Li 1987)',
    'CAI = exp( (1/L) × Σ ln w_k ) over sense codons, Met and Trp excluded',
    '"Max" design: choose the codon string that maximizes Σ ln w_k subject to the constraints (Viterbi search over the previous two codons, so motifs up to 9 nt are excluded exactly)',
    '"Usage-matched" design: maximize Σ [ ln(fraction_k) + Gumbel noise ] ; a seeded sample that follows the host\'s own codon distribution, so several seeds give different designs',
    'Local GC: fraction of G+C in every sliding window of the chosen size must lie in the chosen range (repaired by synonymous swaps after the search)',
    'Start-region openness: base pairs in the first 48 nt from a maximum-pair RNA fold (a count of pairs, not a free energy); synonymous swaps in codons 2-16 that lower it are kept',
  ],
  assumptions: [
    'Codon usage is Kazusa (Nakamura et al. 2000) for E. coli, human, S. cerevisiae and S. frugiperda. The yeast table is S. cerevisiae, so it is only an approximation for Pichia; Sf9 is the insect table. CHO and HEK use the human table.',
    'Codon usage predicts expression only in part. mRNA structure, tRNA supply, protein folding, toxicity and the expression system matter as much. Test several variants rather than one "best" sequence.',
    'The start-region term uses a quick maximum-pair fold, not a nearest-neighbour energy model, and does not include the 5\' UTR or Shine-Dalgarno sequence of your vector.',
    'Avoided motifs are matched in the CDS only (both strands, 3-9 nt, IUPAC allowed). Sites formed with vector sequence at the cloning junctions are not checked, and neither are cryptic splice sites, polyadenylation signals or methylation sensitivity.',
    'Codons used less than the minimum fraction for their residue are not offered (default 10%).',
    'Every design is translated back and compared with the input protein; a mismatch stops the run.',
  ],
  references: [
    { text: 'Sharp PM, Li WH. The codon adaptation index. Nucleic Acids Res. 1987;15(3):1281-1295.', url: 'https://doi.org/10.1093/nar/15.3.1281' },
    { text: 'Nakamura Y, Gojobori T, Ikemura T. Codon usage tabulated from international DNA sequence databases. Nucleic Acids Res. 2000;28(1):292.', url: 'https://doi.org/10.1093/nar/28.1.292' },
    { text: 'Kudla G, Murray AW, Tollervey D, Plotkin JB. Coding-sequence determinants of gene expression in Escherichia coli. Science. 2009;324(5924):255-258.', url: 'https://doi.org/10.1126/science.1170160' },
    { text: 'Welch M, et al. Design parameters to control synthetic gene expression in Escherichia coli. PLoS ONE. 2009;4(9):e7002.', url: 'https://doi.org/10.1371/journal.pone.0007002' },
    { text: 'Papandreou G, Yuille A. Perturb-and-MAP random fields. ICCV 2011.', url: 'https://doi.org/10.1109/ICCV.2011.6126242' },
  ],
  verified: '2026-12-21',
};
