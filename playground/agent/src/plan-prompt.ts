import { MAX_PROMPT } from './protocol';
import { getModel } from './transport';

interface PlanPrompt<T> {
  request(text: string, signal: AbortSignal): Promise<{ plan: T } | { question: string }>;
  apply(plan: T, text: string): void;
  pending: string;
  success?: string | (() => string);
  stopped?: string;
}

// 请求、澄清和取消共用一套状态。只有页面成功应用了计划，才能显示成功提示。
export function mountPlanPrompt<T>({ request, apply, pending, success = '', stopped = '已停止，图表保持不变。' }: PlanPrompt<T>) {
  const get = (id: string) => document.getElementById(id)!;
  const question = get('question') as HTMLInputElement | HTMLTextAreaElement;
  const feedback = get('feedback');
  // pagehide 期间 iframe 可能已经脱离文档，取消时仍然操作最初挂载的控件。
  const send = get('send');
  const stop = get('cancel');
  const state = get('model');
  const modelForm = get('model-form') as HTMLFormElement;
  let controller: AbortController | undefined;
  function complete(status: string) {
    controller = undefined;
    send.hidden = false;
    stop.hidden = true;
    feedback.textContent = status;
  }

  function cancel(status = '') {
    controller?.abort();
    complete(status);
  }

  question.maxLength = MAX_PROMPT;
  question.oninput = () => cancel();
  stop.onclick = () => cancel(stopped);
  window.addEventListener('pagehide', () => cancel());
  modelForm.onsubmit = async (event) => {
    event.preventDefault();
    const text = question.value.trim();
    if (!text || controller) return;
    const active = new AbortController();
    controller = active;
    send.hidden = true;
    stop.hidden = false;
    feedback.textContent = pending;
    try {
      const result = await request(text, active.signal);
      if (controller !== active) return;
      if ('question' in result) return complete(result.question);
      apply(result.plan, text);
      complete(typeof success === 'string' ? success : success());
    } catch (error) {
      // 父窗口传来的 Error 不一定是当前窗口的 Error 实例。
      if (controller === active) complete(error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : '解读失败，原图已保留。');
    }
  };

  const ready = getModel().then((model) => {
    state.dataset.ready = String(!!model);
    state.textContent = model ?? '本地模式';
    modelForm.hidden = !model;
    return model;
  });

  function suggestions(prompts: readonly string[]) {
    get('suggestions').replaceChildren(
      ...prompts.map((text) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        button.onclick = () => {
          cancel();
          question.value = text;
          question.focus();
        };
        return button;
      }),
    );
  }
  return { question, cancel, suggestions, ready };
}
