// 時間一律以台北時間的牆上時鐘字串表示：YYYY-MM-DD HH:mm:ss
const TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;

const taipeiFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

export function taipeiNow(date = new Date()) {
  return taipeiFormatter.format(date);
}

export function isValidTime(value) {
  if (typeof value !== 'string') return false;
  const m = TIME_PATTERN.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
    && dt.getUTCHours() === h && dt.getUTCMinutes() === mi && dt.getUTCSeconds() === s;
}

// 有設定模擬時間時回傳模擬時間，否則回傳台北現在時間
export function createClock(initial = null) {
  let simulated = initial;
  return {
    now: () => simulated ?? taipeiNow(),
    set(value) { simulated = value ?? null; },
    isSimulated: () => simulated !== null,
  };
}
