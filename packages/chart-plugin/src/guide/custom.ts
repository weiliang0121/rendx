import type { GuideContext, GuideNodeSpec } from './types';

/**
 * 自定义 guide：把一段纯函数挂进 guide 层。
 *
 * 内置三种（`axis` / `grid` / `legend`）覆盖不到的东西——阈值线、区间带、注记、括号——
 * 都落在这里。扩展点只开一处，形状与内置 guide 完全一致：**拿到同一个 context，返回节点清单**。
 * 所以它照样是纯函数，坐标能逐值断言；也照样跟着重排过渡被重算，因为它没有别的地方可读。
 *
 * 样式（颜色、线宽、字号）**不在 `context` 里**：内置 guide 一律用具名选项传样式
 * （网格的 `stroke`、轴的 `line.color`、图例的 `label.fill`），自定义 guide 照这个惯例
 * 把选项闭包进 `build`。主题切换时示例整页重建一次，闭包里读到的就是新颜色——
 * 不需要框架把主题塞进 ctx，那会让 guide 从纯函数变成“跟着环境变”。
 */
export interface CustomGuideOptions {
  readonly type: 'custom';
  /**
   * 图内唯一。与外层 guide 重名会自动加序号（`target#2`），但**这一条 guide 自己产出的
   * 节点 id 必须互不相同**——原因见 `buildCustom`。
   */
  readonly id: string;
  /**
   * 求值：同一份 `context` 必须给出同样的节点。
   *
   * 不要在这里读 `Date.now()` / `Math.random()` / DOM 尺寸：guide 节点按 id 复用，
   * 每帧都拿同样的输入问一次答案，输出一变节点就跳——「不测量」要避免的正是这类输入。
   * 需要时间或测量时，在外层算好再闭包进来。
   */
  readonly build: (ctx: GuideContext) => readonly GuideNodeSpec[];
}

/**
 * 把自定义 guide 求值成节点清单。
 *
 * 只改一件事：节点 `id` 加上 guide 自己的前缀，与其他 guide 一致（`axis-x:line:0`）——
 * 两条同类型的自定义 guide 才不会互相抢节点。
 *
 * 重复 `id` 当场抛错，不留到画面上：插件按 `id` + `geometry.kind` 复用节点，两个不同形状
 * 共用一个 id 会在每帧互相覆盖、反复重建，画面上只是闪一下，很难追回这里。
 */
export function buildCustom(options: CustomGuideOptions, ctx: GuideContext, prefix: string): GuideNodeSpec[] {
  const out: GuideNodeSpec[] = [];
  const seen = new Set<string>();

  for (const node of options.build(ctx)) {
    const id = `${prefix}:${node.id}`;
    if (seen.has(id)) {
      throw new Error(`guide「${prefix}」产出了重复的节点 id「${node.id}」：同一条 guide 里每个节点的 id 必须互不相同`);
    }
    seen.add(id);
    out.push({ ...node, id });
  }

  return out;
}
