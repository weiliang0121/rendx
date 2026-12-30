import type { Node } from '@weiliang0121/rendx-engine';

/**
 * `opacity` 的四件套：读、写、留底、还回去。
 *
 * 过渡只动这一个属性（内置 mark 都不写它），所以“先记下原来有没有”这件事必须准确：
 * 收尾时如果原来没有，就要把键删掉而不是写 1——否则 `attrs` 上多一个原本不存在的键，
 * canvas 与 SVG 两条路径都会多一次属性写入，而“逐节点比对”那组用例会看出来。
 *
 * 放在这里是因为两个子系统都要用：marks 的进出过渡与 guide 的进出过渡。
 */

export interface OpacityRestore {
  readonly had: boolean;
  readonly value: unknown;
}

/** 当前不透明度；没写或写的不是有限数字时按 1 算（渲染器的缺省值） */
export function opacityOf(node: Node): number {
  const value = node.attrs.get('opacity');
  return typeof value === 'number' && Number.isFinite(value) ? value : 1;
}

export function writeOpacity(node: Node, value: number) {
  node.attrs.set('opacity', value);
}

/** 过渡开始前这个节点原本的 opacity */
export function snapshotOpacity(node: Node): OpacityRestore {
  return { had: 'opacity' in node.attrs.values, value: node.attrs.values.opacity };
}

/** 过渡开始前的 opacity 原样还回去：内置 mark 都没有这个属性 */
export function restoreOpacity(node: Node, restore: OpacityRestore) {
  if (restore.had) {
    node.attrs.set('opacity', restore.value);
    return;
  }
  if (!('opacity' in node.attrs.values)) return;
  delete node.attrs.values.opacity;
  node.attrs.needUpdate = true;
}
