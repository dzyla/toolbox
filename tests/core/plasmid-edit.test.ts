import { describe, expect, it } from 'vitest';
import type { Annotation, PlasmidDocument } from '@/core/plasmid/model';
import { cleanDnaInput, deleteRange, insertBases, replaceRange, reverseComplementDocument, reverseComplementRange, reverseComplementSeq, rotateOrigin } from '@/core/plasmid/edit';
import { locationSequence } from '@/core/plasmid/coordinates';
import { enzymeSummaries, groupSites, mapRestrictionSites, virtualDigest } from '@/core/plasmid/enzymes';
import { detectFeatures, findPrimerSites, newFeatures, primerSiteToAnnotation } from '@/core/plasmid/features';
import { findDocumentRestrictionSites } from '@/core/plasmid/analysis';

const ann = (id: string, start: number, end: number, strand: 1 | -1 | 0 = 1): Annotation => ({ id, name: id, type: 'misc_feature', location: { strand, segments: [{ start, end }] }, qualifiers: {}, source: 'manual' });
const doc = (sequence: string, annotations: Annotation[] = [], topology: 'circular' | 'linear' = 'circular'): PlasmidDocument => ({ id: 'd', name: 'd', sequence, topology, annotations, provenance: { format: 'fasta', parserVersion: 't', warnings: [] } });
const feat = (d: PlasmidDocument, id: string) => locationSequence(d.sequence, d.annotations.find(a => a.id === id)!.location);

describe('edit core', () => {
  it('insertion before, inside and after a feature keeps it on the same bases', () => {
    const d = doc('AAAACCCCGGGGTTTT', [ann('c', 4, 8)]);
    expect(feat(insertBases(d, 2, 'TTT').document, 'c')).toBe('CCCC');
    const inside = insertBases(d, 6, 'AA');
    expect(inside.document.annotations[0]!.location.segments[0]).toEqual({ start: 4, end: 10 });
    expect(inside.changed.length).toBe(1);
    expect(feat(insertBases(d, 8, 'AAAA').document, 'c')).toBe('CCCC');
    expect(feat(insertBases(d, 4, 'AAAA').document, 'c')).toBe('CCCC');
  });
  it('deletion trims, shifts and removes features', () => {
    const d = doc('AAAACCCCGGGGTTTT', [ann('c', 4, 8), ann('g', 8, 12), ann('t', 12, 16)]);
    const r = deleteRange(d, 6, 10);
    expect(r.document.sequence).toBe('AAAACCGGTTTT');
    expect(feat(r.document, 'c')).toBe('CC');
    expect(feat(r.document, 'g')).toBe('GG');
    expect(feat(r.document, 't')).toBe('TTTT');
    const gone = deleteRange(d, 8, 12);
    expect(gone.removed.map(a => a.id)).toEqual(['g']);
    expect(feat(gone.document, 't')).toBe('TTTT');
  });
  it('replacement keeps the flanks and drops enclosed features', () => {
    const d = doc('AAAACCCCGGGGTTTT', [ann('g', 8, 12), ann('t', 12, 16)]);
    const r = replaceRange(d, 7, 13, 'ATATAT');
    expect(r.document.sequence).toBe('AAAACCCATATATTTT');
    expect(r.removed.map(a => a.id)).toEqual(['g']);
    expect(feat(r.document, 't')).toBe('TTT');
  });
  it('origin-spanning selections can be deleted on circular documents', () => {
    const d = doc('AAAACCCCGGGGTTTT', [ann('c', 4, 8)]);
    const r = deleteRange(d, 14, 2);
    expect(r.document.sequence).toBe('AACCCCGGGGTT');
    expect(feat(r.document, 'c')).toBe('CCCC');
  });
  it('rejects non-DNA and empty results, and accepts FASTA text', () => {
    expect(() => insertBases(doc('ACGT'), 0, 'ACGZ')).toThrow(/Not DNA/);
    expect(() => deleteRange(doc('ACGT'), 0, 4)).toThrow(/empty/);
    expect(cleanDnaInput('>x\n1 acg tu\n')).toBe('ACGTT');
  });
  it('rotates the origin and splits features that cross it', () => {
    const d = doc('AAAACCCCGGGGTTTT', [ann('c', 4, 8), ann('g', 8, 12, -1)]);
    const r = rotateOrigin(d, 6);
    expect(r.sequence).toBe('CCGGGGTTTTAAAACC');
    expect(feat(r, 'c')).toBe('CCCC');
    expect(r.annotations.find(a => a.id === 'c')!.location.segments.length).toBe(2);
    expect(feat(r, 'g')).toBe(reverseComplementSeq('GGGG'));
    expect(() => rotateOrigin(doc('ACGT', [], 'linear'), 1)).toThrow();
  });
  it('reverse-complementing the molecule mirrors features', () => {
    const d = doc('AAAACCCCGGGGTTTT', [ann('c', 4, 8)]);
    const r = reverseComplementDocument(d);
    expect(r.sequence).toBe(reverseComplementSeq(d.sequence));
    expect(r.annotations[0]!.location.strand).toBe(-1);
    expect(feat(r, 'c')).toBe('CCCC');
    expect(reverseComplementDocument(r).sequence).toBe(d.sequence);
  });
  it('reverse-complementing a region mirrors only features inside it', () => {
    const d = doc('AAAACCCCGGGGTTTT', [ann('c', 4, 8), ann('t', 12, 16)]);
    const r = reverseComplementRange(d, 2, 10);
    expect(r.sequence).toBe('AA' + reverseComplementSeq('AACCCCGG') + 'GGTTTT');
    expect(r.annotations.find(a => a.id === 'c')!.location.strand).toBe(-1);
    expect(r.annotations.find(a => a.id === 't')!.location.strand).toBe(1);
    expect(feat(r, 'c')).toBe('CCCC');
  });
  it('round-trips random edits through undo-style inverse', () => {
    let d = doc('ACGTACGTACGTACGTACGTACGT', [ann('a', 3, 9), ann('b', 10, 20, -1)]);
    const orig = d;
    d = insertBases(d, 5, 'GGGGG').document;
    d = deleteRange(d, 5, 10).document;
    expect(d.sequence).toBe(orig.sequence);
    expect(feat(d, 'b')).toBe(feat(orig, 'b'));
  });
});

