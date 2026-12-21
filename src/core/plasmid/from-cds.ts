import type { PlasmidDocument } from './model';

/** A linear document holding one coding sequence, ready to open in the plasmid editor. */
export function cdsDocument(name: string, dna: string, id: string): PlasmidDocument {
  const clean = dna.toUpperCase();
  return {
    id, name, sequence: clean, topology: 'linear',
    annotations: [{ id: 'cds-1', name, type: 'CDS', location: { strand: 1, segments: [{ start: 0, end: clean.length }] }, qualifiers: {}, color: '#2563eb', source: 'manual' }],
    provenance: { format: 'fasta', parserVersion: 'codon-optimizer-1', warnings: [] },
  };
}
