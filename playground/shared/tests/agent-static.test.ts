// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { renderAgentChartSVG } from '../../agent/src/chart';
import { orderChart, orderTotal } from '../../agent/src/protocol';
import { projectSession } from '../../agent/src/replay';

describe('Agent 无 DOM 的静态图表', () => {
  it.each(['bar', 'line', 'area'] as const)('%s 使用对话图的多系列配色、标记和选区', (mark) => {
    expect(typeof document).toBe('undefined');
    const chart = orderChart('channel', ['周一', '周二', '周三'], mark);
    const svg = renderAgentChartSVG(chart, ['周三', '周二', '周二', '周日']);
    expect(svg).toContain('viewBox="0 0 710 226" role="img"');
    expect(svg).toContain('<title>分渠道订单</title><desc>App、Web（单） · 已选 周二、周三</desc>');
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    if (mark === 'bar') {
      expect(svg.match(/<rect [^>]*fill="#(?:099b87|e59a30)"/g)).toHaveLength(6);
    } else {
      expect(svg.match(/<circle /g)).toHaveLength(6);
      expect(svg.match(/<path [^>]*stroke-width="2.5"/g)).toHaveLength(2);
      expect(svg.includes('fill="#099b8726"')).toBe(mark === 'area');
    }

    const centers = [...svg.matchAll(/<text x="([^"]+)"[^>]*>周.<\/text>/g)].map((match) => Number(match[1]));
    const box = /<rect x="([^"]+)" y="[^"]+" width="([^"]+)"[^>]*fill-opacity="0.1"/.exec(svg)!;
    const left = Number(box[1]);
    const right = left + Number(box[2]);
    expect(centers.map((x) => x > left && x < right)).toEqual([false, true, true]);
    expect(renderAgentChartSVG(chart, [])).not.toMatch(/已选|fill-opacity="0.1"/);
    expect(typeof window).toBe('undefined');
  });

  it('回放非连续订单选区时，SVG 只框住参与合计的日期', () => {
    const chart = orderChart('daily', ['周一', '周二', '周三', '周四'], 'line');
    const [, frame] = projectSession({
      version: 1,
      id: 'test',
      createdAt: 0,
      updatedAt: 1,
      skill: false,
      initial: { answer: '', view: { source: 'daily', chart, selection: [] } },
      events: [{ type: 'select', at: 1, figure: 0, labels: ['周三', '周一', '周四'] }],
    });
    if (frame.view.source === 'diagram') throw new Error('应恢复订单图');
    expect(orderTotal(frame.view)).toBe(78 + 96 + 135);
    const svg = renderAgentChartSVG(frame.view.chart, frame.view.selection);
    expect(svg).toContain('已选 周一、周三、周四');
    const centers = [...svg.matchAll(/<text x="([^"]+)"[^>]*>周.<\/text>/g)].map((match) => Number(match[1]));
    const boxes = [...svg.matchAll(/<rect x="([^"]+)" y="[^"]+" width="([^"]+)"[^>]*fill-opacity="0.1"/g)];
    expect(boxes).toHaveLength(2);
    expect(centers.map((x) => boxes.some(([, left, width]) => x > Number(left) && x < Number(left) + Number(width)))).toEqual([true, false, true, true]);
  });

  it('窄屏按原始类别定位选框，轴上缩写，描述保留全称', () => {
    const labels = ['相同前缀的渠道年度费用对照表去年', '相同前缀的渠道年度费用对照表本年'];
    const svg = renderAgentChartSVG({ title: '费用', unit: '元', mark: 'area', labels, series: [{ name: '渠道', values: [-10, 200] }] }, [labels[1]], true, { width: 230, height: 226 });
    expect(svg).toContain('viewBox="0 0 230 226"');
    expect(svg).toContain('fill="#171717"');
    expect(svg).toContain('已选 ' + labels[1] + '</desc>');
    expect(svg).toContain('>1 相同前缀…</text>');
    expect(svg).toContain('>2 相同前缀…</text>');
    expect(svg).toContain('fill-opacity="0.1" stroke="#49d2bd"');
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  it('标题、系列、单位、选区和轴标签都按 XML 文本转义', () => {
    const label = 'A & <B>';
    const svg = renderAgentChartSVG({ title: '</title><script>"', unit: '<元>', mark: 'bar', labels: [label], series: [{ name: '甲 & 乙', values: [0] }] }, [label]);
    expect(svg).toContain('<title>&lt;/title&gt;&lt;script&gt;&quot;</title>');
    expect(svg).toContain('<desc>甲 &amp; 乙（&lt;元&gt;） · 已选 A &amp; &lt;B&gt;</desc>');
    expect(svg).toContain('>A &amp; &lt;B&gt;</text>');
    expect(svg).not.toContain('<script>');
  });
});
