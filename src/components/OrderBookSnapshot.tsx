import React from 'react';
import { StockSymbol, OrderBook } from '../types/stock';
import { Activity, Code, Clock, BarChart3, ShieldCheck, Zap } from 'lucide-react';

interface OrderBookSnapshotProps {
  stock: StockSymbol;
  orderBook: OrderBook;
  onOpenCode: () => void;
}

export const OrderBookSnapshot: React.FC<OrderBookSnapshotProps> = ({
  stock,
  orderBook,
  onOpenCode,
}) => {
  const asks = orderBook?.asks || [];
  const bids = orderBook?.bids || [];

  const totalBidVol = bids.reduce((acc, cur) => acc + cur.volume, 0);
  const totalAskVol = asks.reduce((acc, cur) => acc + cur.volume, 0);
  const totalVol = totalBidVol + totalAskVol;

  const bidRatio = totalVol > 0 ? Math.round((totalBidVol / totalVol) * 100) : 50;
  const askRatio = 100 - bidRatio;

  const bestAsk = asks.length > 0 ? asks[asks.length - 1].price : stock.price;
  const bestBid = bids.length > 0 ? bids[0].price : stock.price;
  const spread = +(bestAsk - bestBid).toFixed(2);

  return (
    <div className="bg-[#101726] border border-slate-800 rounded-xl p-5 shadow-xl">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-white tracking-wide">
                {stock.name} ({stock.symbol}) 五档盘口观察（进阶）
              </h2>
              <span className="text-xs px-2 py-0.5 rounded-full border bg-emerald-500/10 border-emerald-500/30 text-emerald-400 font-mono flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>{orderBook?.timestamp || '实时盘口'}</span>
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              观察挂单深度、买卖力量与价差；单次快照用于观察，不提供历史收益或胜率。
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={onOpenCode}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 text-xs border border-slate-700/60 transition-colors"
          >
            <Code className="w-3.5 h-3.5 text-emerald-400" />
            <span>载入盘口查询代码</span>
          </button>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-amber-900/40 bg-amber-950/15 p-3 text-xs text-amber-200/80 space-y-1">
        <p>盘口数据来源：{orderBook.dataOrigin === 'market' ? '接口行情快照' : orderBook.dataOrigin === 'simulation' ? '模拟盘口' : '来源未确认'} · 委比 {((totalBidVol - totalAskVol) / Math.max(1, totalBidVol + totalAskVol) * 100).toFixed(2)}%</p>
        <p>挂单会随撤单和成交变化；买方挂单较多不等于未来上涨，快照无法推算回测收益或胜率。</p>
      </div>

      {/* Imbalance & Spread Bar */}
      <div className="my-4 p-3 bg-slate-950/40 border border-slate-800/80 rounded-xl">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="text-emerald-400 font-medium">
            买盘力量: {bidRatio}% ({totalBidVol.toLocaleString()} 股)
          </span>
          <span className="text-slate-400 font-mono text-[11px]">
            买卖价差 Spread: {spread > 0 ? spread.toFixed(2) : '0.01'} 元
          </span>
          <span className="text-rose-400 font-medium">
            卖盘力量: {askRatio}% ({totalAskVol.toLocaleString()} 股)
          </span>
        </div>

        {/* Ratio Bar */}
        <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden flex">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${bidRatio}%` }}
          />
          <div
            className="h-full bg-rose-500 transition-all duration-300"
            style={{ width: `${askRatio}%` }}
          />
        </div>
      </div>

      {/* 5-Level Order Book Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Sell Book (Asks) */}
        <div className="bg-slate-950/60 border border-slate-800/70 rounded-xl p-3">
          <div className="text-xs font-semibold text-rose-400 mb-2.5 flex items-center justify-between">
            <span>卖盘五档 (Asks)</span>
            <span className="text-slate-500 text-[11px]">挂单卖出量</span>
          </div>

          <div className="space-y-1.5 font-mono text-xs">
            {asks.map((ask, idx) => {
              const label = `卖 ${5 - idx}`;
              return (
                <div
                  key={idx}
                  className="relative flex items-center justify-between px-2.5 py-1.5 rounded overflow-hidden hover:bg-slate-800/50"
                >
                  {/* Depth fill background */}
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-rose-500/15 pointer-events-none transition-all duration-200"
                    style={{ width: `${Math.min(100, Math.round(ask.ratio * 100))}%` }}
                  />

                  <div className="flex items-center gap-3 z-10">
                    <span className="text-slate-500 w-10 text-[11px]">{label}</span>
                    <span className="text-rose-400 font-semibold">{ask.price.toFixed(2)}</span>
                  </div>

                  <span className="text-slate-300 z-10">{ask.volume.toLocaleString()}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Buy Book (Bids) */}
        <div className="bg-slate-950/60 border border-slate-800/70 rounded-xl p-3">
          <div className="text-xs font-semibold text-emerald-400 mb-2.5 flex items-center justify-between">
            <span>买盘五档 (Bids)</span>
            <span className="text-slate-500 text-[11px]">挂单买入量</span>
          </div>

          <div className="space-y-1.5 font-mono text-xs">
            {bids.map((bid, idx) => {
              const label = `买 ${idx + 1}`;
              return (
                <div
                  key={idx}
                  className="relative flex items-center justify-between px-2.5 py-1.5 rounded overflow-hidden hover:bg-slate-800/50"
                >
                  {/* Depth fill background */}
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-emerald-500/15 pointer-events-none transition-all duration-200"
                    style={{ width: `${Math.min(100, Math.round(bid.ratio * 100))}%` }}
                  />

                  <div className="flex items-center gap-3 z-10">
                    <span className="text-slate-500 w-10 text-[11px]">{label}</span>
                    <span className="text-emerald-400 font-semibold">{bid.price.toFixed(2)}</span>
                  </div>

                  <span className="text-slate-300 z-10">{bid.volume.toLocaleString()}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
