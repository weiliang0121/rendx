<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onErrorCaptured, onMounted, ref } from 'vue';
import { useData, withBase } from 'vitepress';

import Icon from './home/Icon.vue';
import { flowSource } from './home/flow';
import { orderRequest, orderSummary, PEAK_INDEX } from './home/orders';
import { particles } from './home/particles';

const ParticleScene = defineAsyncComponent(() => import('./home/ParticleScene.vue'));
const OrderChart = defineAsyncComponent(() => import('./home/OrderChart.vue'));
const OrderFlow = defineAsyncComponent(() => import('./home/OrderFlow.vue'));

const demos = {
  motion: {
    label: '动态图形',
    icon: 'wave',
    api: 'app.onFrame',
    format: '动画示例参数 · JSON',
    guide: 'api/engine',
    tip: '用 app.onFrame() 更新圆节点。以下是本例的参数，速度单位为弧度每秒。',
    engine: 'Canvas 2D',
    questions: ['用蓝绿粒子画一片起伏的海浪。', '把这些粒子聚成一个旋转的圆环。'],
    answers: ['让波峰从左向右移动，远处的粒子更小、更淡。', '保留原来的粒子和渐变色，把波面卷成一个缓慢旋转的圆环。'],
  },
  chart: {
    label: '数据图表',
    icon: 'chart',
    api: 'chartFromSpec',
    format: 'ChartRequest · JSON',
    guide: 'chart/agent-harness',
    tip: '先用 parseChartRequest 校验数据和配置，再用 chartFromSpec 绘制。峰值标注和渐变由宿主补绘。',
    engine: 'Canvas 2D',
    questions: ['画出最近 14 天的订单趋势，标出峰值。', '对比前 14 天，订单量增长了多少？'],
    answers: [orderSummary(0), orderSummary(1)],
  },
  diagram: {
    label: 'Mermaid',
    icon: 'nodes',
    api: 'renderDiagram',
    format: 'Mermaid',
    guide: 'guide/mermaid',
    tip: '用 renderDiagram() 把 Mermaid 渲染为 SVG。设置 kind 为 architecture，主路径是 A、B、C、D，按页面主题选择亮色或暗色。',
    engine: 'SVG',
    questions: ['画出从提交订单到确认收货的支付流程。', '再补上支付失败后的处理流程。'],
    answers: ['支付成功后，仓库安排发货，买家确认收货。', '支付失败时关闭订单并释放库存，成功的订单继续发货。'],
  },
} as const;
type Scenario = keyof typeof demos;

const { isDark } = useData();
const scene = ref<Scenario>('motion');
const turn = ref<0 | 1>(0);
const current = computed(() => demos[scene.value]);
const prompt = computed(() => current.value.questions[turn.value]);
const visual = ref<HTMLElement>();
const width = ref(0);
const chartRequest = computed(() => orderRequest(turn.value, width.value < 280));
const compactFlow = computed(() => width.value < 500);
const mermaid = computed(() => flowSource(turn.value, compactFlow.value));
const payload = computed(() => {
  if (scene.value === 'diagram') return mermaid.value;
  return JSON.stringify(scene.value === 'chart' ? chartRequest.value : particles[turn.value], null, 2);
});
const details = computed(() => {
  if (scene.value === 'motion') return (particles[0].columns * particles[0].rows).toLocaleString('en-US') + ' 个粒子';
  if (scene.value === 'chart') return turn.value ? '两期订单对比' : '每日订单量';
  return turn.value ? '支付与库存' : '订单流程';
});

const active = ref(false);
const paused = ref(false);
const inspect = ref(false);
const codeButton = ref<HTMLButtonElement>();
const sourceBox = ref<HTMLPreElement>();
const ready = ref(false);
const failed = ref(false);
const revision = ref(0);
const copied = ref('');
const manual = ref('');
const sheet = ref<HTMLDialogElement>();
let clearCopy: ReturnType<typeof setTimeout> | undefined;
let media: MediaQueryList;
let observer: ResizeObserver | undefined;

