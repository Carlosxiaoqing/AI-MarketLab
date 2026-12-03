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
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] leading-none whitespace-nowrap ${
        official
          ? 'border-blue-500/30 bg-blue-950/40 text-blue-200'
          : 'border-slate-700/80 bg-slate-800/70 text-slate-400'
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
              className={`px-2.5 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                selected
                  ? 'bg-blue-600 text-white font-medium'
                  : official
                    ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                    : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800/70'
              }`}
            >
              {filterLabel(filter)}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] leading-relaxed text-slate-400">
        {ASHARE_BOARD_RULE_NOTE}现在可以按上证、科创板、深主板或创业板缩小范围，行业和题材这次还没有。
      </p>
    </div>
  );
};
