import { isTurnId } from './live-transport';
import { orders } from './protocol';

import type { LiveTurn } from './live-transport';

// 固定订单和事件顺序由本地代码提供，示例内容变化时须升级存储键。
const KEY = 'rendx:agent:live:v1';
const LAST_SEQ = orders.length + 2; // 每日一条，另有补报和 done。
const PHASES = ['running', 'paused', 'done', 'cancelled', 'expired', 'failed'] as const;

export interface LiveProgress extends Pick<LiveTurn, 'id' | 'source' | 'startedAt'> {
  phase: (typeof PHASES)[number];
  seq: number;
}

export function readProgress(): LiveProgress | undefined {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw || raw.length > 256) return;
    const saved: LiveProgress = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || Object.keys(saved).length !== 5) return;
    const { id, source, startedAt, phase, seq } = saved;
    if (!isTurnId(id) || !PHASES.includes(phase)) return;
    if (source !== '浏览器模拟' && !(source === 'CAPiX' && import.meta.env.DEV)) return;
    if (phase === 'expired' && source !== 'CAPiX') return;
    if (!Number.isSafeInteger(startedAt) || startedAt <= 0 || startedAt > Date.now()) return;
    if (!Number.isSafeInteger(seq) || seq < 0 || seq > LAST_SEQ || (phase === 'done') !== (seq === LAST_SEQ)) return;
    return saved;
  } catch {
    // 存储被禁用或记录损坏时仍可演示。
  }
}

export function saveProgress(progress?: LiveProgress) {
  try {
    if (progress) {
      window.sessionStorage.setItem(KEY, JSON.stringify(progress));
      return;
    }
  } catch {
    // 写入失败时尽量清除旧游标，避免恢复已取消的轮次。
  }
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // sessionStorage 属性本身也可能不可访问。
  }
}
