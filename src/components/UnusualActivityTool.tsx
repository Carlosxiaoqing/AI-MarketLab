import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Search, CandlestickChart, Plus, Check } from 'lucide-react';
import type { StockSymbol } from '../types/stock';
import { MarketApiError } from '../services/authenticatedMarketService';
import {
  loadUnusualActivityReport,
  MultipleMatchesError,
  searchASharesInstant,
  searchASharesOnline,
  type UnusualActivityReport,
} from '../services/unusualActivityService';
import {
  applyBoardFilter,
  boardLabel,
  boardOverrideMessage,
  classifyAShareBoard,
  type AShareBoardFilter,
} from '../utils/ashareBoard';
import { AShareBoardBadge, AShareBoardFilterBar } from './AShareBoardFilter';
import { formatRemaining, nearestRule, UNUSUAL_RULE_GROUPS } from '../unusualActivity/summary';
import type { ReviewItem } from '../utils/reviewSession';
import { isInReviewBasket } from '../utils/reviewSession';

interface UnusualActivityToolProps {
  apiKey: string;
  onOpenKeyModal: () => void;
  onBackToTools: () => void;
  initialSymbol?: string;
  onOpenMarket: (stock: { symbol: string; name: string }) => void;
  basket: ReviewItem[];
  onAddToBasket: (stock: Pick<StockSymbol, 'symbol' | 'name' | 'market'>) => void;
  onRemoveFromBasket: (symbol: string) => void;
  onViewedStock: (stock: Pick<StockSymbol, 'symbol' | 'name' | 'market'>) => void;
}

type SpaceRow = UnusualActivityReport['ordinary_3d'];
type HorizonRow = UnusualActivityReport['projected_prices']['by_horizon'][string][string];
type CompareRow = {
  symbol: string;
  name: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  nearestLabel?: string;
  remaining?: string;
  error?: string;
};

function formatNumber(value: number | null | undefined, digits: number): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return Number(value).toFixed(digits);
}

function formatSigned(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '数据不足';
  const number = Number(value);
  return (number >= 0 ? '+' : '') + number.toFixed(2) + '%';
}

function formatDeviation(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '数据不足';
  return formatSigned(value);
}

