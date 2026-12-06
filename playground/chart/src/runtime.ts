import type {App} from 'rendx-engine';

/**
 * 示例代码的运行器：一段字符串源码 → 真的画到浏览器里。
 *
 * 跟 basic 那边一样用 `new Function`，差别是这里先把 `import` 逐条换成对注入模块的引用。
 * 换成通用写法而不是像 basic 那样在源码里直接写 `__rendx_engine__`，是有意的：
 * 编辑器里显示的代码就是拿去写项目时要写的代码，可以整段复制走。
 */
const PACKAGE_LOADERS = {
  'rendx-engine': () => import('rendx-engine'),
  'rendx-chart-plugin': () => import('rendx-chart-plugin'),
};

export type PackageName = keyof typeof PACKAGE_LOADERS;

/** 示例代码里能 import 的包。不在这个表里的包名会在执行前报错，不会静默变成 undefined。 */
export const PACKAGE_NAMES = Object.keys(PACKAGE_LOADERS) as PackageName[];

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

/** 一次运行的结果：能收掉、能读尺寸 */
export interface ChartRun {
  /** 销毁 App 并清空容器；重跑和重置都走它 */
  dispose(): void;
  /** 画布实际占的 CSS 像素——尺寸由示例代码里的 `new App({width, height})` 决定 */
  width: number;
  height: number;
}

/**
 * 执行示例代码。`container` 是示例代码里可以直接用的那个变量：
 * `app.mount(container)` 之后 App 会自己在里面建 canvas。
 *
 * 示例代码最后要 `return app;`——不返回也能画，但 playground 就没法在重跑前
 * 调它的 `dispose()`，旧 App 的动画和事件会留在内存里。
 */
export async function runChartCode(code: string, container: HTMLElement): Promise<ChartRun> {
  const loaded = await Promise.all(PACKAGE_NAMES.map(async name => [name, await PACKAGE_LOADERS[name]()] as const));
  const modules = Object.fromEntries(loaded);
  const body = rewriteImports(code, PACKAGE_NAMES);

  const fn = new Function('__modules', 'container', `"use strict";\n${body}\n`);
  const result = fn(modules, container) as App | undefined;

  const canvas = container.querySelector('canvas');
  const rect = canvas?.getBoundingClientRect();

  return {
    dispose() {
      if (result && typeof result.dispose === 'function') {
        try {
          result.dispose();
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
