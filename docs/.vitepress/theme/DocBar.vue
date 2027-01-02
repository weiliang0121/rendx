<script setup lang="ts">
import { computed } from 'vue';
import { useData, withBase } from 'vitepress';
import DocCopy from './DocCopy.vue';
import Icon from './home/Icon.vue';

const { page, frontmatter } = useData();
const source = computed(() => withBase('/markdown/' + page.value.relativePath));
</script>

<template>
  <div class="doc-bar">
    <span class="doc-chapter">{{ frontmatter.chapter }}</span>
    <a class="agent-page" :href="source" target="_blank" rel="noopener">Markdown <Icon name="out" /></a>
    <DocCopy :key="source" />
  </div>
</template>
