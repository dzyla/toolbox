import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/preact';
import CodonOptView from '@/tools/codon-opt/View';
import { translate } from '@/core/nucleic/sequence';

describe('Codon Optimizer view', () => {
  it('designs variants for the example protein that translate back', async () => {
    render(<CodonOptView />);
    const out = (await screen.findAllByLabelText('Optimized DNA'))[0] as HTMLTextAreaElement;
    expect(out.value.startsWith('ATG')).toBe(true);
    expect(translate(out.value, 1, 1).startsWith('MSKGEELFTGVV')).toBe(true);
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(1);
    expect(screen.getByLabelText('Variant comparison')).toBeTruthy();
  });
  it('shows an error for an invalid protein', async () => {
    render(<CodonOptView />);
    const box = screen.getAllByLabelText('Protein sequence')[0] as HTMLTextAreaElement;
    fireEvent.input(box, { target: { value: 'MKTZZ' } });
    expect((await screen.findAllByRole('alert'))[0]!.textContent).toMatch(/standard amino-acid/);
  });
});
