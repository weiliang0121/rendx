interface TableSource<Sample> {
  samples: readonly Sample[];
  local: (text: string) => Sample;
  load: (sample: Sample) => void;
  prompt: { cancel(): void; question: HTMLInputElement | HTMLTextAreaElement };
}

// 关系与构成页共用换表流程。解析、计算和预绘成功后，才能替换下拉框中唯一的本地表。
export function mountTableSource<T extends { id: string; title: string }>({ samples, local, load, prompt }: TableSource<T>) {
  const get = (id: string) => document.getElementById(id)!;
  const dataset = get('dataset') as HTMLSelectElement;
  const editor = get('import-table') as HTMLFormElement;
  const input = get('source') as HTMLTextAreaElement;
  const choices = new Map(samples.map((sample) => [sample.id, sample]));
  let active = choices.get(new URL(document.baseURI).searchParams.get('dataset') ?? '') ?? samples[0];

  function edit(open: boolean) {
    editor.hidden = !open;
    get('paste').setAttribute('aria-expanded', String(open));
    get('error').textContent = '';
    if (open) {
      prompt.cancel();
      input.focus();
    } else input.value = '';
  }

  function select(next: T) {
    prompt.cancel();
    load(next);
    if (!choices.has(next.id)) dataset.add(new Option(next.title, next.id));
    choices.set(next.id, next);
    active = next;
    dataset.value = next.id;
    prompt.question.value = '';
    edit(false);
  }

  get('paste').onclick = () => edit(Boolean(editor.hidden));
  get('discard').onclick = () => edit(false);
  editor.onsubmit = (event) => {
    event.preventDefault();
    try {
      select(local(input.value));
    } catch (error) {
      get('error').textContent = (error as Error).message;
    }
  };
  dataset.onchange = () => {
    try {
      select(choices.get(dataset.value)!);
    } catch (error) {
      dataset.value = active.id;
      get('feedback').textContent = (error as Error).message;
    }
  };
  for (const { title, id } of samples) dataset.add(new Option(title, id));
  select(active);
}
