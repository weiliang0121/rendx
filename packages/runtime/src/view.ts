export type ViewTheme = 'light' | 'dark';

export interface ViewSize {
  readonly width: number;
  readonly height: number;
}

/** 宿主拥有 data 和 theme。配置外层及尺寸由 Runtime 复制并冻结。 */
export interface ViewConfig<Data, Theme = ViewTheme> {
  readonly data: Data;
  readonly size: ViewSize;
  readonly theme: Theme;
}

/** 适配器的同步绘制与导出方法。需要回滚时，先在适配器内准备新画面再替换。 */
export interface ViewInstance<Data, Theme = ViewTheme> {
  update(next: ViewConfig<Data, Theme>, previous: ViewConfig<Data, Theme>, patch: Readonly<Partial<ViewConfig<Data, Theme>>>): void;
  exportSVG(): string;
  dispose?(): void;
}

/** 创建资源后可立即登记清理函数，挂载中断时也会执行。 */
export type ViewAdapter<Host, Data, Theme = ViewTheme> = (host: Host, initial: ViewConfig<Data, Theme>, onDispose: (cleanup: () => void) => void) => ViewInstance<Data, Theme>;

export interface MountedView<Data, Theme = ViewTheme> {
  readonly current: ViewConfig<Data, Theme>;
  readonly disposed: boolean;
  /** 合并数据、尺寸与主题后调用一次适配器，执行成功后才会切换 current。 */
  update(patch: Partial<ViewConfig<Data, Theme>>): void;
  exportSVG(): string;
  dispose(): void;
}

function dimensions(size: ViewSize): ViewSize {
  if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) throw new RangeError('View dimensions must be positive finite numbers.');
  return Object.freeze({ width: size.width, height: size.height });
}

// 优先保留适配器声明的联合类型。内联回调没有声明数据类型时才从初值推断。
type InitialData<Data> = unknown extends Data ? Data : NoInfer<Data>;

/** 每个挂载实例独占自己的清理队列，不依赖 DOM 或具体渲染器。 */
export function mountView<Host, Data, Theme = ViewTheme>(host: Host, adapter: ViewAdapter<Host, Data, Theme>, initial: ViewConfig<InitialData<Data>, NoInfer<Theme>>): MountedView<Data, Theme> {
  let current = Object.freeze({ data: initial.data, size: dimensions(initial.size), theme: initial.theme });
  const cleanups: (() => void)[] = [];
  let disposed = false;
  let busy = false;

  function check() {
    if (disposed) throw new Error('View has been disposed.');
    if (busy) throw new Error('Reentrant view operation.');
  }

  function release() {
    disposed = true;
    const errors: unknown[] = [];
    while (cleanups.length) {
      try {
        cleanups.pop()!();
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }

  let instance: ViewInstance<Data, Theme>;
  try {
    instance = adapter(host, current, (cleanup) => {
      if (disposed) cleanup();
      else cleanups.push(cleanup);
    });
    if (typeof instance?.update !== 'function' || typeof instance.exportSVG !== 'function') throw new TypeError('Expected a synchronous view adapter.');
  } catch (error) {
    release();
    throw error;
  }

  return {
    get current() {
      return current;
    },
    get disposed() {
      return disposed;
    },
    update(patch) {
      check();
      busy = true;
      try {
        const { data, size: requested, theme = current.theme } = patch;
        const old = current.size;
        const size = requested === undefined || (requested?.width === old.width && requested?.height === old.height) ? old : dimensions(requested);
        if (data === undefined && size === old && Object.is(current.theme, theme)) return;
        const next = Object.freeze({ data: data === undefined ? current.data : data, size, theme });
        const changes = { ...(data !== undefined && { data }), ...(requested !== undefined && { size }), ...(patch.theme !== undefined && { theme }) };
        instance.update(next, current, changes);
        current = next;
      } finally {
        busy = false;
      }
    },
    exportSVG() {
      check();
      busy = true;
      try {
        return instance.exportSVG();
      } finally {
        busy = false;
      }
    },
    dispose() {
      if (disposed) return;
      check();
      if (instance.dispose) cleanups.push(() => instance.dispose!());
      const errors = release();
      if (errors.length) throw errors[0];
    },
  };
}
