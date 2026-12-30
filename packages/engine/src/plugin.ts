import type { App } from './app';

/**
 * 插件 state 声明 — 每个插件声明自己管理的 state key、描述和初始值。
 * App 在 use() 时校验 key 不冲突，并以初始值写入 state map。
 */
export interface PluginStateDeclaration {
  /** state key（推荐 `pluginName:field` 命名空间格式） */
  key: string;
  /** 描述（文档/调试用） */
  description: string;
  /** 初始值 */
  initial: unknown;
}

/**
 * 插件图层声明 — 插件声明需要使用的渲染层。
 * App 在 use() 时自动 acquireLayer（有则复用，无则创建）。
 */
export interface PluginLayerDeclaration {
  /** 层名称 */
  name: string;
  /**
   * 全局层级意图（可选）。
   *
   * - 负数：在 default 层（index=0）之下（如 grid 背景层）
   * - 正数：在 default 层之上（如节点层、选区层）
   * - 同值冲突时 App 自动向上偏移，保证唯一
   * - 省略时自动分配（当前最高层 + 1）
   */
  zIndex?: number;
}

/**
 * 插件接口
 *
 * 插件通过 `app.use(plugin)` 注册，框架会：
 * 1. 校验并注册 state 声明
 * 2. 自动创建/复用所需图层
 * 3. 调用 `install(app)` 完成初始化
 *
 * 当 App dispose 时，若插件提供了 `dispose` 方法，则会自动调用；
 * 当 App clear 清空所有层之后，若插件提供了 `clear` 方法，则会自动调用。
 */
export interface Plugin {
  /** 插件名称（用于去重和调试） */
  name: string;

  /** 声明本插件管理的 state keys */
  state?: PluginStateDeclaration[];

  /** 声明需要使用的渲染层 */
  layers?: PluginLayerDeclaration[];

  /** 去重与资源分配前检查安装条件。应只读，抛错时 App 尚未开始安装。 */
  validateInstall?(app: App): void;

  /** 安装插件。安装抛错时 App 会尝试调用 dispose，插件应能释放已完成的那部分初始化。 */
  install(app: App): void;

  /** 当 App resize 时调用 */
  resize?(width: number, height: number): void;

  /** 序列化插件自身状态（持久化） */
  serialize?(): Record<string, unknown>;

  /** 从持久化数据恢复插件状态 */
  deserialize?(data: Record<string, unknown>): void;

  /** 快照版本校验通过、替换用户节点前结束手势，释放指向旧场景的临时引用。 */
  beforeRestore?(): void;

  /** 所有插件完成 deserialize 后重绑跨插件引用。没有对应快照数据时也会调用。 */
  afterRestore?(): void;

  /**
   * `app.clear()` 清空所有层之后调用。
   *
   * 此时层里的节点已经全部被摘掉，插件持有的常驻节点（选框 / 提示框 / 预览线这类
   * 池化对象）引用随之失效。插件应在这里丢弃这些引用（下次按需重建），
   * 否则会继续往一个离层的组里加东西：不报错，也永远画不出来。
   *
   * 与 `restoreFromJSON()` 的区别：那个只替换用户内容层，插件层里的节点还在，
   * 所以走 `deserialize()`。
   */
  clear?(): void;

  /** 卸载插件，在 `app.unuse(plugin)` 或 `app.dispose()` 时自动调用 */
  dispose?(): void;
}
