import type { BoardRule } from "./rules";
import { dailyLimit, round, triggerPrice, thresholdDirection } from "./math";
import { regulatoryEvents, REGULATORY_REVIEWED_AT, REGULATORY_VERSION, validateEvent } from "./regulatory";
import type { RegulatoryEvent, ResetScope } from "./regulatory";

export type RawBar = { trade_date?: unknown; date?: unknown; close?: unknown };
type Bar = { date: string; close: number };
type PriceEvent = { date: string; start_date: string; direction: number; deviation: number;
  source: "announcement" | "estimated"; source_url: string | null; source_title: string | null };
type Basis = { mode: string; base_date: string | null; sessions: number;
  reset_from: string | null; source_url: string | null; note: string };
export type ReportInput = { symbol: string; name: string; rule: BoardRule;
  stock_rows: RawBar[]; index_rows: RawBar[]; listing_date?: string | null;
  regulatory_events?: RegulatoryEvent[] };

export function normalizeBars(rows: RawBar[]): Bar[] {
  const result = new Map<string, Bar>();
  for (const row of rows) {
    const day = row.trade_date || row.date;
    if (!day || !["number", "string", "boolean"].includes(typeof row.close)) continue;
    const close = Number(row.close);
    if (!Number.isFinite(close) || close <= 0) continue;
    const key = String(day).slice(0, 10);
    result.set(key, { date: key, close });
  }
  return [...result.values()].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}
function align(stockRows: RawBar[], indexRows: RawBar[]): [Bar[], Bar[]] {
  const byDate = new Map(normalizeBars(indexRows).map(row => [row.date, row]));
  const stock = normalizeBars(stockRows).filter(row => byDate.has(row.date));
  return [stock, stock.map(row => byDate.get(row.date)!)];
}
function deviation(stock: Bar[], index: Bar[], base: number, end: number): number | null {
  if (base < 0 || end <= base || base >= stock.length || end >= stock.length) return null;
  return (stock[end].close / stock[base].close - index[end].close / index[base].close) * 100;
}
function space(value: number | null, up: number, down = up) {
  return { deviation: value === null ? null : round(value, 4), threshold: up, down_threshold: down,
    up_remaining_pp: value === null ? null : round(Math.max(0, up - value), 4),
    down_remaining_pp: value === null ? null : round(Math.max(0, down + value), 4),
    up_progress_pct: value === null ? null : round(Math.min(100, Math.max(0, value / up * 100)), 2),
    down_progress_pct: value === null ? null : round(Math.min(100, Math.max(0, -value / down * 100)), 2) };
}
function eligibleStart(stock: Bar[], listing: string | null, rule: BoardRule): number {
  if (!listing || listing.slice(0, 10) < stock[0].date) return 0;
  const first = stock.findIndex(row => row.date >= listing.slice(0, 10));
  return (first < 0 ? stock.length : first) + (rule.key === "bse" ? 1 : 5);
}
function boundary(stock: Bar[], event: RegulatoryEvent): number {
  const first = stock.findIndex(row => row.date >= event.reset_from);
  return first < 0 ? stock.length - 1 : first - 1;
}
function lastReset(records: RegulatoryEvent[], scope: ResetScope, latest: string, stock: Bar[],
  includePending = false): RegulatoryEvent | null {
  return records.filter(event => event.reset_scopes.includes(scope) && event.event_end <= latest
    && (includePending || event.reset_from <= latest))
    .sort((a, b) => a.reset_from < b.reset_from ? 1 : -1)[0] || null;
}
function ordinaryState(stock: Bar[], index: Bar[], rule: BoardRule, eligible: number, records: RegulatoryEvent[]) {
  const events: PriceEvent[] = [];
  const floor = Math.max(0, eligible - 1);
  let resetBase = floor;
  let mode = "rolling_unverified";
  let applied: RegulatoryEvent | null = null;
  let currentBase = -1, currentMode = mode;
  const used = new Set<string>();
  let eventToday: PriceEvent | null = null;
  for (let end = Math.max(1, eligible); end < stock.length; end++) {
    const day = stock[end].date;
    for (const record of records) {
      if (used.has(record.id) || !record.reset_scopes.includes("ordinary") || record.reset_from > day) continue;
      const base = boundary(stock, record);
      if (base >= resetBase) { resetBase = base; applied = record; mode = "announcement_reset"; }
      used.add(record.id);
    }
    currentBase = Math.max(floor, resetBase, end - 3);
    currentMode = mode;
    const official = records.find(record => record.kind === "ordinary" && record.event_end === day);
    const insideAnnouncedRange = records.some(record => record.kind === "ordinary"
      && record.event_start <= day && day < record.reset_from && day !== record.event_end);
    let event: PriceEvent | null = null;
    if (official) {
      const start = stock.findIndex(row => row.date >= official.event_start);
      const base = start - 1;
      event = { date: day, start_date: official.event_start, direction: official.direction,
        deviation: official.deviation ?? round(deviation(stock, index, base, end) ?? 0, 4),
        source: "announcement", source_url: official.source_url, source_title: official.source_title };
      currentBase = base;
      currentMode = "announcement_event";
      // The explicit reset_from field, rather than event_end alone, controls reset.
    } else if (!insideAnnouncedRange) {
      for (let base = end - 1; base >= currentBase; base--) {
        const value = deviation(stock, index, base, end);
        const direction = thresholdDirection(stock[end].close, stock[base].close,
          index[end].close, index[base].close, rule.ordinary_deviation);
        if (value !== null && direction) {
          event = { date: day, start_date: stock[base + 1].date, direction,
            deviation: round(value, 4), source: "estimated", source_url: null, source_title: null };
          currentBase = base;
          break;
        }
      }
    }
    if (event) {
      events.push(event);
      if (end === stock.length - 1) eventToday = event;
      if (event.source === "estimated") { resetBase = end; mode = "simulated_reset"; }
    }
  }
  const pendingOfficial = lastReset(records, "ordinary", stock.at(-1)!.date, stock, true);
  let projectionBase = resetBase;
  if (pendingOfficial) projectionBase = Math.max(projectionBase, boundary(stock, pendingOfficial));
  return { events, currentBase, projectionBase, currentMode, applied, eventToday };
}
function basis(stock: Bar[], base: number, end: number, mode: string, record: RegulatoryEvent | null): Basis {
  return { mode, base_date: base >= 0 && base < stock.length ? stock[base].date : null,
    sessions: Math.max(0, end - Math.max(base, 0)), reset_from: record?.reset_from || null,
    source_url: record?.source_url || null,
    note: mode === "announcement_reset" ? "已应用公告重置，后续按日线估算"
      : mode === "announcement_event" ? "公告已确认的异常区间"
      : mode === "simulated_reset" ? "按日线模拟触发和重置，未完整核实公告"
      : "固定窗口估算，未核实公告重置" };
}