function errorText(error: unknown): string {
  if (error instanceof MultipleMatchesError) return error.message;
  if (error instanceof MarketApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return '计算暂时不可用，请稍后重试。';
}

const NO_KEY_MESSAGE = '请先设置行情 Key，再查询异动空间。';

function asCnStock(symbol: string, name: string): Pick<StockSymbol, 'symbol' | 'name' | 'market'> {
  return { symbol, name, market: 'CN' };
}

export const UnusualActivityTool: React.FC<UnusualActivityToolProps> = ({
  apiKey,
  onOpenKeyModal,
  onBackToTools,
  initialSymbol,
  onOpenMarket,
  basket,
  onAddToBasket,
  onRemoveFromBasket,
  onViewedStock,
}) => {
  const hasKey = apiKey.trim().length > 0;
  const [query, setQuery] = useState(initialSymbol || '');
  const [boardFilter, setBoardFilter] = useState<AShareBoardFilter>('all');
  const [suggestions, setSuggestions] = useState<StockSymbol[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [boardHint, setBoardHint] = useState<string | null>(null);
  const [report, setReport] = useState<UnusualActivityReport | null>(null);
  const [compareRows, setCompareRows] = useState<CompareRow[]>([]);
  const [compareStatus, setCompareStatus] = useState<'idle' | 'loading' | 'done'>('idle');
  const formRef = useRef<HTMLFormElement>(null);
  const abortSearchRef = useRef<AbortController | null>(null);
  const abortReportRef = useRef<AbortController | null>(null);
  const lastInitialRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (hasKey) setMessage((current) => current === NO_KEY_MESSAGE ? '' : current);
  }, [hasKey]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      setIsSearching(false);
      return;
    }
    // Name search never requires a Key. Instant catalog hits appear on the first character;
    // names outside the short local list come from the same public suggest API as 行情数据.
    const instant = applyBoardFilter(searchASharesInstant(trimmed), boardFilter, trimmed).rows;
    setSuggestions(instant);
    abortSearchRef.current?.abort();
    const controller = new AbortController();
    abortSearchRef.current = controller;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchASharesOnline(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setSuggestions(applyBoardFilter(results, boardFilter, trimmed).rows);
        }
      } catch {
        // Keep instant results when online suggest fails.
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, 80);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, boardFilter]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (formRef.current && !formRef.current.contains(event.target as Node)) setShowSuggestions(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  useEffect(() => () => {
    abortSearchRef.current?.abort();
    abortReportRef.current?.abort();
  }, []);

  const runReport = async (value: string, options?: { honorFilterHint?: boolean }) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (!hasKey) {
      setMessage(NO_KEY_MESSAGE);
      onOpenKeyModal();
      return;
    }
    abortReportRef.current?.abort();
    const controller = new AbortController();
    abortReportRef.current = controller;
    setIsLoading(true);
    setMessage('');
    setShowSuggestions(false);
    if (options?.honorFilterHint) {
      const parsedHint = applyBoardFilter(suggestions, boardFilter, trimmed);
      if (parsedHint.exactOutsideFilter && parsedHint.exactOverride) {
        setBoardHint(boardOverrideMessage(parsedHint.exactOverride, boardFilter));
      } else {
        setBoardHint(null);
      }
    }
    try {
      const next = await loadUnusualActivityReport(apiKey, trimmed, controller.signal);
      if (controller.signal.aborted) return;
      setReport(next);
      onViewedStock(asCnStock(next.symbol, next.name));
      const actualBoard = classifyAShareBoard(next.symbol);
      if (boardFilter !== 'all' && actualBoard && actualBoard !== boardFilter) {
        setBoardHint(boardOverrideMessage(asCnStock(next.symbol, next.name), boardFilter));
      }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return;
      if (error instanceof MultipleMatchesError) {
        setSuggestions(applyBoardFilter(error.matches, boardFilter, trimmed).rows);
        setShowSuggestions(true);
      }
      setMessage(errorText(error));
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  };

  useEffect(() => {
    const incoming = (initialSymbol || '').trim();
    if (!incoming || incoming === lastInitialRef.current) return;
    lastInitialRef.current = incoming;
    setQuery(incoming);
    setBoardHint(null);
    if (apiKey.trim()) void runReport(incoming);
    // Prefill only when no Key; do not lock the page or auto-open the modal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSymbol, apiKey]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void runReport(query, { honorFilterHint: true });
  };

  const handleSelect = (stock: StockSymbol) => {
    setQuery(stock.symbol);
    setShowSuggestions(false);
    if (boardFilter !== 'all' && classifyAShareBoard(stock.symbol) !== boardFilter) {
      setBoardHint(boardOverrideMessage(stock, boardFilter));
    } else {
      setBoardHint(null);
    }
    void runReport(stock.symbol);
  };

  const nearest = report ? nearestRule(report) : null;
  const t1 = report?.projected_prices.by_horizon?.['T+1'] || {};
  const closestPrice = nearest ? t1[nearest.key]?.[`${nearest.direction}_price` as const] : null;
  const closestReachable = nearest ? t1[nearest.key]?.[`${nearest.direction}_reachable` as const] : null;
  const counts = report?.same_direction_events_10d;
  const reportStock = report ? asCnStock(report.symbol, report.name) : null;
  const inBasket = reportStock ? isInReviewBasket(basket, reportStock.symbol) : false;
  const showCompare = basket.length >= 2 && basket.length <= 5;
  const filteredEmpty = Boolean(query.trim()) && !isSearching && suggestions.length === 0 && showSuggestions;

  const loadComparison = async () => {
    if (!hasKey || !showCompare) return;
    setCompareStatus('loading');
    const initial: CompareRow[] = basket.map((item) => {
      if (report && report.symbol.toUpperCase() === item.symbol.toUpperCase()) {
        const near = nearestRule(report);
        return {
          symbol: item.symbol,
          name: item.name,
          status: 'ready',
          nearestLabel: near ? `${near.label} · ${near.direction === 'up' ? '上涨' : '下跌'}` : '有效行情不足',
          remaining: near ? formatRemaining(near.remaining, near.direction) : '数据不足',
        };
      }
      return { symbol: item.symbol, name: item.name, status: 'idle' };
    });
    setCompareRows(initial);
    for (let i = 0; i < initial.length; i++) {
      if (initial[i].status === 'ready') continue;
      setCompareRows((rows) => rows.map((row, index) => index === i ? { ...row, status: 'loading' } : row));
      try {
        const next = await loadUnusualActivityReport(apiKey, initial[i].symbol);
        const near = nearestRule(next);
        setCompareRows((rows) => rows.map((row, index) => index === i ? {
          ...row,
          name: next.name || row.name,
          status: 'ready',
          nearestLabel: near ? `${near.label} · ${near.direction === 'up' ? '上涨' : '下跌'}` : '有效行情不足',
          remaining: near ? formatRemaining(near.remaining, near.direction) : '数据不足',
        } : row));
      } catch (error) {
        setCompareRows((rows) => rows.map((row, index) => index === i ? {
          ...row,
          status: 'error',
          error: errorText(error),
        } : row));
      }
    }
    setCompareStatus('done');
  };

  return (
    <>
      <section className="px-0.5 pt-1">
        <nav aria-label="面包屑" className="text-xs text-[#586b64]">
          <button type="button" onClick={onBackToTools} className="text-[#087d6b] hover:text-[#065949] underline-offset-2 hover:underline">
            小工具
          </button>
          <span className="px-1.5 text-[#80908b]">/</span>
          <span className="text-[#233b33]">异动空间</span>
        </nav>
        <h1 className="mt-2 text-xl sm:text-2xl font-semibold tracking-tight text-[#172521]">异动空间</h1>
        <p className="mt-2 text-sm text-[#3f554d]">查看沪深北 A 股距离 3 日、10 日和 30 日异动规则线还有多远。</p>
      </section>

      <form ref={formRef} onSubmit={handleSubmit} className="relative rounded-2xl border border-[#dfe6e3] bg-white p-4 sm:p-5 space-y-3 text-[#172521]" autoComplete="off">
        <AShareBoardFilterBar value={boardFilter} onChange={setBoardFilter} />
        <label htmlFor="unusual-search" className="block mb-1.5 text-sm font-medium text-[#172521]">股票代码或名称</label>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66756f]" />
            <input
              id="unusual-search"
              type="search"
              maxLength={40}
              value={query}
              onChange={(event) => { setQuery(event.target.value); setShowSuggestions(true); }}
              onFocus={() => setShowSuggestions(true)}
              placeholder="例如 600519 或 贵州茅台"
              className="w-full rounded-xl border border-[#dfe6e3] bg-white py-2.5 pl-10 pr-10 text-base sm:text-sm text-[#172521] placeholder:text-[#66756f] outline-none focus:border-[#087d6b] focus:ring-3 focus:ring-[#087d6b]/10"
            />
            {isSearching && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#087d6b]" />}
          </div>
          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            className="rounded-xl bg-[#087d6b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#066853] disabled:cursor-not-allowed disabled:bg-[#e4ebe8] disabled:text-[#65756f]"
          >
            {isLoading ? '正在计算…' : '查看结果'}
          </button>
        </div>
        <p className="text-xs leading-relaxed text-[#66756f]">使用个人 Key 获取行情，计算在浏览器中完成。未设置 Key 时仅搜索标的。</p>
        {boardHint && (
          <p role="status" className="text-[11px] text-[#946009]">
            {boardHint}
            <button type="button" onClick={() => { setBoardFilter('all'); setBoardHint(null); }} className="ml-2 text-[#087d6b] underline underline-offset-2">
              回到全部
            </button>
            {(() => {
              const board = report ? classifyAShareBoard(report.symbol) : classifyAShareBoard(query);
              if (!board || board === boardFilter) return null;
              return (
                <button
                  type="button"
                  onClick={() => { setBoardFilter(board); setBoardHint(null); }}
                  className="ml-2 text-[#087d6b] underline underline-offset-2"
                >
                  改为{boardLabel(board)}
                </button>
              );
            })()}
          </p>
        )}
        {showSuggestions && query.trim() && (suggestions.length > 0 || isSearching || filteredEmpty) && (
          <ul role="listbox" className="absolute left-4 right-4 sm:left-5 sm:right-5 sm:max-w-[28rem] z-20 mt-1 max-h-72 overflow-auto overscroll-contain p-1.5 divide-y divide-[#edf1ef] rounded-xl border border-[#dfe6e3] bg-white shadow-[0_12px_32px_rgba(23,37,33,0.12)]">
            {suggestions.slice(0, 8).map((item) => (
              <li key={item.symbol}>
                <button
                  type="button"
                  role="option"
                  onClick={() => handleSelect(item)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[#eaf3f0] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#087d6b]"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-[#172521]">{item.name}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-[#087d6b]">
                      {item.symbol}
                      <AShareBoardBadge board={classifyAShareBoard(item.symbol, item.market)} />
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {isSearching && suggestions.length === 0 && (
              <li className="px-3 py-2 text-xs text-[#586b64]">正在检索匹配的股票名称…</li>
            )}
            {filteredEmpty && (
              <li className="px-3 py-2 text-xs text-[#586b64]">在当前大类下没有匹配，建议改「全部」或改用代码。</li>
            )}
          </ul>
        )}
      </form>

      {message && (
        <section role="status" className="rounded-2xl border border-[#f0deb7] bg-[#fff9ec] px-4 py-3 text-sm text-[#946009]">
          {message}
          {message === NO_KEY_MESSAGE && (
            <button type="button" onClick={onOpenKeyModal} className="ml-3 text-[#087d6b] underline underline-offset-2">设置行情 Key</button>
          )}
        </section>
      )}

      {!report && !message && (
        <section className="rounded-2xl border border-[#dfe6e3] bg-white px-5 py-8 text-center">
          <h2 className="text-base font-semibold text-[#172521]">搜索一只股票开始</h2>
          <p className="mt-2 text-sm text-[#586b64]">结果会显示最近规则线与剩余空间，以及 3 日、10 日、30 日进度和 T+1 / T+2 参考价。</p>
        </section>
      )}

      {report && reportStock && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-[#dfe6e3] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-[#172521]">{report.name}</h2>
              <span className="rounded-lg border border-[#dfe6e3] bg-[#eef3f1] px-2 py-0.5 font-mono text-xs text-[#087d6b]">{report.symbol}</span>
              <AShareBoardBadge board={classifyAShareBoard(report.symbol)} />
            </div>
            <p className="mt-2 text-xs text-[#66756f]">基准 {report.benchmark_name}（{report.benchmark_symbol}）· 数据截至 {report.latest_date} · {report.data_adjustment}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onOpenMarket(reportStock)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#dfe6e3] px-3 py-1.5 text-xs text-[#233b33] hover:bg-[#eaf3f0]"
              >
                <CandlestickChart className="h-3.5 w-3.5" />
                在行情数据中看 K 线
              </button>
              {inBasket ? (
                <button
                  type="button"
                  onClick={() => onRemoveFromBasket(reportStock.symbol)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#c8e8de] bg-[#eaf7f3] px-3 py-1.5 text-xs text-[#05754a] hover:bg-[#d3f0e6]"
                >
                  <Check className="h-3.5 w-3.5" />
                  已在本次复盘
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddToBasket(reportStock)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#dfe6e3] px-3 py-1.5 text-xs text-[#233b33] hover:bg-[#eaf3f0]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  加入本次复盘
                </button>
              )}
            </div>

            <div className="mt-5 rounded-xl bg-[#eaf7f3] p-4 sm:p-5">
              <p className="text-xs text-[#586b64]">当前最近的规则线</p>
              <h3 className="mt-1 text-xl font-semibold text-[#172521]">{nearest ? `${nearest.label} · ${nearest.direction === 'up' ? '上涨' : '下跌'}` : '有效行情不足'}</h3>
              <p className="mt-1 text-base tabular-nums text-[#233b33]">{nearest ? `距离规则线还差 ${formatRemaining(nearest.remaining, nearest.direction)}` : '暂时无法估算'}</p>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-[#f6f8f8] p-4">
                <p className="text-xs text-[#586b64]">最新收盘价</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-[#172521]">{formatNumber(report.last_close, 2)}</p>
              </div>
              <div className="rounded-xl bg-[#f6f8f8] p-4">
                <p className="text-xs text-[#586b64]">T+1 收盘触线价</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-[#172521]">{closestPrice == null ? '—' : formatNumber(closestPrice, 2)}</p>
                <p className="text-xs leading-relaxed text-[#66756f]">
                  {closestPrice == null ? '有效报价不足' : closestReachable === false ? '超出下一交易日情景涨跌停范围' : '按指数持平情景估算'}
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-[#dfe6e3] bg-white p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#172521]">规则进度（估算）</h3>
              <p className="mt-1 text-xs text-[#66756f]">偏离值 = 个股区间涨跌幅 − 对应指数区间涨跌幅。剩余空间单位为百分点，不是股价涨跌幅。</p>
            </div>
            {UNUSUAL_RULE_GROUPS.map(([key, label]) => (
              <ProgressRow key={key} label={label} data={report[key]} />
            ))}
          </section>

          {counts && (
            <section className="rounded-2xl border border-[#dfe6e3] bg-white p-5 sm:p-6">
              <h3 className="text-base font-semibold text-[#172521]">近 10 日同向次数（估算）</h3>
              <p className="mt-1 text-xs text-[#66756f]">阈值 {counts.threshold} 次。已确认来自收录公告，其余为按日线估算，不代表交易所认定。</p>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm">
                <CountCard label="上涨次数" value={`${counts.up_count} / ${counts.threshold}`} detail={`公告 ${counts.confirmed_up_count} · 估算 ${counts.estimated_up_count} · 剩余 ${counts.up_remaining}`} />
                <CountCard label="下跌次数" value={`${counts.down_count} / ${counts.threshold}`} detail={`公告 ${counts.confirmed_down_count} · 估算 ${counts.estimated_down_count} · 剩余 ${counts.down_remaining}`} />
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-[#dfe6e3] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#172521]">异动参考价</h3>
              <span className="rounded-lg border border-[#dfe6e3] bg-[#eef3f1] px-2 py-0.5 text-[11px] text-[#3f554d]">指数累计持平假设</span>
            </div>
            <p className="text-xs text-[#66756f]">假设指数累计涨跌幅为 0%，T+2 的中间交易日收盘价保持不变。触线价按 0.01 元报价：上涨向上取整、下跌向下取整。</p>
            <div className="grid gap-4 lg:grid-cols-2">
              {([['T+1', '下一交易日'], ['T+2', '第二个交易日']] as const).map(([horizon, caption]) => (
                <HorizonCard
                  key={horizon}
                  horizon={horizon}
                  caption={caption}
                  rows={report.projected_prices.by_horizon?.[horizon] || {}}
                />
              ))}
            </div>
          </section>

          {showCompare && (
            <section className="rounded-2xl border border-[#dfe6e3] bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#172521]">本次复盘对照</h3>
                  <p className="mt-1 text-xs text-[#66756f]">只对照篮里这 {basket.length} 只股票，不是全市场扫描。行情按只依次估算，以免一次打满用量。</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadComparison()}
                  disabled={!hasKey || compareStatus === 'loading'}
                  className="rounded-lg bg-[#087d6b] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#066853] disabled:cursor-not-allowed disabled:bg-[#e4ebe8] disabled:text-[#65756f]"
                >
                  {compareStatus === 'loading' ? '正在估算…' : hasKey ? '估算剩余空间' : '设 Key 后可估算'}
                </button>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wide text-[#66756f]">
                    <tr>
                      <th className="pb-2 font-medium">代码</th>
                      <th className="pb-2 font-medium">大类</th>
                      <th className="pb-2 font-medium">最近规则线</th>
                      <th className="pb-2 font-medium">剩余空间</th>
                    </tr>
                  </thead>
                  <tbody className="text-[#233b33]">
                    {(compareRows.length ? compareRows : basket.map((item) => ({
                      symbol: item.symbol,
                      name: item.name,
                      status: 'idle' as const,
                    }))).map((row) => (
                      <tr key={row.symbol} className="border-t border-[#dfe6e3]">
                        <td className="py-2">
                          <span className="font-mono text-xs text-[#087d6b]">{row.symbol}</span>
                          <span className="ml-2 text-xs text-[#586b64]">{row.name}</span>
                        </td>
                        <td className="py-2"><AShareBoardBadge board={classifyAShareBoard(row.symbol)} /></td>
                        <td className="py-2 text-xs">{row.status === 'ready' ? row.nearestLabel : row.status === 'error' ? (row.error || '估算失败') : row.status === 'loading' ? '正在估算…' : '尚未估算'}</td>
                        <td className="py-2 text-xs tabular-nums">{row.status === 'ready' ? row.remaining : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <p className="text-xs leading-relaxed text-[#66756f]">
            结果是规则估算，不代表交易所认定，不是投资建议。日线数据估算，仅供规则参考。{report.official_status_note} {report.calculation_note} {report.regulatory_context?.note}
          </p>
        </div>
      )}
    </>
  );
};

const CountCard: React.FC<{ label: string; value: string; detail: string }> = ({ label, value, detail }) => (
  <div className="col-span-2 sm:col-span-2 rounded-xl bg-[#f6f8f8] p-4">
    <p className="text-xs text-[#586b64]">{label}</p>
    <p className="mt-1 text-lg font-semibold tabular-nums text-[#172521]">{value}</p>
    <p className="mt-1 text-xs leading-relaxed text-[#66756f]">{detail}</p>
  </div>
);

const ProgressRow: React.FC<{ label: string; data: SpaceRow }> = ({ label, data }) => {
  if (!data || data.deviation == null) {
    return (
      <article className="rounded-xl bg-[#f6f8f8] p-4">
        <strong className="text-sm text-[#172521]">{label}</strong>
        <p className="mt-1 text-xs text-[#66756f]">有效行情不足，暂不展示进度。</p>
      </article>
    );
  }
  return (
    <article className="rounded-xl bg-[#f6f8f8] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-sm text-[#172521]">{label}</strong>
        <span className="text-xs text-[#586b64]">当前偏离 {formatDeviation(data.deviation)}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <DirectionBar side="up" title="上涨" threshold={data.threshold} progress={data.up_progress_pct} remaining={data.up_remaining_pp} />
        <DirectionBar side="down" title="下跌" threshold={data.down_threshold || data.threshold} progress={data.down_progress_pct} remaining={data.down_remaining_pp} />
      </div>
    </article>
  );
};

const DirectionBar: React.FC<{ side: 'up' | 'down'; title: string; threshold: number; progress: number | null; remaining: number | null }> = ({
  side, title, threshold, progress, remaining,
}) => {
  const pct = Math.max(0, Math.min(100, Number(progress) || 0));
  const bar = side === 'up' ? 'bg-[#d8454c]' : 'bg-[#139662]';
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <strong className="font-medium text-[#233b33]">{title}规则线 {formatSigned((side === 'up' ? 1 : -1) * threshold)}</strong>
        <span className="tabular-nums text-[#586b64]">{formatNumber(pct, 1)}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#e0e9e6]" role="progressbar" aria-label={`${title}偏离进度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span className={`block h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-xs leading-relaxed text-[#66756f]">距离规则线 {formatRemaining(remaining, side)}</p>
    </div>
  );
};

const HorizonCard: React.FC<{ horizon: string; caption: string; rows: Record<string, HorizonRow> }> = ({ horizon, caption, rows }) => {
  const limit = rows.ordinary_3d;
  const limits = limit?.daily_limit_up == null
    ? '上市初期可能无常规涨跌幅限制'
    : `${horizon === 'T+2' ? '若前一日收盘不变，' : ''}情景涨跌停范围 ${formatNumber(limit.daily_limit_down, 2)}–${formatNumber(limit.daily_limit_up, 2)} 元`;
  return (
    <article className="rounded-xl bg-[#f6f8f8] p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <strong className="text-[#172521]">{horizon}</strong>
        <span className="text-xs text-[#586b64]">{caption}</span>
      </div>
      <p className="text-xs leading-relaxed text-[#66756f]">{limits}</p>
      {UNUSUAL_RULE_GROUPS.map(([key, label]) => {
        const row = rows[key] || {};
        return (
          <div key={key} className="border-t border-[#dfe6e3] pt-3">
            <h4 className="mb-2 text-xs font-semibold text-[#233b33]">{label}</h4>
            <div className="grid gap-2 sm:grid-cols-2">
              <PriceSide side="up" label="上涨" row={row} />
              <PriceSide side="down" label="下跌" row={row} />
            </div>
          </div>
        );
      })}
    </article>
  );
};

const PriceSide: React.FC<{ side: 'up' | 'down'; label: string; row: Partial<HorizonRow> }> = ({ side, label, row }) => {
  const price = row[`${side}_price` as const];
  const outside = row[`${side}_reachable` as const] === false;
  const status = price == null
    ? '数据不足或无有效触线报价'
    : outside
      ? '超出当日情景涨跌停范围'
      : row.daily_limit_up == null
        ? '未套用常规涨跌幅限制'
        : '在情景涨跌停范围内';
  return (
    <div className={`rounded-lg p-2.5 ${outside ? 'bg-[#fff9ec]' : 'bg-white'}`}>
      <p className="text-[11px] text-[#586b64]">{label} · 距规则线 {formatRemaining(row[`${side}_remaining_pp` as const], side)}</p>
      <p className={`mt-0.5 text-base font-semibold tabular-nums ${side === 'up' ? 'text-[#c93840]' : 'text-[#05754a]'}`}>{price == null ? '—' : formatNumber(price, 2)}</p>
      <p className="text-xs leading-relaxed text-[#66756f]">{side === 'up' ? '上涨收盘触线价（向上取整）' : '下跌收盘触线价（向下取整）'}</p>
      <p className={`text-[11px] ${outside ? 'text-[#946009]' : 'text-[#66756f]'}`}>{status}</p>
    </div>
  );
};
