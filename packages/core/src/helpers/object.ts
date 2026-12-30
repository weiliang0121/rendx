import { isArr, isFunc, isNil, isObj, isUndef } from '../guards';
import { lowercase } from './string';

import type { AO, GF } from '../types';

/** 过滤出指定前缀开头的属性 */
export const startsWith = (obj: AO, prefix: string): AO => {
  return Object.fromEntries(Object.entries(obj).filter(([key]) => key.startsWith(prefix)));
};

/** 移除属性名的前缀并首字母小写 */
export const replace = (obj: AO, prefix: string): AO => {
  return Object.fromEntries(
    Object.entries(obj).map(([key, value]) => {
      return key === prefix ? [key, value] : [lowercase(key.replace(prefix, ''), 0), value];
    }),
  );
};

/** 提取并去前缀的子属性集（startsWith + replace 组合） */
export const subAttrs = (obj: AO, prefix: string): AO => {
  return replace(startsWith(obj, prefix), prefix);
};

/** 深度合并默认值（普通值仅补 undefined，对象默认值会将目标中的非对象替换为空对象再递归） */
export const defaultsDeep = (target: AO, sources: AO[], index = 0): AO => {
  if (index >= sources.length) return target;
  const source = sources[index];
  // 空的来源只是「这一层没有默认值」，不该把后面几层一起丢掉
  if (!source) return defaultsDeep(target, sources, index + 1);
  Object.entries(source).forEach(([key, value]) => {
    if (isObj(value) && !isArr(value)) {
      if (!isObj(target[key])) target[key] = {};
      defaultsDeep(target[key], [value]);
    } else {
      if (isUndef(target[key])) target[key] = value;
    }
  });
  return defaultsDeep(target, sources, index + 1);
};

/** 从对象中按 key 或访问器取值 */
export const attrOf = (obj: AO, of: undefined | string | GF): unknown => {
  return isNil(of) ? undefined : isFunc(of) ? of(obj) : obj[of];
};

// 分类名来自数据，可能和对象的内置属性重名。保留普通对象作为返回值。
function appendGroup(groups: AO, name: string, item: AO) {
  if (Object.prototype.hasOwnProperty.call(groups, name)) groups[name].push(item);
  else Object.defineProperty(groups, name, { value: [item], writable: true, enumerable: true, configurable: true });
}

/** 多级分组（支持多个 key 递归分组） */
export const groupBy = (arr: AO[], ...keys: (string | GF)[]): AO => {
  if (!keys.length) return arr;
  const key = keys[0];
  const remainingKeys = keys.slice(1);

  const grouped = arr.reduce((acc, item) => {
    const group = String(attrOf(item, key));
    appendGroup(acc, group, item);
    return acc;
  }, {} as AO);

  if (remainingKeys.length) {
    Object.keys(grouped).forEach((group) => {
      grouped[group] = groupBy(grouped[group], ...remainingKeys);
    });
  }

  return grouped;
};

/** 扁平化分组（多 key 拼接为单层 key） */
export const flatGroupBy = (arr: AO[], ...keys: (string | GF)[]): AO => {
  return arr.reduce((acc, item) => {
    const group = keys.map((key) => attrOf(item, key)).join('-');
    appendGroup(acc, group, item);
    return acc;
  }, {});
};
