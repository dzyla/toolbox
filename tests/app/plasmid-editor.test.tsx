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
const input = () => screen.getByLabelText('Sequence input');
const status = () => screen.getByTestId('sequence-status').textContent ?? '';
const summaryBp = () => screen.getByRole('heading', { level: 2, name: PUC.name }).nextElementSibling!.textContent!;

describe('Plasmid editor', () => {
  it('starts locked and refuses typing with an explanation', () => {
    open();
    expect(status()).toContain('editing locked');
    fireEvent.keyDown(input(), { key: 'A' });
    expect(screen.getByRole('alert').textContent).toMatch(/locked/i);
    expect(summaryBp()).toContain(`${PUC.length.toLocaleString()} bp`);
  });

  it('types, deletes and undoes once unlocked, and records every edit in History', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock editing' }));
    fireEvent.keyDown(input(), { key: 'G' });
    fireEvent.keyDown(input(), { key: 'g' });
    expect(summaryBp()).toContain(`${(PUC.length + 2).toLocaleString()} bp`);
    expect(status()).toContain('Caret before base 3');
    fireEvent.keyDown(input(), { key: 'Backspace' });
    expect(summaryBp()).toContain(`${(PUC.length + 1).toLocaleString()} bp`);
    fireEvent.keyDown(input(), { key: 'z', ctrlKey: true });
    expect(summaryBp()).toContain(`${(PUC.length + 2).toLocaleString()} bp`);
    fireEvent.keyDown(input(), { key: 'y', ctrlKey: true });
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
    fireEvent.keyDown(input(), { key: 'Z' });
    fireEvent.keyDown(input(), { key: '5' });
    expect(summaryBp()).toContain(`${PUC.length.toLocaleString()} bp`);
  });

  it('pastes DNA over a selection and cuts it back out', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock editing' }));
    fireEvent.keyDown(input(), { key: 'a', ctrlKey: true });
    expect(status()).toContain(`${PUC.length.toLocaleString()} bp selected`);
    const data = new Map<string, string>([['text/plain', '>x\nATGAAATAG']]);
    fireEvent.paste(input(), { clipboardData: { getData: (t: string) => data.get(t) ?? '' } });
    expect(summaryBp()).toContain('9 bp');
    const out = new Map<string, string>();
    fireEvent.keyDown(input(), { key: 'a', ctrlKey: true });
    fireEvent.cut(input(), { clipboardData: { setData: (t: string, v: string) => out.set(t, v) } });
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

describe('Plasmid editor copy and selection', () => {
  const pick = (a: number, b: number) => {
    const at = (boundary: number) => ({ clientX: 64 + boundary * 7.8, clientY: 5, pointerId: 1, button: 0 });
    fireEvent.pointerDown(viewport(), at(a));
    fireEvent.pointerMove(viewport(), at(b));
    fireEvent.pointerUp(viewport(), at(b));
  };

  it('copies the selection through the clipboard event and says so', () => {
    open();
    pick(0, 12);
    expect(status()).toContain('12 bp selected');
    const out = new Map<string, string>();
    fireEvent.copy(input(), { clipboardData: { setData: (t: string, v: string) => out.set(t, v) } });
    expect(out.get('text/plain')).toBe(PUC.seq.slice(0, 12));
    expect(screen.getByTestId('copy-toast').textContent).toBe('Copied 12 bp');
  });

  it('keeps the selected DNA in the hidden input so the browser Copy command works', () => {
    open();
    pick(0, 10);
    expect((input() as HTMLTextAreaElement).value).toBe(PUC.seq.slice(0, 10));
  });

  it('offers every copy format from a Copy menu', async () => {
    open();
    pick(0, 9);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t: string) => { written.push(t); return Promise.resolve(); } }, configurable: true });
    const written: string[] = [];
    fireEvent.click(screen.getByRole('button', { name: /Copy ▾/ }));
    const menu = screen.getByRole('menu', { name: 'Copy options' });
    expect(within(menu).getAllByRole('menuitem').map(i => i.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Copy DNA'), expect.stringContaining('Copy reverse complement'), expect.stringContaining('Copy as FASTA'), expect.stringContaining('Copy translation')]));
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Copy as FASTA/ }));
    await Promise.resolve(); await Promise.resolve();
    expect(written[0]).toBe(`>${PUC.name}:1-9\n${PUC.seq.slice(0, 9)}\n`);
  });

  it('opens a context menu on right click with copy, paste and select-all', () => {
    open();
    fireEvent.contextMenu(viewport(), { clientX: 200, clientY: 40 });
    const menu = screen.getByRole('menu', { name: 'Sequence actions' });
    expect(within(menu).getByRole('menuitem', { name: /Select all/ })).toBeTruthy();
    expect((within(menu).getByRole('menuitem', { name: /Paste/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Select all/ }));
    expect(status()).toContain(`${PUC.length.toLocaleString()} bp selected`);
  });

  it('double-click selects the feature under the pointer', () => {
    open();
    const bars = [...viewport().querySelectorAll<HTMLElement>('[data-annotation-id]')];
    const bar = bars.find(b => PUC.features.some(f => f.name === (b.getAttribute('aria-label') ?? '').replace('Feature ', '')))!;
    const first = PUC.features.find(f => f.name === (bar.getAttribute('aria-label') ?? '').replace('Feature ', ''));
    expect(first).toBeTruthy();
    fireEvent.pointerDown(bar, { button: 0, pointerId: 1 });
    expect(status()).toContain(`${first!.end - first!.start + 1} bp selected`);
  });

  it('Ctrl+C on the page copies a selection made on the map', async () => {
    open();
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t: string) => { written.push(t); return Promise.resolve(); } }, configurable: true });
    pick(0, 8);
    (document.activeElement as HTMLElement | null)?.blur?.();
    fireEvent.keyDown(document.body, { key: 'c', ctrlKey: true });
    await Promise.resolve(); await Promise.resolve();
    expect(written).toEqual([PUC.seq.slice(0, 8)]);
  });
});