describe('enzymes', () => {
  const seq = 'AAGGATCCAAGAATTCAAGCTTAAAAAAGAATTCAAA';
  it('maps the full REBASE set with cut positions and counts', () => {
    const d = doc(seq);
    const sites = mapRestrictionSites(d);
    const eco = sites.filter(s => s.enzyme === 'EcoRI');
    expect(eco.length).toBe(2);
    expect(eco[0]!.cutCount).toBe(2);
    expect(eco[0]!.cutPosition).toBe(seq.indexOf('GAATTC') + 1);
    expect(sites.some(s => s.enzyme === 'BamHI' && s.cutCount === 1)).toBe(true);
    expect(sites.map(s => s.enzyme)).toContain('HindIII');
    expect(new Set(sites.map(s => s.enzyme)).size).toBeGreaterThan(8);
    expect(findDocumentRestrictionSites(d).length).toBe(sites.length);
  });
  it('finds a site that crosses the origin of a circular document only', () => {
    const d = doc('ATTCAAAAAAAAAAAAAAAAAAAAAAAAAAGA');
    expect(mapRestrictionSites(d, ['EcoRI']).length).toBe(1);
    expect(mapRestrictionSites(d, ['EcoRI'])[0]!.crossesOrigin).toBe(true);
    expect(mapRestrictionSites({ ...d, topology: 'linear' }, ['EcoRI']).length).toBe(0);
  });
  it('groups isoschizomers and summarizes non-cutters', () => {
    const d = doc('AAAACTCGAGAAAA');
    const g = groupSites(mapRestrictionSites(d)).find(x => x.names.includes('XhoI'))!;
    expect(g.names.length).toBeGreaterThan(1);
    expect(enzymeSummaries(d).find(e => e.enzyme === 'EcoRI')!.cuts).toBe(0);
  });
  it('digests a circular molecule into as many fragments as cuts', () => {
    const d = doc(seq);
    const r = virtualDigest(d, ['EcoRI', 'BamHI', 'NotI']);
    expect(r.fragments.length).toBe(3);
    expect(r.fragments.reduce((a, f) => a + f.length, 0)).toBe(seq.length);
    expect(r.uncut).toEqual(['NotI']);
    const lin = virtualDigest({ ...d, topology: 'linear' }, ['EcoRI']);
    expect(lin.fragments.map(f => f.length).reduce((a, b) => a + b, 0)).toBe(seq.length);
    expect(lin.fragments.length).toBe(3);
    expect(virtualDigest(d, ['NotI']).fragments).toEqual([{ start: 0, end: seq.length, length: seq.length, leftEnzyme: '', rightEnzyme: '' }]);
  });
});

