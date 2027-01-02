<script setup lang="ts">
import { useData, withBase } from 'vitepress';
import { excerpt } from '../doc-text';
import CopyButton from './CopyButton.vue';

const { page } = useData();
const props = defineProps<{ section?: number }>();

async function read() {
  const url = new URL(withBase('/markdown/' + page.value.relativePath), location.href);
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.statusText);
  const text = await response.text();
  if (!text.startsWith('# ')) throw new Error('未返回文档正文');
  const body = props.section === undefined ? text.trim() : excerpt(text, props.section);
  return [body, '文档来源 ' + url.href, 'Rendx 索引 ' + new URL(withBase('/llms.txt'), location.href).href].join('\n\n');
}
</script>

<template>
  <CopyButton v-if="section === undefined" label="复制给 Agent" title="复制整页 Markdown、来源和文档索引" :content="read" />
  <span v-else class="ignore-header doc-excerpt"><CopyButton label="复制本节" title="仅复制本节 Markdown 和来源" :content="read" /></span>
</template>
