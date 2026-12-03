import React, { useMemo } from 'react';
import { Sparkles, TrendingUp, Code2 } from 'lucide-react';
import { StockSymbol, KlineBar, KlineInterval } from '../types/stock';
import { STRATEGY_TEMPLATES } from '../data/strategyTemplates';
import { executeBacktestStrategy, DATA_MODE_LABELS } from '../utils/strategyEngine';
import { StrategyCarousel } from './StrategyCarousel';

interface StrategyShowcaseProps {
  stock: StockSymbol; bars: KlineBar[]; interval: KlineInterval;
  onOpenBacktestModal: (strategyId: string) => void;
  onLoadStrategyCodeToDrawer: (strategyId: string) => void;
}
export const StrategyShowcase: React.FC<StrategyShowcaseProps> = ({
  stock, bars, interval, onOpenBacktestModal, onLoadStrategyCodeToDrawer,
}) => {
  const results = useMemo(() => STRATEGY_TEMPLATES.map((template) => executeBacktestStrategy(template.id, bars, stock)), [bars, stock]);
  const mode = results[0].dataMode;
  return (
    <section className="bg-[#0F172A]/85 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
      <StrategyCarousel heading={<div className="space-y-2">
        <h3 className="flex flex-wrap items-center gap-2 text-base font-bold text-white">
          <Sparkles className="w-4 h-4 text-blue-400" /> 小白量化策略精选
          <span className="text-[10px] font-normal text-amber-300 px-2 py-0.5 rounded border border-amber-800/40 bg-amber-950/40">规则学习 · 教学回测</span>
        </h3>
        <p className="text-xs text-slate-400">选择一个策略，查看规则和模拟结果。</p>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
          <span className={mode === 'market' ? 'text-cyan-300' : 'text-amber-300'}>{DATA_MODE_LABELS[mode]}</span>
          {mode === 'market' && <span className="text-slate-400">{stock.name} ({stock.symbol}) · {interval} · {bars.length} 条</span>}
        </div>
      </div>}>
        {STRATEGY_TEMPLATES.map((template, index) => {
          const result = results[index], stats = result.summary;
          return (
            <article key={template.id} className="bg-[#0B0F19] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-blue-400 bg-blue-950/60 border border-blue-800/40 px-2 py-0.5 rounded">{template.badge}</span>
                  <span className="text-slate-400">{template.difficulty}</span>
                </div>
                <div><h4 className="text-sm font-bold text-white">{template.title}</h4><p className="text-xs text-slate-400 mt-2 leading-relaxed">{template.tagline}</p></div>
                <p className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 text-[11px] text-slate-300 leading-relaxed">{template.principle}</p>
                <p className="text-[11px] text-amber-200/70 leading-relaxed">{template.caveat}</p>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="bg-[#080C14] p-2 rounded-lg border border-slate-800/60">
                    <div className="text-slate-400">历史收益率</div>
                    <div className={`font-mono font-bold mt-1 ${stats && stats.strategyReturnPct >= 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                      {stats ? (stats.strategyReturnPct >= 0 ? '+' : '') + stats.strategyReturnPct.toFixed(1) + '%' : '暂无'}
                    </div>
                  </div>
                  <div className="bg-[#080C14] p-2 rounded-lg border border-slate-800/60">
                    <div className="text-slate-400">{template.id === 'value_dca' ? '定投买入次数' : '历史交易胜率'}</div>
                    <div className="font-mono font-bold text-amber-300 mt-1">{template.id === 'value_dca'
                      ? (stats ? stats.totalOrders + ' 次' : '暂无') : stats?.winRate != null ? stats.winRate.toFixed(1) + '%' : '暂无'}</div>
                    {template.id !== 'value_dca' && <div className="mt-1 text-[10px] text-slate-500">已平仓 {stats?.totalTrades ?? 0} 笔</div>}
                  </div>
                </div>
                {stats && <p className="text-[10px] text-slate-500 leading-relaxed">统计区间：{result.dates[0]} 至 {result.dates.at(-1)}</p>}
                {!stats && <p className="text-[11px] text-slate-500">{result.message}</p>}
              </div>
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <button onClick={() => onOpenBacktestModal(template.id)} className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" /> 查看回测与交易明细
                </button>
                <button onClick={() => onLoadStrategyCodeToDrawer(template.id)} className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs flex items-center justify-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5" /> 载入 Python 源码
                </button>
              </div>
            </article>
          );
        })}
      </StrategyCarousel>
    </section>
  );
};
