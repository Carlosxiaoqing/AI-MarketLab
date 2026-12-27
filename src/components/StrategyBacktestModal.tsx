import React, { useState, useMemo, useEffect, useRef } from 'react';
import { X, Code2 } from 'lucide-react';
import { StockSymbol, KlineBar, KlineInterval } from '../types/stock';
import { STRATEGY_TEMPLATES } from '../data/strategyTemplates';
import { executeBacktestStrategy, DATA_MODE_LABELS } from '../utils/strategyEngine';
import { StrategyCarousel } from './StrategyCarousel';

interface StrategyBacktestModalProps {
  dataStale?: boolean;
  isOpen: boolean; onClose: () => void; stock: StockSymbol; bars: KlineBar[]; interval: KlineInterval;
  onOpenCodeDrawer: (strategyCode?: string) => void; initialStrategyId?: string;
}
const pct = (value: number) => (value >= 0 ? '+' : '') + value.toFixed(2) + '%';

export const StrategyBacktestModal: React.FC<StrategyBacktestModalProps> = ({
  isOpen, onClose, stock, bars, interval, onOpenCodeDrawer, initialStrategyId, dataStale = false,
}) => {
  const [selectedId, setSelectedId] = useState(initialStrategyId || 'dual_ma');
  const [activeTab, setActiveTab] = useState<'backtest' | 'code' | 'trades'>('backtest');
  const [hover, setHover] = useState<number | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => { if (isOpen) { setSelectedId(initialStrategyId || 'dual_ma'); setHover(null); setActiveTab('backtest'); } }, [initialStrategyId, isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    return () => { document.body.style.overflow = overflow; previousFocus?.focus(); };
  }, [isOpen]);
  const template = STRATEGY_TEMPLATES.find((item) => item.id === selectedId) || STRATEGY_TEMPLATES[1];
  const result = useMemo(() => isOpen ? executeBacktestStrategy(template.id, bars, stock) : null, [isOpen, template.id, bars, stock]);
  const python = useMemo(() => template.getPythonCode(stock, '', interval, bars.length), [template, stock.symbol, interval, bars.length]);
  if (!isOpen || !result) return null;
  const { summary, dates, strategyCurve, benchmarkCurve } = result;
  const width = 720, height = 240, left = 54, right = 20, top = 18, bottom = 30;
  const min = Math.min(...strategyCurve, ...benchmarkCurve, 0.99), max = Math.max(...strategyCurve, ...benchmarkCurve, 1.01);
  const x = (i: number) => left + i / Math.max(1, dates.length - 1) * (width - left - right);
  const y = (value: number) => top + (max - value) / (max - min) * (height - top - bottom);
  const points = (values: number[]) => values.map((value, i) => x(i) + ',' + y(value)).join(' ');
  const current = hover !== null && hover < dates.length ? hover : dates.length - 1;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[rgb(15_23_42/32%)]">
      <div ref={dialog} role="dialog" aria-modal="true" aria-label="策略教学回测" tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          if (event.key === 'Tab') {
            const elements = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, summary, [tabindex="0"]') || []);
            const first = elements[0], last = elements.at(-1);
            if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
            if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }
        }}
        className="bg-white border border-[#dbe1ea] rounded-2xl w-full max-w-5xl h-[min(850px,94dvh)] flex flex-col shadow-2xl outline-none">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e1e5eb]">
          <div><h2 className="text-base font-bold text-[#192333]">策略教学回测</h2><p className="text-xs text-[#566276] mt-1">仅做历史行情模拟，不连接券商，不会产生真实买卖 · {stock.name} ({stock.symbol}) · {interval} · <span className={result.dataMode === 'market' ? 'text-[#255ad4]' : 'text-amber-800'}>{DATA_MODE_LABELS[result.dataMode]}</span></p></div>
          <button onClick={onClose} aria-label="关闭回测" className="p-2 rounded-lg hover:bg-[#f1f5ff]"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] p-4 sm:p-5 space-y-5">
          <StrategyCarousel heading={<p className="text-xs text-[#566276] pt-2">选择策略，查看规则、收益与成交记录</p>} label="回测策略选择" selectedKey={template.id}>
            {STRATEGY_TEMPLATES.map((item) => <button key={item.id} onClick={() => { setSelectedId(item.id); setHover(null); }}
              aria-pressed={item.id === template.id}
              className={`p-3 rounded-xl border text-left ${item.id === template.id ? 'border-[#255ad4] bg-[#eef3ff]' : 'border-[#e1e5eb] bg-white hover:border-[#255ad4]'}`}>
              <span className="text-xs text-[#255ad4]">{item.badge} · {item.difficulty}</span><strong className="block text-sm text-[#192333] mt-2">{item.title}</strong>
            </button>)}
          </StrategyCarousel>
          <div className="backtest-switch" role="group" aria-label="回测视图">
            {(['backtest', 'trades', 'code'] as const).map((tab) => <button key={tab} aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)}
              className={`rounded-lg ${activeTab === tab ? 'bg-[#255ad4] text-white' : 'bg-[#f0f3f7] text-[#334158]'}`}>
              {{ backtest: '收益曲线与指标', trades: '成交明细 (' + result.trades.length + ')', code: 'Python 源码' }[tab]}
            </button>)}
          </div>
          <div className="rounded-xl border border-[#e1e5eb] bg-[#f8f9fb] p-4 space-y-2">
            <h3 className="text-sm font-bold text-[#192333]">{template.title}</h3>
            <p className="text-xs text-[#334158] leading-relaxed">{template.principle}</p>
            <p className="text-xs text-amber-800">{template.caveat}</p>
          </div>
          {dataStale && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">行情暂时无法更新，当前显示上次数据。</p>}
          {activeTab === 'backtest' && (summary ? <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                ['模拟收益率', pct(summary.strategyReturnPct), '买入持有 ' + pct(summary.benchmarkReturnPct)],
                ['胜率', summary.winRate === null ? '暂无' : summary.winRate.toFixed(1) + '%', '已平仓 ' + summary.totalTrades + ' 笔'],
                ['最大回撤', summary.maxDrawdownPct.toFixed(2) + '%', ''],
              ].map(([label, value, hint]) => <div key={label} className="bg-white border border-[#e1e5eb] p-3 rounded-xl">
                <p className="text-xs text-[#566276]">{label}</p><p className="text-xl text-[#192333] font-mono font-bold mt-2">{value}</p>{hint && <p className="text-xs text-[#606d82] mt-2">{hint}</p>}
              </div>)}
            </div>
            <div className="rounded-xl border border-[#e1e5eb] bg-white p-3 space-y-3">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span className="text-[#255ad4]">策略 {pct((strategyCurve[current] - 1) * 100)}</span>
                <span className="text-[#566276]">持有基准 {pct((benchmarkCurve[current] - 1) * 100)}</span>
                <span className="text-[#606d82]">{dates[current]}</span>
              </div>
              <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="策略与持有基准收益曲线"
                onPointerLeave={() => setHover(null)} onPointerMove={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect(), svgX = (event.clientX - rect.left) / rect.width * width;
                  setHover(Math.max(0, Math.min(dates.length - 1, Math.round((svgX - left) / (width - left - right) * (dates.length - 1)))));
                }}>
                {[0, .25, .5, .75, 1].map((ratio) => {
                  const value = min + (max - min) * ratio;
                  return <g key={ratio}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="#e1e5eb" strokeDasharray="3 3" /><text x={left - 7} y={y(value) + 4} textAnchor="end" fill="#64748B" fontSize="10">{((value - 1) * 100).toFixed(1)}%</text></g>;
                })}
                <polyline points={points(benchmarkCurve)} fill="none" stroke="#7286a1" strokeWidth="1.5" strokeDasharray="4 4" />
                <polyline points={points(strategyCurve)} fill="none" stroke="#255ad4" strokeWidth="2.5" />
                {hover !== null && hover < dates.length && <g><line x1={x(hover)} x2={x(hover)} y1={top} y2={height - bottom} stroke="#64748B" strokeDasharray="3 3" /><circle cx={x(hover)} cy={y(strategyCurve[hover])} r="4" fill="#255ad4" /></g>}
                <text x={left} y={height - 7} fill="#64748B" fontSize="9">{dates[0]}</text>
                <text x={width - right} y={height - 7} fill="#64748B" fontSize="9" textAnchor="end">{dates.at(-1)}</text>
              </svg>
            </div>
            <p className="text-xs text-[#566276]">剩余现金 {summary.cash.toFixed(2)} · 期末持仓市值 {summary.holdingValue.toFixed(2)} · 成交 {summary.totalOrders} 次。未平仓盈亏已计入净值，未计入胜率。</p>
          </div> : <p className="p-6 rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-800">{result.message}</p>)}
          {activeTab === 'trades' && <div className="space-y-2">
            {!result.trades.length && <p className="p-6 text-sm text-[#606d82]">{result.message || '暂无成交记录；最后一根 K 线产生的信号需要下一根开盘才能执行。'}</p>}
            {result.trades.map((trade, i) => <div key={i} className="p-3 border border-[#e1e5eb] rounded-lg bg-white text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-3"><strong className={trade.type === 'BUY' ? 'text-red-700' : 'text-[#255ad4]'}>{trade.type === 'BUY' ? '买入' : '卖出'}</strong><span>{trade.date}</span><span className="font-mono">成交价 {trade.price.toFixed(4)}</span>{trade.returnPct !== undefined && <span>净收益 {pct(trade.returnPct)}</span>}</div>
              <p className="text-[#566276]">{trade.reason}；数量 {trade.quantity.toFixed(4)}，手续费 {trade.fee.toFixed(2)}</p>
            </div>)}
          </div>}
          {activeTab === 'code' && <div className="space-y-3"><p className="text-xs text-[#566276]">与页面使用相同策略规则、费用和成交时点。Python 独立查询真实行情，使用前复权（比例）价格；与教学数据或行情页不复权价格的结果可能不同。载入编辑器后可自行修改。</p><textarea readOnly aria-label="策略 Python 源码" value={python} rows={16} className="w-full resize-y rounded-xl border border-[#e1e5eb] bg-[#f7f8fa] p-3 text-xs font-mono text-[#334158]" /></div>}
          <details className="text-xs text-[#566276] rounded-xl border border-[#e1e5eb] p-3">
            <summary className="cursor-pointer">查看计算口径与样本信息</summary>
            <div className="space-y-2 pt-3">{result.logs.map((line, i) => <p key={i}>{line}</p>)}</div>
          </details>
        </div>
        <div className="shrink-0 px-5 py-3 border-t border-[#e1e5eb] flex justify-end">
          <button onClick={() => { onClose(); onOpenCodeDrawer(python); }} className="px-4 py-2 rounded-lg bg-[#255ad4] hover:bg-[#1b47ae] text-white text-xs flex items-center gap-2"><Code2 className="w-4 h-4" />载入 Python 编辑器</button>
        </div>
      </div>
    </div>
  );
};
