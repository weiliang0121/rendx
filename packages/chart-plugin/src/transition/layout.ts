import type { PlotRect, Scale } from '../types';

/** 逐行标记可指定一个直接切到目标布局的标度。内部标识随主题包装的对象展开保留。 */
export const SNAP_SCALE = Symbol('snapScale');

/**
 * 重排的三个判据与本一轮的插值。
 *
 * 都是纯函数，所以「要不要重排」这件事可以单独断言：指纹相同就什么都不该动，
 * 指纹不同就必须动——这正是「只改颜色不该让柱子动起来」那条口径的实现处。
 */

/**
 * 标度指纹：域 / 区间 / 带宽任一变了，几何就会重排。
 *
 * 不拿「数据长度」当判据：值变大把域顶开同样会重排，而只改颜色、只换标签不该触发任何东西。
 * 也不逐字段比较：类别标度的 `domain` 是 key 列表，比长度会漏掉「换成另一组同长的 key」。
 */
export function scaleSignature(scales: Readonly<Record<string, Scale>>): string {
  const parts: string[] = [];
  for (const name of Object.keys(scales).sort()) {
    const scale = scales[name];
    parts.push(`${name}=${scale.range[0]},${scale.range[1]}|${scale.bandwidth?.() ?? ''}|${JSON.stringify(scale.domain)}`);
  }
  return parts.join(';');
}

/**
 * 两个 plot 矩形是否相同（面板 grid 变了才需要重排）。
 *
 * 与标度指纹分开算：格 rect 由布局决定、与数据无关，两者要分别判断，
 * 否则「格数变了但标度没变」这种情况会被漏掉。
 */
export function samePlot(a: PlotRect, b: PlotRect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** 面板 plot 逐帧插值：格 rect 与标度走同一个进度，柱子才不会先跳位置再改宽度 */
export function lerpPlot(a: PlotRect, b: PlotRect, t: number): PlotRect {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, width: a.width + (b.width - a.width) * t, height: a.height + (b.height - a.height) * t };
}

/** 一批 plot 的指纹；`null` 与空表都算「没有面板布局」 */
export function plotsSignature(plots: Readonly<Record<string, PlotRect>> | null): string {
  if (!plots) return '';
  const parts: string[] = [];
  for (const id of Object.keys(plots).sort()) {
    const plot = plots[id];
    parts.push(`${id}=${plot.x},${plot.y},${plot.width},${plot.height}`);
  }
  return parts.join(';');
}
