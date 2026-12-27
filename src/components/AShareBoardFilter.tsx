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
          ? 'border-[#c8e8de] bg-[#eaf7f3] text-[#087d6b]'
          : 'border-[#dfe6e3] bg-[#eef3f1] text-[#586b64]'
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
                  ? 'bg-[#e2f4ed] text-[#086353] font-semibold'
                  : official
                    ? 'text-[#586b64] hover:text-[#086353] hover:bg-[#eaf3f0]'
                    : 'text-[#66756f] hover:text-[#3f554d] hover:bg-[#eaf3f0]'
              }`}
            >
              {filterLabel(filter)}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] leading-relaxed text-[#586b64]">
        {ASHARE_BOARD_RULE_NOTE}暂不支持行业和题材筛选。
      </p>
    </div>
  );
};
