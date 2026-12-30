<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watchPostEffect } from 'vue';
import { useData } from 'vitepress';
import { App } from '@weiliang0121/rendx-engine';
import { chartFromSpec, prepareChartDataset, prepareChartRequest, renderChartPNG, renderChartSVG, resolveChartTheme } from '@weiliang0121/rendx-chart-plugin';

import type { ChartLayoutDiagnostic, ChartRequest, ChartThemeSpec } from '@weiliang0121/rendx-chart-plugin';

const weekly = prepareChartDataset(
  ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((day, i) => ({
    day: '6/0' + (i + 1) + ' ' + day,
    orders: [4200, 5800, 5100, 7000, 6300, 8500, 7900][i],
    target: [4800, 5200, 5600, 6000, 6400, 6800, 7200][i],
    rate: [0.041, 0.056, 0.049, 0.068, 0.062, 0.083, 0.077][i],
  })),
);
const retail = prepareChartDataset(
  [
    ['无线降噪耳机', 86, 51],
    ['便携蓝牙音箱', 54, 63],
    ['智能运动手表', 79, 42],
    ['机械键盘套装', 46, 31],
    ['无线充电底座', 67, 38],
    ['高清网络摄像头', 35, 32],
    ['轻量游戏鼠标', 71, 47],
    ['多口快充电源', 53, 35],
  ].flatMap(([product, online, stores]) => [
    { product, channel: '线上', sales: Number(online) * 1200 },
    { product, channel: '门店', sales: Number(stores) * 1000 },
    { product, channel: '线上', sales: Number(online) * 800 },
  ]),
);
const datasets = new Map([
  ['weekly', weekly],
  ['retail', retail],
]);
const examples = {
  orders: {
    accessibility: { label: '每周订单', description: '柱形为实际订单，折线为目标。周六订单最多。', keyboard: true },
    tooltip: { width: 116, lineHeight: 18 },
    data: { dataset: 'weekly' },
    plot: 'auto',
    key: 'day',
    channels: { x: 'day', y: { field: 'orders', scale: { type: 'linear', domain: [0, 10000] } } },
    children: [
      { type: 'bar', id: '实际订单', options: { width: 0.72 } },
      { type: 'line', id: '目标', channels: { y: { field: 'target', scale: { type: 'linear', domain: [0, 10000] } } }, options: { strokeWidth: 2.5 } },
    ],
    guides: [
      { type: 'grid', axis: 'y' },
      { type: 'axis', axis: 'x', label: { fontSize: 13 }, tickLength: 0 },
      { type: 'axis', axis: 'y', tick: { format: { type: 'number', thousands: true } }, label: { fontSize: 12 }, tickLength: 0, line: { hidden: true } },
      { type: 'legend', x: 48, y: 10, columns: 2, fontSize: 13, items: [{ label: '实际订单' }, { label: '目标', shape: 'line' }] },
    ],
  },
  conversion: {
    accessibility: { label: '订单转化率', description: '周一到周日的转化率，周六最高。', keyboard: true },
    tooltip: { width: 112, lineHeight: 18 },
    data: { dataset: 'weekly' },
    plot: 'auto',
    key: 'day',
    channels: { x: 'day', y: { field: 'rate', scale: { type: 'linear', domain: [0, 0.1] } } },
    children: [{ type: 'line', id: '转化率', options: { strokeWidth: 2.5 } }],
    guides: [
      { type: 'grid', axis: 'y' },
      { type: 'axis', axis: 'x', label: { fontSize: 13 }, tickLength: 0 },
      { type: 'axis', axis: 'y', tick: { format: { type: 'number', percent: true, precision: 1, trim: true } }, label: { fontSize: 12 }, tickLength: 0, line: { hidden: true } },
    ],
  },
  retail: {
    accessibility: { label: '分渠道销售额（元）', description: '比较八种数码产品在线上和门店的销售额。无线降噪耳机的总销售额最高。' },
    data: { dataset: 'retail' },
    transform: [
      { type: 'aggregate', groupBy: ['product', 'channel'], sum: 'sales' },
      { type: 'stack', field: 'sales', groupBy: ['product'], as: ['start', 'end'] },
    ],
    channels: { x: 'product', y: 'end', color: 'channel' },
    mark: { type: 'bar', options: { width: 0.76 } },
    guides: [
      { type: 'grid', axis: 'y' },
      { type: 'axis', axis: 'x', tickLength: 0, label: { fontSize: 12 } },
      { type: 'axis', axis: 'y', tickLength: 0, line: { hidden: true }, tick: { format: { type: 'number', compact: 'zh' } } },
      { type: 'legend', x: 46, y: 12, columns: 2, fontSize: 12, items: [{ label: '线上' }, { label: '门店' }] },
    ],
  },
  sources: {
    accessibility: { label: '访问来源', description: '搜索占 46%，推荐占 32%，直接访问占 22%。' },
    data: [
      { start: 0, end: 46 },
      { start: 46, end: 78 },
      { start: 78, end: 100 },
    ],
    plot: 'auto',
    coord: { type: 'polar', innerRadius: 56, startAngle: 1.570796, endAngle: -4.712389 },
    channels: { x0: 'start', x: 'end' },
    mark: { type: 'arc', options: { gap: 4, cornerRadius: 5 } },
    guides: [{ type: 'legend', x: 16, y: 10, columns: 3, itemWidth: 104, fontSize: 13, items: [{ label: '搜索 46%' }, { label: '推荐 32%' }, { label: '直接访问 22%' }] }],
  },
} satisfies Record<string, ChartRequest>;

