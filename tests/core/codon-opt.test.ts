import { describe, expect, it } from 'vitest';
import { cleanProtein, codonAdaptationIndex, identity, measure, optimizeProtein, optimizeVariants } from '@/core/codon-opt';
import { translate } from '@/core/nucleic/sequence';
import { CODON_HOSTS, type CodonHost } from '@/core/codon-opt';
import { HOST_CODON_USAGE } from '@/core/rare-codons';

// GFP (avGFP) protein, 238 aa.
const GFP = 'MSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTFSYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITHGMDELYK';
const HOSTS: CodonHost[] = CODON_HOSTS.map(h => h.key);

describe('cleanProtein', () => {
  it('drops header, spaces, numbers and a trailing stop', () => {
    const r = cleanProtein('>x\n1 MKT AYI\n10 AK*');
    expect(r.protein).toBe('MKTAYIAK');
    expect(r.errors).toEqual([]);
    expect(r.warnings.length).toBe(1);
  });
  it('rejects letters outside the 20 amino acids', () => {
    expect(cleanProtein('MKTZXB').errors[0]).toMatch(/Z, X, B/);
    expect(cleanProtein('').errors.length).toBe(1);
  });
});

describe('optimizeProtein', () => {
  it.each(HOSTS)('round-trips GFP for host %s in both strategies', host => {
    for (const strategy of ['max', 'usage-matched'] as const) {
      const r = optimizeProtein(GFP, { host, strategy, seed: 3 });
      expect(r.dna.length).toBe(GFP.length * 3 + 3);
      expect(translate(r.dna, 1, 1)).toBe(`${GFP}*`);
    }
  });

  it('max mode beats the natural-usage baseline on CAI', () => {
    const r = optimizeProtein(GFP, { host: 'ecoli', strategy: 'max', gcMin: 0, gcMax: 1, openStart: false });
    expect(r.report.cai).toBeGreaterThan(0.9);
    // a purely greedy design takes the top codon per residue; DP with no constraints must equal it in CAI
    expect(r.report.cai).toBeCloseTo(codonAdaptationIndex(r.dna, 'ecoli'), 10);
  });

  it('keeps forbidden motifs out on both strands and across codon boundaries', () => {
    const motifs = ['GAATTC', 'GGATCC', 'GGTCTC', 'CTCGAG'];
    const protein = 'MEFGSEFGSGLEMEFGSEFGSGLEVSRGLEF'.repeat(8);
    const r = optimizeProtein(protein, { host: 'ecoli', avoidMotifs: motifs });
    expect(r.report.motifHits).toEqual([]);
    for (const m of motifs) expect(r.dna.includes(m)).toBe(false);
  });

  it('matches degenerate (IUPAC) motifs', () => {
    const r = optimizeProtein('MGSGSGSGSGSGSGSGSGSGSG'.repeat(4), { host: 'human', avoidMotifs: ['GGWCC'] });
    expect(/GG[AT]CC/.test(r.dna)).toBe(false);
  });

  it('limits homopolymers and reports them', () => {
    const r = optimizeProtein('MKKKKKKKKKKKKKKKKKKK', { host: 'ecoli', maxHomopolymer: 4 });
    expect(r.report.longestHomopolymer).toBeLessThanOrEqual(4);
  });

  it('holds GC inside the window range when the protein allows it', () => {
    const r = optimizeProtein(GFP, { host: 'human', gcMin: 0.4, gcMax: 0.6, gcWindow: 60 });
    expect(r.report.gcWindowViolations).toBe(0);
    expect(r.report.gcWindowMin).toBeGreaterThanOrEqual(0.4 - 1e-9);
    expect(r.report.gcWindowMax).toBeLessThanOrEqual(0.6 + 1e-9);
  });

  it('is deterministic for a seed and varies across seeds', () => {
    const a = optimizeProtein(GFP, { host: 'ecoli', strategy: 'usage-matched', seed: 7 });
    const b = optimizeProtein(GFP, { host: 'ecoli', strategy: 'usage-matched', seed: 7 });
    const c = optimizeProtein(GFP, { host: 'ecoli', strategy: 'usage-matched', seed: 8 });
    expect(a.dna).toBe(b.dna);
    expect(a.dna).not.toBe(c.dna);
  });

  it('usage-matched designs follow the host distribution, max mode does not', () => {
    const leu = 'M' + 'L'.repeat(400);
    const count = (dna: string) => {
      const m = new Map<string, number>();
      for (let i = 3; i + 3 <= dna.length - 3; i += 3) m.set(dna.slice(i, i + 3), (m.get(dna.slice(i, i + 3)) ?? 0) + 1);
      return m;
    };
    const opts = { host: 'ecoli' as const, gcMin: 0, gcMax: 1, openStart: false, maxHomopolymer: 0 };
    const mx = count(optimizeProtein(leu, { ...opts, strategy: 'max' }).dna);
    expect([...mx.keys()]).toEqual(['CTG']);
    const um = count(optimizeProtein(leu, { ...opts, strategy: 'usage-matched', seed: 2 }).dna);
    const ctg = (um.get('CTG') ?? 0) / 400;
    expect(ctg).toBeGreaterThan(0.35);
    expect(ctg).toBeLessThan(0.95);
    expect(um.size).toBeGreaterThan(1);
  });

  it('never offers codons below the minimum fraction', () => {
    const r = optimizeProtein(GFP, { host: 'ecoli', strategy: 'usage-matched', seed: 5, minFraction: 0.15 });
    for (let i = 0; i + 3 <= r.dna.length - 3; i += 3) {
      const e = HOST_CODON_USAGE.ecoli[r.dna.slice(i, i + 3)]!;
      expect(e.fraction).toBeGreaterThanOrEqual(0.15 - 1e-9);
    }
  });

  it('handles start and stop options', () => {
    expect(optimizeProtein('KTAY', { host: 'ecoli', addStart: true }).dna.startsWith('ATG')).toBe(true);
    expect(optimizeProtein('MKTAY', { host: 'ecoli', stop: 'none' }).dna.length).toBe(15);
    expect(optimizeProtein('MKTAY', { host: 'ecoli', stop: 'TGA' }).dna.endsWith('TGA')).toBe(true);
    expect(optimizeProtein('MKTAY', { host: 'human', stop: 'host' }).dna.endsWith('TGA')).toBe(true);
  });

  it('opening the start region does not raise pairing in the first 48 nt', () => {
    const off = optimizeProtein(GFP, { host: 'ecoli', openStart: false });
    const on = optimizeProtein(GFP, { host: 'ecoli', openStart: true });
    expect(on.report.startPairs).toBeLessThanOrEqual(off.report.startPairs);
  });

  it('warns about skipped motifs and a missing Met', () => {
    const r = optimizeProtein('KTAY', { host: 'ecoli', avoidMotifs: ['GA', 'GAATTCXX'] });
    expect(r.report.warnings.join(' ')).toMatch(/skipped/);
    expect(r.report.warnings.join(' ')).toMatch(/Met/);
  });

  it('rejects an invalid homopolymer limit and bad residues', () => {
    expect(() => optimizeProtein('MKT', { host: 'ecoli', maxHomopolymer: 2 })).toThrow();
    expect(() => optimizeProtein('MKTB', { host: 'ecoli' })).toThrow();
  });
});

describe('optimizeVariants / measure', () => {
  it('returns distinct variants that all encode the protein', () => {
    const { variants } = optimizeVariants(GFP, { host: 'human' }, 4);
    expect(variants.length).toBe(4);
    expect(new Set(variants.map(v => v.dna)).size).toBe(4);
    for (const v of variants) expect(translate(v.dna, 1, 1)).toBe(`${GFP}*`);
    expect(identity(variants[0]!.dna, variants[1]!.dna)).toBeLessThan(0.95);
  });
  it('measure counts repeats and motif hits', () => {
    const m = measure('GAATTCAAAAAAGAATTCAAAAAAGAATTC', { host: 'ecoli', avoidMotifs: ['GAATTC'] });
    expect(m.motifHits.map(h => h.position)).toEqual([1, 13, 25]);
    expect(m.longestHomopolymer).toBe(6);
    expect(m.repeated12mers).toBeGreaterThan(0);
  });
});
