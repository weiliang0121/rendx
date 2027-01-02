const GRID = { columns: 96, rows: 28 };

/** 两个请求共用同一组圆节点，速度按每秒转过的弧度给出。 */
export const particles = [
  { shape: 'wave', ...GRID, speed: 1.05 },
  { shape: 'torus', ...GRID, speed: 0.42 },
] as const;
