import { useMemo } from 'react';
import { ArrowUpRight, ChevronDown, Code2 } from 'lucide-react';
import type { StockSymbol, KlineBar, KlineInterval } from '../types/stock';
import { STRATEGY_TEMPLATES } from '../data/strategyTemplates';
import { executeBacktestStrategy, DATA_MODE_LABELS } from '../utils/strategyEngine';
import { StrategyCarousel } from './StrategyCarousel';

interface StrategyShowcaseProps {
  stock: StockSymbol; bars: KlineBar[]; interval: KlineInterval;
  onOpenBacktestModal: (strategyId: string) => void;
  onLoadStrategyCodeToDrawer: (strategyId: string) => void;
}

function MiniCurve({ values, id }: { values: number[]; id: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values), span = Math.max(...values) - min;
  const path = values.map((v, i) => (i ? 'L' : 'M') +
    (120 * i / (values.length - 1)).toFixed(2) + ' ' +
    (span ? 39 - 36 * (v - min) / span : 21).toFixed(2)).join(' ');
  return <svg viewBox="0 0 120 48" aria-hidden="true" preserveAspectRatio="none">
    <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
      <stop stopColor="currentColor" stopOpacity=".15" />
      <stop offset="1" stopColor="currentColor" stopOpacity="0" />
    </linearGradient></defs>
    <path d={path + " L120 48 H0Z"} fill={"url(#"+id+")"} />
    <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
  </svg>;
}

export function StrategyShowcase({
  stock, bars, interval, onOpenBacktestModal, onLoadStrategyCodeToDrawer,
}: StrategyShowcaseProps) {
  const results = useMemo(() => STRATEGY_TEMPLATES.map(t => executeBacktestStrategy(t.id, bars, stock)), [bars, stock]);
  const mode = results[0].dataMode;
  return <section className="strategies" aria-label="精选策略">
    <StrategyCarousel heading={<div className="picks-heading">
      <h3>精选策略</h3>
      <p>{DATA_MODE_LABELS[mode]}
        {mode === 'market' && <> · {stock.name} ({stock.symbol}) · {interval} · {bars.length} 条</>}
      </p>
    </div>}>
      {STRATEGY_TEMPLATES.map((template, index) => {
        const result = results[index], stats = result.summary;
        return <article key={template.id} className="pick surface">
          <div className="pick-top"><h4>{template.title}</h4><span>{template.difficulty}</span></div>
          <p>{template.tagline}</p>
          {stats ? <div className={"pick-result " + (stats.strategyReturnPct >= 0 ? "gain" : "loss")}>
            <div><span>回测收益率</span>
              <b className="font-mono">{stats.strategyReturnPct >= 0 ? '+' : ''}{stats.strategyReturnPct.toFixed(1)}%</b>
            </div>
            <MiniCurve values={result.strategyCurve} id={"curve-"+template.id} />
          </div> : <p>{result.message}</p>}
          <details>
            <summary>策略原理与风险 <ChevronDown size={14}/></summary>
            <div>
              <strong>{template.badge}</strong>
              <p>{template.principle}</p><p>{template.caveat}</p>
              {stats && <>
                <p>{template.id === 'value_dca' ? '定投买入 ' + stats.totalOrders + ' 次' :
                  '已平仓 ' + stats.totalTrades + ' 笔 · 胜率 ' + (stats.winRate == null ? '暂无' : stats.winRate.toFixed(1) + '%')}</p>
                <p>{result.dates[0]} 至 {result.dates.at(-1)}</p>
              </>}
            </div>
          </details>
          <div className="pick-actions">
            <button aria-label="查看回测与交易明细" onClick={() => onOpenBacktestModal(template.id)}>查看回测 <ArrowUpRight size={15}/></button>
            <button aria-label="载入 Python 源码" onClick={() => onLoadStrategyCodeToDrawer(template.id)}><Code2 size={15}/>载入 Python</button>
          </div>
        </article>;
      })}
    </StrategyCarousel>
  </section>;
}
