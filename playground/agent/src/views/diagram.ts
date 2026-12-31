import { renderDiagram } from '@weiliang0121/rendx-diagram';

import type { DiagramOptions } from '@weiliang0121/rendx-diagram';
import type { ViewAdapter, ViewConfig, ViewSize } from '@weiliang0121/rendx-runtime';

export interface DiagramData {
  source: string;
  options?: DiagramOptions;
}

function resize(svg: SVGSVGElement, { width, height }: ViewSize) {
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
}

function render({ data: { source, options }, size, theme }: ViewConfig<DiagramData>) {
  const custom = options?.theme;
  const svg = renderDiagram(source, {
    ...options,
    theme: typeof custom === 'string' ? custom : { ...custom, preset: custom?.preset ?? theme },
  });
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  resize(svg, size);
  return svg;
}

export const diagramAdapter: ViewAdapter<HTMLElement, DiagramData> = (host, initial, onDispose) => {
  let svg = render(initial);
  onDispose(() => svg.remove());
  host.append(svg);

  return {
    update(next, previous, patch) {
      if (!('data' in patch) && next.theme === previous.theme) {
        resize(svg, next.size);
        return;
      }
      // 先在文档外完成解析和绘制，出错时保留原图及尺寸。
      const replacement = render(next);
      svg.replaceWith(replacement);
      svg = replacement;
    },
    exportSVG: () => new XMLSerializer().serializeToString(svg),
  };
};
