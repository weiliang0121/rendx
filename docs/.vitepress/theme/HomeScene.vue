<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useData } from 'vitepress';

const { isDark } = useData();
const surface = ref<HTMLCanvasElement | null>(null);
const ready = ref(false);

type Side = 'left' | 'right' | 'top' | 'bottom';
type NodeSpec = { id: string; x: number; y: number; w: number; h: number; title: string; kind: string };
type EdgeSpec = { from: string; to: string; fromSide: Side; toSide: Side };

// 四个卡片沿用图编辑器里的元素形态：圆角矩形、标题、类型行。左右端口走横向连接，上下端口走纵向连接。
const NODES: NodeSpec[] = [
  { id: 'n1', x: 28, y: 30, w: 176, h: 80, title: '读取材料', kind: 'start' },
  { id: 'n2', x: 316, y: 30, w: 176, h: 80, title: '判断条件', kind: 'condition' },
  { id: 'n3', x: 316, y: 230, w: 176, h: 80, title: '写入结果', kind: 'process' },
  { id: 'n4', x: 28, y: 230, w: 176, h: 80, title: '交付', kind: 'end' },
];

const EDGES: EdgeSpec[] = [
  { from: 'n1', to: 'n2', fromSide: 'right', toSide: 'left' },
  { from: 'n2', to: 'n3', fromSide: 'bottom', toSide: 'top' },
  { from: 'n3', to: 'n4', fromSide: 'left', toSide: 'right' },
];

const SELECTED = 'n2';

// 画布按 520×340 的世界坐标绘制，显示时整体等比缩放，所以节点比例与字号在任何宽度下都一致。
const WIDTH = 520;
const HEIGHT = 340;

// 每个节点至少有左右端口，被连线用到的其他方向再补上。
const PORT_SIDES = new Map<string, Side[]>(NODES.map((node) => [node.id, ['left', 'right'] as Side[]] as [string, Side[]]));
for (const edge of EDGES) {
  for (const [id, side] of [
    [edge.from, edge.fromSide],
    [edge.to, edge.toSide],
  ] as [string, Side][]) {
    const sides = PORT_SIDES.get(id)!;
    if (!sides.includes(side)) sides.push(side);
  }
}

let frame = 0;
let resize: ResizeObserver | null = null;
let intersection: IntersectionObserver | null = null;
let visible = true;
let reduced = false;
let start = 0;
let last = 0;

function palette(dark: boolean) {
  return dark
    ? {
        dot: 'rgba(255,255,255,0.10)',
        card: '#171717',
        cardAlt: '#1f1f1f',
        border: 'rgba(255,255,255,0.16)',
        ink: '#fafafa',
        muted: '#a1a1a1',
        line: '#737373',
        accent: '#e5e5e5',
        select: 'rgba(255,255,255,0.42)',
        selectFill: 'rgba(255,255,255,0.03)',
      }
    : {
        dot: 'rgba(0,0,0,0.08)',
        card: '#ffffff',
        cardAlt: '#fafafa',
        border: '#e5e5e5',
        ink: '#0a0a0a',
        muted: '#737373',
        line: '#a1a1a1',
        accent: '#171717',
        select: 'rgba(0,0,0,0.45)',
        selectFill: 'rgba(0,0,0,0.02)',
      };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function portPoint(node: NodeSpec, side: Side) {
  if (side === 'top') return { x: node.x + node.w / 2, y: node.y };
  if (side === 'bottom') return { x: node.x + node.w / 2, y: node.y + node.h };
  return { x: side === 'left' ? node.x : node.x + node.w, y: node.y + node.h / 2 };
}

// 三次贝塞尔的把手：横向距离大就沿 x 弯，纵向距离大就沿 y 弯，方向取两端点的相对位置。
function curve(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const d = Math.max(36, Math.abs(dx) * 0.5) * Math.sign(dx || 1);
    return { c1: { x: a.x + d, y: a.y }, c2: { x: b.x - d, y: b.y } };
  }
  const d = Math.max(30, Math.abs(dy) * 0.5) * Math.sign(dy || 1);
  return { c1: { x: a.x, y: a.y + d }, c2: { x: b.x, y: b.y - d } };
}