describe('Selection action bar', () => {
  it('appears for a selection and adds a named feature over it', () => {
    open();
    expect(screen.queryByTestId('selection-bar')).toBeNull();
    const at = (b: number) => ({ clientX: 64 + b * 7.8, clientY: 5, pointerId: 1, button: 0 });
    fireEvent.pointerDown(viewport(), at(0)); fireEvent.pointerMove(viewport(), at(15)); fireEvent.pointerUp(viewport(), at(15));
    const bar = within(screen.getByTestId('selection-bar'));
    fireEvent.click(bar.getByRole('button', { name: 'Add feature…' }));
    fireEvent.input(bar.getByLabelText('Feature name'), { target: { value: 'My tag' } });
    fireEvent.submit(bar.getByLabelText('Feature name').closest('form')!);
    expect(screen.getAllByText(/My tag/).length).toBeGreaterThan(0);
  });
});

describe('Feature detail', () => {
  it('shows the DNA and translation of a clicked feature', () => {
    open();
    const bar = [...viewport().querySelectorAll<HTMLElement>('[data-annotation-id]')].find(b => !/^Feature ORF/.test(b.getAttribute('aria-label') ?? ''))!;
    fireEvent.pointerDown(bar, { button: 0, pointerId: 1 });
    expect(screen.getByTestId('feature-dna').textContent!.length).toBeGreaterThan(5);
  });
});

describe('Quick tools', () => {
  it('shows protein under the DNA for ORFs and copies the ORF protein', async () => {
    open();
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t: string) => { written.push(t); return Promise.resolve(); } }, configurable: true });
    expect(status()).toContain('protein shown for');
    fireEvent.click(screen.getByRole('tab', { name: 'ORFs' }));
    const table = within(screen.getByRole('table', { name: 'ORFs' }));
    fireEvent.click(table.getAllByRole('button', { name: 'Copy protein' })[0]!);
    await Promise.resolve(); await Promise.resolve();
    expect(written[0]!.length).toBeGreaterThan(50);
    expect(/^[ACDEFGHIKLMNPQRSTVWY]+$/.test(written[0]!)).toBe(true);
  });

  it('reverses the plasmid and sets the origin from the Plasmid menu', () => {
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: /Reverse-complement the whole plasmid/ }));
    expect(document.body.textContent).toContain('Reversed the plasmid');
    fireEvent.click(screen.getByRole('menuitem', { name: /Make linear/ }));
    expect(document.body.textContent).toContain('Plasmid is now linear');
  });

  it('hides a feature type from the display', () => {
    open();
    const before = viewport().querySelectorAll('[data-annotation-id]').length;
    const group = screen.getByRole('group', { name: 'Feature types to show' });
    fireEvent.click(within(group).getByRole('button', { name: 'Hide all' }));
    expect(viewport().querySelectorAll('[data-annotation-id]').length).toBeLessThan(before);
  });
});

describe('Stable layout and ORF selection', () => {
  it('keeps the sequence viewport in the same place with and without a selection', () => {
    open();
    const top = () => viewport().getBoundingClientRect().top;
    const idle = top();
    expect(screen.getByTestId('selection-hint')).toBeTruthy();
    fireEvent.pointerDown(viewport(), { clientX: 64, clientY: 5, pointerId: 1, button: 0 });
    fireEvent.pointerMove(viewport(), { clientX: 64 + 10 * 7.8, clientY: 5, pointerId: 1 });
    fireEvent.pointerUp(viewport(), { clientX: 64 + 10 * 7.8, clientY: 5, pointerId: 1 });
    expect(screen.getByTestId('selection-bar')).toBeTruthy();
    expect(screen.queryByTestId('selection-hint')).toBeNull();
    expect(top()).toBe(idle);
  });
});