const lab = ref<HTMLElement>();
const width = ref(600);
let observer: ResizeObserver | undefined;
onMounted(() => {
  const element = lab.value!;
  const measure = () => {
    if (element.clientWidth) width.value = element.clientWidth;
  };
  measure();
  observer = new ResizeObserver(measure);
  observer.observe(element);
});
onBeforeUnmount(() => observer?.disconnect());

const { isDark } = useData();
const props = defineProps<{ initial?: keyof typeof examples }>();
const sample = ref<keyof typeof examples>(props.initial ?? 'orders');
const narrow = ref(false);
const explanations: Record<ChartLayoutDiagnostic['code'], string> = {
  'axis-labels-thinned': '已减少刻度标签',
  'axis-labels-rotated': '长标签已斜排',
  'axis-labels-overlap': '刻度可能重叠，请调整角度或数量',
  'legend-moved': '已调整图例位置',
  'legend-columns-changed': '已调整图例列数',
};
const mode = ref<'auto' | 'light' | 'dark'>('auto');
const source = ref('');
const exportError = ref('');
function reset() {
  narrow.value = false;
  source.value = JSON.stringify(examples[sample.value], null, 2);
  exportError.value = '';
}
reset();

const prepared = computed(() => {
  const base = mode.value === 'auto' ? (isDark.value ? 'dark' : 'light') : mode.value;
  const theme: ChartThemeSpec = { base, ...(sample.value === 'retail' && { colorDomain: ['线上', '门店'] }), palette: base === 'dark' ? ['#7997ba', '#79efd2', '#ebbc72'] : ['#86a8cd', '#057565', '#bc7726'] };
  let input;
  try {
    input = JSON.parse(source.value);
  } catch {
    return { error: 'JSON 格式有误，请检查引号、逗号和括号。' };
  }
  const custom = input?.theme !== undefined;
  if (!custom && input && typeof input === 'object' && !Array.isArray(input)) input.theme = theme;
  try {
    return { chart: prepareChartRequest(input, { datasets }), custom };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
});

const preview = computed(() => {
  const { chart, custom, error } = prepared.value;
  if (!chart) return { error };
  const w = narrow.value ? Math.min(width.value, 320) : width.value;
  try {
    const { spec, size, diagnostics = [] } = chart.layout({ width: w, height: Math.min(340, Math.max(264, Math.round(w / 2))) });
    const svg = renderChartSVG(spec, size);
    const changes = [...new Set(diagnostics.map((d) => explanations[d.code]))];
    return { spec, size, custom, changes, svg, url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) };
  } catch (error) {
    return { error: String(error) };
  }
});

const canvas = ref<HTMLElement>();
const mountError = ref('');
watchPostEffect((cleanup) => {
  const { spec, size } = preview.value;
  const host = canvas.value;
  mountError.value = '';
  if (!host || !spec?.accessibility?.keyboard || !size) return;
  const app = new App({ ...size, renderer: 'canvas', lazyLayers: true });
  cleanup(() => app.dispose());
  try {
    host.style.backgroundColor = resolveChartTheme(spec.theme).background;
    app.mount(host).use(chartFromSpec(spec)).render();
  } catch (error) {
    mountError.value = String(error);
  }
});

async function download(format: 'svg' | 'png') {
  const { svg, spec, size } = preview.value;
  if (!spec || !svg) return;
  exportError.value = '';
  try {
    const file = format === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : await renderChartPNG(spec, size);
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rendx-chart.' + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    exportError.value = String(error);
  }
}
</script>