function draw(time: number) {
  const canvas = surface.value;
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;

  const ratio = window.devicePixelRatio || 1;
  const cssWidth = canvas.clientWidth || WIDTH;
  const cssHeight = (cssWidth * HEIGHT) / WIDTH;
  if (canvas.width !== Math.round(cssWidth * ratio) || canvas.height !== Math.round(cssHeight * ratio)) {
    canvas.width = Math.round(cssWidth * ratio);
    canvas.height = Math.round(cssHeight * ratio);
  }

  const scale = cssWidth / WIDTH;
  const c = palette(isDark.value);
  const map = new Map(NODES.map((n) => [n.id, n]));

  ctx.setTransform(ratio * scale, 0, 0, ratio * scale, 0, 0);
  ctx.clearRect(0, 0, WIDTH, HEIGHT);

  // 点阵：和 grid-plugin 的默认点间距一致，只是画在文档里。
  ctx.fillStyle = c.dot;
  for (let x = 10; x < WIDTH; x += 20) {
    for (let y = 10; y < HEIGHT; y += 20) {
      ctx.beginPath();
      ctx.arc(x, y, 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 选中框：贴在需要说明的节点外面，四角带控制点。
  const focus = map.get(SELECTED)!;
  const pad = 9;
  const box = { x: focus.x - pad, y: focus.y - pad, w: focus.w + pad * 2, h: focus.h + pad * 2 };
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = c.select;
  ctx.lineWidth = 1;
  ctx.fillStyle = c.selectFill;
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 连线：从源端口到目标端口的三次贝塞尔，与图编辑器的边同一种画法。
  const phase = reduced ? 0 : ((time - start) / 26) % 12;
  for (const edge of EDGES) {
    const a = portPoint(map.get(edge.from)!, edge.fromSide);
    const b = portPoint(map.get(edge.to)!, edge.toSide);
    const { c1, c2 } = curve(a, b);

    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, b.x, b.y);
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 流动的虚线：表示方向，不表示执行状态。
    ctx.save();
    ctx.setLineDash([2, 10]);
    ctx.lineDashOffset = -phase;
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    const angle = Math.atan2(b.y - c2.y, b.x - c2.x);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-1, 0);
    ctx.lineTo(-8, 3.4);
    ctx.lineTo(-8, -3.4);
    ctx.closePath();
    ctx.fillStyle = c.line;
    ctx.fill();
    ctx.restore();
  }

  // 节点：卡片 + 标题 + 类型行 + 端口。
  for (const node of NODES) {
    const isSelected = node.id === SELECTED;
    ctx.save();
    ctx.shadowColor = isDark.value ? 'rgba(0,0,0,0.5)' : 'rgba(15,23,42,0.06)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = node.kind === 'start' || node.kind === 'end' ? c.cardAlt : c.card;
    roundRect(ctx, node.x, node.y, node.w, node.h, 9);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = isSelected ? c.accent : c.border;
    ctx.lineWidth = isSelected ? 1.6 : 1;
    roundRect(ctx, node.x, node.y, node.w, node.h, 9);
    ctx.stroke();

    ctx.fillStyle = c.ink;
    ctx.font = '600 15px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(node.title, node.x + 18, node.y + node.h / 2 - 9);

    ctx.fillStyle = c.muted;
    ctx.font = '500 9px "SFMono-Regular", Menlo, Monaco, Consolas, monospace';
    ctx.fillText(node.kind.toUpperCase(), node.x + 18, node.y + node.h / 2 + 13);

    for (const side of PORT_SIDES.get(node.id)!) {
      const p = portPoint(node, side);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = c.card;
      ctx.fill();
      ctx.strokeStyle = isSelected ? c.accent : c.line;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // 选中框的四个角，画在节点之上。
  ctx.fillStyle = c.card;
  ctx.strokeStyle = c.select;
  ctx.lineWidth = 1;
  for (const [x, y] of [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x, box.y + box.h],
    [box.x + box.w, box.y + box.h],
  ]) {
    ctx.beginPath();
    ctx.rect(x - 3, y - 3, 6, 6);
    ctx.fill();
    ctx.stroke();
  }
}

// 帧率压到 30：流动虚线够用，也不为一个装饰图表占满一整个 60Hz 循环。
function loop(time: number) {
  frame = requestAnimationFrame(loop);
  if (time - last < 1000 / 30) return;
  last = time;
  draw(time);
}

function play() {
  if (frame || reduced || !visible || document.hidden) return;
  start = performance.now();
  last = 0;
  frame = requestAnimationFrame(loop);
}

function pause() {
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}

function onVisibilityChange() {
  if (document.hidden) pause();
  else play();
}

onMounted(() => {
  reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  draw(0);
  ready.value = true;
  if (!reduced) {
    // 示意图滚出视口就停掉循环，回到可见范围再继续。
    if ('IntersectionObserver' in window && surface.value) {
      intersection = new IntersectionObserver(
        (entries) => {
          visible = entries.some((entry) => entry.isIntersecting);
          if (visible) play();
          else pause();
        },
        { rootMargin: '120px' },
      );
      intersection.observe(surface.value);
    } else {
      play();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if ('ResizeObserver' in window && surface.value) {
    resize = new ResizeObserver(() => draw(performance.now()));
    resize.observe(surface.value);
  }
});

watch(isDark, () => draw(performance.now()));

onBeforeUnmount(() => {
  pause();
  resize?.disconnect();
  intersection?.disconnect();
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<template>
  <figure class="home-scene">
    <canvas ref="surface" :class="{ 'is-ready': ready }" role="img" aria-label="流程图示意：读取材料 → 判断条件 → 写入结果 → 交付，判断条件处于选中状态"></canvas>
    <figcaption>示意图：卡片与连线取自图编辑器的形态，由本页用 Canvas 2D 绘制。</figcaption>
  </figure>
</template>
