/** 侧栏分节。顺序由 `shell.ts` 的 `GROUP_ORDER` 决定，这里只约束取值。 */
export type ChartGroup = '基础标记' | '组合与统计';

/**
 * 一个图表 = 一页。
 *
 * 拆分单位是「图」而不是「面板」：页面骨架（侧栏、标题、编辑器、画布、要点）由 `shell.ts` 统一生成，
 * 每个模块只声明这张图演示什么，以及那段可编辑的源码。加一张图 = 加一个 `charts/*.js` + 在 `registry.ts` 里加一行。
 *
 * 这里没有 `draw()` 也没有宽高：图怎么画、画布多大，全在 `code` 里写着，
 * 因为编辑器里显示的就是要跑的那份代码——有第二份实现就一定会和它漂移。
 */
export interface ChartDemo {
  /** URL 名：`bar` → `chart/bar.html` */
  id: string;
  title: string;
  /** 一句话说清这张图在演示哪些机制 */
  summary: string;
  /** 页面底部的「要点」：写为什么这么画，而不是描述画面上有什么 */
  notes: readonly string[];
  group: ChartGroup;
  /** 示例源码（`?raw` 导入）：编辑器里显示它，Run 时原样执行，Reset 时回到它 */
  code: string;
}
