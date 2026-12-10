<script setup lang="ts">
import { onMounted, ref, shallowRef, watchEffect } from 'vue';

import type { DiagramColors, DiagramKind, renderDiagram } from '@weiliang0121/rendx-diagram';

const props = defineProps<{ source: string; kind?: DiagramKind }>();
const stage = ref<HTMLDivElement | null>(null);
const render = shallowRef<typeof renderDiagram>();
const failed = ref(false);
const ready = ref(false);

// Inline SVG resolves these from the page, so theme changes only repaint the figure.
const colors = {
  background: 'var(--doc-background)',
  surface: 'var(--doc-card)',
  border: 'var(--doc-border)',
  text: 'var(--doc-foreground)',
  muted: 'var(--doc-muted)',
  line: 'var(--doc-muted)',
  lifeline: 'var(--doc-ring)',
  group: 'var(--doc-secondary)',
  primary: 'var(--doc-primary)',
  primaryFill: 'var(--doc-secondary)',
  primaryBorder: 'var(--doc-ring)',
  secondary: 'var(--doc-muted)',
  secondaryFill: 'var(--doc-card)',
  secondaryBorder: 'var(--doc-border)',
  decision: 'var(--doc-foreground)',
  decisionFill: 'var(--doc-secondary)',
  decisionBorder: 'var(--doc-ring)',
} satisfies DiagramColors;

onMounted(async () => {
  try {
    render.value = (await import('@weiliang0121/rendx-diagram')).renderDiagram;
  } catch {
    failed.value = true;
  }
});

watchEffect(() => {
  const container = stage.value;
  if (!container || !render.value) return;

  try {
    const svg = render.value(props.source, {
      kind: props.kind,
      theme: {
        colors,
        fontFamily: getComputedStyle(container).fontFamily,
        padding: 20,
        nodePadding: 13,
        nodeGap: 24,
        rankGap: 44,
      },
    });
    svg.style.minWidth = `${Math.ceil(Number(svg.getAttribute('width')) * 0.82)}px`;
    container.replaceChildren(svg);
    ready.value = true;
    failed.value = false;
  } catch {
    container.replaceChildren();
    failed.value = true;
  }
});
</script>

<template>
  <figure class="rendx-diagram" :aria-busy="!ready && !failed">
    <div ref="stage" class="rendx-diagram-stage" tabindex="0"></div>
    <details v-if="failed">
      <summary>配图暂时无法显示，查看 Mermaid 源码</summary>
      <pre>{{ source }}</pre>
    </details>
  </figure>
</template>

<style scoped>
.rendx-diagram {
  min-width: 0;
  margin: 20px 0;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--doc-background);
}

.rendx-diagram-stage {
  overflow: auto;
  min-height: 72px;
  border-radius: inherit;
}

.rendx-diagram-stage:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.rendx-diagram-stage :deep(svg) {
  display: block;
  max-width: 100%;
  height: auto;
  margin-inline: auto;
}

.rendx-diagram details {
  padding: 10px 16px;
}
</style>
