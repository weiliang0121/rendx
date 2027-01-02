import { MAX_PROMPT } from './protocol';
import { getModel } from './transport';

// 控件一旦切换，取消尚未完成的请求。即使底层服务迟到也不能覆盖本地视图。
export function mountBindingPrompt<T>(suggest: (text: string, signal: AbortSignal) => Promise<{ plan: T } | { question: string }>, apply: (plan: T) => void, pending: string, success: string | (() => string)) {
  const get = (id: string) => document.getElementById(id)!;
  const question = get('question') as HTMLInputElement;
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
  stop.onclick = () => cancel('已停止，图表保持不变。');
  modelForm.onsubmit = async (event) => {
    event.preventDefault();
    const text = question.value.trim();
    if (!text || controller) return;
    const request = new AbortController();
    controller = request;
    send.hidden = true;
    stop.hidden = false;
    feedback.textContent = pending;
    try {
      const result = await suggest(text, request.signal);
      if (controller !== request) return;
      if ('question' in result) return complete(result.question);
      apply(result.plan);
      complete(typeof success === 'string' ? success : success());
    } catch (error) {
      if (controller === request) complete(error instanceof Error ? error.message : '绑定失败，原图已保留。');
    }
  };

  void getModel().then((model) => {
    state.dataset.ready = String(!!model);
    if (model) {
      state.textContent = model;
      modelForm.hidden = false;
    }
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
  return { question, cancel, suggestions };
}
