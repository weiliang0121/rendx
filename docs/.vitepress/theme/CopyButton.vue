<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue';
import Icon from './home/Icon.vue';

const props = defineProps<{ label: string; title?: string; disabled?: boolean; content: () => string | Promise<string> }>();
const state = ref<'idle' | 'pending' | 'copied' | 'failed'>('idle');
const manual = ref('');
const dialog = ref<HTMLDialogElement>();
let timer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(timer));
async function copy() {
  clearTimeout(timer);
  state.value = 'pending';
  let text: string;
  try {
    text = await props.content();
  } catch {
    state.value = 'failed';
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    state.value = 'copied';
    timer = setTimeout(() => (state.value = 'idle'), 1800);
  } catch {
    manual.value = text;
    state.value = 'idle';
    await nextTick();
    dialog.value?.showModal();
  }
}
</script>

<template>
  <button type="button" class="doc-copy" :title="title" :disabled="disabled || state === 'pending'" @click="copy">
    <Icon :name="state === 'copied' ? 'check' : 'copy'" />
    <span aria-live="polite">{{ state === 'copied' ? '已复制' : state === 'pending' ? '读取中…' : state === 'failed' ? '读取失败，重试' : label }}</span>
  </button>
  <dialog v-if="manual" ref="dialog" class="doc-manual" aria-label="手动复制" @click.self="dialog?.close()">
    浏览器未允许复制，请选中内容手动复制。
    <textarea :value="manual" readonly aria-label="待复制内容" @focus="($event.target as HTMLTextAreaElement).select()"></textarea>
    <button type="button" @click="dialog?.close()">关闭</button>
  </dialog>
</template>
