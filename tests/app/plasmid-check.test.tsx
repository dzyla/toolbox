import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/preact';
import { CheckPanel } from '@/tools/plasmid/CheckPanel';
import type { PlasmidDocument } from '@/core/plasmid/model';

function seq(n: number, seed = 7): string {
  let s = seed, out = '';
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; out += 'ACGT'[(s >> 16) & 3]; }
  return out;
}
const ref = seq(900).slice(0, 100) + 'ATGGCTAAAGAATAA' + seq(900).slice(115);
const doc: PlasmidDocument = {
  id: 'd', name: 'pCheck', sequence: ref, topology: 'circular',
  annotations: [{ id: 'c1', name: 'toyCDS', type: 'CDS', location: { strand: 1, segments: [{ start: 100, end: 115 }] }, qualifiers: {}, source: 'manual' }],
  provenance: { format: 'fasta', parserVersion: 't', warnings: [] },
};

describe('Check panel', () => {
  it('reports a clean read as verified', () => {
    render(<CheckPanel document={doc} onSelect={() => undefined} onAdd={() => undefined} />);
    fireEvent.input(screen.getByLabelText('Sequencing reads'), { target: { value: `>good\n${ref.slice(40, 400)}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Check plasmid' }));
    const rep = within(screen.getByTestId('check-report'));
    const summary = rep.getAllByRole('status')[0]!.textContent!;
    expect(summary).toContain('1/1 reads aligned');
    expect(summary).toMatch(/0\s*variants/);
    expect(within(rep.getByRole('table', { name: 'Feature coverage' })).getByText(/verified/)).toBeTruthy();
  });

  it('shows the amino-acid consequence and marks variants on the map', () => {
    const onAdd = vi.fn(), onSelect = vi.fn();
    const mutated = ref.slice(0, 106) + 'C' + ref.slice(107);
    render(<CheckPanel document={doc} onSelect={onSelect} onAdd={onAdd} />);
    fireEvent.input(screen.getByLabelText('Sequencing reads'), { target: { value: `>bad\n${mutated.slice(40, 400)}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Check plasmid' }));
    const table = within(screen.getByRole('table', { name: 'Variants' }));
    expect(table.getByText(/missense/)).toBeTruthy();
    expect(table.getByText(/p\.K3Q/)).toBeTruthy();
    fireEvent.click(table.getByRole('button', { name: '107' }));
    expect(onSelect).toHaveBeenCalledWith({ start: 106, end: 107, source: 'analysis' });
    fireEvent.click(screen.getByRole('button', { name: 'Mark variants on the map' }));
    expect(onAdd.mock.calls[0]![0][0]).toMatchObject({ type: 'variation', name: 'A107C' });
  });

  it('explains an unusable input', () => {
    render(<CheckPanel document={doc} onSelect={() => undefined} onAdd={() => undefined} />);
    fireEvent.input(screen.getByLabelText('Sequencing reads'), { target: { value: 'ACGT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check plasmid' }));
    expect(screen.getByRole('status').textContent).toMatch(/at least one read/);
  });
});
