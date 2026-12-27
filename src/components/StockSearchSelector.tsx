import { hasConfirmedQuote, formatQuoteTime } from '../utils/quoteSnapshot';
import React, { useState, useRef, useEffect } from 'react';
import { Search, ChevronDown, Check, Loader2, ArrowRight } from 'lucide-react';
import { StockSymbol, MarketType } from '../types/stock';
import { ALL_SUPPORTED_STOCKS, searchStocksInstant, searchStocksOnline, resolveStockSymbol } from '../services/quantdashService';
import {
  applyBoardFilter,
  parseAShareSymbol,
  boardOverrideMessage,
  classifyStockBoard,
  type AShareBoardFilter,
} from '../utils/ashareBoard';
import { AShareBoardBadge, AShareBoardFilterBar } from './AShareBoardFilter';

interface StockSearchSelectorProps {
  hasApiKey: boolean;
  currentStock: StockSymbol;
  onSelectStock: (stock: StockSymbol) => void;
  isLoading?: boolean;
}

export const StockSearchSelector: React.FC<StockSearchSelectorProps> = ({
  hasApiKey,
  currentStock,
  onSelectStock,
  isLoading = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<StockSymbol[]>(ALL_SUPPORTED_STOCKS);
  const [isSearching, setIsSearching] = useState(false);
  const [marketFilter, setMarketFilter] = useState<'ALL' | MarketType>('ALL');
  const [boardFilter, setBoardFilter] = useState<AShareBoardFilter>('all');
  const [boardHint, setBoardHint] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Normalize exchange prefixes before asking the lookup service. Invalid names
  // must not become synthetic Shenzhen tickers when a search returns no rows.
  const term = searchTerm.trim();
  const canonical = /^(?:SH|SZ|BJ)/i.test(term) ? parseAShareSymbol(term)?.symbol || term : term;
  // Instant local search + debounced abortable online search
  useEffect(() => {
    const trimmed = canonical;
    if (!isOpen || !trimmed) {
      setSearchResults(ALL_SUPPORTED_STOCKS);
      setIsSearching(false);
      return;
    }

    // Always replace the popular catalog once the user is typing, even if the
    // short local list has no hit (e.g. "华东"). Otherwise NVDA/AAPL stay pinned.
    const instant = searchStocksInstant(trimmed);
    setSearchResults(instant);

    // 2. Abort previous in-flight remote search
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchStocksOnline(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setSearchResults(results);
        }
      } catch {
        // keep instant results
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 120);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [canonical, isOpen]);

  const showBoardFilter = marketFilter === 'ALL' || marketFilter === 'CN';
  const activeBoardFilter: AShareBoardFilter = showBoardFilter ? boardFilter : 'all';
  const boardFiltered = applyBoardFilter(searchResults, activeBoardFilter, searchTerm);
  const filteredStocks = boardFiltered.rows.filter((s, index, rows) => {
    if (marketFilter !== 'ALL' && s.market !== marketFilter) return false;
    return rows.findIndex((row) => row.symbol.toUpperCase() === s.symbol.toUpperCase()) === index;
  });

  const getEffectiveStock = (stock: StockSymbol): StockSymbol => {
    if (stock.symbol === currentStock.symbol && hasConfirmedQuote(currentStock)) return currentStock;
    return stock;
  };

  const selectStock = (stock: StockSymbol, fromExactCode = false) => {
    const selected = getEffectiveStock(stock);
    if (activeBoardFilter !== 'all' && classifyStockBoard(selected) !== activeBoardFilter) {
      setBoardHint(boardOverrideMessage(selected, activeBoardFilter));
    } else if (fromExactCode && boardFiltered.exactOutsideFilter && boardFiltered.exactOverride) {
      setBoardHint(boardOverrideMessage(boardFiltered.exactOverride, activeBoardFilter));
    } else {
      setBoardHint(null);
    }
    onSelectStock(selected);
    setIsOpen(false);
    setSearchTerm('');
    triggerRef.current?.focus({ preventScroll: true });
  };

  const handleSelect = (stock: StockSymbol) => {
    selectStock(stock);
  };

  const direct = /^(?:\d{6}(?:\.(?:SH|SZ|BJ))?|\d{5}(?:\.HK)?|[a-z]{1,5})$/i.test(canonical)
    ? resolveStockSymbol(canonical) : null;
  const candidate = filteredStocks[0] || (direct && (marketFilter === 'ALL' || direct.market === marketFilter)
    && (activeBoardFilter === 'all' || parseAShareSymbol(canonical)) ? direct : null);
  const handleQueryCurrentInput = () => {
    if (term && candidate) selectStock(candidate, true);
  };

  return (
    <div className="relative min-w-0 w-full lg:w-auto lg:max-w-full" ref={dropdownRef}
      onKeyDown={event => {
        if (!isOpen || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }}>
      {/* Search Trigger Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          ref={triggerRef}
          aria-expanded={isOpen}
          title="搜索或切换股票"
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-2 sm:gap-3 px-3 py-2.5 bg-white hover:bg-[#f7f8fa] border border-[#e1e5eb] hover:border-[#a3b9ee] aria-expanded:border-[#255ad4] aria-expanded:ring-3 aria-expanded:ring-[#255ad4]/10 rounded-xl text-left transition-colors cursor-pointer w-full sm:w-auto max-w-full justify-between"
        >
          <Search aria-hidden="true" className="shrink-0 w-4 h-4 text-[#255ad4]" />
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-semibold text-[#192333] text-base tracking-tight">{currentStock.name}</span>
            <span className="font-mono text-xs text-[#556379] tabular-nums">
              {currentStock.symbol}
            </span>
            <AShareBoardBadge board={classifyStockBoard(currentStock)} />
            {isLoading && (
              <Loader2 className="w-3.5 h-3.5 text-[#255ad4] animate-spin" />
            )}
          </div>

          <div className="shrink-0 flex flex-col sm:flex-row items-end sm:items-center gap-0.5 sm:gap-2.5 pl-2 sm:pl-3 border-l border-[#e1e5eb] font-mono text-[13px] tabular-nums">
            <span className="text-[#192333] font-semibold">{hasConfirmedQuote(currentStock) ? currentStock.price.toFixed(2) : '--'}</span>
            <span
              className={
                !hasConfirmedQuote(currentStock) ? 'text-[#556379]' : currentStock.changePercent >= 0
                  ? 'text-[#c93840] font-medium'
                  : 'text-[#05754a] font-medium'
              }
            >
              {hasConfirmedQuote(currentStock) ? (currentStock.changePercent >= 0 ? '+' : '') + currentStock.changePercent.toFixed(2) + '%' : '--'}
            </span>
          </div>

          <ChevronDown
            className={`shrink-0 w-4 h-4 text-[#556379] transition-transform ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>

        <p className="basis-full text-xs leading-relaxed text-[#657084]" aria-live="polite">
          {!hasApiKey ? '可搜索标的并加入复盘，连接行情后显示报价' : hasConfirmedQuote(currentStock)
            ? (currentStock.quoteStatus === 'stale' ? '更新失败，保留上次报价 · ' : '') + (currentStock.quoteSource || '行情报价') + ' · 接口时间 ' + formatQuoteTime(currentStock.quoteTimestamp)
            : currentStock.quoteStatus === 'unavailable' ? '报价暂不可用，请刷新重试' : '报价加载中；目录示例价格不作为现价展示'}
        </p>
        {boardHint && (
          <p role="status" className="basis-full text-[11px] text-[#946009]">
            {boardHint}
            <button type="button" onClick={() => { setBoardFilter('all'); setBoardHint(null); }} className="ml-2 text-[#255ad4] underline underline-offset-2">
              回到全部
            </button>
          </p>
        )}

        {/* Quick Popular Switcher Pills */}
        <div className="hidden 2xl:flex w-full overflow-x-auto items-center gap-1.5 pb-1">
          {ALL_SUPPORTED_STOCKS.slice(0, 7).map((baseStock) => {
            const stock = getEffectiveStock(baseStock);
            const isSelected = stock.symbol === currentStock.symbol;
            return (
              <button
                aria-pressed={isSelected}
                key={stock.symbol}
                onClick={() => handleSelect(stock)}
                disabled={isLoading}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#edf3ff] border-[#255ad4] text-[#255ad4]'
                    : 'bg-[#f7f8fa] border-[#e1e5eb] text-[#556379] hover:text-[#2049ad] hover:border-[#99b1e7]'
                }`}
              >
                <span>{stock.name}</span>
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    stock.changePercent >= 0 ? 'text-[#c93840]' : 'text-[#05754a]'
                  }`}
                >
                  {hasConfirmedQuote(stock) ? (stock.changePercent >= 0 ? '+' : '') + stock.changePercent.toFixed(1) + '%' : '--'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Dropdown Panel */}
      {isOpen && (
        <div className="absolute top-full left-0 mt-2 w-full sm:w-[28rem] max-h-[min(34rem,72dvh)] flex flex-col bg-white border border-[#e1e5eb] rounded-2xl shadow-[0_12px_32px_rgba(25,35,51,0.12)] z-50 overflow-y-auto overscroll-contain">
          {/* Search Input Box */}
          <div className="p-3 border-b border-[#e1e5eb] bg-white space-y-2.5 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-[#556379] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleQueryCurrentInput();
                }}
                aria-label="搜索股票代码、名称或拼音"
                placeholder="股票代码、名称或拼音"
                className="w-full bg-[#f7f8fa] border border-[#e1e5eb] rounded-xl pl-9 pr-20 py-2.5 text-base sm:text-sm text-[#192333] placeholder:text-[#657084] focus:outline-none focus:border-[#255ad4] focus:ring-3 focus:ring-[#255ad4]/10 transition-colors"
                autoFocus
              />
              <button
                disabled={!term || !candidate}
                onClick={handleQueryCurrentInput}
                className="disabled:opacity-50 disabled:cursor-not-allowed absolute right-1.5 top-1/2 -translate-y-1/2 px-3 py-2 rounded-lg bg-[#255ad4] hover:bg-[#1c48b4] text-white text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>查询</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {/* Market Segment Tabs */}
            <div className="flex flex-wrap gap-2 items-center justify-between text-xs">
              <div className="flex items-center gap-1">
                {(['ALL', 'CN', 'HK', 'US'] as const).map((m) => {
                  const label =
                    m === 'ALL' ? '全部' : m === 'CN' ? 'A股' : m === 'HK' ? '港股' : '美股';
                  return (
                    <button
                      key={m}
                      aria-pressed={marketFilter === m}
                      onClick={() => setMarketFilter(m)}
                      className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                        marketFilter === m
                          ? 'bg-[#255ad4] text-white font-medium'
                          : 'text-[#556379] hover:text-[#2049ad] hover:bg-[#f1f4f9]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1 text-[#556379] text-[11px]">
                {isSearching ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin text-[#255ad4]" />
                    <span>检索中…</span>
                  </>
                ) : (
                  <span>支持 A 股名称联想</span>
                )}
              </div>
            </div>
            {showBoardFilter && <AShareBoardFilterBar value={boardFilter} onChange={setBoardFilter} />}
          </div>

          {/* Stocks List */}
          <div className="max-h-80 min-h-28 overflow-y-auto overscroll-contain divide-y divide-[#edf0f5] p-1.5">
            {searchTerm.trim() && filteredStocks.length === 0 && (
              <div role="status" className="px-3 py-5 text-center text-sm text-[#556379]">
                {isSearching
                  ? '正在检索匹配的股票…'
                  : showBoardFilter && boardFilter !== 'all'
                    ? '在当前大类下没有匹配，建议改「全部」或改用代码。'
                    : '没有找到匹配的股票'}
              </div>
            )}
            {filteredStocks.map((baseStock) => {
              const stock = getEffectiveStock(baseStock);
              const isSelected = stock.symbol === currentStock.symbol;
              const isUp = stock.changePercent >= 0;

              return (
                <button
                  key={stock.symbol}
                  onClick={() => handleSelect(stock)}
                  className={`w-full flex items-center justify-between gap-3 p-2.5 rounded-xl text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#255ad4] ${
                    isSelected ? 'bg-[#edf3ff]' : 'hover:bg-[#f7f8fa]'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <div className="shrink-0 w-8 h-8 rounded-lg bg-[#f0f3f7] flex items-center justify-center text-[11px] font-semibold text-[#425067] uppercase">
                      {stock.market}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#192333] flex items-center gap-1.5">
                        <span className="truncate">{stock.name}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#255ad4]" />}
                      </div>
                      <div className="mt-1 text-xs text-[#556379] font-mono flex flex-wrap items-center gap-1.5">
                        <span className="text-[#425067]">{stock.symbol}</span>
                        <AShareBoardBadge board={classifyStockBoard(stock)} />
                        {stock.market === 'HK' && <span className="text-[#657084]">港股</span>}
                        {stock.market === 'US' && <span className="text-[#657084]">美股</span>}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <div className="text-sm font-semibold text-[#192333]">{hasConfirmedQuote(stock) ? stock.price.toFixed(2) : '--'}</div>
                    <div className={`text-[11px] ${isUp ? 'text-[#c93840]' : 'text-[#05754a]'}`}>
                      {!hasConfirmedQuote(stock) ? '--' : stock.changePercent !== 0 ? (
                        <>
                          {isUp ? '+' : ''}
                          {stock.changePercent.toFixed(2)}%
                        </>
                      ) : (
                        '0.00%'
                      )}
                    </div>
                  </div>
                </button>
              );
            })}

            {/* Custom direct query row */}
            {term && candidate && (
              <div className="p-2 border-t border-[#e1e5eb]">
                <button
                  onClick={handleQueryCurrentInput}
                  className="w-full py-2.5 px-3 bg-[#edf3ff] hover:bg-[#dfe9ff] border border-[#d2def8] rounded-xl text-xs text-[#255ad4] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    查询「{searchTerm.trim().toUpperCase()}」
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
