import type { InteractionManager } from '../interaction';

/** 程序触发的手势或合成事件可能没有 pointerId，只有两个明确的 ID 不同才跳过。 */
export function matchesPointer(id: number | undefined, event?: Event): boolean {
  return id === undefined || !event || !('pointerId' in event) || event.pointerId === undefined || event.pointerId === id;
}

export interface PointerEndHandlers {
  /** 读取当前手势的发起指针。没有活动手势时回调应当安全地返回。 */
  pointerId(): number | undefined;
  end(): void;
  cancel(): void;
}

/** 在窗口接收松手与取消事件。窗口失焦或当前插件被抢占时取消手势。返回解除监听的函数。 */
export function bindPointerEnd(interaction: InteractionManager, owner: string, handlers: PointerEndHandlers): () => void {
  const onEnd = (event: Event) => {
    if (matchesPointer(handlers.pointerId(), event)) handlers.end();
  };
  const onCancel = (event: Event) => {
    if (matchesPointer(handlers.pointerId(), event)) handlers.cancel();
  };
  const onPreempted = ({ channel, preempted }: { channel: string; preempted: string }) => {
    if (channel === 'pointer-exclusive' && preempted === owner) handlers.cancel();
  };
  const target = typeof window === 'undefined' ? undefined : window;
  interaction.events.on('interaction:preempted', onPreempted);
  target?.addEventListener('pointerup', onEnd);
  target?.addEventListener('pointercancel', onCancel);
  target?.addEventListener('blur', onCancel);
  return () => {
    interaction.events.off('interaction:preempted', onPreempted);
    target?.removeEventListener('pointerup', onEnd);
    target?.removeEventListener('pointercancel', onCancel);
    target?.removeEventListener('blur', onCancel);
  };
}
