import { isSession } from './session';

import type { Session } from './session';

const PREFIX = 'rendx:agent:session:';
const CURRENT = 'rendx:agent:current';

function access<T>(operation: () => T): T {
  try {
    return operation();
  } catch {
    throw new Error('浏览器本地存储不可用或空间不足，请检查存储权限和剩余空间。');
  }
}

function decode(id: string, raw: string | null): Session | undefined {
  if (raw === null) return;
  try {
    const data: unknown = JSON.parse(raw);
    if (isSession(data) && data.id === id) return data;
  } catch {
    // 损坏的记录不影响其他会话。
  }
}

export function createArchive(local?: Storage, tab?: Storage) {
  // 部分浏览器在访问 storage 属性时就会抛错，推迟到具体操作。
  const records = () => local ?? window.localStorage;
  const pointer = () => tab ?? window.sessionStorage;
  const read = (id: string) => access(() => records().getItem(PREFIX + id));
  const currentId = () => access(() => pointer().getItem(CURRENT));
  const select = (id: string) => access(() => pointer().setItem(CURRENT, id));
  const reset = () => access(() => pointer().removeItem(CURRENT));

  // 比较实际读到的内容，即使两个标签页在同一毫秒修改也能识别旧副本。
  const seen = new Map<string, string>();
  function load(id: string, switchTo = false) {
    const raw = read(id);
    const session = decode(id, raw);
    if (session && raw !== null) {
      if (switchTo) select(id);
      seen.set(id, raw);
    }
    return session;
  }
  function check(id: string, raw: string | null) {
    if (raw !== (seen.get(id) ?? null)) {
      throw new Error(raw === null ? '这段对话已在其他标签页删除。' : '这段对话已在其他标签页更新，请从历史记录重新打开。');
    }
  }

  return {
    list(): Session[] {
      const result: Session[] = [];
      const size = access(() => records().length);
      for (let index = 0; index < size; index++) {
        const key = access(() => records().key(index));
        if (!key?.startsWith(PREFIX)) continue;
        const id = key.slice(PREFIX.length);
        const raw = read(id);
        const session = decode(id, raw);
        if (session && raw !== null) {
          result.push(session);
          // 浏览列表不会改变当前编辑副本所依据的版本。
          if (!seen.has(id)) seen.set(id, raw);
        }
      }
      return result.sort((a, b) => b.updatedAt - a.updatedAt);
    },
    current(): Session | undefined {
      const id = currentId();
      return id ? load(id) : undefined;
    },
    open(id: string): Session | undefined {
      return load(id, true);
    },
    save(session: Session): void {
      if (!isSession(session)) throw new Error('对话记录格式有误，无法保存。');
      const { id } = session;
      const raw = JSON.stringify(session);
      check(id, read(id));
      access(() => records().setItem(PREFIX + id, raw));
      seen.set(id, raw);
      select(id);
    },
    remove(id: string): void {
      const raw = read(id);
      if (raw !== null) {
        if (seen.has(id)) check(id, raw);
        access(() => records().removeItem(PREFIX + id));
        // 保留删除时的版本，拦截来自旧编辑副本的延迟保存。
        seen.set(id, raw);
      }
      if (currentId() === id) reset();
    },
    reset,
  };
}
