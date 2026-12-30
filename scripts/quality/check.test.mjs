import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';

import { browserReport } from './browser-report.mjs';
import { check } from './check.mjs';

test('兼容性失败后仍保留体积和性能结果，异常退出优先标记为执行错误', () => {
  for (const [api, size, expected] of [
    [0, 0, 0],
    [1, 0, 1],
    [1, null, 2],
  ]) {
    const reports = [];
    const result = check(
      'root',
      (name, root) => {
        assert.equal(root, 'root');
        return { status: { api, size, perf: 0 }[name], stdout: name + ' 结果', signal: name === 'size' && size === null ? 'SIGTERM' : null };
      },
      (text) => reports.push(text),
    );
    assert.equal(result, expected);
    assert.equal(reports.length, 3);
    assert.match(reports[2], /perf 结果/);
    if (size === null) assert.match(reports[1], /SIGTERM/);
  }
});

test('无法解析对照提交和相互冲突的参数均中止检查', () => {
  for (const args of [
    ['--ref', 'not a git ref'],
    ['--ref', 'HEAD', '--base', '.'],
  ]) {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'check.mjs'), ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /无法准备对照版本/);
  }
});

test('浏览器摘要区分跳过和失败，并标明测试文件', () => {
  const report = {
    numTotalTests: 3,
    numPassedTests: 1,
    numPendingTests: 1,
    numFailedTests: 1,
    numTodoTests: 0,
    testResults: [{ name: 'pixel/demo.ts', assertionResults: ['passed', 'failed', 'skipped'].map((status) => ({ status, fullName: '示例' })) }],
  };
  const summary = browserReport('webkit', report);
  assert.match(summary, /webkit/);
  assert.match(summary, /1 通过，1 失败，1 跳过/);
  assert.match(summary, /failed · demo.ts · 示例/);
  assert.match(summary, /skipped · demo.ts · 示例/);
  assert.doesNotMatch(summary, /passed ·/);
  assert.throws(() => browserReport('webkit', { ...report, numTotalTests: 0 }));
});
