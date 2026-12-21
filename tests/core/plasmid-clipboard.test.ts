import { describe, expect, it } from 'vitest';
import { copyPayload, copyText, fastaOf } from '@/tools/plasmid/clipboard';

const o = { name: 'pTest', start: 9, end: 21 };
describe('copy payloads', () => {
  it('builds each copy format', () => {
    expect(copyPayload('dna', 'ATGAAATAG', o).text).toBe('ATGAAATAG');
    expect(copyPayload('reverse-complement', 'ATGAAC', o).text).toBe('GTTCAT');
    expect(copyPayload('complement', 'ATGAAC', o).text).toBe('TACTTG');
    expect(copyPayload('fasta', 'ATGAAATAG', o).text).toBe('>pTest:10-21\nATGAAATAG\n');
    expect(copyPayload('protein', 'ATGAAATAG', o).text).toBe('MK');
    expect(copyPayload('protein', 'CTATTTCAT', { ...o, strand: -1 }).text).toBe('MK');
    expect(copyPayload('genbank-range', 'ATG', o).text).toBe('10..21');
    expect(copyPayload('dna', 'AT'.repeat(1500), o).message).toBe('Copied 3,000 bp');
  });
  it('refuses a translation of fewer than three bases', () => {
    expect(() => copyPayload('protein', 'AT', o)).toThrow(/3 bases/);
  });
  it('wraps FASTA at 70 columns', () => {
    const lines = fastaOf('x', 'A'.repeat(150)).trim().split('\n');
    expect(lines.map(l => l.length)).toEqual([2, 70, 70, 10]);
  });
  it('falls back to the legacy path when the async clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    let copied = '';
    (document as unknown as { execCommand: (c: string) => boolean }).execCommand = () => { copied = (document.querySelector('textarea') as HTMLTextAreaElement | null)?.value ?? ''; return true; };
    expect(await copyText('ACGT')).toBe(true);
    expect(copied).toBe('ACGT');
  });
});
