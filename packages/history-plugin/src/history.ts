import type { App, Plugin, RendxJSON } from '@weiliang0121/rendx-engine';

export interface HistoryPluginOptions {
  /** 最大历史步数，默认 50 */
  maxSteps?: number;
}

/** 一次可取消的操作。只有当前暂存的操作能成功提交或取消。 */
export interface HistoryStep {
  /** 将操作开始前的快照入栈，清空重做栈。 */
  commit(): boolean;
  /** 丢弃暂存快照，不改变场景或历史栈。 */
  cancel(): boolean;
}

/** 已完成操作的同步回调。无法执行时在修改场景前返回 false。 */
export interface HistoryOperation {
  undo(app: App): boolean | void;
  redo(app: App): boolean | void;
}

type HistoryEntry = { snapshot: RendxJSON } | { operation: HistoryOperation };

const DEFAULTS: Required<HistoryPluginOptions> = {
  maxSteps: 50,
};

class HistoryPlugin implements Plugin {
  name = 'history';

  #app: App | null = null;
  #undoStack: HistoryEntry[] = [];
  #redoStack: HistoryEntry[] = [];
  #pending: { step: HistoryStep; snapshot: RendxJSON } | null = null;
  #replaying = false;
  #options: Required<HistoryPluginOptions>;

  constructor(options: HistoryPluginOptions = {}) {
    this.#options = { ...DEFAULTS, ...options };
  }

  install(app: App) {
    this.#app = app;
  }

  /** 在确定执行的修改前调用，立即保存当前场景并清空重做栈。可取消的操作使用 begin()。 */
  push() {
    const app = this.#app;
    if (!app || this.#replaying) return;
    this.#record({ snapshot: app.toJSON() });
  }

  /** 在修改完成后记录一对回调，不执行回调或保存场景快照。 */
  record(operation: HistoryOperation): boolean {
    if (!this.#app || this.#replaying) return false;
    if (typeof operation?.undo !== 'function' || typeof operation?.redo !== 'function') {
      throw new TypeError('History operations require undo and redo callbacks.');
    }
    this.#record({ operation });
    return this.canUndo;
  }

  /** 暂存操作前的快照，替换之前的暂存。未安装时返回 undefined。 */
  begin(): HistoryStep | undefined {
    const app = this.#app;
    if (!app || this.#replaying) return;

    const step: HistoryStep = {
      commit: () => {
        if (this.#replaying || this.#pending?.step !== step) return false;
        this.#record({ snapshot: this.#pending.snapshot });
        return true;
      },
      cancel: () => {
        if (this.#replaying || this.#pending?.step !== step) return false;
        this.#pending = null;
        return true;
      },
    };
    this.#pending = { step, snapshot: app.toJSON() };
    return step;
  }

  #record(entry: HistoryEntry) {
    this.#pending = null;
    this.#undoStack.push(entry);
    // 新操作清空重做栈
    this.#redoStack.length = 0;

    // 超出上限时丢弃最早的记录
    if (this.#undoStack.length > this.#options.maxSteps) {
      this.#undoStack.shift();
    }
  }

  /** 撤销最近的修改，返回是否成功。 */
  undo(): boolean {
    return this.#replay('undo', this.#undoStack, this.#redoStack);
  }

  /** 重做最近撤销的修改，返回是否成功。 */
  redo(): boolean {
    return this.#replay('redo', this.#redoStack, this.#undoStack);
  }

  #replay(direction: keyof HistoryOperation, from: HistoryEntry[], to: HistoryEntry[]): boolean {
    const app = this.#app;
    const entry = from[from.length - 1];
    if (!app || !entry || this.#replaying) return false;

    this.#replaying = true;
    try {
      const pending = this.#pending?.snapshot;
      let inverse = entry;
      if ('snapshot' in entry) {
        // 手势中撤销或重做时，不把中间位置写入另一条栈。
        inverse = { snapshot: pending ?? app.toJSON() };
        app.restoreFromJSON(entry.snapshot);
      } else {
        // 增量回调要在手势开始前的场景上执行。即使回调失败，也要绘制已恢复的场景。
        if (pending) app.restoreFromJSON(pending);
        let applied = false;
        try {
          if (!from.length) return false;
          const result = entry.operation[direction](app);
          if (result === false) return false;
          if (result !== undefined && result !== true) throw new TypeError('History operations must be synchronous and return void or boolean.');
          applied = true;
        } finally {
          if (pending && !applied && this.#app === app) app.render();
        }
      }

      // 只在成功后移栈。回调中重置或卸载插件时，两条栈都已被清空。
      if (!from.pop()) return false;
      to.push(inverse);
      app.render();
      return true;
    } finally {
      this.#replaying = false;
    }
  }

  /** 是否可撤销 */
  get canUndo(): boolean {
    return this.#undoStack.length > 0;
  }

  /** 是否可重做 */
  get canRedo(): boolean {
    return this.#redoStack.length > 0;
  }

  /** 撤销栈长度 */
  get undoCount(): number {
    return this.#undoStack.length;
  }

  /** 重做栈长度 */
  get redoCount(): number {
    return this.#redoStack.length;
  }

  /** 清场和恢复都会结束旧手势，保留已提交的历史。 */
  clear() {
    this.#pending = null;
  }

  beforeRestore() {
    this.#pending = null;
  }

  /** 清空所有历史记录与暂存快照 */
  reset() {
    this.#pending = null;
    this.#undoStack.length = 0;
    this.#redoStack.length = 0;
  }

  dispose() {
    this.reset();
    this.#app = null;
  }
}

/**
 * 创建历史记录插件（Undo / Redo）
 *
 * 用 `push()` 在修改前保存场景快照，或用 `record()` 在修改后记录可逆操作。
 *
 * @example
 * ```ts
 * import {historyPlugin} from '@weiliang0121/rendx-history-plugin';
 *
 * const app = new App({width: 800, height: 600});
 * app.mount(container);
 *
 * const history = historyPlugin({maxSteps: 100});
 * app.use(history);
 *
 * // 用户操作前保存快照
 * history.push();
 * // ... 用户执行操作（添加节点、修改属性等）
 *
 * // 撤销
 * history.undo();  // → 恢复到上一步
 *
 * // 重做
 * history.redo();  // → 恢复到撤销前
 *
 * // 快捷键绑定
 * document.addEventListener('keydown', (e) => {
 *   if (e.metaKey && e.key === 'z') {
 *     e.shiftKey ? history.redo() : history.undo();
 *   }
 * });
 * ```
 */
export function historyPlugin(options?: HistoryPluginOptions): HistoryPlugin {
  return new HistoryPlugin(options);
}
