

/**
 * China Standard Time (UTC+8) helper
 */
export function getChinaDateTime(d: Date = new Date()): {
  year: number;
  month: number;
  date: number;
  day: number; // 0: Sunday, 6: Saturday
  hour: number;
  minute: number;
  second: number;
  totalMinutes: number;
  dateStr: string;
  timeStr: string;
} {
  const chinaDate = new Date(d.getTime() + 3600000 * 8);
  const year = chinaDate.getUTCFullYear();
  const month = chinaDate.getUTCMonth() + 1;
  const date = chinaDate.getUTCDate();
  const day = chinaDate.getUTCDay();
  const hour = chinaDate.getUTCHours();
  const minute = chinaDate.getUTCMinutes();
  const second = chinaDate.getUTCSeconds();
  const totalMinutes = hour * 60 + minute;
  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  return { year, month, date, day, hour, minute, second, totalMinutes, dateStr, timeStr };
}

/**
 * Check if the current time falls within official A-share continuous auction trading hours:
 * Monday to Friday:
 * Morning:   09:30 - 11:30
 * Afternoon: 13:00 - 15:00
 */
export function isAsharesTradingTime(d: Date = new Date()): boolean {
  const c = getChinaDateTime(d);
  // Weekends are closed
  if (c.day === 0 || c.day === 6) return false;

  // Morning: 09:30:00 - 11:30:00 (570m to 690m)
  const isMorning = c.totalMinutes >= 570 && (c.totalMinutes < 690 || (c.totalMinutes === 690 && c.second === 0));
  // Afternoon: 13:00:00 - 15:00:00 (780m to 900m)
  const isAfternoon = c.totalMinutes >= 780 && (c.totalMinutes < 900 || (c.totalMinutes === 900 && c.second === 0));

  return isMorning || isAfternoon;
}

