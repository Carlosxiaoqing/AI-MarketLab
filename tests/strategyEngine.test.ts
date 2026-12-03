import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { executeBacktestStrategy } from '../src/utils/strategyEngine.ts';
import { BACKTEST_CONFIG as C, BACKTEST_WARMUP_BARS as START, STRATEGY_DEFINITIONS } from '../src/data/strategyDefinitions.ts';
import { generateStrategyPython } from '../src/services/strategyPythonService.ts';
import { generateKlineData } from '../src/data/mockStocks.ts';
import type { KlineBar, StockSymbol } from '../src/types/stock.ts';

const stock = { symbol: 'TEST', name: 'Test', market: 'CN', price: 100, volume: 1000 } as StockSymbol;
function candles(closes: number[]): KlineBar[] {
  return closes.map((close, i) => ({
    date: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
    open: close, close, high: close + 1, low: close - 1, volume: 100, amount: close * 100, dataOrigin: 'market',
  }));
}
function near(actual: number, expected: number, epsilon = 1e-8) {
  assert.ok(Math.abs(actual - expected) < epsilon, actual + ' != ' + expected);
}

test('insufficient, unknown, invalid and duplicate data never manufacture metrics', () => {
  for (const definition of STRATEGY_DEFINITIONS) {
    const result = executeBacktestStrategy(definition.id, [], stock);
    assert.equal(result.status, 'insufficient'); assert.equal(result.summary, null);
    assert.deepEqual(result.strategyCurve, []); assert.deepEqual(result.trades, []);
  }
  const bars = candles(Array(40).fill(100));
  bars[12].close = Number.NaN;
  assert.equal(executeBacktestStrategy('dual_ma', bars, stock).status, 'invalid');
  const duplicate = candles(Array(40).fill(100)); duplicate[10].date = duplicate[9].date;
  assert.equal(executeBacktestStrategy('dual_ma', duplicate, stock).status, 'invalid');
  assert.equal(executeBacktestStrategy('order_imbalance', [], stock).status, 'invalid');
});

test('a golden cross fills at the NEXT open and cannot earn the earlier jump', () => {
  const bars = candles([...Array(START).fill(100), 110, ...Array(5).fill(120)]);
  const result = executeBacktestStrategy('dual_ma', bars, stock);
  assert.equal(result.trades.length, 1);
  assert.equal(result.trades[0].signalDate, bars[START].date);
  assert.equal(result.trades[0].date, bars[START + 1].date);
  near(result.trades[0].price, 120 * (1 + C.slippageRate));
  near(result.summary!.strategyReturnPct, (1 / ((1 + C.slippageRate) * (1 + C.commissionRate)) - 1) * 100);
  assert.equal(result.summary!.winRate, null);
  assert.equal(result.summary!.profitFactor, null);
  assert.equal(result.dates.length, result.strategyCurve.length);
  assert.equal(result.dates.length, result.benchmarkCurve.length);
});

test('RSI round-trip profit reconciles with the portfolio, including BOTH sides of costs', () => {
  const bars = candles([...Array(START).fill(100), 90, 90, ...Array(6).fill(100)]);
  const result = executeBacktestStrategy('rsi_boll', bars, stock);
  assert.deepEqual(result.trades.map((trade) => trade.type), ['BUY', 'SELL']);
  const expected = (100 * (1 - C.slippageRate) * (1 - C.commissionRate) / (90 * (1 + C.slippageRate) * (1 + C.commissionRate)) - 1) * 100;
  near(result.trades[1].returnPct!, expected);
  near(result.summary!.strategyReturnPct, expected);
  assert.equal(result.summary!.winRate, 100); assert.equal(result.summary!.totalTrades, 1);
  assert.equal(result.summary!.holdingValue, 0);
});

test('a last-bar signal is not filled, and a zero-volume next bar cannot fill', () => {
  const lastSignal = candles([...Array(START + 2).fill(100), 110]);
  assert.equal(executeBacktestStrategy('dual_ma', lastSignal, stock).trades.length, 0);
  const blocked = candles([...Array(START).fill(100), 110, ...Array(5).fill(120)]);
  blocked[START + 1].volume = 0;
  assert.equal(executeBacktestStrategy('dual_ma', blocked, stock).trades.length, 0);
});

test('DCA reserves cash, invests equal budgets and compares equal starting capital', () => {
  const result = executeBacktestStrategy('value_dca', candles(Array(START + 11).fill(100)), stock);
  assert.equal(result.trades.length, 3);
  near(result.summary!.cash, 97000);
  for (const trade of result.trades) near(trade.quantity * trade.price + trade.fee, C.dcaAmount);
  const held = 3000 / ((1 + C.slippageRate) * (1 + C.commissionRate));
  near(result.summary!.holdingValue, held);
  near(result.strategyCurve.at(-1)!, (97000 + held) / C.initialCapital);
  near(result.benchmarkCurve.at(-1)!, 1 / ((1 + C.slippageRate) * (1 + C.commissionRate)));
  assert.equal(result.summary!.winRate, null);
});

