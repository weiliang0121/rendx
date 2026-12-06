import type {App} from 'rendx-engine';

/**
 * 示例代码的执行器：一段字符串源码 → 真的画到浏览器里。
 *
 * basic 与 chart 两节共用这一份。示例里写的是标准 `import {...} from 'rendx-*'`，
 * 运行时把 import 逐条换成对注入模块的引用，再用 `new Function` 跑——
 * 所以编辑器里显示的代码就是拿去写项目时要写的那段，可以整段复制走。
 */

/** 示例代码里能 import 的包。不在表里的包名会在执行前报错，不会静默变成 undefined。 */
const LOADERS = {
  'rendx-engine': () => import('rendx-engine'),
  'rendx-graph-plugin': () => import('rendx-graph-plugin'),
  'rendx-history-plugin': () => import('rendx-history-plugin'),
  'rendx-selection-plugin': () => import('rendx-selection-plugin'),
  'rendx-drag-plugin': () => import('rendx-drag-plugin'),
  'rendx-connect-plugin': () => import('rendx-connect-plugin'),
  'rendx-zoom-plugin': () => import('rendx-zoom-plugin'),
  'rendx-path': () => import('rendx-path'),
  'rendx-curve': () => import('rendx-curve'),
  'rendx-chart-plugin': () => import('rendx-chart-plugin'),
} as const;

export type PackageName = keyof typeof LOADERS;

export const PACKAGE_NAMES = Object.keys(LOADERS) as PackageName[];

/** `import {a, b as c} from 'pkg'` / `import * as ns from 'pkg'`，允许跨行 */
const IMPORT_RE = /import\s+(?:\*\s+as\s+(\w+)|\{([^}]*)\})\s*from\s*['"]([^'"]+)['"]\s*;?/g;

/** `import type {...} from 'pkg'`：示例是 JS，类型导入只可能是错的，直接删掉 */
const TYPE_IMPORT_RE = /import\s+type\s+[^;]*;?/g;

function rewriteImports(code: string, allowed: readonly string[]): string {
  return code.replace(TYPE_IMPORT_RE, '').replace(IMPORT_RE, (_match, namespace: string | undefined, named: string | undefined, pkg: string) => {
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

type EngineModule = typeof import('rendx-engine');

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
    modules[name] = name === 'rendx-engine' ? recordApps(module as EngineModule, created) : module;
  }

  const body = rewriteImports(code, PACKAGE_NAMES);
  const fn = new Function('__modules', 'container', `"use strict";\n${body}\n`);
  const result = fn(modules, container) as App | undefined;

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
