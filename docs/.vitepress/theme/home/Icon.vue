<script setup lang="ts">
const paths = {
  wave: 'M2 12c3-15 6 15 10 0s7 15 10 0M2 17c3-15 6 15 10 0s7 15 10 0',
  chart: 'M3 3v17h18M6.5 14l4-5 4 3 6-8',
  nodes: 'M10 2.5h4v4h-4zM3 17.5h5v4H3zM16 17.5h5v4h-5zM12 7v5M5.5 17v-5h13v5',
  check: 'm5 12 4.5 4.5L19 7',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4v16l12-8z',
  replay: 'M3.5 10a8.5 8.5 0 1 1 1.2 6.8M3.5 4v6h6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  up: 'M12 20V4m-7 7 7-7 7 7',
  out: 'M5 19 19 5M6 5h13v13',
  copy: 'M8.5 10a1.5 1.5 0 0 1 1.5-1.5h9.5A1.5 1.5 0 0 1 21 10v9.5a1.5 1.5 0 0 1-1.5 1.5H10a1.5 1.5 0 0 1-1.5-1.5zM4.5 15.5A1.5 1.5 0 0 1 3 14V4.5A1.5 1.5 0 0 1 4.5 3H14a1.5 1.5 0 0 1 1.5 1.5',
  close: 'm6 6 12 12M6 18 18 6',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  more: 'm9 5 7 7-7 7',
  book: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
  box: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10',
  prompt: 'm4 6 6 6-6 6M13 18h7',
};
defineProps<{ name: keyof typeof paths }>();
</script>

<template>
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" width="18" height="18"><path :d="paths[name]" /></svg>
</template>
