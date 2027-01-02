import { isNumEq } from './math';

const i10 = Math.sqrt(50);
const i5 = Math.sqrt(10);
const i2 = Math.sqrt(2);

// 最小正数之上的十进制步长最小为 1e-323。把步长移到整数范围，
// 避免使用近似倒数时把恰在刻度上的端点舍掉。
const SCALE = 323;

function shift(value: number, power: number) {
  const [digits, exponent] = value.toExponential().split('e');
  return Number(digits + 'e' + (Number(exponent) + power));
}

// 倒数无法表示时，改用正的实际步长。最小步长已经是相邻浮点数之间的距离。
const needsScale = (inc: number) => inc > Number.MIN_VALUE && inc < 1;

function adjacent(start: number, stop: number) {
  const mid = start + (stop - start) / 2;
  return mid === start || mid === stop;
}

export const tickIncrement = (start: number, stop: number, count: number): number => {
  const i = (stop - start) / Math.max(1, Math.floor(count));
  if (i < 1e-308 && stop > start) {
    if (i <= Number.MIN_VALUE) return Number.MIN_VALUE;
    return shift(tickStep(0, shift(stop - start, SCALE), count), -SCALE);
  }
  const p = Math.floor(Math.log10(i));
  const err = i / Math.pow(10, p);
  const e = err >= i10 ? 10 : err >= i5 ? 5 : err >= i2 ? 2 : 1;
  if (p < 0) return -Math.pow(10, -p) / e;
  return e * Math.pow(10, p);
};

export const tickStep = (start: number, end: number, count: number): number => {
  const reverse = start > end;
  if (reverse) [start, end] = [end, start];
  const inc = tickIncrement(start, end, count);
  return (reverse ? -1 : 1) * (inc < 0 ? 1 / -inc : inc);
};

function roundDomain(start: number, stop: number, count: number, force: boolean): [number, number] {
  let previous;
  while (true) {
    const inc = tickIncrement(start, stop, count);
    if (inc === previous || inc === 0 || !Number.isFinite(inc)) return [start, stop];
    if (needsScale(inc)) {
      if (adjacent(start, stop)) return [start, stop];
      const [low, high] = roundDomain(shift(start, SCALE), shift(stop, SCALE), count, force);
      return [Math.min(start, shift(low, -SCALE)), Math.max(stop, shift(high, -SCALE))];
    }
    // 乘除的往返舍入可能跨过端点。取整只能向外扩展。
    start = Math.min(start, inc > 0 ? Math.floor(start / inc) * inc : Math.ceil(start * inc) / inc);
    stop = Math.max(stop, inc > 0 ? Math.ceil(stop / inc) * inc : Math.floor(stop * inc) / inc);
    if (force) {
      const step = inc < 0 ? -1 / inc : inc;
      if (isNumEq(count, (stop - start) / step, 1e-6) || stop + step === stop) return [start, stop];
      stop += step;
    } else {
      previous = inc;
    }
  }
}

export const nice = (start: number, stop: number, count: number): [number, number] => roundDomain(start, stop, count, false);

export const niceForce = (start: number, stop: number, count: number): [number, number] => {
  if (!Number.isSafeInteger(count) || count < 1) return [start, stop];
  return roundDomain(start, stop, count, true);
};

export const tickSpec = (start: number, stop: number, count: number): [number, number, number] => {
  const inc = tickIncrement(start, stop, count);
  let spec: [number, number, number];
  if (needsScale(inc)) {
    const step = shift(inc, SCALE);
    spec = [Math.ceil(shift(start, SCALE) / step), Math.floor(shift(stop, SCALE) / step), inc];
  } else {
    spec = inc > 0 ? [Math.ceil(start / inc), Math.floor(stop / inc), inc] : [Math.ceil(start * -inc), Math.floor(stop * -inc), inc];
  }
  if (spec[1] < spec[0]) return tickSpec(start, stop, count * 2);
  return spec;
};

export const ticks = (start: number, end: number, count: number): number[] => {
  if (count < 1 || !Number.isFinite(count)) return [];
  if (start === end) return [start];
  const reverse = start > end;
  if (reverse) [start, end] = [end, start];
  const [a, b, inc] = tickSpec(start, end, count);
  const tiny = inc > 0 && inc < 1;
  if (tiny && adjacent(start, end)) return reverse ? [end, start] : [start, end];
  const n = b - a + 1;
  const values = new Array(n);
  if (inc < 0) for (let i = 0; i < n; i += 1) values[i] = (a + i) / -inc;
  else if (needsScale(inc)) {
    const step = shift(inc, SCALE);
    for (let i = 0; i < n; i += 1) values[i] = shift((a + i) * step, -SCALE);
  } else for (let i = 0; i < n; i += 1) values[i] = (a + i) * inc;
  // 倍数超过安全整数范围时，多个刻度会舍入到同一读数。保留原始端点。
  if (values[0] < start || (tiny && !Number.isSafeInteger(a))) values[0] = start;
  if (values[n - 1] > end || (tiny && !Number.isSafeInteger(b))) values[n - 1] = end;
  if (reverse) values.reverse();
  if (tiny) return [...new Set(values.filter((v) => v >= start && v <= end))];
  return values;
};
