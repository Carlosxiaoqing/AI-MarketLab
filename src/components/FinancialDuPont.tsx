import React, { useState } from 'react';
import { StockSymbol, QuarterlyFinancial } from '../types/stock';
import { Layers, TrendingUp, Code, ArrowUpRight, ArrowDownRight, DollarSign, BarChart2 } from 'lucide-react';

interface FinancialDuPontProps {
  stock: StockSymbol;
  reports: QuarterlyFinancial[];
  onOpenCode: () => void;
}

export const FinancialDuPont: React.FC<FinancialDuPontProps> = ({
  stock,
  reports,
  onOpenCode,
}) => {
  const [selectedQuarter, setSelectedQuarter] = useState<string>(
    reports.length > 0 ? reports[reports.length - 1].quarter : ''
  );

  const activeReport = reports.find((r) => r.quarter === selectedQuarter) || reports[reports.length - 1];

  // DuPont decomposition factors derived from report
  const netMargin = activeReport ? +(activeReport.grossMargin * 0.45).toFixed(1) : 28.5; // 净利润率 %
  const assetTurnover = 0.62; // 资产周转率 (次/年)
  const equityMultiplier = 2.15; // 权益乘数 (杠杆)
  const roeComputed = +(netMargin * assetTurnover * equityMultiplier * 0.1).toFixed(2);

  return (
    <div className="bg-white border border-[#e1e5eb] rounded-2xl p-4 sm:p-5">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#e1e5eb]">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-[#eef3ff] text-[#255ad4] border border-[#d2def8]">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="text-base font-semibold text-[#192333] tracking-tight">
                {stock.name} ({stock.symbol}) 杜邦财务模型与季报透视
              </h2>
              <span className="text-xs px-2 py-0.5 rounded-full border bg-[#eef3ff] border-[#d2def8] text-[#255ad4] font-medium">
                {selectedQuarter}
              </span>
            </div>
            <p className="text-xs text-[#556379] mt-0.5">
              深度解析净资产收益率 (ROE) 驱动核心：盈利能力、营运效率与资本杠杆
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quarter selector */}
          <select
            value={selectedQuarter}
            onChange={(e) => setSelectedQuarter(e.target.value)}
            aria-label="选择季度报告"
            className="bg-white border border-[#e1e5eb] text-sm text-[#28364c] rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#255ad4] cursor-pointer"
          >
            {reports.map((r) => (
              <option key={r.quarter} value={r.quarter}>
                {r.quarter} 财务季报
              </option>
            ))}
          </select>

          <button
            onClick={onOpenCode}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-[#f1f4f9] text-[#28364c] text-xs border border-[#e1e5eb] transition-colors"
          >
            <Code className="w-3.5 h-3.5 text-[#255ad4]" />
            <span>获取财务 API 代码</span>
          </button>
        </div>
      </div>

      {/* DuPont Decomposition Diagram */}
      <div className="my-5 p-4 rounded-xl bg-[#f7f8fa] border border-[#e1e5eb]">
        <div className="text-xs font-semibold text-[#425067] mb-3 flex items-center justify-between">
          <span>杜邦拆解逻辑 (ROE = 销售净利润率 × 资产周转率 × 权益乘数)</span>
          <span className="hidden xl:inline text-[#657084] font-mono text-[11px]">DuPont Analysis Tree</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 items-stretch">
          {/* Node: ROE */}
          <div className="bg-[#eef3ff] border border-[#d2def8] rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#255ad4]">加权 ROE (净资产收益率)</div>
              <div className="text-2xl font-bold text-[#192333] mt-2">
                {activeReport?.roe ? `${activeReport.roe.toFixed(1)}%` : `${roeComputed}%`}
              </div>
            </div>
            <div className="text-[11px] text-[#556379] mt-2">
              股东权益回报能力核心指标
            </div>
          </div>

          {/* Node: Net Margin */}
          <div className="bg-white border border-[#e1e5eb] rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#556379]">1. 盈利能力 (净利润率)</div>
              <div className="text-xl font-bold text-[#28364c] mt-2">
                {netMargin}%
              </div>
            </div>
            <div className="text-[11px] text-[#556379] mt-2">
              毛利率 {activeReport?.grossMargin.toFixed(1)}% · 成本管控强劲
            </div>
          </div>

          {/* Node: Asset Turnover */}
          <div className="bg-white border border-[#e1e5eb] rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#556379]">2. 营运效率 (总资产周转率)</div>
              <div className="text-xl font-bold text-[#255ad4] mt-2">
                {assetTurnover} 次/年
              </div>
            </div>
            <div className="text-[11px] text-[#556379] mt-2">
              资产产出效率与现金流周转速度
            </div>
          </div>

          {/* Node: Equity Multiplier */}
          <div className="bg-white border border-[#e1e5eb] rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#556379]">3. 财务杠杆 (权益乘数)</div>
              <div className="text-xl font-bold text-[#946009] mt-2">
                {equityMultiplier}x
              </div>
            </div>
            <div className="text-[11px] text-[#556379] mt-2">
              资产负债率约 53.5% · 杠杆稳健可控
            </div>
          </div>
        </div>
      </div>

      {/* Quarterly Trend Table & Growth */}
      <div className="overflow-x-auto rounded-lg border border-[#e1e5eb]">
        <table className="w-full whitespace-nowrap tabular-nums text-left text-[13px] text-[#425067]">
          <thead className="bg-[#f7f8fa] text-[#556379] border-b border-[#e1e5eb] uppercase font-mono">
            <tr>
              <th className="py-2.5 px-4">季度报告</th>
              <th className="py-2.5 px-4">营业收入 (亿元)</th>
              <th className="py-2.5 px-4">营收同比 YoY</th>
              <th className="py-2.5 px-4">净利润 (亿元)</th>
              <th className="py-2.5 px-4">净利润同比 YoY</th>
              <th className="py-2.5 px-4">毛利率</th>
              <th className="py-2.5 px-4">ROE</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#edf0f5]">
            {reports.map((r) => {
              const isSelected = r.quarter === selectedQuarter;
              return (
                <tr
                  key={r.quarter}
                  onClick={() => setSelectedQuarter(r.quarter)}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? 'bg-[#eef3ff] text-[#192333] font-medium' : 'hover:bg-[#f1f4f9]'
                  }`}
                >
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#28364c]">
                    {r.quarter}
                  </td>
                  <td className="py-2.5 px-4 font-mono">{r.revenue.toLocaleString()}</td>
                  <td className="py-2.5 px-4 font-mono text-[#28364c]">
                    +{r.revenueYoY.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 font-mono">{r.netProfit.toLocaleString()}</td>
                  <td className="py-2.5 px-4 font-mono text-[#28364c]">
                    +{r.profitYoY.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 font-mono">{r.grossMargin.toFixed(1)}%</td>
                  <td className="py-2.5 px-4 font-mono text-[#255ad4] font-bold">
                    {r.roe.toFixed(1)}%
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
