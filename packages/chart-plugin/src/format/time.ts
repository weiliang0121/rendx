const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

const dayOfYear = (date: Date) => {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.floor((date.getTime() - start) / 86_400_000) + 1;
};

/**
 * 时间格式化，**按 UTC 解释**。
 *
 * 支持 d3  tokens 的一个子集：`%Y %y %m %d %e %H %I %M %S %L %b %B %a %A %p %j %%`。
 * 选这个子集的标准是“轴上真的会用到”；时区名、ISO 周这类 tokens 没有实现，拼不出来会原样保留
 * （`%Q` 输出 `%Q`），而不是静默变成空串——占位符写错时应当看得见。
 *
 * 为什么强制 UTC：同一份数据在 CI 与开发机上必须画出同样的标签。本地时区显示属于
 * “用户所在时区”的那一层，应该在拿到时间戳之后自己转换，而不是让标度/格式化去猜。
 */
export function formatTime(value: Date | number, pattern: string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return pattern.replace(/%([%a-zA-Z])/g, (match, token: string) => {
    switch (token) {
      case '%':
        return '%';
      case 'Y':
        return String(date.getUTCFullYear());
      case 'y':
        return pad(date.getUTCFullYear() % 100);
      case 'm':
        return pad(date.getUTCMonth() + 1);
      case 'd':
        return pad(date.getUTCDate());
      case 'e':
        return String(date.getUTCDate()).padStart(2, ' ');
      case 'H':
        return pad(date.getUTCHours());
      case 'I':
        return pad(date.getUTCHours() % 12 || 12);
      case 'M':
        return pad(date.getUTCMinutes());
      case 'S':
        return pad(date.getUTCSeconds());
      case 'L':
        return pad(date.getUTCMilliseconds(), 3);
      case 'b':
        return MONTHS[date.getUTCMonth()].slice(0, 3);
      case 'B':
        return MONTHS[date.getUTCMonth()];
      case 'a':
        return DAYS[date.getUTCDay()].slice(0, 3);
      case 'A':
        return DAYS[date.getUTCDay()];
      case 'p':
        return date.getUTCHours() < 12 ? 'AM' : 'PM';
      case 'j':
        return pad(dayOfYear(date), 3);
      default:
        return match;
    }
  });
}
