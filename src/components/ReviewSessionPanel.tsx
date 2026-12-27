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
    <aside className="space-y-4 lg:sticky lg:top-20 min-w-0">
      <section className="rounded-2xl border border-[#e1e5eb] bg-white p-4 sm:p-5">
        <h2 className="flex items-center justify-between text-[15px] font-semibold text-[#192333]">本次复盘<span className="text-xs font-medium tabular-nums text-[#657084]">{basket.length}</span></h2>

        {basket.length === 0 ? (
          <p className="mt-3 text-[13px] leading-relaxed text-[#657084]">暂无复盘标的</p>
        ) : (
          <ul className="mt-2 divide-y divide-[#e1e5eb]">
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

      <section className="rounded-2xl border border-[#e1e5eb] bg-white p-4 sm:p-5">
        <h2 className="text-[15px] font-semibold text-[#192333]">最近查看</h2>

        {recent.length === 0 ? (
          <p className="mt-3 text-[13px] leading-relaxed text-[#657084]">暂无记录</p>
        ) : (
          <ul className="mt-2 divide-y divide-[#e1e5eb]">
            {recent.map((item) => (
              <li key={item.symbol} className="py-3 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#192333]">{item.name}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-xs text-[#556379]">
                      <span>{item.symbol}</span>
                      <AShareBoardBadge board={item.board} />
                    </p>
                  </div>
                  {!isInReviewBasket(basket, item.symbol) && (
                    <button
                      type="button"
                      onClick={() => onAddToBasket(item)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-[#e1e5eb] px-2 py-1.5 text-xs text-[#425067] hover:text-[#2049ad] hover:bg-[#f1f4f9]"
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
  <li className="py-3 last:pb-0">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-[#192333]">{item.name}</p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-xs text-[#556379]">
          <span>{item.symbol}</span>
          <AShareBoardBadge board={item.board} />
        </p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`从本次复盘移除 ${item.symbol}`}
        className="shrink-0 rounded-lg p-2 text-[#657084] hover:bg-[#fce9ea] hover:text-[#c93840]"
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
    className="inline-flex items-center gap-1 rounded-lg border border-[#e1e5eb] px-2 py-1.5 text-xs text-[#425067] hover:text-[#2049ad] hover:bg-[#f1f4f9]"
  >
    {icon === 'market' ? <CandlestickChart className="h-3 w-3" /> : <Activity className="h-3 w-3" />}
    {label}
  </button>
);
