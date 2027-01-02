import { snapshotState } from './state';

/** 图号按创建顺序分配。图号和版本都从 0 开始，只在当前实例内有效。 */
export interface FigureTarget {
  readonly figure: number;
  readonly revision: number;
}

/** 已隔离并递归冻结的状态。修改时构造一份新状态并附上原 target。 */
export interface FigureSnapshot<T> {
  readonly target: FigureTarget;
  readonly state: T;
}

export type FigureEvent<T> = { type: 'append'; state: T; activate?: boolean } | { type: 'focus'; figure: number } | { type: 'update'; target: FigureTarget; state: T; activate?: boolean; requireActive?: boolean };

export type FigureResult<T> = { ok: true; snapshot: FigureSnapshot<T> } | { ok: false; reason: 'invalid' | 'missing' | 'stale' | 'inactive' | 'incompatible' };

export interface FigureRuntimeOptions<T> {
  /** 检查每一份新增或更新的完整状态。读取外部 JSON 时由宿主验证业务字段。 */
  validate?(state: unknown): boolean;
  /** 只在目标图和版本匹配后检查，返回 false 保留原图。 */
  canUpdate?(current: T, next: T): boolean;
}

export interface FigureRuntime<T> {
  readonly size: number;
  readonly active: FigureSnapshot<T> | undefined;
  get(figure: number): FigureSnapshot<T> | undefined;
  /** 使用与 apply 相同的规则检查事件，返回预计结果，不保留版本或占用图号。 */
  preview(event: FigureEvent<T>): FigureResult<T>;
  /** 只有成功提交的 update 递增版本。失败时当前图及所有快照均不变。 */
  apply(event: FigureEvent<T>): FigureResult<T>;
}

const validIndex = (value: number) => Number.isSafeInteger(value) && value >= 0;
const invalid = Object.freeze({ ok: false, reason: 'invalid' } as const);

/** 每个会话创建一个实例。渲染资源、业务数据校验和事件历史由宿主管理。 */
export function createFigureRuntime<T>({ validate, canUpdate }: FigureRuntimeOptions<T> = {}): FigureRuntime<T> {
  const figures: FigureSnapshot<T>[] = [];
  let active: number | undefined;
  let applying = false;

  function evaluate(event: FigureEvent<T>): FigureResult<T> {
    if (!event || typeof event !== 'object' || Array.isArray(event)) return invalid;
    if (event.type === 'focus') {
      if (!validIndex(event.figure)) return invalid;
      const snapshot = figures[event.figure];
      return snapshot ? { ok: true, snapshot } : { ok: false, reason: 'missing' };
    }
    if (event.type !== 'append' && event.type !== 'update') return invalid;
    if (event.activate !== undefined && typeof event.activate !== 'boolean') return invalid;
    let previous: FigureSnapshot<T> | undefined;
    if (event.type === 'update') {
      const { target, requireActive } = event;
      if (!target || typeof target !== 'object' || Array.isArray(target) || !validIndex(target.figure) || !validIndex(target.revision) || (requireActive !== undefined && typeof requireActive !== 'boolean')) return invalid;
      previous = figures[target.figure];
      if (!previous) return { ok: false, reason: 'missing' };
      if (previous.target.revision !== target.revision) return { ok: false, reason: 'stale' };
      if (requireActive && target.figure !== active) return { ok: false, reason: 'inactive' };
    }
    let state: T;
    try {
      state = snapshotState(event.state);
    } catch {
      return invalid;
    }
    // JavaScript 宿主误传异步校验时，Promise 不能被当作校验成功。
    if (validate && validate(state) !== true) return invalid;
    if (previous && canUpdate && canUpdate(previous.state, state) !== true) return { ok: false, reason: 'incompatible' };
    const target = Object.freeze(previous ? { figure: previous.target.figure, revision: previous.target.revision + 1 } : { figure: figures.length, revision: 0 });
    return { ok: true, snapshot: Object.freeze({ target, state }) };
  }

  function run(event: FigureEvent<T>, commit: boolean): FigureResult<T> {
    // 校验钩子只能读取状态，不能在版本核对和提交之间重入。
    if (applying) return invalid;
    applying = true;
    try {
      const activate = event?.type === 'focus' || event?.activate !== false;
      const result = evaluate(event);
      if (commit && result.ok) {
        const { snapshot } = result;
        const index = snapshot.target.figure;
        figures[index] = snapshot;
        if (activate) active = index;
      }
      return result;
    } finally {
      applying = false;
    }
  }

  return {
    get size() {
      return figures.length;
    },
    get active() {
      return active === undefined ? undefined : figures[active];
    },
    get: (figure) => (validIndex(figure) ? figures[figure] : undefined),
    preview: (event) => run(event, false),
    apply: (event) => run(event, true),
  };
}

/** 以提交顺序在新实例内重放。遇到首个无效事件立即停止，索引从 0 开始。 */
export function replayFigures<T>(events: Iterable<FigureEvent<T>>, options?: FigureRuntimeOptions<T>): FigureRuntime<T> {
  const runtime = createFigureRuntime(options);
  let index = 0;
  for (const event of events) {
    const result = runtime.apply(event);
    if (!result.ok) throw new RangeError('Figure event ' + index + ': ' + result.reason);
    index++;
  }
  return runtime;
}