function motionPreference() {
  paused.value = media.matches;
}
onMounted(() => {
  media = matchMedia('(prefers-reduced-motion: reduce)');
  motionPreference();
  media.addEventListener('change', motionPreference);
  const measure = () => (width.value = visual.value!.clientWidth);
  measure();
  observer = new ResizeObserver(measure);
  observer.observe(visual.value!);
  active.value = true;
});
onBeforeUnmount(() => {
  clearTimeout(clearCopy);
  observer?.disconnect();
  media?.removeEventListener('change', motionPreference);
});
onErrorCaptured(() => {
  failed.value = true;
  return false;
});

function start(id: Scenario) {
  scene.value = id;
  turn.value = 0;
  inspect.value = ready.value = failed.value = false;
  copied.value = '';
  revision.value++;
}
function follow() {
  turn.value = turn.value === 0 ? 1 : 0;
  inspect.value = false;
  copied.value = '';
}
async function showSource(show: boolean) {
  inspect.value = show;
  await nextTick();
  const target = show ? sourceBox.value : codeButton.value;
  target?.focus({ preventScroll: true });
}
async function copy(text: string, action: 'agent' | 'data') {
  try {
    await navigator.clipboard.writeText(text);
    clearTimeout(clearCopy);
    copied.value = action;
    clearCopy = setTimeout(() => (copied.value = ''), 2100);
  } catch {
    manual.value = text;
    sheet.value?.showModal();
  }
}
function share() {
  const base = new URL(withBase('/'), location.href);
  const guide = new URL('markdown/' + current.value.guide + '.md', base);
  const task = current.value.questions.slice(0, turn.value + 1).join(' ');
  const first = scene.value === 'motion' && turn.value ? '第一轮参数\n' + JSON.stringify(particles[0], null, 2) + '\n\n第二轮参数\n' : '';
  const instructions = ['请用 Rendx 实现下面的可视化，在当前项目中运行并验证效果。', task, '先阅读 ' + new URL('llms.txt', base) + ' 和 ' + guide + '，按文档选择依赖和公开 API。', current.value.answers[turn.value], current.value.tip, current.value.format, first + payload.value];
  void copy(instructions.join('\n\n'), 'agent');
}
</script>