<template>
  <div ref="lab" class="chart-lab">
    <div class="bar">
      <select v-model="sample" aria-label="选择示例" @change="reset">
        <option value="orders">每周订单</option>
        <option value="conversion">订单转化率</option>
        <option value="sources">访问来源</option>
        <option value="retail">分渠道销售额</option>
      </select>
      <select v-model="mode" aria-label="预览主题" :disabled="preview.custom">
        <option value="auto">跟随页面</option>
        <option value="light">浅色</option>
        <option value="dark">深色</option>
      </select>
      <button type="button" :disabled="!preview.svg" @click="download('svg')" aria-label="下载 SVG"><span>下载 </span>SVG</button>
      <button type="button" :disabled="!preview.svg" @click="download('png')" aria-label="下载 PNG"><span>下载 </span>PNG</button>
    </div>
    <div v-if="sample === 'retail'" class="measure">
      <strong>销售额（元）</strong>
      <label v-if="width > 320"><input v-model="narrow" type="checkbox" /> 模拟 320 px 宽度</label>
    </div>
    <template v-if="preview.spec?.accessibility?.keyboard">
      <div ref="canvas" />
      <div v-if="mountError" role="alert" class="error">{{ mountError }}</div>
      <p v-else class="keys">按 Tab 进入图表，用方向键逐行浏览，按 Esc 收起读数。</p>
    </template>
    <img v-else-if="preview.url" :style="{ maxWidth: preview.size?.width + 'px' }" :src="preview.url" :alt="[preview.spec?.accessibility?.label, preview.spec?.accessibility?.description].filter(Boolean).join('，') || '当前 JSON 声明生成的图表'" />
    <div v-else class="error" role="alert">{{ preview.error }}</div>
    <p v-if="preview.changes?.length" class="keys" aria-live="polite">{{ preview.changes.join(' · ') }}</p>
    <div v-if="exportError" class="error" role="alert">{{ exportError }}</div>
    <details>
      <summary>
        编辑 JSON<span v-if="preview.size">{{ preview.size.width }} × {{ preview.size.height }} px</span>
      </summary>
      <p>可用数据集有 <code>weekly</code>（day、orders、target、rate）和 <code>retail</code>（product、channel、sales）。</p>
      <textarea v-model="source" aria-label="图表 JSON" rows="12" spellcheck="false" @input="exportError = ''" />
      <button type="button" @click="reset">还原示例</button>
    </details>
  </div>
</template>

<style scoped>
.chart-lab {
  margin: 24px 0;
  border: 1px solid var(--doc-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--doc-card);
  font-size: 13px;
}
.bar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  padding: 12px;
  border-bottom: 1px solid var(--doc-border);
}
.bar select:first-child {
  margin-right: auto;
}
button,
select {
  appearance: auto;
  color: var(--doc-foreground);
  background: var(--doc-card);
  border: 1px solid var(--doc-border);
  border-radius: 6px;
  padding: 4px 9px;
  cursor: pointer;
  font: inherit;
  line-height: 20px;
}
button:hover,
select:hover {
  background: var(--doc-secondary);
}
button:disabled,
select:disabled {
  opacity: 0.5;
  cursor: default;
}
.measure {
  display: flex;
  justify-content: space-between;
  padding: 12px 14px 0;
  font-size: 13px;
}
.measure label {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--vp-c-text-2);
  cursor: pointer;
}
.measure input {
  appearance: auto;
  accent-color: var(--vp-c-brand-1);
}
img {
  margin: 0 auto;
  display: block;
  width: 100%;
  max-height: 460px;
  object-fit: contain;
}
.error {
  color: var(--vp-c-danger-1);
  padding: 18px;
  overflow-wrap: anywhere;
  font: 13px/1.6 var(--vp-font-family-mono);
}
.chart-lab details {
  margin: 0;
  padding: 10px 14px;
  border-top: 1px solid var(--doc-border);
}
.chart-lab summary {
  margin: 0;
  cursor: pointer;
  font-weight: 500;
}
.chart-lab summary span {
  float: right;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}
.chart-lab p {
  margin: 8px 0;
  font-size: 13px;
}
.chart-lab .keys {
  padding: 0 14px;
  color: var(--vp-c-text-2);
  font-size: 12px;
  line-height: 1.6;
}
textarea {
  display: block;
  width: 100%;
  resize: vertical;
  margin: 10px 0;
  border-radius: 6px;
  padding: 12px;
  color: var(--doc-foreground);
  background: var(--doc-secondary);
  font: 12px/1.65 var(--vp-font-family-mono);
  tab-size: 2;
}
@media (max-width: 480px) {
  .bar {
    gap: 6px;
    padding: 8px;
  }
  .bar button,
  .bar select {
    padding: 6px;
  }
  .bar button span {
    display: none;
  }
}
@media (max-width: 364px) {
  .bar {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .bar select:first-child {
    margin-right: 0;
  }
  .bar button span {
    display: inline;
  }
}
</style>
