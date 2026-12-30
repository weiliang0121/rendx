<script setup lang="ts">
import { computed, ref } from 'vue';
import { useData } from 'vitepress';
import { renderChartPNG, renderChartSVG, safeParseChartSpec } from '@weiliang0121/rendx-chart-plugin';

import type { ChartSpec, ChartThemeSpec } from '@weiliang0121/rendx-chart-plugin';

// 只在载入示例时选择布局，编辑中的 JSON 不随窗口尺寸变化。
const compact = typeof window !== 'undefined' && window.matchMedia('(max-width: 480px)').matches;
const examples = {
  orders: {
    data: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((day, i) => ({
      day,
      orders: [420, 580, 510, 700, 630, 850, 790][i],
      target: [480, 520, 560, 600, 640, 680, 720][i],
    })),
    plot: compact ? { x: 42, y: 40, width: 284, height: 168 } : { x: 48, y: 48, width: 584, height: 210 },
    key: 'day',
    channels: { x: 'day', y: { field: 'orders', scale: { type: 'linear', domain: [0, 1000] } } },
    children: [
      { type: 'bar', options: { width: 0.72 } },
      { type: 'line', channels: { y: { field: 'target', scale: { type: 'linear', domain: [0, 1000] } } }, options: { strokeWidth: 2.5 } },
    ],
    guides: [
      { type: 'grid', axis: 'y' },
      { type: 'axis', axis: 'x', tick: { maxLabels: 7 }, label: { fontSize: 13 }, tickLength: 0 },
      { type: 'axis', axis: 'y', label: { fontSize: 12 }, tickLength: 0, line: { hidden: true } },
      { type: 'legend', x: 48, y: 10, columns: 2, fontSize: 13, items: [{ label: '实际订单' }, { label: '目标', shape: 'line' }] },
    ],
  },
  sources: {
    data: [
      { start: 0, end: 46 },
      { start: 46, end: 78 },
      { start: 78, end: 100 },
    ],
    plot: compact ? { x: 86, y: 36, width: 196, height: 196 } : { x: 222, y: 36, width: 236, height: 236 },
    coord: { type: 'polar', innerRadius: compact ? 60 : 74, startAngle: 1.570796, endAngle: -4.712389 },
    channels: { x0: 'start', x: 'end' },
    mark: { type: 'arc', options: { gap: 4, cornerRadius: 5 } },
    guides: [{ type: 'legend', x: compact ? 16 : 160, y: compact ? 238 : 280, columns: 3, itemWidth: compact ? 114 : 128, fontSize: 13, items: [{ label: '搜索 46%' }, { label: '推荐 32%' }, { label: '直接访问 22%' }] }],
  },
} satisfies Record<string, ChartSpec>;

const { isDark } = useData();
const sample = ref<keyof typeof examples>('orders');
const mode = ref<'auto' | 'light' | 'dark'>('auto');
const source = ref('');
const exportError = ref('');
function reset() {
  source.value = JSON.stringify(examples[sample.value], null, 2);
  exportError.value = '';
}
reset();

const preview = computed(() => {
  const result = safeParseChartSpec(source.value);
  if (!result.success) return { error: result.error.message };
  const base = mode.value === 'auto' ? (isDark.value ? 'dark' : 'light') : mode.value;
  const theme: ChartThemeSpec = { base, palette: base === 'dark' ? ['#617ca2', '#79efd2', '#ebbc72'] : ['#b7cde5', '#057565', '#bc7726'] };
  const spec = { ...result.data, theme: result.data.theme ?? theme };
  try {
    const svg = renderChartSVG(spec);
    return { spec, custom: result.data.theme !== undefined, svg, url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) };
  } catch (error) {
    return { error: String(error) };
  }
});

async function download(format: 'svg' | 'png') {
  const { svg, spec } = preview.value;
  if (!spec || !svg) return;
  exportError.value = '';
  try {
    const file = format === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : await renderChartPNG(spec);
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
  <div class="chart-lab">
    <div class="bar">
      <select v-model="sample" aria-label="选择示例" @change="reset">
        <option value="orders">每周订单</option>
        <option value="sources">访问来源</option>
      </select>
      <select v-model="mode" aria-label="预览主题" :disabled="preview.custom">
        <option value="auto">跟随页面</option>
        <option value="light">浅色</option>
        <option value="dark">深色</option>
      </select>
      <button type="button" :disabled="!preview.svg" @click="download('svg')" aria-label="下载 SVG"><span>下载 </span>SVG</button>
      <button type="button" :disabled="!preview.svg" @click="download('png')" aria-label="下载 PNG"><span>下载 </span>PNG</button>
    </div>
    <img v-if="preview.url" :src="preview.url" alt="当前 JSON 声明生成的图表" />
    <div v-else class="error" role="alert">{{ preview.error }}</div>
    <div v-if="exportError" class="error" role="alert">{{ exportError }}</div>
    <details>
      <summary>编辑 JSON</summary>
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
img {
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
</style>