export function buildReport(input: ReportInput) {
  const { symbol, name, rule } = input;
  const listing = input.listing_date || null;
  const [stock, index] = align(input.stock_rows, input.index_rows);
  if (stock.length < 4) throw new Error("有效的个股和基准指数共同交易日不足，无法计算3日异动");
  const end = stock.length - 1, latest = stock[end].date, close = stock[end].close;
  const eligible = eligibleStart(stock, listing, rule);
  const records = (input.regulatory_events ?? regulatoryEvents(symbol))
    .filter(record => record.symbol === symbol && record.event_end <= latest && record.published_date <= latest);
  records.forEach(validateEvent);
  const state = ordinaryState(stock, index, rule, eligible, records);
  const ordinaryValue = state.eventToday?.source === "announcement" ? state.eventToday.deviation
    : state.currentBase >= eligible - 1 ? deviation(stock, index, state.currentBase, end) : null;
  const ordinaryBasis = basis(stock, state.currentBase, end, state.currentMode, state.applied);
  const ordinary = { ...space(ordinaryValue, rule.ordinary_deviation), basis: ordinaryBasis };
  const severeRecord = lastReset(records, "severe", latest, stock);
  const severePending = lastReset(records, "severe", latest, stock, true);
  const knownSevereFloor = Math.max(eligible > 0 ? eligible - 1 : -1,
    severeRecord ? boundary(stock, severeRecord) : -1);
  const severeBase = (window: number, horizon = 0) => {
    const resetFloor = horizon > 0 && severePending ? boundary(stock, severePending) : knownSevereFloor;
    const base = Math.max(end + horizon - window, resetFloor, eligible > 0 ? eligible - 1 : -1);
    return base < 0 || end + horizon < eligible || base >= end + horizon ? -1 : base;
  };
  const severe = (window: number, up: number, down: number) => {
    const base = severeBase(window);
    return { ...space(deviation(stock, index, base, end), up, down),
      basis: basis(stock, base, end, severeRecord ? "announcement_reset" : "rolling_unverified", severeRecord) };
  };
  const recent = new Set(stock.slice(-10).map(row => row.date));
  const countReset = lastReset(records, "event_count", latest, stock);
  const events = state.events.filter(event => recent.has(event.date) && (!countReset || event.date >= countReset.reset_from));
  const count = (direction: number, source?: string) => events.filter(event =>
    event.direction === direction && (!source || event.source === source)).length;
  const priceLimitRate = rule.key === "bse" ? 30 : ["chinext", "star"].includes(rule.key) ? 20 : 10;
  const horizons: Record<string, Record<string, ReturnType<typeof project>>> = {};
  const at = (rows: Bar[], position: number) => rows[Math.min(position, end)].close;
  function project(window: number, up: number, down: number, horizon: number) {
    const base = window === 3
      ? Math.max(end + horizon - 3, state.projectionBase, eligible - 1)
      : severeBase(window, horizon);
    const valid = base >= 0 && end + horizon >= eligible && base < end + horizon;
    const upper = valid ? triggerPrice(at(stock, base), index[end].close, at(index, base), up, 1)
      : { theoretical: null, price: null };
    const lower = valid ? triggerPrice(at(stock, base), index[end].close, at(index, base), down, -1)
      : { theoretical: null, price: null };
    const flat = valid ? (close / at(stock, base) - index[end].close / at(index, base)) * 100 : null;
    const limited = end + horizon >= eligible;
    const limitUp = limited ? dailyLimit(close, priceLimitRate, 1) : null;
    const limitDown = limited ? dailyLimit(close, priceLimitRate, -1) : null;
    const reachable = (price: number | null) => price === null ? null
      : !limited || (price >= limitDown! && price <= limitUp!);
    return { up_price: upper.price, down_price: lower.price,
      up_theoretical_price: upper.theoretical, down_theoretical_price: lower.theoretical,
      up_remaining_pp: flat === null ? null : round(Math.max(0, up - flat), 4),
      down_remaining_pp: flat === null ? null : round(Math.max(0, down + flat), 4),
      up_reachable: reachable(upper.price), down_reachable: reachable(lower.price),
      daily_limit_up: limitUp, daily_limit_down: limitDown, price_limit_rate: limited ? priceLimitRate : null,
      base_date: base >= 0 && base <= end ? stock[base].date : null,
      basis_mode: window === 3 ? ordinaryBasis.mode : severePending ? "announcement_reset" : "rolling_unverified" };
  }
  for (const horizon of [1, 2]) horizons["T+" + horizon] = {
    ordinary_3d: project(3, rule.ordinary_deviation, rule.ordinary_deviation, horizon),
    severe_10d: project(10, rule.severe_10_up, Math.abs(rule.severe_10_down), horizon),
    severe_30d: project(30, rule.severe_30_up, Math.abs(rule.severe_30_down), horizon) };
  const t1 = horizons["T+1"];
  const lastOfficial = records.filter(record => record.kind === "ordinary")
    .sort((a, b) => a.event_end < b.event_end ? 1 : -1)[0] || null;
  return { symbol, name, board: rule.label, benchmark_symbol: rule.benchmark_symbol,
    benchmark_name: rule.benchmark_name, latest_date: latest, last_close: close, listing_date: listing,
    ordinary_3d: ordinary, severe_10d: severe(10, rule.severe_10_up, Math.abs(rule.severe_10_down)),
    severe_30d: severe(30, rule.severe_30_up, Math.abs(rule.severe_30_down)),
    rolling_windows: { ordinary_3d: space(deviation(stock, index, end - 3, end), rule.ordinary_deviation),
      severe_10d: space(deviation(stock, index, end - 10, end), rule.severe_10_up, Math.abs(rule.severe_10_down)),
      severe_30d: space(deviation(stock, index, end - 30, end), rule.severe_30_up, Math.abs(rule.severe_30_down)) },
    same_direction_events_10d: { window_sessions: 10, threshold: rule.same_direction_count,
      up_count: count(1), down_count: count(-1), up_remaining: Math.max(0, rule.same_direction_count - count(1)),
      down_remaining: Math.max(0, rule.same_direction_count - count(-1)), confirmed_up_count: count(1, "announcement"),
      confirmed_down_count: count(-1, "announcement"), estimated_up_count: count(1, "estimated"),
      estimated_down_count: count(-1, "estimated"), coverage_complete: false, events, latest_date: latest },
    projected_prices: {
      assumption: "指数从最新收盘至目标交易日累计持平，T+2假设中间交易日收盘价仍为最新收盘价；不预测未来新增公告、停复牌或重置。",
      ordinary_up_price: t1.ordinary_3d.up_price, ordinary_down_price: t1.ordinary_3d.down_price,
      severe_10_up_price: t1.severe_10d.up_price, severe_10_down_price: t1.severe_10d.down_price,
      severe_30_up_price: t1.severe_30d.up_price, severe_30_down_price: t1.severe_30d.down_price, by_horizon: horizons },
    regulatory_context: { version: REGULATORY_VERSION, reviewed_at: REGULATORY_REVIEWED_AT,
      coverage_complete: false, last_ordinary_announcement: lastOfficial, applied_events: records,
      status: ordinaryBasis.note,
      note: "已收录公告优先；未覆盖的公告、停复牌及特殊认定仍需核实。严重异动和同向次数分别处理重置。" },
    sessions_used: stock.length, data_adjustment: "QuantDash 前复权日线；除权除息期间需核验交易所口径",
    calculation_note: "偏离值为个股与基准指数区间涨跌幅之差。剩余空间单位为百分点，不是股价涨跌幅。普通异动支持三日内提前触发，公告重置优先，其他事件按日线模拟。",
    official_status_note: "结果为规则估算，不代表交易所认定。触线价按0.01元报价：上涨向上取整、下跌向下取整；涨跌停可达性仅在所列情景及常规板块限制下成立。" };
}

