import assert from "node:assert/strict";
import test from "node:test";
import type { Bar } from "../src/services/research";
import { calculatePreview } from "../src/utils/templatePreview";

function bars(closes: number[]): Bar[] {
  return closes.map((close, i) => ({
    timestamp: Date.UTC(2025,0,i+1), open: close, high: close, low: close,
    close, volume: (i + 1) * 100,
  }));
}
function approx(value: number | null, expected: number) {
  assert.ok(value !== null && Math.abs(value - expected) < 1e-10, String(value));
}

test("MA windows include the current close; volume excludes the current bar", () => {
  const rows = bars(Array.from({length:20}, (_, i) => i + 1));
  const [, fast, slow] = calculatePreview("average", rows, 10)!.curves;
  assert.equal(fast.values[3], null);
  assert.equal(fast.values[4], 3);
  assert.equal(slow.values[8], null);
  assert.equal(slow.values[9], 5.5);
  assert.equal(calculatePreview("average", rows)!.curves[2].values[19], 10.5);
  const volume = calculatePreview("volume", rows)!.curves[0].values;
  assert.equal(volume[4], null);
  assert.equal(volume[5], 2);
  const dry = rows.map(r => ({...r, volume: 0}));
  assert.equal(calculatePreview("volume", dry)!.curves[0].values[5], null);
});

test("drawdown uses the running peak and distribution omits the first bar", () => {
  const rows = bars([10, 20, 15, 18, 25]);
  const drawdown = calculatePreview("drawdown", rows)!;
  const values = drawdown.curves[0].values;
  assert.deepEqual(values.slice(0,3), [0,0,-25]);
  approx(values[3], -10);
  assert.equal(values[4], 0);
  assert.match(drawdown.note, /-25.00%/);
  const counts = calculatePreview("returns", rows)!.curves[0].values;
  assert.equal(counts.reduce<number>((sum, n) => sum + n!, 0), rows.length - 1);
  assert.deepEqual(calculatePreview("returns", bars([2, 2, 2]))!.curves[0].values, [2]);
  assert.equal(calculatePreview("returns", bars([2])), null);
});

test("strategy reacts to yesterday's MA signal only, including a losing day before exit", () => {
  const rows = bars([1, 1, 1, 1, 2, 1, 2, 3]);
  const net = calculatePreview("strategy", rows)!.curves[0].values;
  assert.deepEqual(net, [1, 1, 1, 1, 1, .5, .5, .75]);
  assert.equal(calculatePreview("export", rows), null);
});

test("research indicators preserve warm-up and Python's flat-market conventions", () => {
  const flat = bars(Array(30).fill(10));
  const series = (id: string) => calculatePreview(id, flat)!.curves[0].values;
  assert.equal(series("KDJ")[7], null);
  assert.equal(series("KDJ")[8], 50);
  assert.equal(series("RSI")[13], null);
  assert.equal(series("RSI")[14], 50);
  assert.equal(series("ATR")[12], null);
  assert.equal(series("ATR")[13], 0);
  assert.equal(series("MACD")[0], 0);
  assert.equal(series("BOLL")[18], null);
  assert.equal(series("BOLL")[19], 10);
  assert.deepEqual(series("risk"), series("drawdown"));
  assert.deepEqual(series("surge"), series("volume"));
  const increasing = bars(Array.from({length: 20}, (_, i) => 10 + i));
  approx(calculatePreview("BOLL", increasing)!.curves[1].values[19], 19.5 + 2*Math.sqrt(33.25));
  approx(calculatePreview("RSI", increasing)!.curves[0].values[14], 100);
  approx(calculatePreview("ATR", increasing)!.curves[0].values[13], 13/14);
  approx(calculatePreview("MACD", increasing)!.curves[0].values[1], 2/13 - 2/27);
})
