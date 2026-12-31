import { Resources, Runner } from '@weiliang0121/capix-runtime';
import { Scene } from '@weiliang0121/capix-structure';

// projectSession 已校验会话和视图，CAPiX 原样传递每帧和最终摘要。
const preserve = (value) => value;

export async function replayWithCapix(session, projectSession, receive) {
  const steps = [];
  let received = 0;
  let deliveryFailure;
  const scene = new Scene({
    output: { delta: preserve, result: preserve },
    run(work) {
      const frames = projectSession(work.input);
      if (!Array.isArray(frames)) throw new TypeError('projectSession must return an array of replay frames');
      for (const { step } of frames) {
        if (!Number.isSafeInteger(step) || step <= (steps.at(-1) ?? -1)) throw new RangeError('Replay steps must be strictly increasing nonnegative integers');
        steps.push(step);
      }
      for (const frame of frames) {
        work.output.emit(frame);
        // CAPiX 隔离订阅端异常，宿主接收失败时也要让本次重放失败。
        if (deliveryFailure) throw deliveryFailure.error;
      }
      return { count: steps.length, lastStep: steps.at(-1) ?? null };
    },
  });
  const runner = new Runner(scene, new Resources()).build();
  const unsubscribe = runner.output.subscribe({
    receive(event) {
      if (event.kind !== 'delta') return;
      if (event.delta.step !== steps[received]) throw new Error('CAPiX delivered a replay frame out of order');
      const returned = receive(event.delta);
      if (typeof returned?.then === 'function') return returned;
      received++;
    },
    failed(error) {
      deliveryFailure = { error };
    },
  });
  try {
    const result = await runner.run(session);
    if (received !== result.count) throw new Error('CAPiX replay output is incomplete');
    return result;
  } finally {
    unsubscribe();
  }
}
