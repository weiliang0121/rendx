<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { createMiniChart } from '@weiliang0121/rendx-mini-chart';

import type { MiniChart, MiniChartSpec } from '@weiliang0121/rendx-mini-chart';

const gallery = ref<HTMLElement>();
const missing = ref(true);
const charts = new Map<HTMLElement, MiniChart>();

function update() {
  if (!gallery.value) return;
  const values = [2, 5, missing.value ? null : 1, -3, 4, 6];
  const series = { values, domain: [-6, 6] as const };
  const stroke = 'var(--positive)';
  const examples: MiniChartSpec[] = [
    { ...series, type: 'line', stroke },
    { ...series, type: 'bar', fill: stroke, negativeFill: 'var(--negative)' },
    { ...series, type: 'area', stroke },
  ];
  gallery.value.querySelectorAll<HTMLElement>('[data-series]').forEach((host, index) => {
    const chart = charts.get(host);
    if (chart) chart.update(examples[index]);
    else {
      const instance = createMiniChart({ width: 132, height: 34 }, examples[index]);
      host.append(instance.el);
      charts.set(host, instance);
    }
  });
}

onMounted(update);
watch(missing, update);
onBeforeUnmount(() => {
  for (const chart of charts.values()) chart.dispose();
  charts.clear();
});
</script>

<template>
  <figure ref="gallery" class="mini-gallery">
    <figcaption>
      <span aria-live="polite">样本　2，5，{{ missing ? '缺失' : '1' }}，−3，4，6</span>
      <label><input v-model="missing" type="checkbox" /> 第三期缺失</label>
    </figcaption>
    <div class="series">
      <div v-for="label of ['折线', '柱状', '面积']" :key="label">
        <div data-series></div>
        {{ label }}
      </div>
    </div>
  </figure>
</template>

<style scoped>
.mini-gallery {
  --positive: #287269;
  --negative: #ae502f;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  margin: 20px 0;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
.dark .mini-gallery {
  --positive: #71d4c0;
  --negative: #ffa178;
}
figcaption,
label,
.series {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
figcaption {
  justify-content: space-between;
  padding: 12px 18px;
  border-bottom: 1px solid var(--vp-c-divider);
}
label {
  cursor: pointer;
}
input {
  appearance: auto;
  accent-color: var(--positive);
}
.series {
  justify-content: space-around;
  text-align: center;
  padding: 24px 10px 16px;
  color: var(--vp-c-text-2);
  gap: 18px;
}
[data-series] {
  margin-bottom: 8px;
}
@media (max-width: 630px) {
  .series {
    flex-direction: column;
    align-items: stretch;
  }
  .series > div {
    display: flex;
    flex-direction: row-reverse;
    justify-content: space-evenly;
    align-items: center;
  }
  [data-series] {
    margin: 0;
  }
}
</style>
