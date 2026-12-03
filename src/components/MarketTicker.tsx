import React from 'react';
import { Radio } from 'lucide-react';
import type { LiveQuote } from '../services/quantdashService';
import { INDEX_STOCKS } from '../services/authenticatedMarketService';

export const MarketTicker: React.FC<{ quotes: Record<string, LiveQuote>; stale: boolean; lastSyncTime: string }> = ({ quotes, stale, lastSyncTime }) => {
  const indices = INDEX_STOCKS.map(stock => {
    const quote = quotes[stock.symbol];
    return { name: stock.name, code: stock.symbol, point: quote?.price || 0, percent: quote?.changePercent || 0, confirmed: Boolean(quote), stale };
  });
  const hasFreshData = indices.some(item => item.confirmed && !item.stale);
  return (
    <div className="w-full bg-[#0D121F] border-b border-slate-800/60 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs select-none">
      {/* Left: Market Indices with Auto-Wrap */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 flex-1 min-w-0">
        <span className="text-slate-500 font-medium flex items-center gap-1.5 shrink-0">
          <span className={'w-2 h-2 rounded-full ' + (hasFreshData ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500')}></span>
          市场大盘快讯
        </span>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {indices.map((idx) => {
            const isUp = idx.percent >= 0;
            return (
              <div key={idx.code} className="flex items-center gap-1.5 font-mono tabular-nums text-xs">
                <span className="text-slate-400 font-sans">{idx.name}</span>
                <span className={`font-semibold ${!idx.confirmed ? 'text-slate-500' : isUp ? 'text-red-400' : 'text-emerald-400'}`}>
                  {idx.confirmed ? idx.point.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '--'}
                </span>
                <span className={`text-[11px] flex items-center ${isUp ? 'text-red-400' : 'text-emerald-400'}`}>
                  {idx.confirmed ? `${isUp ? '+' : ''}${idx.percent.toFixed(2)}%` : '--'}
                </span>
                {idx.stale && <span className="text-[10px] text-amber-400">上次数据</span>}
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Sync Status */}
      <div className="hidden xl:flex items-center gap-2 text-slate-500 text-[11px] shrink-0 font-mono">
        <Radio className={'w-3 h-3 ' + (hasFreshData ? 'text-emerald-400 animate-pulse' : 'text-slate-500')} />
        <span>行情接收时间: {lastSyncTime}</span>
      </div>
    </div>
  );
};
