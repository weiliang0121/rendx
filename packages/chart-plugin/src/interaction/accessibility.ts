import { uid } from '@weiliang0121/rendx-core';

import { project } from '../mark';
import { containsPoint, rowPixel } from './hit';

import type { App } from '@weiliang0121/rendx-engine';
import type { ChartAccessibilityOptions } from '../options';
import type { FacetPanel } from '../internal/state';
import type { PlotRect } from '../types';
import type { HitQuery, HitRow } from './hit';

interface PanelQuery {
  panel: FacetPanel;
  query: HitQuery;
}

export interface ChartStop extends PanelQuery {
  row: HitRow;
  x: number;
  y: number;
}

interface NavigationHost {
  plot(): PlotRect | undefined;
  panels(): Iterable<PanelQuery>;
  describe(stop: ChartStop): readonly string[];
}

// 按面板和窗口中的行序浏览。同一类别可对应多行，不能用一次像素反查代替具体行键。
function stops(panels: Iterable<PanelQuery>) {
  const result: ChartStop[] = [];
  for (const { panel, query } of panels) {
    const { coord, scales } = query;
    for (const row of query.rows) {
      let [x, y] = rowPixel(query, row);
      if (x === undefined) continue;
      const x0 = project(scales.x, row.values.x0);
      const y0 = project(scales.y, row.values.y0);
      if (x0 !== undefined) x = (x + x0) / 2;
      if (y !== undefined && y0 !== undefined) y = (y + y0) / 2;
      // 等半径扇区只有角度通道，焦点放在圆环宽度的中间。
      if (y === undefined && coord.kind === 'polar' && x0 !== undefined && scales.y) y = (scales.y.range[0] + scales.y.range[1]) / 2;
      if (y === undefined) continue;
      const [px, py] = coord.map(x, y);
      if (containsPoint(coord.plot, px, py)) result.push({ panel, query, row, x: px, y: py });
    }
  }
  return result;
}

/** 一张图只有一个可访问元素。键盘焦点和鼠标悬停独立，既不改画布像素也不参与指针命中。 */
export class ChartAccessibility {
  readonly #options: ChartAccessibilityOptions;
  readonly #host: NavigationHost;
  #app: App | null = null;
  #control: HTMLDivElement | null = null;
  #items: ChartStop[] = [];
  readonly #id = 'chart-row-' + uid();
  #index = 0;
  #show = false;

  constructor(options: ChartAccessibilityOptions, host: NavigationHost) {
    if (typeof options.label !== 'string' || !options.label.trim()) throw new TypeError('accessibility.label must be a non-empty string');
    this.#options = options;
    this.#host = host;
  }

  bind(app: App) {
    this.#app = app;
    if (app.container) this.#mount();
    else app.bus.once('app:mount', this.#mount);
  }

  #mount = () => {
    const container = this.#app?.container;
    if (!container || this.#control) return;
    const control = container.ownerDocument.createElement('div');
    control.setAttribute('aria-label', this.#options.label);
    if (this.#options.description) control.setAttribute('aria-description', this.#options.description);
    control.style.cssText = 'position:absolute; pointer-events:none; z-index:100000; outline-offset:-2px';
    if (this.#options.keyboard) {
      control.addEventListener('keydown', this.#onKey);
      control.addEventListener('focus', this.#onFocus);
      control.addEventListener('blur', this.#onBlur);
    }
    this.#control = control;
    container.appendChild(control);
    this.refresh();
  };

  refresh() {
    const control = this.#control;
    if (!control) return;
    const plot = this.#host.plot();
    control.hidden = !plot;
    if (!plot) return;
    Object.assign(control.style, { left: plot.x + 'px', top: plot.y + 'px', width: plot.width + 'px', height: plot.height + 'px' });
    const previous = this.#items[this.#index];
    this.#items = this.#options.keyboard ? stops(this.#host.panels()) : [];
    if (!this.#items.length) {
      control.setAttribute('role', 'img');
      control.removeAttribute('tabindex');
      control.removeAttribute('aria-activedescendant');
      control.replaceChildren();
      this.#index = 0;
      return;
    }
    const index = previous ? this.#items.findIndex((item) => item.row.key === previous.row.key) : -1;
    this.#index = index < 0 ? Math.min(this.#index, this.#items.length - 1) : index;
    control.setAttribute('role', 'listbox');
    control.tabIndex = 0;
    this.#update();
  }

  #onFocus = () => {
    this.#show = true;
    this.#update();
  };

  #onBlur = () => {
    this.#show = false;
    this.#update();
  };

  #onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || !this.#items.length) return;
    const last = this.#items.length - 1;
    switch (event.key) {
      case 'Home':
        this.#index = 0;
        break;
      case 'End':
        this.#index = last;
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        this.#index = Math.min(last, this.#index + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        this.#index = Math.max(0, this.#index - 1);
        break;
      case 'Escape':
        if (!this.#show) return;
        this.#onBlur();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key !== 'Escape') this.#onFocus();
  };

  #update() {
    const control = this.#control;
    const item = this.#items[this.#index];
    const plot = this.#host.plot();
    if (!control || !plot || !item) return;
    const prefix = item.panel.title ?? item.panel.id;
    const label = [prefix, ...this.#host.describe(item)].filter(Boolean).join(' · ');
    // 只把当前行放进可访问性树，用集合位置告知辅助技术完整范围。
    const text = control.ownerDocument.createElement('span');
    text.id = this.#id + '-' + this.#index;
    text.setAttribute('role', 'option');
    text.setAttribute('aria-selected', 'true');
    text.setAttribute('aria-posinset', String(this.#index + 1));
    text.setAttribute('aria-setsize', String(this.#items.length));
    text.setAttribute('aria-label', label);
    if (this.#show) {
      const dot = control.ownerDocument.createElement('span');
      dot.setAttribute('aria-hidden', 'true');
      dot.style.cssText = 'position:absolute; border:2px solid white; outline:2px solid Highlight; width:9px; height:9px; border-radius:50%; background:Highlight; transform:translate(-50%, -50%)';
      dot.style.left = item.x - plot.x + 'px';
      dot.style.top = item.y - plot.y + 'px';
      text.style.cssText = 'position:absolute; left:4px; max-width:calc(100% - 8px); box-sizing:border-box; padding:4px 8px; border:1px solid currentColor; border-radius:4px; color:CanvasText; background:Canvas; font:12px/1.4 system-ui; overflow-wrap:anywhere';
      text.style[item.y - plot.y > plot.height / 2 ? 'top' : 'bottom'] = '4px';
      text.textContent = this.#index + 1 + ' / ' + this.#items.length + ' · ' + label;
      control.replaceChildren(dot, text);
    } else {
      text.style.cssText = 'position:absolute; width:1px; height:1px; clip-path:inset(50%)';
      control.replaceChildren(text);
    }
    control.setAttribute('aria-activedescendant', text.id);
  }

  dispose() {
    this.#app?.bus.off('app:mount', this.#mount);
    const control = this.#control;
    if (control) {
      control.removeEventListener('keydown', this.#onKey);
      control.removeEventListener('focus', this.#onFocus);
      control.removeEventListener('blur', this.#onBlur);
      control.remove();
    }
    this.#control = null;
    this.#app = null;
    this.#show = false;
    this.#items = [];
    this.#index = 0;
  }
}
