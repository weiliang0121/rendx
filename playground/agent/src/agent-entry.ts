const analysis = new URL(document.baseURI).searchParams.get('mode') === 'analysis';
const links = document.querySelectorAll('.agent-modes a');
links[analysis ? 0 : 1].setAttribute('aria-current', 'page');
const menu = document.querySelector<HTMLDetailsElement>('.agent-more')!;
document.addEventListener('click', (e) => {
  if (!menu.contains(e.target as Node)) menu.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu.open) {
    menu.open = false;
    menu.querySelector('summary')!.focus();
  }
});
const ready = analysis ? import('./analysis-page') : import('./main');
void ready.finally(() => document.body.classList.remove('agent-loading'));
