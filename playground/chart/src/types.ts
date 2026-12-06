import type {App} from 'rendx-engine';

/** 侧栏分节。顺序由 `shell.ts` 的 `GROUP_ORDER` 决定，这里只约束取值。 */
export type ChartGroup = '基础标记' | '组合与统计';

/**
 * 一个图表 = 一页。
 *
 * 拆分单位是「图」而不是「面板」：页面骨架（侧栏、标题、画布框、要点）由 `shell.ts` 统一生成，
 * 每个模块只声明这张图演示什么、画布多大、怎么画。加一张图 = 加一个模块 + 在 `registry.ts` 里加一行。
 */
export interface ChartDemo {
  /** URL 名：`bar` → `chart/bar.html` */
  id: string;
  title: string;
  /** 一句话说清这张图在演示哪些机制 */
  summary: string;
  /** 页面底部的「要点」：写为什么这么画，而不是描述画面上有什么 */
  notes: readonly string[];
  /** 画布尺寸（CSS px）。宽度给定，不做响应式测量 */
  width: number;
  height: number;
  group: ChartGroup;
  /** 在给定容器里建 App、画完、render 一次，返回 App */
  draw(container: HTMLElement): App;
}
