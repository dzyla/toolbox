const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (rgb: number[]) => 0.2126 * lin(rgb[0]! / 255) + 0.7152 * lin(rgb[1]! / 255) + 0.0722 * lin(rgb[2]! / 255);
/** Bar colours with text that always reaches WCAG AA (4.5:1): darkens a colour until white text passes when neither black nor white does. */
export function barColors(background: string | undefined): { background: string | undefined; color: string } {
  const m = /^#?([0-9a-f]{6})$/i.exec((background ?? '').trim());
  if (!m) return { background, color: '#0f172a' };
  let rgb = [0, 2, 4].map(i => parseInt(m[1]!.slice(i, i + 2), 16));
  for (let step = 0; step < 30; step++) {
    const L = luminance(rgb) + 0.05;
    if (L / 0.0585 >= 4.7) return { background: `rgb(${rgb.join(',')})`, color: '#0f172a' };
    if (1.05 / L >= 4.7) return { background: `rgb(${rgb.join(',')})`, color: '#ffffff' };
    rgb = rgb.map(c => Math.round(c * 0.92));
  }
  return { background: `rgb(${rgb.join(',')})`, color: '#ffffff' };
}
