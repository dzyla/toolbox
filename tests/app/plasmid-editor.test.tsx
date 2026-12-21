import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/preact';
import PlasmidView from '@/tools/plasmid/View';
import { route } from '@/app/router';
import { PRESET_PLASMIDS } from '@/core/plasmid';

const PUC = PRESET_PLASMIDS[0]!;

function open() {
  route.value = { name: 'tool', toolId: 'plasmid' };
  const view = render(<PlasmidView />);
  fireEvent.click(screen.getByRole('tab', { name: 'Sequence' }));
  return view;
}
const viewport = () => screen.getByTestId('plasmid-sequence-viewport');
const status = () => screen.getByTestId('sequence-status').textContent ?? '';
const summaryBp = () => screen.getByRole('heading', { level: 2, name: PUC.name }).nextElementSibling!.textContent!;

describe('Plasmid editor', () => {
  it('starts locked and refuses typing with an explanation', () => {
    open();
    expect(status()).toContain('editing locked');
    fireEvent.keyDown(viewport(), { key: 'A' });
    expect(screen.getByRole('alert').textContent).toMatch(/locked/i);
    expect(summaryBp()).toContain(`${PUC.length.toLocaleString()} bp`);
  });

  it('types, deletes and undoes once unlocked, and records every edit in History', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock editing' }));
    fireEvent.keyDown(viewport(), { key: 'G' });
    fireEvent.keyDown(viewport(), { key: 'g' });
    expect(summaryBp()).toContain(`${(PUC.length + 2).toLocaleString()} bp`);
    expect(status()).toContain('Caret before base 3');
    fireEvent.keyDown(viewport(), { key: 'Backspace' });
    expect(summaryBp()).toContain(`${(PUC.length + 1).toLocaleString()} bp`);
    fireEvent.keyDown(viewport(), { key: 'z', ctrlKey: true });
    expect(summaryBp()).toContain(`${(PUC.length + 2).toLocaleString()} bp`);
    fireEvent.keyDown(viewport(), { key: 'y', ctrlKey: true });
    expect(summaryBp()).toContain(`${(PUC.length + 1).toLocaleString()} bp`);
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    const list = within(screen.getByRole('region', { name: 'History' })).getByRole('list');
    expect(within(list).getAllByText(/Type base/).length).toBe(2);
    expect(within(list).getByText(/Delete base/)).toBeTruthy();
    fireEvent.click(within(list).getAllByRole('button', { name: 'Restore this version' }).at(-1)!);
    expect(summaryBp()).toContain(`${PUC.length.toLocaleString()} bp`);
  });

  it('rejects typing that is not a base and keeps the document', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock editing' }));
    fireEvent.keyDown(viewport(), { key: 'Z' });
    fireEvent.keyDown(viewport(), { key: '5' });
    expect(summaryBp()).toContain(`${PUC.length.toLocaleString()} bp`);
  });

  it('pastes DNA over a selection and cuts it back out', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock editing' }));
    fireEvent.keyDown(viewport(), { key: 'a', ctrlKey: true });
    expect(status()).toContain(`${PUC.length.toLocaleString()} bp selected`);
    const data = new Map<string, string>([['text/plain', '>x\nATGAAATAG']]);
    fireEvent.paste(viewport(), { clipboardData: { getData: (t: string) => data.get(t) ?? '' } });
    expect(summaryBp()).toContain('9 bp');
    const out = new Map<string, string>();
    fireEvent.keyDown(viewport(), { key: 'a', ctrlKey: true });
    fireEvent.cut(viewport(), { clipboardData: { setData: (t: string, v: string) => out.set(t, v) } });
    expect(out.get('text/plain')).toBe('ATGAAATAG');
  });

  it('finds a sequence on both strands and reports the count', () => {
    open();
    fireEvent.input(screen.getByLabelText('Find sequence'), { target: { value: 'GAATTC' } });
    expect(screen.getByText(/\d+ match/).textContent).toMatch(/1 match/);
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }));
    expect(status()).toContain('6 bp selected');
  });

  it('draws enzyme labels, feature bars and amino acids in the sequence rows', () => {
    open();
    expect(viewport().querySelectorAll('[data-annotation-id]').length).toBeGreaterThan(0);
    expect(viewport().textContent).toMatch(/EcoRI|HindIII|KpnI|SacI/);
  });
});

describe('Plasmid editor tabs', () => {
  it('lists enzymes from the full set and digests with a gel', () => {
    open();
    fireEvent.click(screen.getByRole('tab', { name: 'Enzymes' }));
    fireEvent.input(screen.getByLabelText('Search enzymes'), { target: { value: 'EcoRI' } });
    fireEvent.change(screen.getByLabelText('Cut count filter'), { target: { value: 'any' } });
    fireEvent.click(screen.getByLabelText('Digest with EcoRI'));
    expect(screen.getByRole('table', { name: 'Digest fragments' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Simulated agarose gel' })).toBeTruthy();
  });

  it('adds a primer annotation from a binding site', () => {
    open();
    fireEvent.click(screen.getByRole('tab', { name: 'Primers' }));
    fireEvent.input(screen.getByLabelText('Primer sequence'), { target: { value: PUC.seq.slice(100, 125) } });
    fireEvent.click(screen.getByRole('button', { name: 'Add as primer annotation' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Features' }));
    expect(screen.getByRole('button', { name: /Primer 1, 101–125/ })).toBeTruthy();
  });

  it('inserts a codon-optimized CDS as a feature and reverse-complements the plasmid', () => {
    open();
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    fireEvent.input(screen.getByLabelText('Protein to insert'), { target: { value: 'MKTAYIAKQR' } });
    fireEvent.input(screen.getByLabelText('CDS name'), { target: { value: 'test CDS' } });
    fireEvent.click(screen.getByRole('button', { name: 'Optimize and insert' }));
    expect(screen.getAllByRole('status').map(n => n.textContent).join(' ')).toMatch(/Inserted 3\d bp/);
    fireEvent.click(screen.getByRole('tab', { name: 'Features' }));
    expect(screen.getByRole('button', { name: /test CDS, 7–39/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reverse-complement whole plasmid' }));
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(within(screen.getByRole('region', { name: 'History' })).getByText(/Reverse-complement plasmid/)).toBeTruthy();
  });

  it('rejects invalid DNA with a visible error', () => {
    open();
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    fireEvent.input(screen.getByLabelText('DNA to insert'), { target: { value: 'ACGXT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Insert DNA' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Not DNA|invalid/i);
  });

  it('detects common features that are not annotated yet', () => {
    open();
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    fireEvent.input(screen.getByLabelText('DNA to insert'), { target: { value: 'TAATACGACTCACTATAGGG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Insert DNA' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Features' }));
    fireEvent.click(screen.getByRole('button', { name: /Find \d+ not yet annotated/ }));
    expect(screen.getAllByText(/T7 Promoter/).length).toBeGreaterThan(0);
  });
});
