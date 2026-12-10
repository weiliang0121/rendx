type ImageSource = HTMLImageElement | ImageBitmap;

interface LoadEntry {
  source: ImageSource | null;
  ready: boolean;
  /** 加载失败（404 / 跨域被拒 / 解码失败）。失败的条目留在缓存里：同一个坏地址不必每个节点都再请求一次 */
  failed: boolean;
  listeners: Set<() => void>;
}

class ImageLoader {
  #cache = new Map<string, LoadEntry>();
  #subscribers = new Set<() => void>();

  /**
   * 订阅「有图片加载完成」。返回取消函数。
   *
   * 加载器是进程级的（缓存按地址共享，`ImageShape` 拿不到自己属于哪个 App），
   * 所以通知必须是一对多：页面上有几个 App，就有几个订阅者，各自重启自己的渲染循环。
   * 之前这里是单个 `onChange` 字段——后建的 App 会把先建的顶掉，先建的那个图片加载完也不重画；
   * App 销毁后字段还指着它。
   */
  subscribe(fn: () => void): () => void {
    this.#subscribers.add(fn);
    return () => {
      this.#subscribers.delete(fn);
    };
  }

  load(src: string, onReady?: () => void): ImageSource | null {
    let entry = this.#cache.get(src);
    if (!entry) {
      entry = this.#createEntry(src);
      this.#cache.set(src, entry);
    }
    if (onReady && !entry.ready && !entry.failed) entry.listeners.add(onReady);
    return entry.source;
  }

  #createEntry(src: string): LoadEntry {
    const listeners = new Set<() => void>();
    const entry: LoadEntry = { source: null, ready: false, failed: false, listeners };
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      entry.source = img;
      entry.ready = true;
      listeners.forEach((fn) => fn());
      listeners.clear();
      this.#subscribers.forEach((fn) => fn());
    };
    img.onerror = () => {
      entry.failed = true;
      // 等的人不会等到了：放掉回调，否则它们（连同闭包里的节点）一直挂在这里
      listeners.clear();
      console.warn(`[rendx-engine] 图片加载失败：${src}`);
    };
    img.src = src;
    return entry;
  }

  get(src: string): ImageSource | null {
    return this.#cache.get(src)?.source ?? null;
  }

  has(src: string): boolean {
    return this.#cache.get(src)?.ready ?? false;
  }

  /** 这个地址是否加载失败过。要重试先 `delete(src)` */
  failed(src: string): boolean {
    return this.#cache.get(src)?.failed ?? false;
  }

  /** 丢掉一个地址的缓存（释放位图，或让失败的地址可以重试） */
  delete(src: string): boolean {
    return this.#cache.delete(src);
  }

  clear() {
    this.#cache.clear();
  }
}

export const imageLoader = new ImageLoader();
