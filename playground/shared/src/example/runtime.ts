import type { DemoOptions, PrepareDemo } from './chart-demo';

/**
 * 将白名单中的包导入映射到运行时模块，再执行示例源码。
 * 宿主提供 container、chartTheme()、chartDemo()、可选的 reportSize() 及 ./data/ 下的数据集。
 * 复制到独立项目时，需要自行准备这些依赖并管理 App 生命周期。
 */

/** 示例代码里能 import 的包。不在表里的包名会在执行前报错，不会静默变成 undefined。 */
const LOADERS = {
  '@weiliang0121/rendx-engine': () => import('@weiliang0121/rendx-engine'),
  '@weiliang0121/rendx-graph-plugin': () => import('@weiliang0121/rendx-graph-plugin'),
  '@weiliang0121/rendx-history-plugin': () => import('@weiliang0121/rendx-history-plugin'),
  '@weiliang0121/rendx-selection-plugin': () => import('@weiliang0121/rendx-selection-plugin'),
  '@weiliang0121/rendx-drag-plugin': () => import('@weiliang0121/rendx-drag-plugin'),
  '@weiliang0121/rendx-connect-plugin': () => import('@weiliang0121/rendx-connect-plugin'),
  '@weiliang0121/rendx-zoom-plugin': () => import('@weiliang0121/rendx-zoom-plugin'),
  '@weiliang0121/rendx-path': () => import('@weiliang0121/rendx-path'),
  '@weiliang0121/rendx-curve': () => import('@weiliang0121/rendx-curve'),
  '@weiliang0121/rendx-chart-plugin': () => import('@weiliang0121/rendx-chart-plugin'),
} as const;

export type PackageName = keyof typeof LOADERS;

export const PACKAGE_NAMES = Object.keys(LOADERS) as PackageName[];

/** `import {a, b as c} from 'pkg'` / `import * as ns from 'pkg'`，允许跨行 */
const IMPORT_RE = /import\s+(?:\*\s+as\s+(\w+)|\{([^}]*)\})\s*from\s*['"]([^'"]+)['"]\s*;?/g;

/** `import type {...} from 'pkg'`：示例是 JS，类型导入只可能是错的，直接删掉 */
const TYPE_IMPORT_RE = /import\s+type\s+[^;]*;?/g;

