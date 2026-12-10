import { chartTheme } from './chart-theme';

import type { App } from '@weiliang0121/rendx-engine';

/**
 * 示例代码的执行器：一段字符串源码 → 真的画到浏览器里。
 *
 * basic 与 chart 两节共用这一份。示例里写的是标准 `import {...} from 'rendx-*'`，
 * 运行时把 import 逐条换成对注入模块的引用，再用 `new Function` 跑——
 * 所以编辑器里显示的代码就是拿去写项目时要写的那段，可以整段复制走。
 *
 * 除了包，示例还能拿到两样**只有 playground 有**的东西：
 *   - `container`：挂载点元素（`app.mount(container)`）；
 *   - `chartTheme()`：当前明暗主题下的一组颜色（见 ./chart-theme.ts）；
 *   - `./data/<name>.js`：仓库里的真实数据集（见 shared/src/data/）。
 * 后两样在示例里都带着注释说明，别让读者以为 rendx 自带它们。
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

/**
 * 示例能 import 的数据：`import rows from './data/<name>.js'`。
 *
 * 数据文件是 `shared/src/data/` 下的普通模块（默认导出一组行），但示例是 `new Function` 跑的字符串，
 * 走不了 ESM 解析，所以在这里用 `import.meta.glob` 先收齐，改写 import 时换成对 `__data` 的引用。
 * 文件名写错会在执行前抛错并列出可用的——和包名一样，不会静默变成 undefined。
 */
const DATA = import.meta.glob('../data/*.js', { eager: true, import: 'default' }) as Record<string, unknown>;

const DATA_BY_NAME = new Map<string, unknown>(Object.entries(DATA).map(([path, rows]) => [path.replace(/^.*\//, '').replace(/\.js$/, ''), rows]));

const DATA_IMPORT_RE = /import\s+([A-Za-z_$][\w$]*)\s+from\s*['"]\.\/data\/([\w-]+)\.js['"]\s*;?/g;

function rewriteImports(code: string, allowed: readonly string[]): string {
  const withData = code.replace(DATA_IMPORT_RE, (_match, local: string, name: string) => {
    if (!DATA_BY_NAME.has(name)) {
      const names = [...DATA_BY_NAME.keys()].sort().join('、');
      throw new Error(`示例代码里不能 import './data/${name}.js'。可用的是：${names}`);
    }
    return `const ${local} = __data[${JSON.stringify(name)}];`;
  });
  return withData.replace(TYPE_IMPORT_RE, '').replace(IMPORT_RE, (_match, namespace: string | undefined, named: string | undefined, pkg: string) => {
    if (!allowed.includes(pkg)) {
      throw new Error(`示例代码里不能 import '${pkg}'。这里只注入：${allowed.join('、')}`);
    }
    const ref = `__modules[${JSON.stringify(pkg)}]`;
    if (namespace) return `const ${namespace} = ${ref};`;
    // `{a as b}` 是 TS 的别名写法，解构要写成 `{a: b}`
    const members = (named ?? '').replace(/\s+as\s+/g, ': ');
    return `const {${members}} = ${ref};`;
  });
}

/** 能收掉的东西：App 有 dispose，示例也允许自己 return 一个 */
interface Disposable {
  dispose(): void;
}

function isDisposable(value: unknown): value is Disposable {
  return typeof value === 'object' && value !== null && typeof (value as Disposable).dispose === 'function';
}

type EngineModule = typeof import('@weiliang0121/rendx-engine');

/**
 * 给 engine 模块套一层，记下这次执行里 `new App()` 出来的每个实例。
 *
 * 为什么要这一步：示例代码从来不 `return app`（42 条 basic 示例一条都没有），
 * 而动画类示例靠 App 内部的 requestRender 循环自驱。只把容器清空的话，
 * 旧 App 的 rAF 循环还在跑，切几次示例就叠几个循环。
 * 与其去改 42 个文件各加一行 return，不如在执行器这一层把实例都收住。
 */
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
export async function runExample(code: string, container: HTMLElement): Promise<ExampleRun> {
  const created: Disposable[] = [];
  const modules: Record<string, unknown> = {};

  for (const name of PACKAGE_NAMES) {
    const module = await LOADERS[name]();
    modules[name] = name === '@weiliang0121/rendx-engine' ? recordApps(module as EngineModule, created) : module;
  }

  const body = rewriteImports(code, PACKAGE_NAMES);
  const data = Object.fromEntries(DATA_BY_NAME);
  const fn = new Function('__modules', '__data', 'container', 'chartTheme', `"use strict";\n${body}\n`);
  const result = fn(modules, data, container, chartTheme) as App | undefined;

  // chart 的示例结尾会 return app；basic 不会，靠上面的 Proxy 收
  if (isDisposable(result) && !created.includes(result)) created.push(result);

  const canvas = container.querySelector('canvas');
  const rect = canvas?.getBoundingClientRect();

  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const app of created) {
        try {
          app.dispose();
        } catch {
          // 已经销毁过：重置连点两下不该报错
        }
      }
      container.innerHTML = '';
    },
    width: rect ? Math.round(rect.width) : 0,
    height: rect ? Math.round(rect.height) : 0,
  };
}
