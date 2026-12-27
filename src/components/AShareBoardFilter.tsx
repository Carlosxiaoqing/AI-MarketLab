import React from 'react';
import {
  ASHARE_BOARD_FILTERS,
  ASHARE_BOARD_META,
  ASHARE_BOARD_RULE_NOTE,
  filterLabel,
  type AShareBoardFilter,
  type AShareBoardId,
} from '../utils/ashareBoard';

export const AShareBoardBadge: React.FC<{
  board: AShareBoardId | null | undefined;
  className?: string;
}> = ({ board, className = '' }) => {
  if (!board) return null;
  const meta = ASHARE_BOARD_META[board];
  const official = meta.official;
  return (
    <span
      title={meta.description}
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] leading-none whitespace-nowrap ${
        official
          ? 'border-[#d2def8] bg-[#eef3ff] text-[#255ad4]'
          : 'border-[#e1e5eb] bg-[#f0f3f7] text-[#556379]'
      } ${className}`}
    >
      {meta.shortLabel}
    </span>
  );
};

export const AShareBoardFilterBar: React.FC<{
  value: AShareBoardFilter;
  onChange: (value: AShareBoardFilter) => void;
  id?: string;
}> = ({ value, onChange, id }) => {
  return (
    <div className="space-y-1.5" id={id}>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="A 股大类筛选">
        {ASHARE_BOARD_FILTERS.map((filter) => {
          const selected = value === filter;
          const official = filter === 'all' || ASHARE_BOARD_META[filter].official;
          const title = filter !== 'all' ? ASHARE_BOARD_META[filter].description : '不限制大类，北交所也包含在内';
          return (
            <button
              key={filter}
              type="button"
              title={title}
              aria-pressed={selected}
              onClick={() => onChange(filter)}
              className={`px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                selected
                  ? 'bg-[#e9f0ff] text-[#2049ad] font-semibold'
                  : official
                    ? 'text-[#556379] hover:text-[#2049ad] hover:bg-[#f1f4f9]'
                    : 'text-[#657084] hover:text-[#425067] hover:bg-[#f1f4f9]'
              }`}
            >
              {filterLabel(filter)}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] leading-relaxed text-[#556379]">
        {ASHARE_BOARD_RULE_NOTE}暂不支持行业和题材筛选。
      </p>
    </div>
  );
};
