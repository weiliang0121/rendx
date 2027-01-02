// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { evaluateLevelSuite } from '../../../bench/agent-visualization/level-suite';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('按题目首次出现顺序合并各轮分级，耗时覆盖请求与宿主判分，422 也计用量', async () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const usage = { input: 4, output: 1, total: 5 };
  const delays = [30, 20, 10, 40];
  vi.stubGlobal('fetch', async () => {
    const delay = delays.shift()!;
    now += delay;
    return Response.json({ model: 'example', usage }, { status: delay > 20 ? 422 : 200 });
  });
  const offline = vi.fn();
  const report = await evaluateLevelSuite(['--live', '--repeat', '2'], {
    suite: 'example',
    source: import.meta.url,
    version: 1,
    path: '/example',
    tasks: [
      { id: 'one', question: '显示人数。', level: 'mark' },
      { id: 'two', question: '说明原因。', level: 'boundary' },
    ],
    schema: {
      datasetId: 'example',
      version: 'v1',
      fields: [
        { id: 'day', name: '日期', type: 'time' },
        { id: 'count', name: '人数', type: 'number' },
      ],
    },
    level: (task) => task.level,
    offline,
    grade: (_, body) => {
      now += 7;
      return body === null ? 'invalid-plan' : null;
    },
  });
  expect(offline).not.toHaveBeenCalled();
  expect(report).toMatchObject({
    attempted: 4,
    passed: 2,
    levels: [
      { level: 'mark', attempted: 2, passed: 1 },
      { level: 'boundary', attempted: 2, passed: 1 },
    ],
    failures: { 'invalid-plan': 2 },
    misses: [
      { round: 1, id: 'one', failure: 'invalid-plan' },
      { round: 2, id: 'two', failure: 'invalid-plan' },
    ],
    usageReports: 4,
    tokens: { input: 16, output: 4, total: 20 },
    p50Ms: 27,
    p95Ms: 47,
  });
});
