<script setup lang="ts">
import { ref, watchPostEffect } from 'vue';
import { renderDiagram } from '@weiliang0121/rendx-diagram';

const props = defineProps<{ source: string; dark: boolean; compact: boolean }>();
const emit = defineEmits<{ ready: [] }>();
const host = ref<HTMLElement>();
watchPostEffect(() => {
  const el = host.value;
  if (!el) return;
  const { compact, source } = props;
  const svg = renderDiagram(source, {
    kind: 'architecture',
    architecture: { mainPath: ['A', 'B', 'C', 'D'], nodes: { C: { tone: 'primary' }, D: { tone: 'primary' }, E: { tone: 'secondary' }, F: { tone: 'secondary' } } },
    theme: {
      preset: props.dark ? 'dark' : 'light',
      fontFamily: 'system-ui, sans-serif',
      colors: { background: 'transparent', ...(props.dark ? { primary: '#63b4ff', primaryFill: '#11263e', primaryBorder: '#337cc0', secondaryFill: '#17312f', secondaryBorder: '#307868', secondary: '#5cdbba' } : { primary: '#145fca', primaryFill: '#eaf3ff', primaryBorder: '#5b95dc', secondaryFill: '#ecfbf8', secondaryBorder: '#4aa08d', secondary: '#127662' }) },
      padding: 8,
      nodeGap: 32,
      nodePadding: compact ? 9 : 14,
      rankGap: compact ? 28 : 50,
      fontSize: compact ? 18 : 16,
    },
  });
  el.replaceChildren(svg);
  emit('ready');
});
</script>

<template><div ref="host" class="order-flow"></div></template>

<style scoped>
.order-flow {
  height: 100%;
  padding: 16px;
}
.order-flow :deep(svg) {
  width: 100%;
  height: 100%;
}
@media (max-width: 760px) {
  .order-flow {
    padding: 0;
  }
}
</style>