<template>
  <main class="studio">
    <header class="studio-lead">
      <h1>让 <span>Agent</span> 画出答案</h1>
      <p><span>Rendx 是面向 Agent 的 2D 图形引擎，</span><span>用对话生成图表、图解和动画。</span></p>
    </header>
    <section class="studio-panel" aria-label="离线绘图演示" :data-scene="scene" :data-turn="turn">
      <div class="studio-controls">
        <div role="group" aria-label="绘图场景" class="studio-tabs">
          <button v-for="(item, id) in demos" :key="id" type="button" :data-demo="id" :aria-pressed="scene === id" @click="scene !== id && start(id)"><Icon :name="item.icon" />{{ item.label }}</button>
        </div>
        <div class="studio-status">
          <span title="使用预设请求，在浏览器中实时绘制，无需 API Key">离线演示</span>
          <button title="重新演示" aria-label="重新演示" @click="start(scene)"><Icon name="replay" /></button>
        </div>
      </div>
      <div class="studio-work">
        <div class="studio-chat">
          <div :key="scene + revision + turn" class="exchange" aria-live="polite">
            <p class="question">{{ prompt }}</p>
            <div class="responder"><img :src="withBase('/rendx.svg')" alt="" width="21" height="21" />Rendx</div>
            <button class="operation" :aria-expanded="inspect" aria-controls="call-data" @click="showSource(!inspect)">
              <Icon v-if="ready && !failed" name="check" /><code>{{ current.api }}()</code><Icon name="more" />
            </button>
            <p class="answer">{{ failed ? '绘制失败。可以查看请求或重新演示。' : ready ? current.answers[turn] : '正在绘制…' }}</p>
          </div>
          <button class="follow" :disabled="!ready && !failed" @click="failed ? start(scene) : follow()">
            {{ failed ? '重新演示' : turn ? '回到第一轮' : current.questions[1] }}
            <span><Icon :name="turn || failed ? 'replay' : 'up'" /></span>
          </button>
        </div>
        <div class="studio-stage" :data-ready="ready && !failed" :class="{ inspecting: inspect }">
          <div ref="visual" class="visual" :class="{ revealed: ready }" :aria-hidden="inspect" :inert="inspect">
            <template v-if="active && !failed">
              <ParticleScene v-if="scene === 'motion'" :key="revision" :dark="isDark" :variant="turn" :particles="particles" :paused="paused || inspect" @ready="ready = true" />
              <OrderChart v-else-if="scene === 'chart'" :key="revision" :dark="isDark" :request="chartRequest" :peak-index="PEAK_INDEX" @ready="ready = true" />
              <OrderFlow v-else :key="revision" :dark="isDark" :source="mermaid" :compact="compactFlow" @ready="ready = true" />
            </template>
          </div>
          <div v-if="!inspect" class="stage-tools">
            <button v-if="scene === 'motion'" :aria-label="paused ? '播放动画' : '暂停动画'" :title="paused ? '播放动画' : '暂停动画'" :disabled="!ready" @click="paused = !paused"><Icon :name="paused ? 'play' : 'pause'" /></button>
            <button ref="codeButton" aria-label="查看调用参数" title="查看调用参数" aria-controls="call-data" @click="showSource(true)"><Icon name="code" /></button>
          </div>
          <div v-if="!inspect" class="stage-info">
            <span>{{ current.engine }}</span> {{ details }} <small>离线演示</small>
          </div>
          <div v-show="inspect" id="call-data" class="stage-data" @keydown.esc="showSource(false)">
            <div>
              <strong>{{ current.format }}</strong>
              <button aria-label="复制调用内容" title="复制调用内容" @click="copy(payload, 'data')"><Icon :name="copied === 'data' ? 'check' : 'copy'" /></button>
              <button aria-label="返回画面" title="返回画面" @click="showSource(false)"><Icon name="close" /></button>
            </div>
            <pre ref="sourceBox" tabindex="0" :aria-label="current.format"><code>{{ payload }}</code></pre>
          </div>
        </div>
      </div>
    </section>
    <div class="studio-handoff">
      <button class="agent-copy" title="复制当前任务、绘图参数和文档地址" @click="share">
        <Icon :name="copied === 'agent' ? 'check' : 'copy'" /><span aria-live="polite">{{ copied === 'agent' ? '已复制任务和文档地址' : '复制给 Agent' }}</span>
      </button>
      <a :href="withBase('/llms.txt')" target="_blank" rel="noopener">llms.txt <Icon name="out" /></a>
    </div>
    <nav class="studio-links" aria-label="阅读入口">
      <a :href="withBase('/guide/getting-started.html')"><Icon name="book" />快速开始<Icon name="arrow" /></a>
      <a :href="withBase('/guide/mermaid.html')"><Icon name="nodes" />Mermaid 图解<Icon name="arrow" /></a>
      <a :href="withBase('/chart/agent-harness.html')"><Icon name="prompt" />Agent 接入<Icon name="arrow" /></a>
      <a :href="withBase('/reference.html')"><Icon name="box" />API 参考<Icon name="arrow" /></a>
    </nav>
    <dialog ref="sheet" aria-label="手动复制" @click.self="sheet?.close()">
      <p>浏览器未允许复制，请选中以下内容手动复制。</p>
      <textarea :value="manual" readonly aria-label="待复制内容" @focus="($event.target as HTMLTextAreaElement).select()"></textarea>
      <button @click="sheet?.close()">关闭</button>
    </dialog>
  </main>
</template>

<style src="./home/studio.css"></style>
