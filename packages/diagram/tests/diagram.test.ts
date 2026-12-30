import { describe, expect, it } from 'vitest';
import { Node, RoundShape } from '@weiliang0121/rendx-engine';

import { createDiagram, renderDiagram, resolveDiagramTheme } from '../src/main';
import { examples } from './cases';

describe('Mermaid to Rendx', () => {
  it.each(examples)('renders $name at its natural size', ({ source, labels, options }) => {
    const element = renderDiagram(source, options);
    const bounds = element.getAttribute('viewBox')!.split(' ').map(Number);
    const text = Array.from(element.querySelectorAll('text'), (node) => node.textContent).join(' ');
    expect(bounds).toHaveLength(4);
    expect(bounds.slice(2).every((n) => Number.isFinite(n) && n > 32)).toBe(true);
    expect(element.querySelectorAll('path').length).toBeGreaterThan(1);
    for (const label of labels) expect(text).toContain(label);
    for (const path of element.querySelectorAll('path')) expect(path.getAttribute('d')).not.toMatch(/NaN|Infinity/);
  });

  it('accepts a Markdown fence and reports its diagram kind', () => {
    const graph = createDiagram('```mermaid\r\nflowchart LR\r\nA --> B\r\n```');
    expect(graph.kind).toBe('flowchart');
    expect(graph.scene.children).toHaveLength(2);
  });

  it('preserves accessible metadata and keeps authored content in text nodes', () => {
    const element = renderDiagram(`flowchart LR
accTitle: Renderer contract
accDescr: Renderer delegates to one backend.
A["&lt;script&gt;"] --> B
click A href "https://example.com"`);
    expect(element.querySelector('title')?.textContent).toBe('Renderer contract');
    expect(element.querySelector('desc')?.textContent).toBe('Renderer delegates to one backend.');
    expect(element.querySelector('a, script, foreignObject')).toBeNull();
  });

  it('reports unsupported diagram types, malformed source and empty diagrams', () => {
    expect(() => createDiagram('classDiagram\nclass A')).toThrow(/Expected a Mermaid/);
    expect(() => createDiagram('flowchart TD\nA[bad')).toThrow(SyntaxError);
    expect(() => createDiagram('sequenceDiagram')).toThrow(/at least one participant/);
    expect(() => createDiagram('flowchart TD', { kind: 'sequence' })).toThrow(/Cannot draw/);
  });

  it('uses a theme override for painting and dimensions without changing the preset', () => {
    const source = 'flowchart LR\nA[Entry] --> B[Renderer]';
    const base = createDiagram(source, { theme: 'light' });
    const theme = { preset: 'light' as const, colors: { background: '#fef8ef', primary: '#a24c37' }, fontFamily: 'serif', rankGap: 90 };
    const custom = createDiagram(source, { theme });
    const svg = renderDiagram(source, { theme });
    expect(custom.width).toBeGreaterThan(base.width);
    expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('#fef8ef');
    expect(svg.querySelector('path[stroke="#a24c37"]')).not.toBeNull();
    expect(svg.querySelector('text')?.getAttribute('font-family')).toBe('serif');
    expect(resolveDiagramTheme('light').colors.background).toBe('#ffffff');
    expect(() => resolveDiagramTheme({ nodeGap: -1 })).toThrow(RangeError);
  });

  it('distinguishes primary and secondary architecture connections', () => {
    const svg = renderDiagram('flowchart LR\nA --> B\nB --> C\nA -.-> D', {
      architecture: { mainPath: ['A', 'B', 'C'], nodes: { A: { detail: '应用入口' } } },
      theme: { colors: { primary: '#128866', secondary: '#7c35aa' } },
    });
    expect(svg.querySelectorAll('path[stroke="#128866"]').length).toBe(2);
    expect(svg.querySelector('path[stroke="#7c35aa"][stroke-dasharray]')).not.toBeNull();
    expect(svg.textContent).toContain('应用入口');
  });

  it.each(['A<<->>B', 'B<<-->>A', 'A<<->>A'])('keeps the start arrow of %s clear of its number', (message) => {
    const svg = renderDiagram(`sequenceDiagram\nautonumber\nparticipant A\nparticipant B\n${message}: ping`);
    const number = svg.querySelector('circle')!;
    const head = svg.querySelector('path[stroke="none"][d$=" Z"]')!;
    const tip = Number(head.getAttribute('d')!.split(' ')[4]);
    const distance = Math.abs(tip - Number(number.getAttribute('cx')));
    expect(distance).toBeGreaterThan(Number(number.getAttribute('r')) + Number(number.getAttribute('stroke-width')) / 2);
  });

  it('fits sequence cards to participant labels independently of the space between lifelines', () => {
    const { scene } = createDiagram(`sequenceDiagram
actor A as App
participant B as Renderer
A->>B: requestAnimationFrame()`);
    const { border } = resolveDiagramTheme().colors;
    const cards = scene.children[1].children.flatMap((node) => (node instanceof Node && node.shape instanceof RoundShape && node.attrs.values.stroke === border ? [node.shape] : []));
    expect(cards).toHaveLength(2);
    const [short, long] = cards;
    expect(short.width).toBeLessThan(long.width);
    expect(short.width).toBeLessThan(100);
    expect(short.height).toBeLessThan(50);
    expect(long.x + long.width / 2 - (short.x + short.width / 2)).toBeGreaterThan(140);
  });
});
