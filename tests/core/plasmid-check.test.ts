import { describe, expect, it } from 'vitest';
import { checkPlasmid, parseReads, variantLabel } from '@/core/plasmid/check';
import type { PlasmidDocument } from '@/core/plasmid/model';

// Deterministic pseudo-random plasmid (no long repeats so the seed is unambiguous).
function seq(n: number, seed = 7): string {
  let s = seed, out = '';
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; out += 'ACGT'[(s >> 16) & 3]; }
  return out;
}
const rc = (s: string) => s.split('').reverse().map(c => ({ A: 'T', C: 'G', G: 'C', T: 'A' }[c] ?? 'N')).join('');
// CDS ATG GCT AAA GAA TAA at 100..115 (forward).
const base = seq(1200);
const cds = 'ATGGCTAAAGAATAA';
const ref = base.slice(0, 100) + cds + base.slice(115);
const doc = (over: Partial<PlasmidDocument> = {}): PlasmidDocument => ({
  id: 'd', name: 'p', sequence: ref, topology: 'circular',
  annotations: [{ id: 'c1', name: 'toyCDS', type: 'CDS', location: { strand: 1, segments: [{ start: 100, end: 115 }] }, qualifiers: {}, source: 'manual' }],
  provenance: { format: 'fasta', parserVersion: 't', warnings: [] }, ...over,
});
const mutate = (s: string, pos: number, alt: string) => s.slice(0, pos) + alt + s.slice(pos + 1);
const read = (from: number, to: number, s = ref) => s.slice(from, to);

describe('plasmid check', () => {
  it('parses FASTA reads and raw sequence', () => {
    expect(parseReads('>a desc\nACGTACGTACGTACGTACGTAC\n>b\nGGGGCCCCAAAATTTTGGGGCCCC').map(r => r.name)).toEqual(['a', 'b']);
    expect(parseReads('ACGTACGTACGTACGTACGTAC')[0]!.name).toBe('read 1');
    expect(parseReads('ACGT')).toEqual([]);
  });

  it('verifies a clean read and reports coverage', () => {
    const r = checkPlasmid(doc(), [{ name: 'fwd', seq: read(40, 400) }]);
    expect(r.reads[0]!.aligned).toBe(true);
    expect(r.reads[0]!.identity).toBe(1);
    expect(r.variants).toEqual([]);
    expect(r.features[0]!.verdict).toBe('verified');
    expect(r.depth[200]).toBe(1);
    expect(r.depth[600]).toBe(0);
  });

  it('aligns reverse-strand reads', () => {
    const r = checkPlasmid(doc(), [{ name: 'rev', seq: rc(read(40, 400)) }]);
    expect(r.reads[0]!.strand).toBe(-1);
    expect(r.reads[0]!.identity).toBe(1);
  });

  it('finds a missense substitution and names the amino-acid change', () => {
    const mutated = mutate(ref, 106, 'C'); // GCT -> GCT? pos 106 is codon2 base... codon 2 = 103..105; 106..108 = AAA -> CAA (K3Q)
    const r = checkPlasmid(doc(), [{ name: 'm', seq: read(40, 400, mutated) }]);
    expect(r.variants).toHaveLength(1);
    const v = r.variants[0]!;
    expect(variantLabel(v)).toBe('107 A>C');
    expect(v.effects[0]!.consequence).toBe('missense');
    expect(v.effects[0]!.detail).toContain('p.K3Q');
    expect(r.features[0]!.verdict).toBe('variant');
  });

  it('calls nonsense, synonymous and frameshift changes', () => {
    const nonsense = checkPlasmid(doc(), [{ name: 'n', seq: read(40, 400, mutate(ref, 106, 'T')) }]); // AAA -> TAA
    expect(nonsense.variants[0]!.effects[0]!.consequence).toBe('nonsense');
    const syn = checkPlasmid(doc(), [{ name: 's', seq: read(40, 400, mutate(ref, 108, 'G')) }]); // AAA -> AAG
    expect(syn.variants[0]!.effects[0]!.consequence).toBe('synonymous');
    const del = ref.slice(0, 104) + ref.slice(105);
    const fs = checkPlasmid(doc(), [{ name: 'f', seq: read(40, 400, del) }]);
    const v = fs.variants.find(x => x.kind === 'del')!;
    expect(v).toBeTruthy();
    expect(v.effects[0]!.consequence).toBe('frameshift');
  });

  it('calls an insertion', () => {
    const ins = ref.slice(0, 250) + 'GG' + ref.slice(250);
    const r = checkPlasmid(doc(), [{ name: 'i', seq: read(40, 420, ins) }]);
    const v = r.variants.find(x => x.kind === 'ins')!;
    expect(v.alt).toBe('GG');
    expect(v.pos).toBe(250);
  });

  it('handles a read that crosses the origin of a circular plasmid', () => {
    const wrapped = ref.slice(1100) + ref.slice(0, 200);
    const r = checkPlasmid(doc(), [{ name: 'w', seq: wrapped }]);
    expect(r.reads[0]!.aligned).toBe(true);
    expect(r.reads[0]!.identity).toBe(1);
    expect(r.depth[1150]).toBe(1);
    expect(r.depth[50]).toBe(1);
  });

  it('rejects an unrelated read and ignores low-quality read ends', () => {
    expect(checkPlasmid(doc(), [{ name: 'x', seq: seq(300, 99) }]).reads[0]!.aligned).toBe(false);
    const junkEnd = read(40, 300) + 'TTTTTTTTTTTTTTTTTTTTTTTTT' ;
    const r = checkPlasmid(doc(), [{ name: 'j', seq: junkEnd }]);
    expect(r.reads[0]!.alignedFraction).toBeLessThan(1);
    expect(r.variants).toEqual([]);
  });

  it('flags variants near the end of a read as likely artefacts and counts support across reads', () => {
    const mutated = mutate(ref, 105, 'A');
    const edgeRead = checkPlasmid(doc(), [{ name: 'e', seq: read(95, 400, mutated) }]); // variant 10 bases from the read start
    expect(edgeRead.variants[0]!.edgeOnly).toBe(true);
    expect(edgeRead.features[0]!.variants).toBe(0);
    const two = checkPlasmid(doc(), [{ name: 'a', seq: read(40, 400, mutated) }, { name: 'b', seq: rc(read(60, 420, mutated)) }]);
    expect(two.variants[0]!.support).toBe(2);
    expect(two.variants[0]!.edgeOnly).toBe(false);
    expect(two.features[0]!.meanDepth).toBeGreaterThan(1.9);
  });

  it('lists uncovered stretches', () => {
    const r = checkPlasmid(doc(), [{ name: 'a', seq: read(0, 300) }]);
    expect(r.gaps).toEqual([{ start: 300, end: 1200 }]);
    expect(r.coveredFraction).toBeCloseTo(0.25, 2);
  });
});
