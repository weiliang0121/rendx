import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

export function browserReport(browser, report) {
  if (!['chromium', 'firefox', 'webkit'].includes(browser) || !report.numTotalTests || !report.testResults.length) throw new Error('缺少有效的浏览器像素结果');
  const rows = [`### ${browser} · 像素测试`, '', `${report.testResults.length} 个文件，${report.numPassedTests} 通过，${report.numFailedTests} 失败，${report.numPendingTests} 跳过，${report.numTodoTests} 待实现。`, ''];
  for (const file of report.testResults) {
    const tests = file.assertionResults.filter((test) => test.status !== 'passed');
    if (file.status === 'failed' && !tests.length) rows.push(`    failed · ${basename(file.name)}`);
    for (const test of tests) rows.push(`    ${test.status} · ${basename(file.name)} · ${test.fullName.replace(/[\r\n]+/g, ' ')}`);
  }
  return rows.join('\n');
}

if (import.meta.main) {
  const [browser, file] = process.argv.slice(2);
  const report = JSON.parse(readFileSync(file, 'utf8'));
  console.log(browserReport(browser, report));
  if (!report.success || !report.numPassedTests) process.exitCode = 1;
}
