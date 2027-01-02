// 以单调时钟计算前台时间。另对照系统钟，只检测睡眠或时钟跳变，不保存时间戳。
export function createReadingTimer() {
  let start: number | undefined;
  let wall = 0;
  let elapsed = 0;
  let interrupted = false;

  function stop() {
    if (start === undefined) return;
    const duration = performance.now() - start;
    if (duration < 0 || Math.abs(Date.now() - wall - duration) > 2000) interrupted = true;
    elapsed += Math.max(0, duration);
    start = undefined;
  }
  return {
    start() {
      if (start !== undefined) return;
      start = performance.now();
      wall = Date.now();
    },
    pause() {
      if (start === undefined) return;
      stop();
      interrupted = true;
    },
    finish() {
      if (start === undefined) throw new Error('题目尚未显示或已经暂停。');
      stop();
      return { elapsedMs: Math.round(elapsed), interrupted };
    },
  };
}
