/** Clipboard helpers that keep working where the async Clipboard API does not (http, older browsers, denied permission). */
import { translate } from '@/core/nucleic/sequence';
import { reverseComplementSeq } from '@/core/plasmid/edit';

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through to the legacy path */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    const previous = document.activeElement as HTMLElement | null;
    area.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    area.remove();
    previous?.focus?.({ preventScroll: true });
    return !!ok;
  } catch { return false; }
}

export async function readClipboardText(): Promise<string | null> {
  try { return (await navigator.clipboard?.readText?.()) ?? null; } catch { return null; }
}

export type CopyKind = 'dna' | 'reverse-complement' | 'complement' | 'fasta' | 'protein' | 'genbank-range';

export function fastaOf(name: string, seq: string, width = 70): string {
  return `>${name}\n${seq.match(new RegExp(`.{1,${width}}`, 'g'))?.join('\n') ?? ''}\n`;
}

export const COPY_LABELS: Record<CopyKind, string> = {
  dna: 'Copy DNA',
  'reverse-complement': 'Copy reverse complement',
  complement: 'Copy complement',
  fasta: 'Copy as FASTA',
  protein: 'Copy translation',
  'genbank-range': 'Copy range (e.g. 120..340)',
};

/** Text for one copy action; throws when it does not apply (for example a translation of fewer than 3 bases). */
export function copyPayload(kind: CopyKind, seq: string, opts: { name: string; start: number; end: number; strand?: 1 | -1 | 0 }): { text: string; message: string } {
  const n = seq.length;
  switch (kind) {
    case 'dna': return { text: seq, message: `Copied ${n.toLocaleString()} bp` };
    case 'reverse-complement': return { text: reverseComplementSeq(seq), message: `Copied reverse complement (${n.toLocaleString()} bp)` };
    case 'complement': return { text: reverseComplementSeq(seq).split('').reverse().join(''), message: `Copied complement (${n.toLocaleString()} bp)` };
    case 'fasta': return { text: fastaOf(`${opts.name}:${opts.start + 1}-${opts.end}`, seq), message: `Copied ${n.toLocaleString()} bp as FASTA` };
    case 'protein': {
      const dna = opts.strand === -1 ? reverseComplementSeq(seq) : seq;
      const aa = translate(dna, 1, 1).replace(/\*$/, '');
      if (!aa) throw new Error('Select at least 3 bases to translate.');
      return { text: aa, message: `Copied ${aa.length} aa` };
    }
    case 'genbank-range': return { text: `${opts.start + 1}..${opts.end}`, message: `Copied range ${opts.start + 1}..${opts.end}` };
  }
}
