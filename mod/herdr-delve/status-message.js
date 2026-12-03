export function statusErrorText(message) {
  if (typeof message !== 'string' || !message) return '';
  if (message.startsWith('內容表無法載入：')) return message.replace(/[\r\n]+/g, ' ');

  const paths = [...message.matchAll(/(?:^|[\\/])((?:save|records)\.json(?:\.bak|l)?)/g)];
  const files = [...new Set(paths.map(([, name]) => name))];
  const filename = files.join('、') || 'save.json';
  const writing = message.includes('存檔無法寫入');
  const readOnly = /目前唯讀|目前為唯讀/.test(message);
  const reason = /Permission denied|os error 13/i.test(message) ? '權限不足'
    : /stale snapshot|compare.?and.?swap|\bCAS\b/i.test(message) ? '存檔已變更'
      : /unexpected token|SyntaxError|JSON/i.test(message) ? '格式錯誤'
        : /較新版規則|版本不相容/.test(message) ? '版本不相容'
          : /native|I\/O|讀取失敗/i.test(message) ? 'I/O 失敗'
            : readOnly ? '唯讀' : writing ? '寫入失敗' : '讀取失敗';
  const operation = readOnly ? '存檔唯讀' : writing ? '存檔寫入失敗' : '存檔讀取失敗';
  return `${operation}：${filename}・${reason}`;
}
