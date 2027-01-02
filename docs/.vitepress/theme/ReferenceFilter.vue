<script setup lang="ts">
import { ref } from 'vue';
import Icon from './home/Icon.vue';

const search = ref<HTMLInputElement>();
const query = ref('');
const matches = ref(0);

// 以同一份 Markdown 列表作为搜索目录，未运行脚本时仍可查阅全部条目。
function filter(value: string) {
  query.value = value;
  const terms = value
    .toLowerCase()
    .replace(/^(?:@weiliang0121\/)?rendx-/, '')
    .trim()
    .split(/\s+/);
  const content = search.value!.closest('.vp-doc')!;
  let count = 0;
  for (const list of content.querySelectorAll('ul')) {
    let visible = 0;
    const description = list.previousElementSibling;
    const heading = description?.matches('p') ? description.previousElementSibling : description;
    for (const item of list.querySelectorAll('li')) {
      const text = (item.textContent + ' ' + heading?.firstChild?.textContent).toLowerCase();
      item.hidden = !terms.every((word) => text.includes(word));
      if (!item.hidden) visible++;
    }
    list.hidden = !visible;
    if (heading instanceof HTMLElement && heading.matches('h2')) heading.hidden = !visible;
    if (description instanceof HTMLParagraphElement) description.hidden = !visible;
    count += visible;
  }
  matches.value = count;
}
</script>

<template>
  <div class="api-filter">
    <div>
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="10" cy="10" r="7" />
        <path d="m16 16 5 5" />
      </svg>
      <input ref="search" type="text" :value="query" aria-label="筛选 API" placeholder="试试 onFrame、SVG 或拖拽" @input="filter(($event.target as HTMLInputElement).value)" @keydown.esc="filter('')" />
      <button
        v-if="query"
        type="button"
        aria-label="清除筛选"
        @click="
          filter('');
          search?.focus();
        "
      >
        <Icon name="close" />
      </button>
    </div>
    <span aria-live="polite">{{ query ? (matches ? '匹配 ' + matches + ' 项' : '没有匹配的接口，可以换个关键词或搜索全站。') : '' }}</span>
  </div>
</template>
