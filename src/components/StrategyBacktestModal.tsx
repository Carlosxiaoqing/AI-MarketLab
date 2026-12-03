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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md">
      <div ref={dialog} role="dialog" aria-modal="true" aria-label="策略教学回测" tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          if (event.key === 'Tab') {
            const elements = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, [tabindex="0"]') || []);
            const first = elements[0], last = elements.at(-1);
            if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
            if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }
        }}
        className="bg-[#0E1526] border border-slate-700 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl outline-none">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800">
          <div><h2 className="text-base font-bold text-white">策略教学回测</h2><p className="text-xs text-slate-400 mt-1">仅做历史行情模拟，不连接券商，不会产生真实买卖 · {stock.name} ({stock.symbol}) · {interval} · <span className={result.dataMode === 'market' ? 'text-cyan-300' : 'text-amber-300'}>{DATA_MODE_LABELS[result.dataMode]}</span></p></div>
          <button onClick={onClose} aria-label="关闭回测" className="p-2 rounded-lg hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5">
          <StrategyCarousel heading={<p className="text-xs text-slate-400 pt-2">选择策略，查看规则、收益与成交记录</p>} label="回测策略选择" selectedKey={template.id}>
            {STRATEGY_TEMPLATES.map((item) => <button key={item.id} onClick={() => { setSelectedId(item.id); setHover(null); }}
              aria-pressed={item.id === template.id}
              className={`p-3 rounded-xl border text-left ${item.id === template.id ? 'border-blue-500 bg-blue-600/15' : 'border-slate-800 bg-slate-900/60 hover:border-slate-600'}`}>
              <span className="text-[11px] text-blue-400">{item.badge} · {item.difficulty}</span><strong className="block text-sm text-white mt-2">{item.title}</strong>
            </button>)}
          </StrategyCarousel>
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
            <h3 className="text-sm font-bold text-white">{template.title}</h3>
            <p className="text-xs text-slate-300 leading-relaxed">{template.principle}</p>
            <p className="text-xs text-amber-200/80">{template.caveat}</p>
          </div>
          {dataStale && <p role="status" className="rounded-lg border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">行情暂时无法更新，当前显示上次数据。</p>}
          <div className="flex flex-wrap gap-2 text-xs">
            {(['backtest', 'trades', 'code'] as const).map((tab) => <button key={tab} onClick={() => setActiveTab(tab)}
              className={`px-3 py-2 rounded-lg ${activeTab === tab ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-300'}`}>
              {{ backtest: '收益曲线与指标', trades: '成交明细 (' + result.trades.length + ')', code: 'Python 源码' }[tab]}
            </button>)}
          </div>
          {activeTab === 'backtest' && (summary ? <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                ['模拟收益率', pct(summary.strategyReturnPct), '买入持有 ' + pct(summary.benchmarkReturnPct)],
                ['胜率', summary.winRate === null ? '暂无' : summary.winRate.toFixed(1) + '%', '已平仓 ' + summary.totalTrades + ' 笔'],
                ['最大回撤', summary.maxDrawdownPct.toFixed(2) + '%', ''],
              ].map(([label, value, hint]) => <div key={label} className="bg-[#0B0F19] border border-slate-800 p-3 rounded-xl">
                <p className="text-[11px] text-slate-400">{label}</p><p className="text-xl text-white font-mono font-bold mt-2">{value}</p>{hint && <p className="text-[10px] text-slate-500 mt-2">{hint}</p>}
              </div>)}
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B0F19] p-3 space-y-3">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                <span className="text-blue-300">策略 {pct((strategyCurve[current] - 1) * 100)}</span>
                <span className="text-slate-400">持有基准 {pct((benchmarkCurve[current] - 1) * 100)}</span>
                <span className="text-slate-500">{dates[current]}</span>
              </div>
              <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="策略与持有基准收益曲线"
                onMouseLeave={() => setHover(null)} onMouseMove={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect(), svgX = (event.clientX - rect.left) / rect.width * width;
                  setHover(Math.max(0, Math.min(dates.length - 1, Math.round((svgX - left) / (width - left - right) * (dates.length - 1)))));
                }}>
                {[0, .25, .5, .75, 1].map((ratio) => {
                  const value = min + (max - min) * ratio;
                  return <g key={ratio}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="#1E293B" strokeDasharray="3 3" /><text x={left - 7} y={y(value) + 4} textAnchor="end" fill="#64748B" fontSize="10">{((value - 1) * 100).toFixed(1)}%</text></g>;
                })}
                <polyline points={points(benchmarkCurve)} fill="none" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="4 4" />
                <polyline points={points(strategyCurve)} fill="none" stroke="#3B82F6" strokeWidth="2.5" />
                {hover !== null && hover < dates.length && <g><line x1={x(hover)} x2={x(hover)} y1={top} y2={height - bottom} stroke="#64748B" strokeDasharray="3 3" /><circle cx={x(hover)} cy={y(strategyCurve[hover])} r="4" fill="#60A5FA" /></g>}
                <text x={left} y={height - 7} fill="#64748B" fontSize="9">{dates[0]}</text>
                <text x={width - right} y={height - 7} fill="#64748B" fontSize="9" textAnchor="end">{dates.at(-1)}</text>
              </svg>
            </div>
            <p className="text-xs text-slate-400">剩余现金 {summary.cash.toFixed(2)} · 期末持仓市值 {summary.holdingValue.toFixed(2)} · 成交 {summary.totalOrders} 次。未平仓盈亏已计入净值，未计入胜率。</p>
          </div> : <p className="p-6 rounded-xl border border-amber-900/50 bg-amber-950/20 text-sm text-amber-200">{result.message}</p>)}
          {activeTab === 'trades' && <div className="space-y-2">
            {!result.trades.length && <p className="p-6 text-sm text-slate-500">{result.message || '暂无成交记录；最后一根 K 线产生的信号需要下一根开盘才能执行。'}</p>}
            {result.trades.map((trade, i) => <div key={i} className="p-3 border border-slate-800 rounded-lg bg-[#0B0F19] text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-3"><strong className={trade.type === 'BUY' ? 'text-red-400' : 'text-emerald-400'}>{trade.type === 'BUY' ? '买入' : '卖出'}</strong><span>{trade.date}</span><span className="font-mono">成交价 {trade.price.toFixed(4)}</span>{trade.returnPct !== undefined && <span>净收益 {pct(trade.returnPct)}</span>}</div>
              <p className="text-slate-400">{trade.reason}；数量 {trade.quantity.toFixed(4)}，手续费 {trade.fee.toFixed(2)}</p>
            </div>)}
          </div>}
          {activeTab === 'code' && <div className="space-y-3"><p className="text-xs text-slate-400">与页面使用相同策略规则、费用和成交时点。Python 独立查询真实行情，使用前复权（比例）价格；与教学数据或行情页不复权价格的结果可能不同。载入编辑器后可自行修改。</p><textarea readOnly aria-label="策略 Python 源码" value={python} rows={16} className="w-full resize-y rounded-xl border border-slate-800 bg-[#090D16] p-3 text-[11px] font-mono text-slate-300" /></div>}
          <details className="text-[11px] text-slate-400 rounded-xl border border-slate-800 p-3">
            <summary className="cursor-pointer">查看计算口径与样本信息</summary>
            <div className="space-y-2 pt-3">{result.logs.map((line, i) => <p key={i}>{line}</p>)}</div>
          </details>
        </div>
        <div className="px-5 py-3 border-t border-slate-800 flex justify-end">
          <button onClick={() => { onClose(); onOpenCodeDrawer(python); }} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs flex items-center gap-2"><Code2 className="w-4 h-4" />载入 Python 编辑器</button>
        </div>
      </div>
    </div>
  );
};
