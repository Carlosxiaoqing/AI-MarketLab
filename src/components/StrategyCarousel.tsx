import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function StrategyCarousel({ heading, children, selectedKey, label = '策略卡片' }: {
  heading: React.ReactNode; children: React.ReactNode[]; label?: string; selectedKey?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ previous: false, next: false });
  const updateEdges = useCallback(() => {
    const el = track.current;
    if (el) setEdges({ previous: el.scrollLeft > 2, next: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    updateEdges();
    return () => observer.disconnect();
  }, [updateEdges, children.length]);
  useEffect(() => {
    const el = track.current;
    const selected = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!selectedKey || !el || !selected) return;
    const bounds = el.getBoundingClientRect(), item = selected.getBoundingClientRect();
    const delta = item.left < bounds.left ? item.left - bounds.left : item.right > bounds.right ? item.right - bounds.right : 0;
    if (delta) el.scrollBy({ left: delta, behavior: 'auto' });
    updateEdges();
  }, [selectedKey, updateEdges]);
  const move = (direction: number) => {
    const el = track.current;
    if (!el?.firstElementChild) return;
    const step = el.firstElementChild.getBoundingClientRect().width + parseFloat(getComputedStyle(el).columnGap || '16');
    el.scrollBy({ left: direction * step, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">{heading}</div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden sm:inline text-xs text-[#606d82] mr-1">{children.length} 个策略</span>
          <button type="button" aria-label="上一个策略" onClick={() => move(-1)} disabled={!edges.previous}
            className="rounded-lg border border-[#dbe1ea] bg-white p-2 text-[#283448] hover:bg-[#f1f5ff] disabled:opacity-45 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-[#255ad4]">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button type="button" aria-label="下一个策略" onClick={() => move(1)} disabled={!edges.next}
            className="rounded-lg border border-[#dbe1ea] bg-white p-2 text-[#283448] hover:bg-[#f1f5ff] disabled:opacity-45 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-[#255ad4]">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div ref={track} className="strategy-carousel no-scrollbar" tabIndex={0} role="region" aria-roledescription="轮播" aria-label={label}
        onScroll={updateEdges} onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault(); move(event.key === 'ArrowLeft' ? -1 : 1);
          }
        }}>
        {children}
      </div>
    </div>
  );
}
