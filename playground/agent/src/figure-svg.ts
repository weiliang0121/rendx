import { estimateTextWidth } from '@weiliang0121/rendx-chart-plugin';

export const namespace = 'http://www.w3.org/2000/svg';

export function svgElement<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const el = document.createElementNS(namespace, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

export function text(label: string, x: number, y: number, fill: string, size: number, width: number, weight = 450, right = false) {
  const el = svgElement('text', { x, y, fill, 'font-size': size, 'font-weight': weight, 'text-anchor': right ? 'end' : 'start' });
  if (estimateTextWidth(label, size) > width) {
    el.setAttribute('textLength', String(width));
    el.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
  el.textContent = label;
  return el;
}

export function inks(dark: boolean) {
  return dark ? { ink: '#fafafa', muted: '#adadad', rule: '#373737', paper: '#171717' } : { ink: '#161819', muted: '#61686d', rule: '#e8ebeb', paper: '#fff' };
}
