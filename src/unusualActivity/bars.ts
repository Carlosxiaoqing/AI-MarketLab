import type { RawBar } from "./engine";

export class ProviderError extends Error {}

type CompactBars = { timestamp: number[]; close: number[] };

/** Convert QuantDash compact daily klines to engine bars. Dates use Asia/Shanghai (UTC+8). */
export function unpackBars(data: CompactBars): RawBar[] {
  if (!Array.isArray(data?.timestamp) || !Array.isArray(data?.close)
    || data.timestamp.length !== data.close.length) {
    throw new ProviderError("行情服务返回了无法识别的日线数据");
  }
  return data.timestamp.map((timestamp, i) => {
    // SDK uses Asia/Shanghai for all SH/SZ/BJ symbols. UTC+8 is fixed in
    // this recent daily-bar window; avoid a per-row Intl formatter.
    const day = new Date(Number(timestamp) + 8 * 3600_000);
    if (!Number.isFinite(day.getTime())) throw new ProviderError("行情日期无效");
    return { trade_date: day.toISOString().slice(0, 10), close: data.close[i] };
  });
}
