export function saveSvg(svg: string, title: string) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = title + '.svg';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
