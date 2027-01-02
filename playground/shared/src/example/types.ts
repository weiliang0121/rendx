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
