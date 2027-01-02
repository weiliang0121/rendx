<script setup lang="ts">
import { ref } from 'vue';
import { withBase } from 'vitepress';
import CopyButton from './CopyButton.vue';
import Icon from './home/Icon.vue';

const tasks = [
  {
    name: '数据图表',
    icon: 'chart',
    question: '在订单页画两条折线，对齐周一至周三。本周 120、150、180 单，上周 100、120、140 单。标出本周峰值，核算两周合计的增长率，在 360 像素宽的页面中检查标注。',
    docs: ['chart/getting-started', 'chart/configuration'],
  },
  {
    name: 'Mermaid',
    icon: 'nodes',
    question: '画出买家、订单服务和仓库之间的支付时序图。支付成功时通知仓库发货，超时则释放库存。请保留 Mermaid 源码，生成跟随页面主题的 SVG。',
    docs: ['guide/mermaid', 'packages/diagram'],
  },
  {
    name: '图形与动画',
    icon: 'wave',
    question: '在浏览器中绘制一个沿曲线移动的圆点。点击画布可暂停和继续，缩放窗口后轨迹仍在画布内。页面关闭时释放帧回调和绘图资源。',
    docs: ['guide/getting-started', 'api/engine', 'api/transforms'],
  },
] as const;
const selected = ref(0);
const drafts = ref<string[]>(tasks.map((task) => task.question));
function request() {
  const task = tasks[selected.value];
  const links = task.docs.map((path) => new URL(withBase('/markdown/' + path + '.md'), location.href).href);
  return ['请在当前项目中用 Rendx 完成下面的任务。', drafts.value[selected.value].trim(), '请先查看这些文档，按需安装依赖，完成后运行示例并说明验证结果。', ...links].join('\n\n');
}
</script>

<template>
  <div class="agent-task">
    <div class="task-choices" role="group" aria-label="选择任务">
      <button v-for="(task, i) in tasks" :key="task.name" type="button" :aria-pressed="selected === i" @click="selected = i"><Icon :name="task.icon" />{{ task.name }}</button>
    </div>
    <textarea v-model="drafts[selected]" rows="4" aria-label="编辑绘图任务" placeholder="描述输入、需要的图形和验收方式"></textarea>
    <div class="task-actions">
      <span>附带 {{ tasks[selected].docs.length }} 篇文档链接</span>
      <CopyButton :key="selected" label="复制任务" :content="request" :disabled="!drafts[selected].trim()" />
    </div>
  </div>
</template>
