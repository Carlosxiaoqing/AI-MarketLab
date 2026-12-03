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
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#111D35] via-[#101827] to-[#111827] p-5 sm:p-7 shadow-xl">
        <nav aria-label="面包屑" className="text-xs text-slate-400">
          <button type="button" onClick={onBackToTools} className="text-blue-300 hover:text-blue-200 underline-offset-2 hover:underline">
            小工具
          </button>
          <span className="px-1.5 text-slate-600">/</span>
          <span className="text-slate-200">异动空间</span>
        </nav>
        <h1 className="mt-3 text-xl sm:text-2xl font-bold text-white">异动空间</h1>
        <p className="mt-1 text-xs text-slate-400">异动检测</p>
        <p className="mt-2 text-sm text-slate-300">查一只沪深北 A 股距离 3 日 / 10 日 / 30 日规则线还有多远。计算在浏览器中完成，行情走你自己的 Key。</p>
      </section>

      <form ref={formRef} onSubmit={handleSubmit} className="relative rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-4 sm:p-5 space-y-3" autoComplete="off">
        <AShareBoardFilterBar value={boardFilter} onChange={setBoardFilter} />
        <label htmlFor="unusual-search" className="text-xs font-medium text-slate-400">股票代码或名称</label>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              id="unusual-search"
              type="search"
              maxLength={40}
              value={query}
              onChange={(event) => { setQuery(event.target.value); setShowSuggestions(true); }}
              onFocus={() => setShowSuggestions(true)}
              placeholder="例如 600519 或 贵州茅台"
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 py-2.5 pl-10 pr-10 text-sm text-white placeholder:text-slate-500 outline-none focus:border-blue-500"
            />
            {isSearching && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-blue-400" />}
          </div>
          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
          >
            {isLoading ? '正在计算…' : '查看结果'}
          </button>
        </div>
        <p className="text-[11px] text-slate-500">支持沪深北 A 股。名称搜索复用量研台已有的检索；未设 Key 时不会拉行情数据。</p>
        {boardHint && (
          <p role="status" className="text-[11px] text-amber-200">
            {boardHint}
            <button type="button" onClick={() => { setBoardFilter('all'); setBoardHint(null); }} className="ml-2 text-blue-300 underline underline-offset-2">
              回到全部
            </button>
            {(() => {
              const board = report ? classifyAShareBoard(report.symbol) : classifyAShareBoard(query);
              if (!board || board === boardFilter) return null;
              return (
                <button
                  type="button"
                  onClick={() => { setBoardFilter(board); setBoardHint(null); }}
                  className="ml-2 text-blue-300 underline underline-offset-2"
                >
                  改为{boardLabel(board)}
                </button>
              );
            })()}
          </p>
        )}
        {showSuggestions && query.trim() && (suggestions.length > 0 || isSearching || filteredEmpty) && (
          <ul role="listbox" className="absolute left-4 right-4 sm:left-5 sm:w-[min(100%-2.5rem,28rem)] z-20 mt-1 max-h-72 overflow-auto rounded-xl border border-slate-700/80 bg-[#111827] shadow-2xl">
            {suggestions.slice(0, 8).map((item) => (
              <li key={item.symbol}>
                <button
                  type="button"
                  role="option"
                  onClick={() => handleSelect(item)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-800/80"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-white">{item.name}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-blue-400">
                      {item.symbol}
                      <AShareBoardBadge board={classifyAShareBoard(item.symbol, item.market)} />
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {isSearching && suggestions.length === 0 && (
              <li className="px-3 py-2 text-xs text-slate-400">正在检索匹配的股票名称…</li>
            )}
            {filteredEmpty && (
              <li className="px-3 py-2 text-xs text-slate-400">在当前大类下没有匹配，建议改「全部」或改用代码。</li>
            )}
          </ul>
        )}
      </form>

      {message && (
        <section role="status" className="rounded-2xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-sm text-amber-200">
          {message}
          {message === NO_KEY_MESSAGE && (
            <button type="button" onClick={onOpenKeyModal} className="ml-3 text-blue-300 underline underline-offset-2">设置行情 Key</button>
          )}
        </section>
      )}

      {!report && !message && (
        <section className="rounded-2xl border border-dashed border-slate-800 bg-[#0F172A]/40 px-5 py-10 text-center">
          <h2 className="text-base font-semibold text-white">搜索一只股票开始</h2>
          <p className="mt-2 text-sm text-slate-400">结果会显示最近规则线与剩余空间，以及 3 日、10 日、30 日进度和 T+1 / T+2 参考价。</p>
        </section>
      )}

      {report && reportStock && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-white">{report.name}</h2>
              <span className="rounded-lg border border-slate-700/60 bg-slate-800 px-2 py-0.5 font-mono text-xs text-blue-400">{report.symbol}</span>
              <AShareBoardBadge board={classifyAShareBoard(report.symbol)} />
            </div>
            <p className="mt-2 text-xs text-slate-500">基准 {report.benchmark_name}（{report.benchmark_symbol}）· 数据截至 {report.latest_date} · {report.data_adjustment}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onOpenMarket(reportStock)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
              >
                <CandlestickChart className="h-3.5 w-3.5" />
                在行情数据中看 K 线
              </button>
              {inBasket ? (
                <button
                  type="button"
                  onClick={() => onRemoveFromBasket(reportStock.symbol)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3 py-1.5 text-xs text-emerald-300 hover:bg-emerald-900/30"
                >
                  <Check className="h-3.5 w-3.5" />
                  已在本次复盘
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddToBasket(reportStock)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  加入本次复盘
                </button>
              )}
            </div>

            <div className="mt-5 rounded-xl border border-blue-900/40 bg-slate-900/50 p-4 sm:p-5">
              <p className="text-xs text-slate-400">当前最近的规则线</p>
              <h3 className="mt-1 text-xl font-semibold text-white">{nearest ? `${nearest.label} · ${nearest.direction === 'up' ? '上涨' : '下跌'}` : '有效行情不足'}</h3>
              <p className="mt-1 text-base tabular-nums text-slate-200">{nearest ? `距离规则线还差 ${formatRemaining(nearest.remaining, nearest.direction)}` : '暂时无法估算'}</p>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
                <p className="text-xs text-slate-400">最新收盘价</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-white">{formatNumber(report.last_close, 2)}</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
                <p className="text-xs text-slate-400">T+1 收盘触线价</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-white">{closestPrice == null ? '—' : formatNumber(closestPrice, 2)}</p>
                <p className="text-[11px] text-slate-500">
                  {closestPrice == null ? '有效报价不足' : closestReachable === false ? '超出下一交易日情景涨跌停范围' : '按指数持平情景估算'}
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-white">规则进度（估算）</h3>
              <p className="mt-1 text-xs text-slate-500">偏离值 = 个股区间涨跌幅 − 对应指数区间涨跌幅。剩余空间单位为百分点，不是股价涨跌幅。</p>
            </div>
            {UNUSUAL_RULE_GROUPS.map(([key, label]) => (
              <ProgressRow key={key} label={label} data={report[key]} />
            ))}
          </section>

          {counts && (
            <section className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-5 sm:p-6">
              <h3 className="text-base font-semibold text-white">近 10 日同向次数（估算）</h3>
              <p className="mt-1 text-xs text-slate-500">阈值 {counts.threshold} 次。已确认来自收录公告，其余为按日线估算，不代表交易所认定。</p>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm">
                <CountCard label="上涨次数" value={`${counts.up_count} / ${counts.threshold}`} detail={`公告 ${counts.confirmed_up_count} · 估算 ${counts.estimated_up_count} · 剩余 ${counts.up_remaining}`} />
                <CountCard label="下跌次数" value={`${counts.down_count} / ${counts.threshold}`} detail={`公告 ${counts.confirmed_down_count} · 估算 ${counts.estimated_down_count} · 剩余 ${counts.down_remaining}`} />
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-white">异动参考价</h3>
              <span className="rounded-lg border border-slate-700/60 bg-slate-800/80 px-2 py-0.5 text-[11px] text-slate-300">指数累计持平假设</span>
            </div>
            <p className="text-xs text-slate-500">假设指数累计涨跌幅为 0%，T+2 的中间交易日收盘价保持不变。触线价按 0.01 元报价：上涨向上取整、下跌向下取整。</p>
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
            <section className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-white">本次复盘对照</h3>
                  <p className="mt-1 text-xs text-slate-500">只对照篮里这 {basket.length} 只股票，不是全市场扫描。行情按只依次估算，以免一次打满用量。</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadComparison()}
                  disabled={!hasKey || compareStatus === 'loading'}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                >
                  {compareStatus === 'loading' ? '正在估算…' : hasKey ? '估算剩余空间' : '设 Key 后可估算'}
                </button>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="pb-2 font-medium">代码</th>
                      <th className="pb-2 font-medium">大类</th>
                      <th className="pb-2 font-medium">最近规则线</th>
                      <th className="pb-2 font-medium">剩余空间</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-200">
                    {(compareRows.length ? compareRows : basket.map((item) => ({
                      symbol: item.symbol,
                      name: item.name,
                      status: 'idle' as const,
                    }))).map((row) => (
                      <tr key={row.symbol} className="border-t border-slate-800">
                        <td className="py-2">
                          <span className="font-mono text-xs text-blue-300">{row.symbol}</span>
                          <span className="ml-2 text-xs text-slate-400">{row.name}</span>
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

          <p className="text-xs leading-relaxed text-slate-500">
            结果是规则估算，不代表交易所认定，不是投资建议。日线数据估算，仅供规则参考。{report.official_status_note} {report.calculation_note} {report.regulatory_context?.note}
          </p>
        </div>
      )}
    </>
  );
};

const CountCard: React.FC<{ label: string; value: string; detail: string }> = ({ label, value, detail }) => (
  <div className="col-span-2 sm:col-span-2 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
    <p className="text-xs text-slate-400">{label}</p>
    <p className="mt-1 text-lg font-semibold tabular-nums text-white">{value}</p>
    <p className="mt-1 text-[11px] text-slate-500">{detail}</p>
  </div>
);

const ProgressRow: React.FC<{ label: string; data: SpaceRow }> = ({ label, data }) => {
  if (!data || data.deviation == null) {
    return (
      <article className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
        <strong className="text-sm text-white">{label}</strong>
        <p className="mt-1 text-xs text-slate-500">有效行情不足，暂不展示进度。</p>
      </article>
    );
  }
  return (
    <article className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-sm text-white">{label}</strong>
        <span className="text-xs text-slate-400">当前偏离 {formatDeviation(data.deviation)}</span>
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
  const bar = side === 'up' ? 'bg-red-500' : 'bg-emerald-500';
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <strong className="font-medium text-slate-200">{title}规则线 {formatSigned((side === 'up' ? 1 : -1) * threshold)}</strong>
        <span className="tabular-nums text-slate-400">{formatNumber(pct, 1)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800" role="progressbar" aria-label={`${title}偏离进度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span className={`block h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-slate-500">距离规则线 {formatRemaining(remaining, side)}</p>
    </div>
  );
};

const HorizonCard: React.FC<{ horizon: string; caption: string; rows: Record<string, HorizonRow> }> = ({ horizon, caption, rows }) => {
  const limit = rows.ordinary_3d;
  const limits = limit?.daily_limit_up == null
    ? '上市初期可能无常规涨跌幅限制'
    : `${horizon === 'T+2' ? '若前一日收盘不变，' : ''}情景涨跌停范围 ${formatNumber(limit.daily_limit_down, 2)}–${formatNumber(limit.daily_limit_up, 2)} 元`;
  return (
    <article className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <strong className="text-white">{horizon}</strong>
        <span className="text-xs text-slate-400">{caption}</span>
      </div>
      <p className="text-[11px] text-slate-500">{limits}</p>
      {UNUSUAL_RULE_GROUPS.map(([key, label]) => {
        const row = rows[key] || {};
        return (
          <div key={key} className="rounded-lg border border-slate-800/80 p-3">
            <h4 className="mb-2 text-xs font-semibold text-slate-200">{label}</h4>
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
    <div className={`rounded-md px-2 py-2 ${outside ? 'bg-amber-950/30' : 'bg-slate-950/40'}`}>
      <p className="text-[11px] text-slate-400">{label} · 距规则线 {formatRemaining(row[`${side}_remaining_pp` as const], side)}</p>
      <p className="mt-0.5 text-base font-semibold tabular-nums text-white">{price == null ? '—' : formatNumber(price, 2)}</p>
      <p className="text-[10px] text-slate-500">{side === 'up' ? '上涨收盘触线价（向上取整）' : '下跌收盘触线价（向下取整）'}</p>
      <p className={`text-[10px] ${outside ? 'text-amber-300' : 'text-slate-500'}`}>{status}</p>
    </div>
  );
};
