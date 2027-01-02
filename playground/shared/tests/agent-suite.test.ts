// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

import { suiteExitCode, suiteHash, suiteMetrics, suiteOptions } from '../../../bench/agent-visualization/suite';

it('指纹覆盖共用判分、执行器和表数据，忽略换行符差异', ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), 'rendx-eval-'));
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }));
  const url = pathToFileURL(join(dir, 'sample.ts')).href;
  writeFileSync(join(dir, 'sample.ts'), 'sample\n');
  const helper = join(dir, 'grade.ts');
  writeFileSync(helper, 'grade\r\n');
  const first = suiteHash(url, [1, 2], ['./grade.ts']);
  writeFileSync(helper, 'grade\n');
  expect(suiteHash(url, [1, 2], ['./grade.ts'])).toBe(first);
  expect(suiteHash(url, [2, 1], ['./grade.ts'])).not.toBe(first);
  writeFileSync(helper, 'new grade\n');
  expect(suiteHash(url, [1, 2], ['./grade.ts'])).not.toBe(first);
});

it('空批次、缺少用量或合计超出安全整数时不报告总数，延迟只按已到达的响应计算', () => {
  const usage = { input: 2, output: 1, total: 3 };
  expect(suiteMetrics(0, [], [])).toEqual({ tokens: null, usageReports: 0, p50Ms: null, p95Ms: null });
  expect(suiteMetrics(4, [91, 10, 60], [usage])).toEqual({ tokens: null, usageReports: 1, p50Ms: 60, p95Ms: 91 });
  expect(suiteMetrics(2, [], [{ input: Number.MAX_SAFE_INTEGER, output: 0, total: Number.MAX_SAFE_INTEGER }, usage]).tokens).toBeNull();
});

it('服务地址限定在本机和指定端口，计划、判分失败和执行中断使用不同退出码', () => {
  expect(suiteOptions(['--url', 'http://[::1]:5174/agent/', '--plan'], '/api/test').endpoint.href).toBe('http://[::1]:5174/api/test');
  expect(() => suiteOptions([], 'http://localhost:8888/api/test')).toThrow();
  const suite = 'example';
  expect(suiteExitCode({ suite })).toBe(0);
  expect(suiteExitCode({ suite, groups: [{ attempted: 4, passed: 3 }] })).toBe(1);
  expect(suiteExitCode({ suite, misses: [{}] })).toBe(1);
  expect(suiteExitCode({ suite, misses: [{}], interrupted: true })).toBe(2);
});
