import {App, Node} from 'rendx-engine';

import type {TextShape} from 'rendx-engine';
import type {PlotRect} from 'rendx-chart-plugin';

/** 一页一个 App：尺寸由示例显式给定，不读容器尺寸 */
export function createApp(container: HTMLElement, width: number, height: number): App {
  const app = new App({width, height});
  app.mount(container);
  return app;
}

/** 给 plot 垫一层浅底：这是示例自己画的装饰，不属于 chart 插件 */
export function backdrop(app: App, plot: PlotRect): void {
  const bg = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
  bg.shape.from(plot.x, plot.y, plot.width, plot.height);
  app.scene.add(bg);
}

/** 居中锚点的文字：位置由标度算出，宽度不测量 */
export function text(app: App, content: string, x: number, y: number, size = 11, fill = '#56606d'): void {
  const node = Node.create('text', {
    fill,
    fontSize: size,
    fontFamily: 'system-ui, sans-serif',
    textAnchor: 'middle',
    dominantBaseline: 'middle',
  });
  (node.shape as TextShape).from(content, x, y);
  app.scene.add(node);
}
