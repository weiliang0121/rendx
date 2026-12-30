import type { InteractionManager } from '../interaction';

/** 单指手势忽略浏览器标记的次触点，鼠标、笔和缺少标记的合成事件不受影响。 */
export function isSecondaryTouch(event?: Event): boolean {
  const pointer = event as PointerEvent | undefined;
  return pointer?.pointerType === 'touch' && pointer.isPrimary === false;
}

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

/** 在窗口接收松手与取消事件。捕获丢失、失焦、页面隐藏或插件被抢占时取消手势。 */
export function bindPointerEnd(interaction: InteractionManager, owner: string, handlers: PointerEndHandlers): () => void {
  const accepts = (event: Event) => {
    const id = handlers.pointerId();
    return id === undefined ? !isSecondaryTouch(event) : matchesPointer(id, event);
  };
  const onEnd = (event: Event) => {
    if (accepts(event)) handlers.end();
  };
  const onCancel = (event: Event) => {
    if (accepts(event)) handlers.cancel();
  };
  const onLostCapture = (event: PointerEvent) => {
    // 正常松手和取消后浏览器也会隐式释放捕获，不应再取消一次。
    const id = handlers.pointerId();
    if (id !== undefined && id === event.pointerId) handlers.cancel();
  };
  const onVisibility = () => {
    if (target?.document.hidden) handlers.cancel();
  };
  const onPreempted = ({ channel, preempted }: { channel: string; preempted: string }) => {
    if (channel === 'pointer-exclusive' && preempted === owner) handlers.cancel();
  };
  const target = typeof window === 'undefined' ? undefined : window;
  interaction.events.on('interaction:preempted', onPreempted);
  target?.addEventListener('pointerup', onEnd, true);
  target?.addEventListener('pointercancel', onCancel, true);
  target?.addEventListener('lostpointercapture', onLostCapture, true);
  target?.addEventListener('blur', onCancel);
  target?.addEventListener('pagehide', onCancel);
  target?.document.addEventListener('visibilitychange', onVisibility);
  return () => {
    interaction.events.off('interaction:preempted', onPreempted);
    target?.removeEventListener('pointerup', onEnd, true);
    target?.removeEventListener('pointercancel', onCancel, true);
    target?.removeEventListener('lostpointercapture', onLostCapture, true);
    target?.removeEventListener('blur', onCancel);
    target?.removeEventListener('pagehide', onCancel);
    target?.document.removeEventListener('visibilitychange', onVisibility);
  };
}
