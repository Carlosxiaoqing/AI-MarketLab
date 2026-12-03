import React from 'react';
import { CandlestickChart, Activity, Plus, X } from 'lucide-react';
import type { ReviewItem } from '../utils/reviewSession';
import { isInReviewBasket } from '../utils/reviewSession';
import { AShareBoardBadge } from './AShareBoardFilter';

interface ReviewSessionPanelProps {
  basket: ReviewItem[];
  recent: ReviewItem[];
  onRemoveFromBasket: (symbol: string) => void;
  onAddToBasket: (item: ReviewItem) => void;
  onOpenMarket: (item: ReviewItem) => void;
  onOpenUnusual: (item: ReviewItem) => void;
}

const canOpenUnusual = (item: ReviewItem) => item.board !== null;

export const ReviewSessionPanel: React.FC<ReviewSessionPanelProps> = ({
  basket,
  recent,
  onRemoveFromBasket,
  onAddToBasket,
  onOpenMarket,
  onOpenUnusual,
}) => {
  return (
    <aside className="space-y-4 lg:sticky lg:top-20">
      <section className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-white">本次复盘</h2>
        <p className="mt-1 text-[11px] text-slate-500">只保存在这台浏览器本地，关闭站点后仍可保留到下次。</p>
        {basket.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">还没有加入本次复盘的股票。在行情标头或异动结果里点「加入本次复盘」。</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {basket.map((item) => (
              <ReviewRow
                key={item.symbol}
                item={item}
                onOpenMarket={onOpenMarket}
                onOpenUnusual={onOpenUnusual}
                onRemove={() => onRemoveFromBasket(item.symbol)}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-white">最近查看</h2>
        <p className="mt-1 text-[11px] text-slate-500">自动记下最近 10 条，不会自动全部加入本次复盘。</p>
        {recent.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">最近还没有查看过股票。</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {recent.map((item) => (
              <li key={item.symbol} className="rounded-xl border border-slate-800/80 bg-slate-900/40 px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">{item.name}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
                      <span>{item.symbol}</span>
                      <AShareBoardBadge board={item.board} />
                    </p>
                  </div>
                  {!isInReviewBasket(basket, item.symbol) && (
                    <button
                      type="button"
                      onClick={() => onAddToBasket(item)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700/80 px-2 py-1 text-[11px] text-slate-300 hover:text-white hover:bg-slate-800"
                    >
                      <Plus className="h-3 w-3" />
                      加入本次复盘
                    </button>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <MiniAction onClick={() => onOpenMarket(item)} icon="market" label="看行情" />
                  {canOpenUnusual(item) && (
                    <MiniAction onClick={() => onOpenUnusual(item)} icon="unusual" label="看异动" />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
};

const ReviewRow: React.FC<{
  item: ReviewItem;
  onOpenMarket: (item: ReviewItem) => void;
  onOpenUnusual: (item: ReviewItem) => void;
  onRemove: () => void;
}> = ({ item, onOpenMarket, onOpenUnusual, onRemove }) => (
  <li className="rounded-xl border border-slate-800/80 bg-slate-900/40 px-3 py-2">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="truncate text-sm text-white">{item.name}</p>
        <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
          <span>{item.symbol}</span>
          <AShareBoardBadge board={item.board} />
        </p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`从本次复盘移除 ${item.symbol}`}
        className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-800 hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
    <div className="mt-2 flex flex-wrap gap-1.5">
      <MiniAction onClick={() => onOpenMarket(item)} icon="market" label="看行情" />
      {canOpenUnusual(item) && (
        <MiniAction onClick={() => onOpenUnusual(item)} icon="unusual" label="看异动" />
      )}
    </div>
  </li>
);

const MiniAction: React.FC<{ onClick: () => void; icon: 'market' | 'unusual'; label: string }> = ({
  onClick, icon, label,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 px-2 py-1 text-[11px] text-slate-300 hover:text-white hover:bg-slate-800"
  >
    {icon === 'market' ? <CandlestickChart className="h-3 w-3" /> : <Activity className="h-3 w-3" />}
    {label}
  </button>
);
