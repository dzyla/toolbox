import { describe, expect, it } from 'vitest';
import { findDocumentOrfs } from '@/core/plasmid/analysis';
import { detectProteinFeatures } from '@/core/plasmid/protein-features';
import { locationSequence } from '@/core/plasmid/coordinates';
import { translateDNA } from '@/core/plasmid';
import { reverseComplementSeq } from '@/core/plasmid/edit';
import type { PlasmidDocument } from '@/core/plasmid/model';

const filler = (n: number, seed: number) => { let s = seed, o = ''; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; o += 'ACGT'[(s >> 16) & 3]; } return o; };
// ATG + 40 filler codons (no stops) + HHHHHH + GS linker + FLAG (DYKDDDDK) + stop
const codonsOf = (aa: string) => aa.split('').map(a => ({ M: 'ATG', H: 'CAC', G: 'GGC', S: 'AGC', D: 'GAT', Y: 'TAT', K: 'AAA', L: 'CTG', A: 'GCG' }[a]!)).join('');
const orfDna = 'ATG' + codonsOf('L'.repeat(1) + 'A'.repeat(40)) + codonsOf('HHHHHH') + codonsOf('GS') + codonsOf('DYKDDDDK') + 'TAA';
const make = (seq: string): PlasmidDocument => ({ id: 'd', name: 'p', sequence: seq, topology: 'circular', annotations: [], provenance: { format: 'fasta', parserVersion: 't', warnings: [] } });

describe('protein feature detection on plasmid ORFs', () => {
  it('finds tags in a forward ORF and maps them onto the DNA', () => {
    const seq = filler(150, 3).replace(/ATG/g, 'ACG') + orfDna + filler(150, 4).replace(/ATG/g, 'ACG');
    const doc = make(seq);
    const orfs = findDocumentOrfs(doc, { minLengthAa: 30 });
    const found = detectProteinFeatures(doc, orfs);
    const his = found.find(f => /His/i.test(f.name))!;
    const flag = found.find(f => /^FLAG$/i.test(f.name))!;
    expect(his && flag).toBeTruthy();
    expect(translateDNA(locationSequence(seq, his.location))).toBe('HHHHHH');
    expect(translateDNA(locationSequence(seq, flag.location))).toBe('DYKDDDDK');
    expect(his.source).toBe('detected');
  });

  it('maps tags in a reverse-strand ORF with the right strand', () => {
    const seq = filler(150, 5).replace(/CAT/g, 'CAC') + reverseComplementSeq(orfDna) + filler(150, 6).replace(/CAT/g, 'CAC');
    const doc = make(seq);
    const found = detectProteinFeatures(doc, findDocumentOrfs(doc, { minLengthAa: 30 }));
    const his = found.find(f => /His/i.test(f.name))!;
    expect(his.location.strand).toBe(-1);
    expect(translateDNA(locationSequence(seq, his.location))).toBe('HHHHHH');
  });

  it('respects the category switches and skips features already annotated', () => {
    const seq = filler(150, 3).replace(/ATG/g, 'ACG') + orfDna + filler(150, 4).replace(/ATG/g, 'ACG');
    const doc = make(seq);
    const orfs = findDocumentOrfs(doc, { minLengthAa: 30 });
    expect(detectProteinFeatures(doc, orfs, { dna: true, tags: false, large: false, sites: false, topology: false })).toEqual([]);
    const all = detectProteinFeatures(doc, orfs);
    const again = detectProteinFeatures({ ...doc, annotations: all }, orfs);
    expect(again).toEqual([]);
  });
});
