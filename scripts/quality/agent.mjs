import { isDeepStrictEqual } from 'node:util';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const positive = (value) => Number.isSafeInteger(value) && value > 0;

function counts(row, keys) {
  check(
    keys.every((key) => Number.isSafeInteger(row?.[key]) && row[key] >= 0),
    '计数缺失或无效',
  );
  return Object.fromEntries(keys.map((key) => [key, row[key]]));
}

function identity({ version, hash, cases }) {
  check(positive(version) && typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash), '缺少版本或指纹');
  check(Array.isArray(cases) && cases.length, '题集为空');
  const ids = cases.map((item) => (typeof item === 'string' ? item : item.id));
  check(ids.every((id) => typeof id === 'string' && id.length) && new Set(ids).size === ids.length, '题号缺失或重复');
  return { version, hash, cases: cases.length };
}

function conversation(report) {
  check(report.dataset?.suite === 'basic' && report.model === 'offline' && report.groups?.length === 1, '应执行基础对话的单组离线评测');
  const suite = identity(report.dataset);
  const { metrics, results } = report.groups[0];
  const turns = new Set();
  for (const { id, turns: count } of report.dataset.cases) {
    check(positive(count) && count <= results.length, '对话轮数无效');
    for (let turn = 1; turn <= count; turn++) turns.add(id + '/' + turn);
  }
  for (const row of results) check(row.round === 1 && row.failure === null && turns.delete(row.id + '/' + row.turn), '对话轮次重复、未通过或不在计划中');
  check(!turns.size && metrics.planned === results.length && metrics.attempted === results.length && metrics.passed === results.length && metrics.completed === suite.cases, '对话未完整执行');
  return { ...suite, passed: results.length };
}

// 只保留可复核的计数、版本与指纹。读者成绩、模型用量、计时与原始输入不进入离线基线。
export function offlineSummary(name, report) {
  if (name === 'reading') {
    check(report.kind === 'self-check' && positive(report.version) && positive(report.tasks) && positive(report.groups) && report.presentations === report.tasks * 3, '缺少读图题序与呈现方式自检');
    return counts(report, ['version', 'groups', 'tasks', 'presentations']);
  }
  if (name === 'annotations') {
    check(report.suite === name && positive(report.samples) && positive(report.comparisons) && report.bySize?.reduce((sum, r) => sum + r.comparisons, 0) === report.comparisons, '布局检查未完整执行');
    const auto = counts(report.auto, ['labels', 'obstructed', 'overlaps', 'overflow', 'external', 'maxExtraTop']);
    check(auto.labels && !auto.obstructed && !auto.overlaps && !auto.overflow, '自动布局存在遮挡、重叠、越界或缺少标注');
    return { samples: report.samples, comparisons: report.comparisons, auto };
  }
  check(report.live === false && report.repeat === 1, '必须使用默认离线模式');
  if (name === 'agent') return conversation(report);

  check(report.suite === name && report.model === null && report.maxRequests === 0, '入口与离线报告不一致');
  check(!report.interrupted, '批次已中断');
  if (name === 'composition' || name === 'analysis') check(report.interrupted === false, '缺少中断状态');
  const suite = identity(report);
  const groups = name === 'binding' ? report.groups : [report];
  if (name === 'binding')
    check(
      isDeepStrictEqual(
        groups?.map((group) => group.variant),
        ['original', 'renamed'],
      ),
      '字段绑定必须对照两套字段 ID',
    );
  const levels = new Map();
  for (const item of report.cases) {
    if (typeof item === 'string') continue;
    check(typeof item.level === 'string' && item.level.length, '缺少题目分级');
    levels.set(item.level, (levels.get(item.level) ?? 0) + 1);
  }
  const expected = [...levels].map(([level, attempted]) => ({ level, attempted, passed: attempted }));
  for (const group of groups) {
    check(group.attempted === suite.cases && group.passed === suite.cases && Array.isArray(group.misses) && !group.misses.length, '存在漏跑或未通过的题目');
    if (levels.size || group.levels) check(isDeepStrictEqual(group.levels, expected) && expected.reduce((n, row) => n + row.attempted, 0) === suite.cases, '分级统计与实际题数不符');
  }
  const summary = { ...suite, passed: groups.reduce((sum, group) => sum + group.passed, 0) };
  if (name === 'hourly' || name === 'patterns') {
    check(typeof report.dataVersion === 'string' && report.dataVersion.length > 0, '缺少冷库数据版本');
    summary.dataVersion = report.dataVersion;
  }
  if (['analysis', 'composition', 'relation', 'hourly', 'patterns'].includes(name)) {
    check(positive(report.chains) && report.chains <= suite.cases, '追问链数无效');
    summary.chains = report.chains;
  }
  if (['analysis', 'composition', 'relation'].includes(name)) {
    check(Array.isArray(report.batches), '缺少批次统计');
    const [batch] = report.batches;
    check(report.batches.length === 1 && batch.round === 1 && batch.attempted === suite.cases && batch.passed === suite.cases && (name !== 'analysis' || batch.passedChains === report.chains), '批次统计不完整');
  }
  if (name === 'density') {
    const modes = new Set(report.widths.flatMap((width) => report.modes.map((mode) => width + '/' + mode)));
    check(modes.size && modes.size === report.byMode?.length, '标注模式或宽度缺少检查');
    summary.layouts = {};
    for (const row of report.byMode) {
      const key = row.width + '/' + row.mode;
      check(positive(row.width) && ['compact', 'adaptive', 'expanded'].includes(row.mode) && modes.delete(key) && row.checked === suite.cases, '标注模式或宽度重复或未完成');
      summary.layouts[key] = counts(row, ['labels', 'steps', 'lenses', 'tooFew', 'tooMany']);
    }
  }
  return summary;
}

// 新增与删除入口也要可见。失败时指出具体变化，避免把全份报告写进 CI 日志。
export function changedFields(expected, actual, path = '') {
  if (isDeepStrictEqual(expected, actual)) return [];
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object' || Array.isArray(expected) !== Array.isArray(actual)) return [path];
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  return [...keys].flatMap((key) => changedFields(expected[key], actual[key], path ? path + '.' + key : key));
}
