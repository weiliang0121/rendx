import type {Key} from '../types';

/**
 * 一次 join 的结果。
 *
 * 六类而不是三类，是因为“节点不见了”有两种原因，把它们混在一起会让平移变成“全删再全建”：
 * - `park`：数据还在，只是出了窗口 → 节点摘下来进池，下次回来直接复用
 * - `remove`：数据已经不在了 → 销毁
 *
 * `reenter` 与 `enter` 分开也是同一个道理：前者池里有节点，不需要 `create()`。
 */
export interface JoinResult<K extends Key = Key> {
  /** 本次要画的 key，保持传入顺序 */
  readonly keys: readonly K[];
  /** 从没建过节点 */
  readonly enter: readonly K[];
  /** 池里有节点，直接复用 */
  readonly reenter: readonly K[];
  /** 已经在层上，只需要重算属性 */
  readonly update: readonly K[];
  /** 出窗但数据还在，进池待命 */
  readonly park: readonly K[];
  /** 数据消失、池满淘汰或池内数据失效，需要销毁 */
  readonly remove: readonly K[];
  /** 重复的 key（只保留首次出现） */
  readonly duplicate: readonly K[];
}

const EMPTY: JoinResult = Object.freeze({
  keys: [],
  enter: [],
  reenter: [],
  update: [],
  park: [],
  remove: [],
  duplicate: [],
});

export interface JoinOptions {
  /**
   * 池里最多停多少个节点，默认 `Infinity`（不限）。
   *
   * 这个数字要等实现完之后按场景标定（创建速率、每节点常驻字节、绘制耗时三条曲线），
   * 所以这里只留机制、不给经验值。
   */
  readonly maxParked?: number;
}

/**
 * 按 key 的三态 + 池。
 *
 * 身份只来自显式的 key：不往用户数据上写 `__id__`（会污染调用方数据、对冻结对象直接抛错，
 * 而且内容相同的新对象会被判成新行），也不拿节点名字当标识（名字是展示用的，改标题不该换节点）。
 *
 * 重复 key 只保留首次出现，其余进 `duplicate`：两个节点抢同一个 key 必然有一个泄漏，
 * 而类别标度的 domain 本身也不允许重复。
 */
export class Join<K extends Key = Key> {
  #active = new Set<K>();
  #parked = new Map<K, number>();
  #keys: readonly K[] = [];
  #index = new Map<K, number>();
  #seq = 0;
  #maxParked: number;
  #last: JoinResult<K> = EMPTY as JoinResult<K>;

  constructor({maxParked = Infinity}: JoinOptions = {}) {
    this.#maxParked = maxParked;
  }

  /** 上一次 join 的当前 key 列表（绘制顺序） */
  get keys(): readonly K[] {
    return this.#keys;
  }

  /** 上一次 join 的完整结果 */
  get last(): JoinResult<K> {
    return this.#last;
  }

  get activeCount(): number {
    return this.#active.size;
  }

  get parkedCount(): number {
    return this.#parked.size;
  }

  get maxParked(): number {
    return this.#maxParked;
  }

  /** 调整池容量。缩小后不会立刻淘汰，下一次 `compare` 才生效。 */
  setMaxParked(maxParked: number) {
    this.#maxParked = Math.max(0, maxParked);
    return this;
  }

  /** key 在本次绘制列表里的位置；不在窗口内返回 `undefined` */
  indexOf(key: K): number | undefined {
    return this.#index.get(key);
  }

  inWindow(key: K): boolean {
    return this.#index.has(key);
  }

  isParked(key: K): boolean {
    return this.#parked.has(key);
  }

  /**
   * 比对本次要画的 key 与上一次的状态。
   *
   * `hasDatum` 回答“这个 key 的数据还在不在”，用来区分出窗（park）与真删除（remove）。
   * 池内节点也要过一遍：数据被删掉之后，池里那个节点同样该销毁，否则它会一直占着并且
   * 在下次数据换回来时复用一个已经不存在的行。
   */
  compare(keys: readonly K[], hasDatum: (key: K) => boolean): JoinResult<K> {
    this.#seq += 1;

    const index = new Map<K, number>();
    const next: K[] = [];
    const duplicate: K[] = [];
    for (const key of keys) {
      if (index.has(key)) {
        duplicate.push(key);
        continue;
      }
      index.set(key, next.length);
      next.push(key);
    }

    const enter: K[] = [];
    const reenter: K[] = [];
    const update: K[] = [];
    for (const key of next) {
      if (this.#active.has(key)) {
        update.push(key);
      } else if (this.#parked.delete(key)) {
        reenter.push(key);
        this.#active.add(key);
      } else {
        enter.push(key);
        this.#active.add(key);
      }
    }

    const park: K[] = [];
    const remove: K[] = [];
    for (const key of this.#active) {
      if (index.has(key)) continue;
      this.#active.delete(key);
      if (hasDatum(key)) park.push(key);
      else remove.push(key);
    }
    for (const key of park) this.#parked.set(key, this.#seq);

    for (const key of [...this.#parked.keys()]) {
      if (hasDatum(key)) continue;
      this.#parked.delete(key);
      remove.push(key);
    }

    while (this.#parked.size > this.#maxParked) {
      const oldest = this.#parked.keys().next();
      if (oldest.done) break;
      this.#parked.delete(oldest.value);
      remove.push(oldest.value);
    }

    this.#keys = next;
    this.#index = index;
    this.#last = {keys: next, enter, reenter, update, park, remove, duplicate};
    return this.#last;
  }

  /** 清空状态。已经建出来的节点由调用方销毁。 */
  reset() {
    this.#active.clear();
    this.#parked.clear();
    this.#index.clear();
    this.#keys = [];
    this.#seq = 0;
    this.#last = EMPTY as JoinResult<K>;
    return this;
  }
}