// 示例以字符串执行。首次导入某份数据时，才加载对应的默认导出。
const DATA = import.meta.glob<unknown>('../data/*.js', { import: 'default' });
const DATA_BY_NAME = new Map(Object.entries(DATA).map(([path, load]) => [path.replace(/^.*\//, '').replace(/\.js$/, ''), load]));
const DATA_IMPORT_RE = /import\s+([A-Za-z_$][\w$]*)\s+from\s*['"]\.\/data\/([\w-]+)\.js['"]\s*;?/g;

/** 先校验当前源码里的整组导入，编辑后重跑时重新选择依赖。 */
export function planExample(code: string) {
  const packages = new Set<PackageName>();
  const datasets = new Set<string>();
  const withData = code.replace(DATA_IMPORT_RE, (_match, local: string, name: string) => {
    if (!DATA_BY_NAME.has(name)) {
      const names = [...DATA_BY_NAME.keys()].sort().join('、');
      throw new Error(`示例代码里不能 import './data/${name}.js'。可用的是：${names}`);
    }
    datasets.add(name);
    return `const ${local} = __data[${JSON.stringify(name)}];`;
  });
  const body = withData.replace(TYPE_IMPORT_RE, '').replace(IMPORT_RE, (_match, namespace: string | undefined, named: string | undefined, pkg: string) => {
    if (!PACKAGE_NAMES.includes(pkg as PackageName)) {
      throw new Error(`示例代码里不能 import '${pkg}'。这里只注入：${PACKAGE_NAMES.join('、')}`);
    }
    packages.add(pkg as PackageName);
    const ref = `__modules[${JSON.stringify(pkg)}]`;
    if (namespace) return `const ${namespace} = ${ref};`;
    // `{a as b}` 是 TS 的别名写法，解构要写成 `{a: b}`
    const members = (named ?? '').replace(/\s+as\s+/g, ': ');
    return `const {${members}} = ${ref};`;
  });

  // chartDemo 是宿主提供的全局函数，示例可能没有显式导入这两个包。
  const usesDemo = /\bchartDemo\b/.test(body);
  if (usesDemo) {
    packages.add('@weiliang0121/rendx-engine');
    packages.add('@weiliang0121/rendx-chart-plugin');
  }
  return { body, packages: [...packages], datasets: [...datasets], usesDemo, usesTheme: /\bchartTheme\b/.test(body) };
}

/** 能收掉的东西：App 有 dispose，示例也允许自己 return 一个 */
interface Disposable {
  dispose(): void;
}

function isDisposable(value: unknown): value is Disposable {
  return typeof value === 'object' && value !== null && typeof (value as Disposable).dispose === 'function';
}

type EngineModule = typeof import('@weiliang0121/rendx-engine');

/** 记录示例创建的所有 App，重跑或离开前停止旧实例的动画和事件。 */
function recordApps(engine: EngineModule, created: Disposable[]): EngineModule {
  const Base = engine.App;
  const AppProxy = new Proxy(Base, {
    construct(target, args) {
      const instance = new target(...(args as ConstructorParameters<typeof Base>));
      created.push(instance as unknown as Disposable);
      return instance;
    },
  });
  return new Proxy(engine, {
    get(target, key, receiver) {
      return key === 'App' ? AppProxy : Reflect.get(target, key, receiver);
    },
  });
}

/** 一次运行的结果：能收掉、能读尺寸 */
export interface ExampleRun {
  /** 销毁这次执行建出来的 App 并清空容器；重跑和重置都走它 */
  dispose(): void;
  /** 画布实际占的 CSS 像素——尺寸由示例代码里的 `new App({width, height})` 决定 */
  width: number;
  height: number;
}

/**
 * 执行示例代码。`container` 是示例代码里可以直接用的那个变量：
 * `app.mount(container)` 之后 App 会自己在里面建 canvas。
 */
export async function runExample(code: string, container: HTMLElement, onSize?: (width: number, height: number) => void): Promise<ExampleRun> {
  const created: Disposable[] = [];
  const { body, packages, datasets, usesDemo, usesTheme } = planExample(code);
  const [imports, rows, demoTools, theme] = await Promise.all([Promise.all(packages.map(async (name) => [name, await LOADERS[name]()] as const)), Promise.all(datasets.map(async (name) => [name, await DATA_BY_NAME.get(name)!()] as const)), usesDemo ? import('./chart-demo') : undefined, usesTheme ? import('./chart-theme') : undefined]);
  const modules: Record<string, unknown> = Object.fromEntries(imports);
  const data = Object.fromEntries(rows);
  const engine = modules['@weiliang0121/rendx-engine'] as EngineModule | undefined;
  if (engine) modules['@weiliang0121/rendx-engine'] = recordApps(engine, created);

  // 图表面板管理自己的 App，使用原始构造函数避免重复释放。
  function chartDemo(options: DemoOptions, prepare: PrepareDemo) {
    if (!engine || !demoTools) throw new Error('请在示例源码中直接使用 chartDemo()。');
    const charts = modules['@weiliang0121/rendx-chart-plugin'] as typeof import('@weiliang0121/rendx-chart-plugin');
    const demo = demoTools.mountChartDemo(container, options, prepare, { App: engine.App, chartFromSpec: charts.chartFromSpec, renderChartSVG: charts.renderChartSVG, onSize });
    created.push(demo);
    return demo;
  }
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const instance of created.splice(0)) {
      try {
        instance.dispose();
      } catch {
        // 单个实例释放失败时继续清理其余实例。
      }
    }
    container.replaceChildren();
  }

  try {
    const fn = new Function('__modules', '__data', 'container', 'chartTheme', 'chartDemo', 'reportSize', `"use strict";\n${body}\n`);
    const result: unknown = fn(modules, data, container, theme?.chartTheme, chartDemo, onSize);
    if (isDisposable(result) && !created.includes(result)) created.push(result);
  } catch (error) {
    dispose();
    throw error;
  }

  const canvas = container.querySelector('canvas');
  const rect = canvas?.getBoundingClientRect();

  return {
    dispose,
    width: rect ? Math.round(rect.width) : 0,
    height: rect ? Math.round(rect.height) : 0,
  };
}
