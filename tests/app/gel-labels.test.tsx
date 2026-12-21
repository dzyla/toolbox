import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import GelTool from '@/tools/gel/View';

describe('gel band labels', () => {
  it('renders movable labels, moves one with the keyboard, and resets', async () => {
    render(<GelTool />);
    await waitFor(() => expect(screen.getAllByTestId('band-label').length).toBeGreaterThan(5));
    const label = screen.getAllByTestId('band-label')[4]!;
    expect(label.getAttribute('data-moved')).toBe('false');
    fireEvent.keyDown(label, { key: 'ArrowDown', shiftKey: true });
    await waitFor(() => expect(screen.getAllByTestId('band-label')[4]!.getAttribute('data-moved')).toBe('true'));
    fireEvent.click(await screen.findByRole('button', { name: /Reset labels \(1/ }));
    await waitFor(() => expect(screen.getAllByTestId('band-label')[4]!.getAttribute('data-moved')).toBe('false'));
  });
  it('hides a label with Delete and reports the auto-detected ladder', async () => {
    render(<GelTool />);
    await waitFor(() => expect(screen.getAllByTestId('band-label').length).toBeGreaterThan(5));
    const n = screen.getAllByTestId('band-label').length;
    fireEvent.keyDown(screen.getAllByTestId('band-label')[0]!, { key: 'Delete' });
    await waitFor(() => expect(screen.getAllByTestId('band-label')).toHaveLength(n - 1));
    expect(screen.getByTestId('auto-banner').textContent).toMatch(/ladder in lane 1/);
  });
});
