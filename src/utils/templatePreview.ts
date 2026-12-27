import type { Bar } from "../services/research";

type Value = number | null;
type Curve = { name: string; values: Value[]; style?: "bar" | "area" };
export type Preview = {
  curves: Curve[];
  note: string;
  unit?: string;
  baseline?: number;
  decimals?: number;
  detail?: string[];
  bins?: string[];
};

function rolling(data: number[], size: number, reduce = mean): Value[] {
  return data.map((_, i) => i + 1 < size ? null : reduce(data.slice(i + 1 - size, i + 1)));
}

function mean(values: number[]) {
  return values.reduce((sum, x) => sum + x, 0) / values.length;
}

function ema(values: number[], span: number) {
  const alpha = 2 / (span + 1);
  let previous = values[0];
  return values.map(x => previous += alpha * (x - previous));
}

function distribution(changes: number[]): Preview {
  const n = changes.length;
  const min = Math.min(...changes), max = Math.max(...changes);
  const count = min === max ? 1 : Math.min(9, Math.ceil(Math.sqrt(n)));
  const step = (max - min) / count;
  const counts = Array<number>(count).fill(0);
  for (const x of changes) {
    const i = step === 0 ? 0 : Math.min(count - 1, Math.floor((x - min) / step));
    counts[i]++;
  }
  const bins = counts.map((_, i) => !step ? min.toFixed(2) + "%" :
    "[" + (min + i * step).toFixed(2) + "%, " + (min + (i + 1) * step).toFixed(2) + "%" +
      (i === count - 1 ? "]" : ")"));
  return {
    curves: [{ name: "频数", values: counts, style: "bar" }],
    unit: " 次", decimals: 0, baseline: 0, bins,
    note: n + " 个单期收益 · 平均 " + mean(changes).toFixed(2) + "% · 首期无前收",
  };
}

// Match Studio's pandas expressions and research.ts on chronologically ordered rows.
// Null denotes a missing warm-up observation; never draw it as zero.
export function calculatePreview(id: string, rows: Bar[], days = 20): Preview | null {
  const close = rows.map(row => row.close);
  if (!close.length || !close.every(Number.isFinite)) return null;
  switch (id) {
    case "average":
    case "crossover": {
      const fast = rolling(close, 5);
      const slow = rolling(close, days);
      return {
        curves: [{ name: "收盘", values: close }, { name: "MA5", values: fast }, { name: "MA" + days, values: slow }],
        note: "均线从第 5 期和第 " + days + " 期开始，前期留空。",
        detail: slow.map((v, i) => {
          if (v == null || slow[i-1] == null) return "";
          if (fast[i]! > v && fast[i-1]! <= slow[i-1]!) return "上穿";
          if (fast[i]! < v && fast[i-1]! >= slow[i-1]!) return "下穿";
          return "";
        }),
      };
    }
    case "drawdown":
    case "risk": {
      let peak = -Infinity;
      const peaks = close.map(x => peak = Math.max(peak, x));
      const values = close.map((x, i) => peaks[i] === 0 ? null : 100 * (x / peaks[i] - 1));
      const low = Math.min(...values.filter((v): v is number => v != null));
      return {
        curves: [{ name: "回撤", values, style: "area" }], unit: "%", baseline: 0,
        note: Number.isFinite(low) ? "最大回撤 " + low.toFixed(2) + "% · 从此前最高收盘价计算" : "暂无有效高点",
        detail: peaks.map((p, i) => "高点 " + p.toFixed(2) + " · 收盘 " + close[i].toFixed(2)),
      };
    }
    case "volume":
    case "surge": {
      const volume = rows.map(row => row.volume);
      if (!volume.every(Number.isFinite)) return null;
      const averages = rolling(volume, 5);
      const values = volume.map((v, i) => averages[i-1] ? v / averages[i-1]! : null);
      return {
        curves: [{ name: "量比", values, style: "bar" }], unit: " 倍", baseline: 1,
        note: "当期成交量 ÷ 前五期均量 · 第 6 期起可计算",
        detail: volume.map((v, i) => "量 " + v.toLocaleString("zh-CN") +
          (averages[i-1] != null ? " · 均量 " + averages[i-1]!.toFixed(0) : "")),
      };
    }
    case "returns": {
      if (close.length < 2 || close.slice(0, -1).includes(0)) return null;
      return distribution(close.slice(1).map((x, i) => (x / close[i] - 1) * 100));
    }
    case "strategy": {
      const averages = rolling(close, 5);
      const held = close.map((_, i) => averages[i-1] != null && close[i-1] > averages[i-1]!);
      let nav = 1;
      const values = close.map((x, i) => nav *= held[i] ? x / close[i-1] : 1);
      return {
        curves: [{ name: "策略净值", values }], decimals: 4, baseline: 1,
        note: "前收高于 MA5 时计入本期收益 · 未扣费用",
        detail: held.map(flag => flag ? "计入收益" : "空仓"),
      };
    }
    case "MACD": {
      const fast = ema(close, 12), slow = ema(close, 26);
      const dif = fast.map((x, i) => x - slow[i]), dea = ema(dif, 9);
      return {
        curves: [{ name: "DIF", values: dif }, { name: "DEA", values: dea },
          { name: "MACD", values: dif.map((x, i) => 2 * (x - dea[i])), style: "bar" }],
        baseline: 0, note: "指数均线 12 / 26 · 信号线 9 期",
      };
    }
    case "KDJ": {
      const low = rolling(rows.map(r => r.low), 9, x => Math.min(...x));
      const high = rolling(rows.map(r => r.high), 9, x => Math.max(...x));
      let k = 50, d = 50;
      const points = close.map((x, i) => {
        const a = low[i], b = high[i];
        if (a == null || b == null) return [null, null, null];
        const rsv = a === b ? 50 : (x - a) * 100 / (b - a);
        k = (2 * k + rsv) / 3;
        d = (2 * d + k) / 3;
        return [k, d, 3*k - 2*d];
      });
      return {
        curves: ["K","D","J"].map((name, i) => ({ name, values: points.map(p => p[i]) })),
        note: "前 8 期预热 · K、D 初始值均为 50",
      };
    }
    case "RSI": {
      const values = rolling(close.slice(1).map((x, i) => x - close[i]), 14, changes => {
        const total = mean(changes.map(Math.abs));
        return total ? 100 * mean(changes.map(x => Math.max(x, 0))) / total : 50;
      });
      return {
        curves: [{ name: "RSI", values: [null, ...values] }],
        note: "14 期相对强弱指数 · 平盘窗口取 50", baseline: 50,
      };
    }
    case "BOLL": {
      const mid = rolling(close, 20);
      const band = rolling(close, 20, prices => {
        const m = mean(prices);
        return 2 * Math.sqrt(mean(prices.map(x => (x - m) ** 2)));
      });
      return {
        curves: ["中轨","上轨","下轨"].map((name, i) => ({
          name, values: mid.map((v, j) => v == null ? null : v + [0,1,-1][i] * band[j]!),
        })),
        note: "20 期均线 ± 2 倍总体标准差",
      };
    }
    case "ATR": {
      const ranges = rows.map(({high, low}, i) => i === 0 ? high - low :
        Math.max(high - low, Math.abs(high - close[i-1]), Math.abs(low - close[i-1])));
      return {
        curves: [{ name: "ATR", values: rolling(ranges, 14) }], note: "14 期真实波幅的简单均值",
      };
    }
    default: return null;
  }
}