test('Donchian excludes the signal candle from its channel', () => {
  const bars = candles([...Array(START).fill(100), 105, 106, 90, 89, 89]);
  const result = executeBacktestStrategy('donchian', bars, stock);
  assert.deepEqual(result.trades.map((trade) => trade.type), ['BUY', 'SELL']);
  assert.equal(result.trades[0].date, bars[START + 1].date);
  assert.equal(result.trades[1].date, bars[START + 3].date);
});

test('simulation and mixed data origins remain explicit', () => {
  const generated = generateKlineData(stock, '1d', 40);
  assert.ok(generated.every((bar) => bar.dataOrigin === 'simulation'));
  assert.equal(executeBacktestStrategy('dual_ma', generated, stock).dataMode, 'simulation');
  const market = candles(Array(40).fill(100));
  const updated: KlineBar[] = [...market.slice(0, -1), { ...market.at(-1)!, dataOrigin: 'simulation' }];
  assert.equal(updated.at(-1)!.dataOrigin, 'simulation');
  assert.equal(executeBacktestStrategy('dual_ma', updated, stock).dataMode, 'mixed');
  assert.equal(executeBacktestStrategy('dual_ma', market, stock).dataMode, 'market');
});

test('browser and actual sandbox Python produce matching curves, fills and metrics for all five strategies', () => {
  const bars = candles(Array.from({ length: 180 }, (_, i) => 100 + 12 * Math.sin(i / 5) + 4 * Math.cos(i / 11)));
  // Include abrupt drops and recoveries so the RSI entry is exercised too.
  for (const index of [40, 80, 120]) {
    bars[index] = { ...bars[index], open: 70, close: 70, high: 71, low: 69 };
    bars[index + 1] = { ...bars[index + 1], open: 70, close: 70, high: 71, low: 69 };
  }
  const python = process.env.PYTHON_EXECUTABLE || (process.platform === 'win32' ? 'python' : 'python3');
  for (const definition of STRATEGY_DEFINITIONS) {
    const template = generateStrategyPython(definition.id, stock, '1d', bars.length);
    const core = template.slice(template.indexOf('# BEGIN BACKTEST'));
    const input = [
      'import math, json', 'import pandas as pd',
      'C = ' + JSON.stringify(C), 'STRATEGY = ' + JSON.stringify(definition.id),
      'START = ' + START, 'PERIOD = "1d"',
      'df = pd.DataFrame(json.loads(' + JSON.stringify(JSON.stringify(bars)) + '))', core,
      'print("PARITY:" + json.dumps({"summary": summary, "strategyCurve": strategy_curve, "benchmarkCurve": benchmark_curve, "trades": trade_rows}))',
    ].join('\n');
    const child = spawnSync(python, ['python_sandbox/runner.py'], {
      input: JSON.stringify({ code: input, apiKey: '' }), encoding: 'utf8', timeout: 60000, windowsHide: true,
    });
    assert.equal(child.status, 0, child.stderr || child.error?.message);
    const response = JSON.parse(child.stdout);
    assert.equal(response.status, 'success', response.stdout.join('\n'));
    const line = response.stdout.find((value: string) => value.startsWith('PARITY:'));
    assert.ok(line, definition.id);
    const actual = JSON.parse(line.slice(7));
    const expected = executeBacktestStrategy(definition.id, bars, stock);
    assert.ok(expected.summary);
    for (const [key, value] of Object.entries(expected.summary)) {
      if (value === null) assert.equal(actual.summary[key], null, key);
      else near(actual.summary[key], value);
    }
    for (const key of ['strategyCurve', 'benchmarkCurve'] as const) {
      assert.equal(actual[key].length, expected[key].length);
      actual[key].forEach((value: number, i: number) => near(value, expected[key][i]));
    }
    assert.equal(actual.trades.length, expected.trades.length);
    if (definition.id !== 'value_dca') assert.ok(expected.trades.length > 0, definition.id + ' fixture must exercise trading');
    expected.trades.forEach((trade, i) => {
      assert.equal(actual.trades[i].date, trade.date); assert.equal(actual.trades[i].type, trade.type);
      near(actual.trades[i].price, trade.price); near(actual.trades[i].fee, trade.fee);
    });
  }
});

test('strategies share one evaluation window and benchmark, without trades during warmup', () => {
  const bars = candles(Array.from({ length: 100 }, (_, i) => 100 + 10 * Math.sin(i / 4)));
  const results = STRATEGY_DEFINITIONS.map((definition) => executeBacktestStrategy(definition.id, bars, stock));
  for (const result of results) {
    assert.equal(result.status, 'ready');
    assert.deepEqual(result.dates, results[0].dates);
    assert.deepEqual(result.benchmarkCurve, results[0].benchmarkCurve);
    assert.equal(result.strategyCurve[0], 1);
    assert.ok(result.trades.every((trade) => trade.date >= bars[START].date));
  }
});

test('generated strategies request proportional forward adjustment and enough warmup data', () => {
  for (const definition of STRATEGY_DEFINITIONS) {
    const code = generateStrategyPython(definition.id, stock, '1d', 2);
    assert.ok(code.includes('START = ' + START));
    assert.match(code, /period=PERIOD, count=36, adjust="forward", to_dataframe=True/);
    assert.doesNotMatch(code, /adjust="none"/);
  }
});
