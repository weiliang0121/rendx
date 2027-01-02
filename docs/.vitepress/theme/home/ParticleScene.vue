<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { App, Node } from '@weiliang0121/rendx-engine';

import type { particles } from './particles';

const props = defineProps<{ particles: typeof particles; variant: 0 | 1; paused: boolean; dark: boolean }>();
const emit = defineEmits<{ ready: [] }>();
const host = ref<HTMLElement>();
const [wave, torus] = props.particles;
const { columns, rows } = wave;
const TAU = Math.PI * 2;

function palette(dark: boolean) {
  return Array.from({ length: 101 }, (_, i) => {
    const hue = 230 - i * 0.67;
    const lightness = (dark ? 70 : 54) - Math.sin((i * Math.PI) / 200) * (dark ? 9 : 17);
    return `hsl(${hue}, 88%, ${lightness}%)`;
  });
}

let dispose: (() => void) | undefined;
onMounted(() => {
  const el = host.value!;
  const app = new App({ width: el.clientWidth, height: el.clientHeight, autoResize: true }).mount(el);
  const dots = Array.from({ length: columns * rows }, () => {
    const dot = Node.create('circle');
    app.scene.add(dot);
    return dot;
  });

  let colors = palette(props.dark);
  let seconds = 0;
  let progress: number = props.variant;
  let width = 0;
  let height = 0;

  function project() {
    ({ width, height } = app.cfg);
    const blend = progress * progress * (3 - 2 * progress);
    const phase = wave.speed * seconds;
    const rotation = torus.speed * seconds;

    const size = Math.min(1.25, Math.sqrt(width / 700));
    const tilt = 0.46 + 0.05 * Math.sin(rotation);
    const roll = -0.21 + 0.12 * Math.sin(rotation * 0.8);
    const tube = 0.26;
    const sinTilt = Math.sin(tilt);
    const cosTilt = Math.cos(tilt);
    const sinRoll = Math.sin(roll);
    const cosRoll = Math.cos(roll);
    // 环心线投影的半高加上管径的一半，旋转到任意角度都能完整显示。
    const span = Math.hypot(sinRoll, cosRoll * sinTilt) + tube;
    const scale = Math.min(width * 0.37, (height * 0.455) / span);

    // 按行从远到近绘制波面，把两条参数轴分别卷成圆环的经线与纬线。
    for (let j = 0; j < rows; j++) {
      const v = j / (rows - 1);
      const cross = (j / rows) * TAU + rotation * 0.7;
      const cosCross = Math.cos(cross);
      const sinCross = Math.sin(cross);
      const radius = 1 + tube * cosCross;
      const altitude = tube * sinCross;
      for (let i = 0; i < columns; i++) {
        const dot = dots[j * columns + i];
        const u = i / (columns - 1);
        const x = (u - 0.5) * (0.72 + v * 0.25);
        const y = 0.46 * (v - 0.5) + 0.157 * Math.sin(9 * u - 3.1 * v - phase) + 0.053 * Math.sin(6 * u + 5 * v - phase * 0.65);

        const angle = (i / columns) * TAU + rotation;
        const ringX = radius * Math.cos(angle);
        const sinAngle = Math.sin(angle);
        const ringZ = radius * sinAngle;
        // 管壁背向观察者的一面隐约可见，前后两层的点阵不会混在一起。
        const normal = cosCross * sinAngle * cosTilt - sinCross * sinTilt;
        const surface = Math.min(1, Math.max(0.13, 0.67 + 1.9 * normal));
        const ringY = ringZ * sinTilt + altitude * cosTilt;
        const depth = ringZ * cosTilt - altitude * sinTilt;
        const px = width * x * (1 - blend) + scale * (ringX * cosRoll - ringY * sinRoll) * blend;
        const py = height * y * (1 - blend) + scale * (ringX * sinRoll + ringY * cosRoll) * blend;
        const near = v * (1 - blend) + (0.5 + 0.38 * depth) * blend;
        const tint = u * (1 - blend) + (0.5 + 0.38 * ringX) * blend;
        const intensity = (0.43 + 0.57 * near) * (1 - (1 - surface) * blend);
        dot.shape.from(width / 2 + px, height / 2 + py, size * (0.9 + 1.15 * near + blend * 0.45));
        dot.attrs.set('fill', colors[Math.round(100 * tint)]).set('opacity', intensity);
      }
    }
  }

  let visible = true;
  let last = 0;
  const playing = () => visible && !document.hidden && !props.paused;
  function syncPlayback() {
    last = 0;
    if (playing()) app.requestRender();
  }

  app.onFrame((time) => {
    const active = playing();
    // 每秒最多投影约 30 次，页面恢复后从原相位继续。
    if (!last) last = time;
    const elapsed = Math.min(0.08, (time - last) / 1000);
    if (active && elapsed >= 1 / 31) {
      last = time;
      seconds += elapsed;
      const step = elapsed / 1.25;
      progress = props.variant ? Math.min(1, progress + step) : Math.max(0, progress - step);
      project();
    } else if (width !== app.cfg.width || height !== app.cfg.height) project();
    return active;
  });

  watch(() => props.paused, syncPlayback);
  watch(
    () => props.variant,
    (next) => {
      if (props.paused) {
        progress = next;
        project();
        app.render();
      }
    },
  );
  watch(
    () => props.dark,
    (dark) => {
      colors = palette(dark);
      project();
      app.render();
    },
  );

  const observer = !('IntersectionObserver' in window)
    ? null
    : new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        syncPlayback();
      });
  observer?.observe(el);
  document.addEventListener('visibilitychange', syncPlayback);
  dispose = () => {
    document.removeEventListener('visibilitychange', syncPlayback);
    observer?.disconnect();
    app.dispose();
  };

  project();
  app.render();
  syncPlayback();
  emit('ready');
});
onBeforeUnmount(() => dispose?.());
</script>

<template>
  <div ref="host" class="particle-scene" role="img" :aria-label="variant === 0 ? '蓝色到薄荷青色的粒子波浪' : '蓝色到薄荷青色的立体粒子圆环'"></div>
</template>

<style scoped>
.particle-scene {
  width: 100%;
  height: 100%;
  overflow: hidden;
  pointer-events: none;
}
</style>
