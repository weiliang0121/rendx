import { getPalette, palettes, sampleRamp } from '@weiliang0121/rendx-chart-plugin';

import { mountShell } from '../../shared/src/example/layout';

import type { PaletteDef, PaletteGroup } from '@weiliang0121/rendx-chart-plugin';

/**
 * 色卡目录页。
 *
 * 不按「一条一页」走——色卡的价值在**并排比较**：同一色的深浅是不是连续、
 * 十色摆在一起会不会有两个长得一样，翻页是看不出来的。
 *
 * 页面只做三件事：把色值摆成色条、把值抄在下面、点一下能复制。
 */

const GROUPS: readonly { key: PaletteGroup; name: string; summary: string }[] = [
  {
    key: 'd3',
    name: 'd3 / ColorBrewer',
    summary: '前十一张是定性色（「这几行是不同类别」用的那一组），最后一张 Greys 是单色相色阶。定性色的顺序有意义：第 1 档就是第一个类别，和直接用 d3 的项目对得上。挑的时候先看类别数——十二色的那几张只在白底大色块上成立。',
  },
  {
    key: 'mono',
    name: '黑白灰阶 · 设计系统',
    summary: '单色阶：越深代表值越大（或界面层级越低）。这些色值逐条抄自公开的设计系统，没有一处插值——一套灰阶里每一档的对比度都是原系统验过的，自己拼一套必然对不齐。',
  },
];

const KIND_NAME: Record<PaletteDef['kind'], string> = {
  categorical: '分类',
  linear: '单色阶',
};

const swatchHtml = (steps: readonly string[], labels?: readonly string[]): string =>
  steps
    .map((hex, i) => {
      const label = labels?.[i];
      const title = label ? `${label} · ${hex}` : hex;
      return `<button class="pal-swatch" type="button" data-hex="${hex}" style="background:${hex}" title="${title}" aria-label="${title}"></button>`;
    })
    .join('');

const hexLine = (def: PaletteDef): string => (def.labels ? def.steps.map((hex, i) => `${def.labels![i]} ${hex}`).join(' · ') : def.steps.join(' '));

const sourceHtml = (def: PaletteDef): string => (def.source.startsWith('http') ? `<a class="pal-src" href="${def.source}" target="_blank" rel="noreferrer">出处 →</a>` : `<span class="pal-src" title="${def.source}">出处：${def.source}</span>`);

const cardHtml = (def: PaletteDef): string => {
  const unit = def.kind === 'linear' ? '档' : '色';
  const sampled = def.kind === 'linear' ? `<div class="pal-sampled"><span class="pal-sampled-label">取 5 档</span><div class="pal-strip">${swatchHtml(sampleRamp(def.id, 5))}</div></div>` : '';
  return `
    <article class="pal-card">
      <header class="pal-head">
        <h3 class="pal-name">${def.name}</h3>
        <code class="pal-id">${def.id}</code>
      </header>
      <div class="pal-strip">${swatchHtml(def.steps, def.labels)}</div>
      ${sampled}
      <p class="pal-hex">${hexLine(def)}</p>
      <p class="pal-note">${def.note}</p>
      <footer class="pal-foot">
        <span class="pal-meta">${def.steps.length} ${unit} · ${KIND_NAME[def.kind]}</span>
        <button class="pal-copy" type="button" data-id="${def.id}">复制数组</button>
        ${sourceHtml(def)}
      </footer>
    </article>`;
};

const main = mountShell('palette');

const colorCount = palettes.reduce((sum, def) => sum + def.steps.length, 0);
const rampPreview = sampleRamp('mono.tw-neutral', 5).join(' ');

const sections = GROUPS.map((group) => {
  const items = palettes.filter((def) => def.group === group.key);
  if (items.length === 0) return '';
  return `
    <section class="group">
      <h2 class="group-head"><span class="group-name">${group.name}</span><span class="group-count">${items.length}</span></h2>
      <p class="group-note">${group.summary}</p>
      <div class="pal-grid">${items.map(cardHtml).join('')}</div>
    </section>`;
}).join('');

main.innerHTML = `
  <div class="page">
    <header class="intro">
      <p class="eyebrow">palette</p>
      <h1>色卡<span class="pal-beta">参考</span></h1>
      <p class="summary">d3 的定性色与单色相色阶，加上 Radix / Tailwind / IBM Carbon 三套设计系统的灰阶，还有一张从深色仪表盘截图上逐点取色的五档。值都是从各家的公开源码里逐条抄的，出处写在每张卡右下角；这里不生成、不插值、也不调色。点色块复制单个值，点「复制数组」复制整条。</p>
      <p class="intro-count">${palettes.length} 张色卡 · ${colorCount} 个色值</p>
    </header>
    <pre class="pal-usage"><b>分类色</b> 直接交给 mark 的 palette：
  marks: [{type: 'arc', palette: getPalette('d3.tableau10').steps}]
<b>单色阶</b> 按索引等距取档（挑原表里已有的档，不插值）：
  sampleRamp('mono.tw-neutral', 5)  →  ${rampPreview}</pre>
    ${sections}
  </div>
  <div class="pal-toast" id="toast" role="status" aria-live="polite"></div>
`;

const toast = document.getElementById('toast');
let toastTimer = 0;
const flash = (text: string): void => {
  if (!toast) return;
  toast.textContent = text;
  toast.dataset.on = '1';
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    delete toast.dataset.on;
  }, 1200);
};

const copy = async (text: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(text);
    flash(`已复制 ${text.length > 42 ? `${text.slice(0, 40)}…` : text}`);
  } catch {
    // 非 https / 无权限时 clipboard 会 reject：把要复制的东西原样显示出来，别假装成功
    flash(`复制失败，手动选：${text.slice(0, 40)}`);
  }
};

main.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  const swatch = target.closest<HTMLElement>('.pal-swatch');
  if (swatch?.dataset.hex) {
    void copy(swatch.dataset.hex);
    return;
  }
  const button = target.closest<HTMLElement>('.pal-copy');
  if (button?.dataset.id) {
    void copy(
      `[${getPalette(button.dataset.id)
        .steps.map((step) => `'${step}'`)
        .join(', ')}]`,
    );
  }
});