describe('features and primers', () => {
  it('detects short library elements on both strands and wraps the origin', () => {
    const t7 = 'TAATACGACTCACTATAGGG';
    const d = doc('GGGAAAA' + 'C'.repeat(30) + reverseComplementSeq(t7) + 'G'.repeat(20) + t7.slice(0, 14));
    const hits = detectFeatures(d).filter(f => f.name === 'T7 Promoter');
    expect(hits.map(h => h.location.strand).sort()).toEqual([-1]);
    const wrapped = detectFeatures(doc(t7.slice(6) + 'A'.repeat(30) + t7.slice(0, 6))).filter(f => f.name === 'T7 Promoter');
    expect(wrapped.length).toBe(1);
    expect(wrapped[0]!.location.segments.length).toBe(2);
    expect(feat(doc(t7.slice(6) + 'A'.repeat(30) + t7.slice(0, 6), wrapped), wrapped[0]!.id)).toBe(t7);
    const fwd = detectFeatures(doc('AAAA' + t7 + 'CCCC', [], 'linear')).find(f => f.name === 'T7 Promoter')!;
    expect(fwd.location.segments[0]).toEqual({ start: 4, end: 24 });
  });
  it('does not re-suggest features the file already carries', () => {
    const t7 = 'TAATACGACTCACTATAGGG';
    const d = doc('AAAA' + t7 + 'CCCC', [ann('mine', 4, 24)], 'linear');
    expect(newFeatures(d).filter(f => f.name === 'T7 Promoter')).toEqual([]);
    expect(newFeatures({ ...d, annotations: [] }).some(f => f.name === 'T7 Promoter')).toBe(true);
  });
  it('finds primers on both strands with a 5-prime tail', () => {
    const target = 'GCGCTAGCTAGGATCCATCGATCGGCTAAGCTT';
    const d = doc('TTTT' + target + 'AAAA', [], 'linear');
    const fwd = 'GGGGAATTC' + 'GCTAGGATCCATCGATCG';
    const sites = findPrimerSites(d, fwd);
    expect(sites.length).toBe(1);
    expect(sites[0]!.strand).toBe(1);
    expect(sites[0]!.tail).toBe(9);
    expect(d.sequence.slice(sites[0]!.start, sites[0]!.end)).toBe('GCTAGGATCCATCGATCG');
    const rev = findPrimerSites(d, reverseComplementSeq('CATCGATCGGCTAAGCTT'));
    expect(rev[0]!.strand).toBe(-1);
    expect(d.sequence.slice(rev[0]!.start, rev[0]!.end)).toBe('CATCGATCGGCTAAGCTT');
    const a = primerSiteToAnnotation(d, 'P1', fwd, sites[0]!);
    expect(a.type).toBe('primer_bind');
    expect(() => findPrimerSites(d, 'ACGTN')).toThrow();
    expect(findPrimerSites(d, 'ACACACACACACACAC')).toEqual([]);
  });
});
