import { App, Node, bindPointerEnd, isSecondaryTouch, matchesPointer } from '@weiliang0121/rendx-engine';
import { mountView } from '@weiliang0121/rendx-runtime';

import { splitOrders } from './protocol';

import type { ShapeType } from '@weiliang0121/rendx-engine';
import type { ViewAdapter } from '@weiliang0121/rendx-runtime';
import type { DispatchData } from './protocol';

const TRACK_INSET = 24;
const HANDLE_RADIUS = 17;

function handleY(height: number, percent: number) {
  return TRACK_INSET + (height - 2 * TRACK_INSET) * (1 - percent / 100);
}

function clampPercent(percent: number) {
  return Math.min(100, Math.max(0, Math.round(percent)));
}

// 布局或主题变化时重建节点。手势中只修改原有连线、手柄和读数。
function createScene(app: App, dark: boolean) {
  const { width, height } = app.cfg;
  const x = width / 2;
  const y = height / 2;
  const margin = Math.max(3, width * 0.04 - 8);
  const source = Math.min(156, Math.max(72, width * 0.25));
  const target = Math.min(190, Math.max(84, width * 0.31));
  const right = width - margin - target;
  const stacked = target < 150;
  const paper = dark ? '#171717' : '#ffffff';
  const ink = dark ? '#fafafa' : '#172323';
  const muted = dark ? '#b2baba' : '#546160';
  const rail = dark ? '#404745' : '#dce5e3';
  const accent = dark ? '#61d8c4' : '#087c70';
  const first = dark ? '#49d2bd' : '#099b87';
  const second = dark ? '#ffbc5c' : '#e59a30';

  function add<K extends ShapeType>(type: K, attrs: Record<string, unknown>) {
    const node = Node.create(type, attrs);
    app.scene.add(node);
    return node;
  }
  function box(left: number, middle: number, w: number, h: number, fill: string, stroke: string) {
    const node = add('round', { fill, stroke, strokeWidth: 1 });
    node.shape.from(left, middle - h / 2, w, h);
    node.shape.options(12);
  }
  function label(cx: number, cy: number, size: number, fill: string, textAnchor = 'middle') {
    const node = add('text', { fill, fontSize: size, fontWeight: size > 14 ? 650 : 500, fontFamily: 'system-ui, sans-serif', textAnchor, dominantBaseline: 'central' });
    return (value: string) => node.shape.from(value, cx, cy);
  }
  function link(stroke: string, from: number, to: number) {
    const line = add('curve', { stroke, strokeLinecap: 'round', fill: 'none' });
    line.shape.options('bump-x', false);
    return (a: number, b: number, share: number) => {
      line.shape.from([
        [
          [from, a],
          [to, b],
        ],
      ]);
      line.attrs.merge({ strokeWidth: 1.5 + share * 0.06, opacity: share ? 0.86 : 0.22 });
    };
  }
  add('rect', { fill: paper }).shape.from(0, 0, width, height);
  add('line', { stroke: rail, strokeWidth: 5, strokeLinecap: 'round' }).shape.from(x, TRACK_INSET, x, height - TRACK_INSET);
  const inbound = link(dark ? '#84938f' : '#acbdb9', margin + source, x);
  box(margin, y, source, 76, dark ? '#222726' : '#f5f8f7', rail);
  const center = margin + source / 2;
  label(center, y - 14, source < 100 ? 12 : 14, muted)('订单总量');
  const total = label(center, y + 12, source < 100 ? 16 : 22, ink);

  function warehouse(name: string, cy: number, color: string, text: string) {
    const route = link(color, x, right);
    box(right, cy, target, stacked ? 82 : 76, color + '12', color + '55');
    add('circle', { fill: color, stroke: paper, strokeWidth: 2 }).shape.from(right, cy, 5);
    const cx = stacked ? right + target / 2 : right + Math.round(target * 0.12);
    const anchor = stacked ? 'middle' : 'start';
    label(cx, cy - (stacked ? 23 : 13), stacked ? 12 : 14, text, anchor)(name);
    const count = label(cx, cy + (stacked ? 1 : 13), stacked ? 16 : 19, ink, anchor);
    const percent = label(stacked ? cx : right + target * 0.9, cy + (stacked ? 23 : 0), stacked ? 14 : target < 160 ? 18 : 23, text, stacked ? 'middle' : 'end');
    return (handle: number, share: number, orders: number) => {
      route(handle, cy, share);
      count(orders + ' 单');
      percent(share + '%');
    };
  }
  const upper = warehouse('一号仓', y / 2, first, accent);
  const lower = warehouse('二号仓', 1.5 * y, second, dark ? second : '#925700');
  const knob = add('circle', { fill: accent, stroke: paper, strokeWidth: 3 });
  const arrows = add('path', { stroke: paper, strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' });
  return (data: DispatchData) => {
    const handle = handleY(height, data.percent);
    total(data.total + ' 单');
    inbound(y, handle, 50);
    upper(handle, data.percent, data.first);
    lower(handle, 100 - data.percent, data.second);
    knob.shape.from(x, handle, HANDLE_RADIUS);
    arrows.shape.from(`M${x - 5} ${handle - 3}l5 -5 5 5 M${x - 5} ${handle + 3}l5 5 5 -5`);
    app.render();
  };
}

interface DispatchHost {
  element: HTMLElement;
  commit(percent: number): void;
  resize(): void;
}

const dispatchAdapter: ViewAdapter<DispatchHost, DispatchData, boolean> = ({ element, commit, resize }, initial, onDispose) => {
  let { data } = initial;
  const app = new App({ ...initial.size, renderer: 'svg' });
  onDispose(() => app.dispose());
  app.mount(element);
  const root = app.container!;
  root.style.isolation = 'isolate';
  const drawing = app.getLayer('default')!.renderer.el;
  // 页面图标的 svg 样式会给文字和背景附加描边。
  drawing.style.stroke = 'none';
  drawing.setAttribute('aria-hidden', 'true');
  let render = createScene(app, initial.theme);

  // 仅轨道拦截垂直触摸滚动，两侧保留页面手势。
  const slider = document.createElement('div');
  slider.style.cssText = 'position:absolute;z-index:100000;left:50%;transform:translateX(-50%);top:0;width:56px;height:100%;cursor:ns-resize;touch-action:none;outline-offset:-2px;border-radius:12px';
  slider.tabIndex = 0;
  slider.setAttribute('role', 'slider');
  slider.setAttribute('aria-label', '一号仓分流比例');
  slider.setAttribute('aria-orientation', 'vertical');
  slider.setAttribute('aria-valuemin', '0');
  slider.setAttribute('aria-valuemax', '100');
  root.append(slider);

  function show(current: DispatchData) {
    render(current);
    slider.setAttribute('aria-valuenow', String(current.percent));
    slider.setAttribute('aria-valuetext', `共 ${current.total} 单，一号仓 ${current.percent}%（${current.first} 单），二号仓 ${100 - current.percent}%（${current.second} 单）`);
  }
  const owner = 'dispatch';
  app.interaction.register(owner, { channels: ['pointer-exclusive'], priority: 10 });
  let drag: { id: number; percent: number; offset: number } | undefined;
  function release() {
    if (!drag) return;
    const { id } = drag;
    drag = undefined;
    if (slider.hasPointerCapture(id)) slider.releasePointerCapture(id);
    app.interaction.release('pointer-exclusive', owner);
  }
  function cancel() {
    if (!drag) return;
    release();
    show(data);
  }
  onDispose(release);
  const unbind = bindPointerEnd(app.interaction, owner, {
    pointerId: () => drag?.id,
    cancel,
    end() {
      if (!drag) return;
      const { percent } = drag;
      release();
      commit(percent);
    },
  });
  onDispose(unbind);
  onDispose(() => {
    slider.onkeydown = slider.onpointermove = slider.onpointerdown = null;
  });
  function preview(event: PointerEvent) {
    if (!drag || !matchesPointer(drag.id, event)) return;
    const y = event.clientY - slider.getBoundingClientRect().top - drag.offset;
    const percent = clampPercent((100 * (app.cfg.height - TRACK_INSET - y)) / (app.cfg.height - 2 * TRACK_INSET));
    if (percent === drag.percent) return;
    drag.percent = percent;
    show(splitOrders(data.total, drag.percent));
  }
  slider.onpointerdown = (event) => {
    if (drag || event.button !== 0 || isSecondaryTouch(event) || !app.interaction.acquire('pointer-exclusive', owner)) return;
    const offset = event.clientY - slider.getBoundingClientRect().top - handleY(app.cfg.height, data.percent);
    drag = { id: event.pointerId, percent: data.percent, offset: Math.abs(offset) <= HANDLE_RADIUS ? offset : 0 };
    if (event.isTrusted) slider.setPointerCapture(event.pointerId);
    preview(event);
  };
  slider.onpointermove = preview;
  slider.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.key === 'Escape') return cancel();
    if (drag) return;
    const p = data.percent;
    const keys: Record<string, number> = { Home: 0, End: 100, ArrowUp: p + 1, ArrowRight: p + 1, ArrowDown: p - 1, ArrowLeft: p - 1 };
    if (typeof keys[event.key] !== 'number') return;
    event.preventDefault();
    commit(clampPercent(keys[event.key]));
  };

  const observer = new ResizeObserver(resize);
  onDispose(() => observer.disconnect());
  observer.observe(element);
  show(data);

  return {
    update(next, previous) {
      release();
      const { width, height } = next.size;
      const resized = width !== previous.size.width || height !== previous.size.height;
      if (resized || next.theme !== previous.theme) {
        app.clear();
        if (resized) app.resize(width, height);
        render = createScene(app, next.theme);
      }
      show(next.data);
      data = next.data;
    },
    exportSVG() {
      const svg = drawing.cloneNode(true) as SVGSVGElement;
      svg.removeAttribute('style');
      svg.removeAttribute('aria-hidden');
      svg.setAttribute('viewBox', `0 0 ${app.cfg.width} ${app.cfg.height}`);
      const title = document.createElementNS(svg.namespaceURI, 'title');
      title.textContent = '订单分流模拟';
      const desc = document.createElementNS(svg.namespaceURI, 'desc');
      desc.textContent = slider.getAttribute('aria-valuetext');
      svg.prepend(title, desc);
      return new XMLSerializer().serializeToString(svg);
    },
  };
};

export function mountDispatch(host: HTMLElement, data: DispatchData, dark: boolean, onCommit: (percent: number) => void) {
  const measure = () => ({ width: host.clientWidth || 720, height: host.clientHeight || 210 });
  function commit(percent: number) {
    const { data } = mounted.current;
    if (percent === data.percent) return;
    mounted.update({ data: splitOrders(data.total, percent) });
    onCommit(percent);
  }
  function resize() {
    if (!mounted.disposed) mounted.update({ size: measure() });
  }
  const mounted = mountView({ element: host, commit, resize }, dispatchAdapter, { data, size: measure(), theme: dark });
  return {
    update(next: DispatchData, theme: boolean) {
      mounted.update({ data: next, size: measure(), theme });
    },
    svg: mounted.exportSVG,
    dispose: mounted.dispose,
  };
}
