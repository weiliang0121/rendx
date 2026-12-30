import { mountThemeToggle } from './theme';

/**
 * 入口页的脚本：这一页是纯静态 HTML，没有用例页那套 shell，
 * 所以只有一件事要做——把明暗切换按钮挂到顶栏末尾（和 basic/、chart/ 的位置一致）。
 *
 * 首帧的明暗不在这里定：`public/theme-boot.js` 在 <head> 里已经同步跑完了。
 */
mountThemeToggle(document.querySelector('.topbar-end'));
