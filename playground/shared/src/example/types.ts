/**
 * playground 里「一条示例」的数据形状。
 *
 * basic 与 chart 两节用的是同一套页面：一个目录页 + 每条示例一个用例页。
 * 用例页的三段固定是「介绍 / 代码与渲染 / 说明」，所以这里的字段也只按这三段长：
 * summary 给介绍，code 给代码与渲染，notes 给说明。
 */

/**
 * 节名：顶栏的三个入口，也是 layout 里相对路径的依据。
 *
 * `palette` 不按「一条一页」走：色卡要摆在一起才比得出来，所以它只有目录页、没有 example.html。
 */
export type SectionKey = 'basic' | 'chart' | 'palette';

/** 示例的元信息——目录页与用例页的标题段只需要这些，不含源码 */
export interface ExampleMeta {
  /** URL 名：`bar` → `example.html?id=bar`。用文件名，稳定且能直接对上源码文件 */
  id: string;
  /** 中文短名，用例页的 h1 */
  title: string;
  /** 英文原名，放在 eyebrow 里；没有就不显示 */
  subtitle?: string;
  /** 一句话说清这页演示哪个机制 */
  summary: string;
  /** 用例页底部的「说明」：写取舍与易错点，不是功能清单 */
  notes: readonly string[];
  /** 目录页的分节；组间顺序由各节目录页给定 */
  group: string;
}

/** 一条完整示例 = 元信息 + 源码 */
export interface Example extends ExampleMeta {
  /**
   * 示例源码（`?raw` 导入）。
   *
   * 同一份字符串同时是：编辑器里显示的、Run 时执行的、Reset 恢复的。
   * 有第二份「展示用的副本」就一定会和真正执行的那份漂移，所以这里只留一份。
   */
  code: string;
}
