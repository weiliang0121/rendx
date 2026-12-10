import { diagramStart, preprocess } from '@mermaid-js/core/preprocess';
import { detectFlowchart, parseFlowchart } from '@mermaid-js/diagram-flowchart';
import { detectSequence, parseSequence } from '@mermaid-js/diagram-sequence';
import { App } from '@weiliang0121/rendx-engine';

import { drawFlowchart } from './flowchart';
import { drawSequence } from './sequence';
import { resolveDiagramTheme } from './theme';

import type { Diagnostic } from '@mermaid-js/core/parser-kit';
import type { Diagram, DiagramContext, DiagramKind, DiagramOptions } from './types';

export { resolveDiagramTheme } from './theme';
export type { DiagramColors, DiagramTheme, DiagramThemeName, DiagramThemeOptions, ResolvedDiagramTheme } from './theme';
export type { ArchitectureNode, ArchitectureOptions, Diagram, DiagramKind, DiagramOptions } from './types';

const label: Record<DiagramKind, string> = {
  architecture: 'Architecture diagram',
  flowchart: 'Flowchart',
  sequence: 'Sequence diagram',
};

function checkDiagnostics(diagnostics: readonly Diagnostic[], context: DiagramContext) {
  const errors = diagnostics.filter((item) => item.severity === 'error').map((item) => item.message);
  if (errors.length > 0) throw new SyntaxError(errors.join('\n'));
  context.warnings.push(...diagnostics.filter((item) => item.severity === 'warning').map((item) => item.message));
}

/** Parse Mermaid source and create a Rendx scene with its natural dimensions. */
export function createDiagram(source: string, options: DiagramOptions = {}): Diagram {
  const context: DiagramContext = { theme: resolveDiagramTheme(options.theme), warnings: [] };
  const fenced = /^\s*```mermaid[^\S\r\n]*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(source);
  const input = fenced?.[1] ?? source;
  const preprocessed = preprocess(input);
  checkDiagnostics(preprocessed.diagnostics, context);
  const header = input.slice(diagramStart(input, preprocessed));
  const type = detectSequence(header) ? 'sequence' : detectFlowchart(header) === 'flowchart-v2' ? 'flowchart' : undefined;
  if (!type) throw new SyntaxError('Expected a Mermaid flowchart, graph, or sequenceDiagram.');
  const kind = options.kind ?? (options.architecture ? 'architecture' : type);
  if ((kind === 'sequence') !== (type === 'sequence')) throw new SyntaxError(`Cannot draw ${type} as ${kind}.`);

  if (type === 'sequence') {
    const { model, diagnostics } = parseSequence(input, { preprocessed });
    checkDiagnostics(diagnostics, context);
    if (!model.participants.length) throw new SyntaxError('A sequence diagram needs at least one participant.');
    return {
      ...drawSequence(model, context),
      kind,
      title: model.accTitle || model.title || label[kind],
      description: model.accDescr,
      warnings: context.warnings,
    };
  }

  const { model, diagnostics } = parseFlowchart(input, { preprocessed });
  checkDiagnostics(diagnostics, context);
  if (!model.vertices.length && !model.subgraphs.length) throw new SyntaxError('A flowchart needs at least one node or subgraph.');
  return {
    ...drawFlowchart(model, context, kind === 'architecture' ? (options.architecture ?? {}) : undefined),
    kind,
    title: model.accTitle || model.title || label[kind],
    description: model.accDescr,
    warnings: context.warnings,
  };
}

/** Render a standalone SVG element with Rendx. Requires a browser DOM. */
export function renderDiagram(source: string, options?: DiagramOptions): SVGSVGElement {
  const { scene, width, height, title, description } = createDiagram(source, options);
  const app = new App({ renderer: 'svg', width, height });
  try {
    app.mount(document.createElement('div'));
    app.scene.add(scene);
    app.render();
    const svg = app.getLayer('default')!.renderer.el.cloneNode(true) as SVGSVGElement;
    svg.removeAttribute('style');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    const titleNode = document.createElementNS(svg.namespaceURI, 'title');
    titleNode.textContent = title;
    svg.prepend(titleNode);
    if (description) {
      const desc = document.createElementNS(svg.namespaceURI, 'desc');
      desc.textContent = description;
      titleNode.after(desc);
    }
    return svg;
  } finally {
    app.dispose();
  }
}
