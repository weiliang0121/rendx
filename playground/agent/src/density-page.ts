import './density-page.css';
import { mountAgentChart } from './chart';
import { densityScene } from './density';

import type { ChartDrawing } from './chart';
import type { DensityMode, DensityScene } from './density';
import type { Presentation } from './presentation';

export { DENSITY_SAMPLE, densityExamples } from './density-examples';

const url = new URL(document.baseURI);

function syncUrl() {
  if (location.protocol !== 'about:') history.replaceState(history.state, '', url);
}

// 只保留内置示例名和展示选项，手写问题不进入地址栏。
export function linkExample(datasetId: string, title?: string) {
  url.searchParams.set('dataset', datasetId);
  if (title) url.searchParams.set('example', title);
  else url.searchParams.delete('example');
  syncUrl();
}

// 小时分布使用另一份模拟表。由读者选择是否切换，避免悄悄换掉原来的 24 次测温。
export function offerHourlySample(input: HTMLInputElement | HTMLTextAreaElement) {
  const link = document.getElementById('hourly-link') as HTMLAnchorElement;
  input.form!.addEventListener(
    'submit',
    (event) => {
      if (link.hidden || !/箱[线型形须]|盒[须形]|box[ -]?plot/i.test(input.value)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const draft = link.cloneNode(true) as HTMLAnchorElement;
      draft.removeAttribute('id');
      draft.onclick = () => {
        try {
          sessionStorage.setItem('rendx.hourly.draft', input.value.trim());
          draft.hash = 'draft';
        } catch {
          // 存储不可用时允许直接打开新样例。
        }
      };
      document.getElementById('feedback')!.replaceChildren('这张表只覆盖 10 时和 11 时。可切换到另一份模拟表后再提问。 ', draft);
    },
    true,
  );
}

export function mountDensity(repaint: () => void, select: (labels: string[]) => void) {
  const get = (id: string) => document.getElementById(id)!;
  const initial = url.searchParams.get('detail');
  let mode: DensityMode = initial === 'compact' || initial === 'expanded' ? initial : 'adaptive';
  const plot = get('plot');
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-density]');
  let scene: DensityScene;
  let zoom: ReturnType<typeof mountAgentChart> | undefined;
  let width = 0;
  document.body.classList.add('density');
  for (const button of buttons) {
    button.onclick = () => {
      mode = button.dataset.density as DensityMode;
      url.searchParams.set('detail', mode);
      syncUrl();
      repaint();
    };
  }

  // 只在图宽变化时重算。外置标签会改变高度，不能因为高度变化反复挂载局部图。
  const observer = new ResizeObserver(() => {
    if (plot.clientWidth && plot.clientWidth !== width) repaint();
  });
  observer.observe(plot);
  const drawing: ChartDrawing = {
    annotate: (session, chart, dark, focus) => scene.drawing.annotate!(session, chart, dark, focus),
  };
  function update(answer: Presentation, dark: boolean, selection: string[]) {
    width = plot.clientWidth;
    scene = densityScene(answer, mode, width);
    const { decision } = scene;
    get('density').hidden = answer.format === 'number' || scene.focus?.index === undefined;
    get('density-reason').textContent = decision.reason;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.density === mode));
    const local = scene.zoom;
    get('local').hidden = !local;
    if (!local) {
      zoom?.dispose();
      zoom = undefined;
      return;
    }
    get('local-range').textContent = '局部放大　' + local.title;
    zoom ??= mountAgentChart(get('local-plot'), local.chart, dark, select, undefined, local.drawing);
    zoom.update(local.chart, dark, selection, local.focus);
  }

  return {
    drawing,
    update,
    get scene() {
      return scene;
    },
    select(labels: string[]) {
      zoom?.select(labels);
    },
    dispose() {
      observer.disconnect();
      zoom?.dispose();
    },
  };
}
