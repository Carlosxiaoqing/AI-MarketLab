import React, { useState } from 'react';
import { StockSymbol, ValuationDataPoint } from '../types/stock';
import { TrendingUp, AlertCircle, Code, ShieldAlert, Award, Compass } from 'lucide-react';

interface ValuationChartProps {
  stock: StockSymbol;
  valuationData: ValuationDataPoint[];
  onOpenCode: () => void;
}

export const ValuationChart: React.FC<ValuationChartProps> = ({
  stock,
  valuationData,
  onOpenCode,
}) => {
  const [metric, setMetric] = useState<'pe' | 'pb'>('pe');
  const [hoveredPoint, setHoveredPoint] = useState<ValuationDataPoint | null>(null);

  const activePoint = hoveredPoint || valuationData[valuationData.length - 1];
  const pePercentile = activePoint?.pePercentile ?? 50;

  // Evaluate valuation level
  const getValuationStatus = (percentile: number) => {
    if (percentile < 25) return { text: '历史估值偏低 (低估区间)', color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/30' };
    if (percentile < 70) return { text: '历史估值适中 (合理区间)', color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/30' };
    return { text: '历史估值偏高 (高估区间)', color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/30' };
  };

  const status = getValuationStatus(pePercentile);

  // SVG Chart Dimensions
  const svgWidth = 800;
  const svgHeight = 280;
  const padding = { top: 20, right: 30, bottom: 40, left: 50 };

  const chartW = svgWidth - padding.left - padding.right;
  const chartH = svgHeight - padding.top - padding.bottom;

  const values = valuationData.map((d) => (metric === 'pe' ? d.peTTM : d.pb));
  const highs = valuationData.map((d) => (metric === 'pe' ? d.highBand : d.pb * 1.3));
  const lows = valuationData.map((d) => (metric === 'pe' ? d.lowBand : d.pb * 0.7));

  const allVals = [...values, ...highs, ...lows];
  const minVal = Math.max(0, Math.min(...allVals) * 0.85);
  const maxVal = Math.max(...allVals) * 1.15;

  const getY = (val: number) => {
    if (maxVal === minVal) return chartH / 2;
    return padding.top + chartH - ((val - minVal) / (maxVal - minVal)) * chartH;
  };

  const getX = (index: number) => {
    if (valuationData.length <= 1) return padding.left;
    return padding.left + (index / (valuationData.length - 1)) * chartW;
  };

  // Build SVG path
  const valuePath = valuationData.map((d, i) => `${getX(i)},${getY(metric === 'pe' ? d.peTTM : d.pb)}`).join(' L ');
  const highBandPath = valuationData.map((d, i) => `${getX(i)},${getY(metric === 'pe' ? d.highBand : d.pb * 1.3)}`).join(' L ');
  const midBandPath = valuationData.map((d, i) => `${getX(i)},${getY(metric === 'pe' ? d.midBand : d.pb * 1.0)}`).join(' L ');
  const lowBandPath = valuationData.map((d, i) => `${getX(i)},${getY(metric === 'pe' ? d.lowBand : d.pb * 0.7)}`).join(' L ');

  return (
    <div className="bg-[#101726] border border-slate-800 rounded-xl p-5 shadow-xl">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-white tracking-wide">
                {stock.name} ({stock.symbol}) 历史估值分位数波段
              </h2>
              <span className={`text-xs px-2 py-0.5 rounded-full border ${status.bg} ${status.color} font-medium`}>
                {status.text}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              近 3 年季度滚动 PE-TTM / PB 估值中枢与机会风险通道
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Metric switcher */}
          <div className="flex items-center bg-slate-900/90 p-1 rounded-lg border border-slate-800 text-xs">
            <button
              onClick={() => setMetric('pe')}
              className={`px-3 py-1 rounded transition-colors ${
                metric === 'pe' ? 'bg-blue-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              市盈率 PE-TTM
            </button>
            <button
              onClick={() => setMetric('pb')}
              className={`px-3 py-1 rounded transition-colors ${
                metric === 'pb' ? 'bg-blue-600 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              市净率 PB
            </button>
          </div>

          <button
            onClick={onOpenCode}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 text-xs border border-slate-700/60 transition-colors"
          >
            <Code className="w-3.5 h-3.5 text-blue-400" />
            <span>获取接口代码</span>
          </button>
        </div>
      </div>

      {/* Metric Cards Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
        <div className="bg-[#141E33]/60 border border-slate-800/60 rounded-lg p-3">
          <div className="text-xs text-slate-400">最新 PE-TTM</div>
          <div className="text-lg font-bold text-white mt-1">
            {stock.peTTM > 0 ? stock.peTTM.toFixed(1) : '-'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">行业中位数 18.4</div>
        </div>

        <div className="bg-[#141E33]/60 border border-slate-800/60 rounded-lg p-3">
          <div className="text-xs text-slate-400">历史分位数</div>
          <div className="text-lg font-bold text-blue-400 mt-1">
            {pePercentile}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">近 3 年相对位置</div>
        </div>

        <div className="bg-[#141E33]/60 border border-slate-800/60 rounded-lg p-3">
          <div className="text-xs text-slate-400">最新 PB 市净率</div>
          <div className="text-lg font-bold text-white mt-1">
            {stock.pb > 0 ? stock.pb.toFixed(2) : '-'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">净资产溢价倍数</div>
        </div>

        <div className="bg-[#141E33]/60 border border-slate-800/60 rounded-lg p-3">
          <div className="text-xs text-slate-400">总市值</div>
          <div className="text-lg font-bold text-emerald-400 mt-1">
            {stock.marketCap > 0 ? `${stock.marketCap.toLocaleString()} 亿` : '-'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">流通股现价乘数</div>
        </div>
      </div>

      {/* SVG Chart */}
      <div className="relative w-full overflow-hidden bg-slate-950/40 rounded-lg border border-slate-800/60 p-2">
        <div className="flex items-center justify-between text-xs text-slate-400 px-2 pb-1">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-blue-400 inline-block"></span>
              <span>实际{metric.toUpperCase()}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-red-400/70 inline-block border-b border-dashed"></span>
              <span>80%高估通道</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-slate-500 inline-block border-b border-dashed"></span>
              <span>50%中枢通道</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-emerald-400/70 inline-block border-b border-dashed"></span>
              <span>20%低估通道</span>
            </span>
          </div>

          {activePoint && (
            <div className="text-[11px] text-slate-300 font-mono">
              {activePoint.date} · {metric.toUpperCase()}: {(metric === 'pe' ? activePoint.peTTM : activePoint.pb).toFixed(1)} · 分位: {activePoint.pePercentile}%
            </div>
          )}
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto select-none"
            style={{ minWidth: '600px' }}
          >
            {/* Grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
              const y = padding.top + chartH * pct;
              const val = maxVal - pct * (maxVal - minVal);
              return (
                <g key={pct}>
                  <line
                    x1={padding.left}
                    y1={y}
                    x2={svgWidth - padding.right}
                    y2={y}
                    stroke="#1e293b"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padding.left - 8}
                    y={y + 4}
                    fill="#64748b"
                    fontSize="10"
                    textAnchor="end"
                  >
                    {val.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {/* X-axis labels */}
            {valuationData.map((d, i) => {
              if (i % 3 !== 0 && i !== valuationData.length - 1) return null;
              return (
                <text
                  key={d.date}
                  x={getX(i)}
                  y={svgHeight - 12}
                  fill="#64748b"
                  fontSize="10"
                  textAnchor="middle"
                >
                  {d.date}
                </text>
              );
            })}

            {/* Band lines */}
            <path d={`M ${highBandPath}`} fill="none" stroke="#f87171" strokeWidth="1.2" strokeDasharray="4 4" opacity="0.6" />
            <path d={`M ${midBandPath}`} fill="none" stroke="#94a3b8" strokeWidth="1" strokeDasharray="2 2" opacity="0.5" />
            <path d={`M ${lowBandPath}`} fill="none" stroke="#34d399" strokeWidth="1.2" strokeDasharray="4 4" opacity="0.6" />

            {/* Value Line */}
            <path d={`M ${valuePath}`} fill="none" stroke="#3b82f6" strokeWidth="2.5" />

            {/* Points & Interactive Nodes */}
            {valuationData.map((d, i) => {
              const cx = getX(i);
              const cy = getY(metric === 'pe' ? d.peTTM : d.pb);
              const isHovered = hoveredPoint?.date === d.date;

              return (
                <g
                  key={d.date}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredPoint(d)}
                  onMouseLeave={() => setHoveredPoint(null)}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 5 : 3}
                    fill={isHovered ? '#60a5fa' : '#3b82f6'}
                    stroke="#0b0f19"
                    strokeWidth="2"
                  />
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};
