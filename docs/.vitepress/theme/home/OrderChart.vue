<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watchPostEffect } from 'vue';
import { App, CurveShape, Node, isSecondaryTouch } from '@weiliang0121/rendx-engine';
import { chartFromSpec, parseChartRequest } from '@weiliang0121/rendx-chart-plugin';

import type { ChartRequest } from '@weiliang0121/rendx-chart-plugin';

const props = defineProps<{ request: ChartRequest; peakIndex: number; dark: boolean }>();
const emit = defineEmits<{ ready: [] }>();
const host = ref<HTMLElement>();
const size = ref({ width: 0, height: 0 });
let observer: ResizeObserver | undefined;

onMounted(() => {
  const element = host.value!;
  const measure = () => {
    const { clientWidth: width, clientHeight: height } = element;
    if (width !== size.value.width || height !== size.value.height) size.value = { width, height };
  };
  measure();
  observer = new ResizeObserver(measure);
  observer.observe(element);
});
onBeforeUnmount(() => observer?.disconnect());

watchPostEffect((cleanup) => {
  const element = host.value;
  const { width, height } = size.value;
  if (!element || width < 190 || height < 135) return;
  const { request, peakIndex, dark } = props;
  const { spec } = parseChartRequest(request, { size: size.value });
  const palette = dark ? ['#5799ff', '#58dac3'] : ['#246fed', '#118774'];
  const theme = { base: dark ? 'dark' : 'light', background: 'transparent', muted: dark ? '#9daac0' : '#606c80', grid: dark ? '#ffffff1d' : '#182b481c', fontFamily: 'system-ui, sans-serif', palette } as const;
  const chart = chartFromSpec({ ...spec, theme, tooltip: { ...spec.tooltip!, fill: dark ? '#191f2a' : '#fff' } });
  const app = new App({ width, height, renderer: 'canvas', lazyLayers: true, touchAction: 'pan-y pinch-zoom' });
  let hideTip: number | undefined;
  cleanup(() => {
    window.clearTimeout(hideTip);
    app.dispose();
  });
  app.mount(element).use(chart);

  // 装饰沿用折线的投影坐标，避免面积在提示框和键盘导航中重复计数。
  const line = chart.seriesNodes.get(chart.keys[0])?.shape;
  if (line instanceof CurveShape) {
    const bottom = spec.plot.y! + spec.plot.height;
    const area = Node.create('area');
    area.shape.options(line.curve);
    area.shape.from(
      line.segments,
      line.segments.map((points) => points.map(([x]) => [x, bottom])),
    );
    area.attrs.gradient({
      id: area.attrs.uid,
      type: 'linear',
      direction: [0, 0, 0, 1],
      stops: [
        [0, palette[0] + (dark ? '63' : '42')],
        [1, palette[0] + '02'],
      ],
    });
    app.getLayer(chart.layerNames.grid)!.add(area);

    const [x, y] = line.segments[0][peakIndex];
    const guides = app.getLayer(chart.layerNames.guides)!;
    const stem = Node.create('line', { stroke: palette[0] + 'ad', strokeDasharray: '3,4' });
    stem.shape.from(x, 26, x, bottom);
    const dot = Node.create('circle', { fill: palette[0], stroke: '#fff', strokeWidth: 2 });
    dot.shape.from(x, y, 5);
    const halo = Node.create('circle', { fill: palette[0] + '40' });
    halo.shape.from(x, y, 11);
    const label = Node.create('text', { fontFamily: theme.fontFamily, fontSize: width < 230 ? 12 : 14, fontWeight: 'bold', textAnchor: 'middle', dominantBaseline: 'middle', fill: dark ? '#87b8ff' : '#125dcf' });
    label.shape.from(Number(spec.data[peakIndex].orders).toLocaleString('zh-CN') + (width < 230 ? '' : ' 单'), x, 14);
    for (const node of [stem, halo, dot, label]) guides.add(node);
  }
  // WebKit 的触屏轻点可能派发鼠标 click，按按下时的指针类型判断。
  let touch = false;
  app.container!.addEventListener('pointerdown', (event) => {
    if (isSecondaryTouch(event)) return;
    window.clearTimeout(hideTip);
    touch = event.pointerType === 'touch';
    if (touch) chart.hoverAt(event.offsetX, event.offsetY);
  });
  app.container!.addEventListener('click', (event) => {
    if (!touch) return;
    touch = false;
    chart.hoverAt(event.offsetX, event.offsetY);
    window.clearTimeout(hideTip);
    hideTip = window.setTimeout(() => chart.hoverAt(null), 2400);
  });
  app.render();
  emit('ready');
});
</script>

<template><div ref="host" class="order-chart"></div></template>

<style scoped>
.order-chart {
  height: 100%;
  isolation: isolate;
}
</style>
