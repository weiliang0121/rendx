// 仅加载当前阅读任务使用的计算和图形。
const view = new URL(document.baseURI).searchParams.get('view');
if (view === 'relation') void import('./relation-page');
else if (view === 'composition') void import('./composition-page');
else void import('./insight-page');
