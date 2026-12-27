import { formatChartVolume, timelineOffset, nearestTimelineIndex, TIMELINE_AXES, candleChange } from '../utils/marketData';
import { hasConfirmedQuote } from '../utils/quoteSnapshot';
import React, { useState, useRef, useMemo, useEffect } from 'react';
import { KlineBar, KlineInterval, StockSymbol, IntradayMinutePoint } from '../types/stock';
import {
  Download,
  Maximize2,
  Minimize2,
  Palette,
  Loader2,
  Radio,
  Clock,
  Activity,
  Layers,
  LineChart,
  BarChart2,
  RefreshCw,
  Sparkles,
  Info,
  Zap,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  isAsharesTradingTime,
} from '../utils/klineIncremental';

interface CandleChartProps {
  stock: StockSymbol;
  bars: KlineBar[];
  minutePoints?: IntradayMinutePoint[];
  prevClose?: number;
  tradeDate?: string;
  interval: KlineInterval;
  onChangeInterval: (interval: KlineInterval) => void;
  onOpenCode: () => void;
  isLoading?: boolean;
  latencyMs?: number;
  apiSource?: string;
  hasApiKey?: boolean;
  isAutoPolling?: boolean;
  lastUpdatedTime?: string;
  onRefreshNow?: () => void;
  isRefreshing?: boolean;
  onOpenStrategyModal?: () => void;
}

type MainOverlay = 'MA' | 'BOLL' | 'NONE';
type SubIndicator = 'VOLUME' | 'MACD' | 'RSI';
type ChartRenderStyle = 'candle' | 'line';

export const CandleChart: React.FC<CandleChartProps> = ({
  stock,
  bars,
  minutePoints = [],
  prevClose: suppliedClose,
  interval,
  tradeDate = '',
  onChangeInterval,
  onOpenCode,
  isLoading = false,
  latencyMs = 145,
  apiSource = '实时行情服务',
  hasApiKey = false,
  isAutoPolling = false,
  lastUpdatedTime,
  onRefreshNow,
  isRefreshing = false,
  onOpenStrategyModal,
}) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [lockedTime, setLockedTime] = useState<string | null>(null);
  const [mainOverlay, setMainOverlay] = useState<MainOverlay>('MA');
  const [subIndicator, setSubIndicator] = useState<SubIndicator>('MACD');
  const [chartStyle, setChartStyle] = useState<ChartRenderStyle>('candle');
  const [isChinaColor, setIsChinaColor] = useState(true); // Red = Up, Green = Down
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Clear hover & lock when symbol or interval changes
  useEffect(() => {
    setHoverIndex(null);
    setLockedTime(null);
  }, [stock.symbol, interval, tradeDate]);

  useEffect(() => {
    if (!isFullscreen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open], [role="dialog"]')) setIsFullscreen(false);
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', escape);
    };
  }, [isFullscreen]);

  // Direct reactive reference to props: single source of truth updated incrementally by parent
  const liveBars = bars;
  const liveMinutePoints = minutePoints;

  // Colors
  const upColor = isChinaColor ? '#d64049' : '#0b8c59';
  const downColor = isChinaColor ? '#0b8c59' : '#d64049';
  const changeClass = (up: boolean) => up === isChinaColor ? 'text-[#c93840]' : 'text-[#05754a]';

  // Sizing
  const chartHeight = isFullscreen ? 580 : 380;
  const paddingRight = interval === 'timeline' ? 106 : 70;
  const paddingLeft = 12;
  const paddingTop = 16;
  // Draw in CSS pixels on small panels. A fixed desktop canvas cropped the
  // newest bars and price axis until the user scrolled horizontally.
  const [svgWidth, setSvgWidth] = useState(860);
  useEffect(() => {
    if (!containerRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setSvgWidth(Math.min(860, Math.max(300, Math.round(entry.contentRect.width))));
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // -------------------------------------------------------------
  // A. TIMELINE (分时走势) CALCULATIONS
  // -------------------------------------------------------------
  const isTimeline = interval === 'timeline';
  // The intraday API has no VWAP or prior close. Never substitute a catalog
  // price or a quote belonging to a different trading session.
  const day = tradeDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const sameSession = !!day && hasConfirmedQuote(stock) && stock.quoteTimestamp?.slice(0, 10) === day;
  const lastClose = stock.prevClose || suppliedClose || 0;
  const hasPreviousClose = sameSession && lastClose > 0 && Number.isFinite(lastClose);
  const prevClose = hasPreviousClose ? lastClose : liveMinutePoints[0]?.price || 0;
  const timelinePoints = useMemo(() => liveMinutePoints.map(p => ({
    ...p,
    hasVwap: p.hasVwap !== false && p.avgPrice > 0 && Number.isFinite(p.avgPrice),
    change: hasPreviousClose ? p.price - prevClose : 0,
    changePercent: hasPreviousClose ? (p.price - prevClose) / prevClose * 100 : 0,
  })), [liveMinutePoints, hasPreviousClose, prevClose]);
  const chartEmpty = !(isTimeline ? timelinePoints.length : liveBars.length);
  // Keep a pinned date stable when a rolling response drops the oldest bar.
  const lockedPosition = lockedTime === null ? -1 : isTimeline
    ? timelinePoints.findIndex(p => p.time === lockedTime)
    : liveBars.findIndex(b => b.date === lockedTime);
  const lockedIndex = lockedPosition < 0 ? null : lockedPosition;

  const { timelineYMin, timelineYMax, maxDevPct, maxTimelineVol } = useMemo(() => {
    if (!isTimeline || timelinePoints.length === 0) {
      return { timelineYMin: prevClose * 0.98, timelineYMax: prevClose * 1.02, maxDevPct: 2.0, maxTimelineVol: 100 };
    }

    let maxDiff = 0;
    let maxV = 0;

    timelinePoints.forEach((p) => {
      const diff1 = Math.abs(p.price - prevClose);
      const diff2 = p.hasVwap ? Math.abs(p.avgPrice - prevClose) : 0;
      if (diff1 > maxDiff) maxDiff = diff1;
      if (diff2 > maxDiff) maxDiff = diff2;
      if (p.volume > maxV) maxV = p.volume;
    });

    const safeDiff = Math.max(prevClose * 0.015, maxDiff * 1.1);
    const yMin = +(prevClose - safeDiff).toFixed(2);
    const yMax = +(prevClose + safeDiff).toFixed(2);
    const devPct = prevClose > 0 ? +((safeDiff / prevClose) * 100).toFixed(2) : 2.0;

    return { timelineYMin: yMin, timelineYMax: yMax, maxDevPct: devPct, maxTimelineVol: maxV };
  }, [isTimeline, timelinePoints, prevClose]);

  const upperTimelineH = chartHeight * 0.68;
  const volTimelineH = chartHeight * 0.22;

  const getTimelineYPrice = (val: number) => {
    return paddingTop + (1 - (val - timelineYMin) / (timelineYMax - timelineYMin || 1)) * (upperTimelineH - paddingTop);
  };

  const getTimelineYVol = (val: number) => {
    const bottom = upperTimelineH + volTimelineH;
    return bottom - (val / (maxTimelineVol || 1)) * (volTimelineH - 6);
  };

  const timelineAxis = TIMELINE_AXES[stock.market];
  const timelineSlotW = (svgWidth - paddingLeft - paddingRight) / timelineAxis.minutes;
  const getTimelineX = (index: number) => paddingLeft + (timelineOffset(timelinePoints[index]?.time || '', stock.market) ?? 0) * timelineSlotW;

  const timelinePricePath = useMemo(() => {
    if (!isTimeline || timelinePoints.length === 0) return '';
    return timelinePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getTimelineX(i)} ${getTimelineYPrice(p.price)}`)
      .join(' ');
  }, [isTimeline, timelinePoints, timelineSlotW, stock.market, timelineYMin, timelineYMax, upperTimelineH]);

  const timelineAreaPath = useMemo(() => {
    if (!isTimeline || timelinePoints.length === 0) return '';
    const firstX = getTimelineX(0);
    const lastX = getTimelineX(timelinePoints.length - 1);
    const bottomY = upperTimelineH;
    return `${timelinePricePath} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
  }, [isTimeline, timelinePricePath, timelinePoints, timelineSlotW, upperTimelineH]);

  const timelineAvgPath = useMemo(() => {
    if (!isTimeline || timelinePoints.length === 0) return '';
    let startSegment = true;
    return timelinePoints.map((p, i) => {
      if (p.hasVwap === false) { startSegment = true; return ''; }
      const command = startSegment ? 'M' : 'L'; startSegment = false;
      return `${command} ${getTimelineX(i)} ${getTimelineYPrice(p.avgPrice)}`;
    }).join(' ').trim();
  }, [isTimeline, timelinePoints, timelineSlotW, stock.market, timelineYMin, timelineYMax, upperTimelineH]);

  // Effective index: hovered bar takes precedence, falling back to clicked/locked bar
  const effectiveIndex = hoverIndex !== null ? hoverIndex : lockedIndex;

  // Active minute point for stats
  const activeMinute =
    isTimeline && effectiveIndex !== null && timelinePoints[effectiveIndex]
      ? timelinePoints[effectiveIndex]
      : timelinePoints[timelinePoints.length - 1];

  // -------------------------------------------------------------
  // B. CANDLESTICK CALCULATIONS (FOR 1m, 5m, 15m, 60m, 1d, 1w)
  // -------------------------------------------------------------
  const currentBars = liveBars;
  const activeBar =
    !isTimeline && effectiveIndex !== null && currentBars[effectiveIndex]
      ? currentBars[effectiveIndex]
      : currentBars[currentBars.length - 1];

  // Calculate return & difference from selected historical bar to current latest price
  const historyDiff = useMemo(() => {
    if (isTimeline) {
      if (!timelinePoints || timelinePoints.length === 0) return null;
      const targetIdx = effectiveIndex !== null ? effectiveIndex : timelinePoints.length - 1;
      if (targetIdx >= timelinePoints.length - 1) return null; // Current latest point, not historical
      const histPoint = timelinePoints[targetIdx];
      const latestPoint = timelinePoints[timelinePoints.length - 1];
      const latestPrice = sameSession ? stock.price : latestPoint.price;
      const pDiff = +(latestPrice - histPoint.price).toFixed(2);
      const pctDiff = histPoint.price > 0 ? +((pDiff / histPoint.price) * 100).toFixed(2) : 0;
      const barsCount = timelinePoints.length - 1 - targetIdx;
      return {
        priceDiff: pDiff,
        percentDiff: pctDiff,
        isUp: pDiff >= 0,
        diffSign: pDiff >= 0 ? '+' : '',
        barsCount,
        histPrice: histPoint.price,
        latestPrice,
        isLocked: lockedIndex !== null && hoverIndex === null,
      };
    } else {
      if (!currentBars || currentBars.length === 0) return null;
      const targetIdx = effectiveIndex !== null ? effectiveIndex : currentBars.length - 1;
      if (targetIdx >= currentBars.length - 1) return null; // Current latest bar, not historical
      const histBar = currentBars[targetIdx];
      const latestBar = currentBars[currentBars.length - 1];
      const latestPrice = hasConfirmedQuote(stock) ? stock.price : latestBar.close;
      const pDiff = +(latestPrice - histBar.close).toFixed(2);
      const pctDiff = histBar.close > 0 ? +((pDiff / histBar.close) * 100).toFixed(2) : 0;
      const barsCount = currentBars.length - 1 - targetIdx;
      return {
        priceDiff: pDiff,
        percentDiff: pctDiff,
        isUp: pDiff >= 0,
        diffSign: pDiff >= 0 ? '+' : '',
        barsCount,
        histPrice: histBar.close,
        latestPrice,
        isLocked: lockedIndex !== null && hoverIndex === null,
      };
    }
  }, [isTimeline, timelinePoints, currentBars, effectiveIndex, stock.price, stock.quoteStatus, sameSession, lockedIndex, hoverIndex]);

  const isTradingOpen = isAsharesTradingTime();

  const timeAxisHeight = 24;
  const availableH = chartHeight - timeAxisHeight;
  const mainHeight = availableH * 0.65;
  const volumeHeight = availableH * (subIndicator === 'VOLUME' ? 0.35 : 0.16);
  const subHeight = availableH * 0.19;

  const referencePrice = hasConfirmedQuote(stock) ? stock.price : currentBars.at(-1)?.close || 0;

  const { minPrice, maxPrice, maxVol, minSub, maxSub } = useMemo(() => {
    if (isTimeline || !currentBars || currentBars.length === 0) {
      return { minPrice: 0, maxPrice: 100, maxVol: 100, minSub: 0, maxSub: 100 };
    }

    let minP = referencePrice;
    let maxP = referencePrice;
    let maxV = 0;

    currentBars.forEach((b) => {
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (b.volume > maxV) maxV = b.volume;

      if (mainOverlay === 'MA') {
        if (b.ma5 && b.ma5 < minP) minP = b.ma5;
        if (b.ma5 && b.ma5 > maxP) maxP = b.ma5;
        if (b.ma20 && b.ma20 < minP) minP = b.ma20;
        if (b.ma20 && b.ma20 > maxP) maxP = b.ma20;
      } else if (mainOverlay === 'BOLL') {
        if (b.bollLower && b.bollLower < minP) minP = b.bollLower;
        if (b.bollUpper && b.bollUpper > maxP) maxP = b.bollUpper;
      }
    });

    const pMargin = (maxP - minP) * 0.05 || 1;
    minP -= pMargin;
    maxP += pMargin;

    let minS = 0;
    let maxS = 100;
    if (subIndicator === 'MACD') {
      minS = 0;
      maxS = 0;
      currentBars.forEach((b) => {
        const dif = b.dif ?? 0;
        const dea = b.dea ?? 0;
        const macd = b.macd ?? 0;
        minS = Math.min(minS, dif, dea, macd);
        maxS = Math.max(maxS, dif, dea, macd);
      });
      const sMargin = Math.max(0.1, (maxS - minS) * 0.1);
      minS -= sMargin;
      maxS += sMargin;
    }

    return { minPrice: minP, maxPrice: maxP, maxVol: maxV, minSub: minS, maxSub: maxS };
  }, [isTimeline, currentBars, mainOverlay, subIndicator, referencePrice]);

  const nBars = currentBars.length;
  const candleSlotWidth = (svgWidth - paddingLeft - paddingRight) / Math.max(1, nBars);
  const candleBarWidth = Math.min(14, candleSlotWidth * 0.75);

  const getYPrice = (val: number) => {
    return paddingTop + (1 - (val - minPrice) / (maxPrice - minPrice)) * (mainHeight - paddingTop);
  };

  const getYVol = (val: number) => {
    const bottom = mainHeight + volumeHeight;
    return bottom - (val / (maxVol || 1)) * (volumeHeight - 6);
  };

  const getYSub = (val: number) => {
    const top = mainHeight + volumeHeight + 8;
    const height = subHeight - 12;
    return top + (1 - (val - minSub) / (maxSub - minSub || 1)) * height;
  };

  const xTimeTicks = useMemo(() => {
    if (isTimeline || !currentBars || currentBars.length === 0) return [];
    const n = currentBars.length;
    const labelWidth = interval.endsWith('m') ? 105 : 66;
    const count = Math.min(n, 6, Math.max(2, Math.floor((n - 1) * candleSlotWidth / labelWidth) + 1));
    // Evenly sample both endpoints. Appending a leftover last tick created
    // overlapping labels when n - 1 was not a multiple of the step.
    const indices = Array.from({ length: count }, (_, i) => Math.round(i * (n - 1) / (count - 1 || 1)));
    return indices.map((idx) => {
      const bar = currentBars[idx];
      const x = paddingLeft + (idx + 0.5) * candleSlotWidth;
      let label = bar.date;

      if (interval === '1y') {
        if (label.length >= 4) {
          label = label.slice(0, 4);
        }
      } else if (interval === '1mo' || interval === '1q') {
        if (label.length >= 7) {
          label = label.slice(0, 7);
        }
      } else if (interval === '1d' || interval === '1w') {
        if (label.length >= 10) {
          label = label.slice(5, 10);
        }
      } else {
        if (label.includes(' ')) {
          const parts = label.split(' ');
          const dayPart = parts[0].slice(5); // MM-DD
          const timePart = parts[1].slice(0, 5); // HH:mm
          const prevBar = idx > 0 ? currentBars[idx - 1] : null;
          const isDayChange = !prevBar || prevBar.date.slice(0, 10) !== bar.date.slice(0, 10);
          label = isDayChange ? `${dayPart} ${timePart}` : timePart;
        }
      }

      return {
        index: idx,
        x,
        label,
        fullDate: bar.date,
      };
    });
  }, [isTimeline, currentBars, candleSlotWidth, paddingLeft, interval]);

  // Indicators polylines
  const ma5Points = currentBars
    .map((b, i) => (b.ma5 ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYPrice(b.ma5)}` : ''))
    .filter(Boolean)
    .join(' ');
  const ma10Points = currentBars
    .map((b, i) => (b.ma10 ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYPrice(b.ma10)}` : ''))
    .filter(Boolean)
    .join(' ');
  const ma20Points = currentBars
    .map((b, i) => (b.ma20 ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYPrice(b.ma20)}` : ''))
    .filter(Boolean)
    .join(' ');
  const ma60Points = currentBars
    .map((b, i) => (b.ma60 ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYPrice(b.ma60)}` : ''))
    .filter(Boolean)
    .join(' ');

  const bollUpperPoints = currentBars
    .map((b, i) => (b.bollUpper ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYPrice(b.bollUpper)}` : ''))
    .filter(Boolean)
    .join(' ');
  const bollMidPoints = currentBars
    .map((b, i) => (b.bollMid ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYPrice(b.bollMid)}` : ''))
    .filter(Boolean)
    .join(' ');
  const bollLowerPoints = currentBars
    .map((b, i) => (b.bollLower ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYPrice(b.bollLower)}` : ''))
    .filter(Boolean)
    .join(' ');

  const difPoints = currentBars
    .map((b, i) => (b.dif !== undefined ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYSub(b.dif)}` : ''))
    .filter(Boolean)
    .join(' ');
  const deaPoints = currentBars
    .map((b, i) => (b.dea !== undefined ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYSub(b.dea)}` : ''))
    .filter(Boolean)
    .join(' ');

  const rsi6Points = currentBars
    .map((b, i) => (b.rsi6 !== undefined ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYSub(b.rsi6)}` : ''))
    .filter(Boolean)
    .join(' ');
  const rsi12Points = currentBars
    .map((b, i) => (b.rsi12 !== undefined ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYSub(b.rsi12)}` : ''))
    .filter(Boolean)
    .join(' ');
  const rsi24Points = currentBars
    .map((b, i) => (b.rsi24 !== undefined ? `${paddingLeft + (i + 0.5) * candleSlotWidth},${getYSub(b.rsi24)}` : ''))
    .filter(Boolean)
    .join(' ');

  // Polyline for line mode option
  const klineLinePath = useMemo(() => {
    if (isTimeline || currentBars.length === 0) return '';
    return currentBars
      .map((b, i) => `${i === 0 ? 'M' : 'L'} ${paddingLeft + (i + 0.5) * candleSlotWidth} ${getYPrice(b.close)}`)
      .join(' ');
  }, [isTimeline, currentBars, candleSlotWidth, minPrice, maxPrice, mainHeight]);

  const klineAreaPath = useMemo(() => {
    if (isTimeline || currentBars.length === 0 || !klineLinePath) return '';
    const firstX = paddingLeft + 0.5 * candleSlotWidth;
    const lastX = paddingLeft + (currentBars.length - 0.5) * candleSlotWidth;
    const bottomY = mainHeight;
    return `${klineLinePath} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
  }, [isTimeline, klineLinePath, currentBars, candleSlotWidth, mainHeight]);

  // Pointer interactions
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const ratio = x / rect.width;
    const svgX = ratio * svgWidth;

    if (isTimeline) {
      const idx = nearestTimelineIndex(timelinePoints, (svgX - paddingLeft) / timelineSlotW, stock.market);
      if (idx >= 0 && idx < timelinePoints.length) {
        setHoverIndex(idx);
      }
    } else {
      const idx = Math.floor((svgX - paddingLeft) / candleSlotWidth);
      if (idx >= 0 && idx < nBars) {
        setHoverIndex(idx);
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const ratio = x / rect.width;
    const svgX = ratio * svgWidth;

    if (isTimeline) {
      const idx = nearestTimelineIndex(timelinePoints, (svgX - paddingLeft) / timelineSlotW, stock.market);
      if (idx >= 0 && idx < timelinePoints.length) {
        setLockedTime(lockedIndex === idx ? null : timelinePoints[idx].time);
      }
    } else {
      const idx = Math.floor((svgX - paddingLeft) / candleSlotWidth);
      if (idx >= 0 && idx < nBars) {
        setLockedTime(lockedIndex === idx ? null : currentBars[idx].date);
      }
    }
  };

  const handlePointerLeave = () => {
    setHoverIndex(null);
  };

  // CSV Export
  const handleExportCSV = () => {
    if (isTimeline) {
      if (!timelinePoints || timelinePoints.length === 0) return;
      const headers = ['时间,现价,均价,分钟成交量(' + (stock.market === 'CN' && timelinePoints[0].volumeUnit === 'shares' ? '股' : '源单位') + '),分钟成交额,涨跌额,涨跌幅%'];
      const rows = timelinePoints.map(
        (p) => `${p.time},${p.price},${p.hasVwap === false ? '' : p.avgPrice},${p.volume},${p.amountAvailable === false ? '' : p.amount},${hasPreviousClose ? p.change.toFixed(4) : ''},${hasPreviousClose ? p.changePercent.toFixed(2) : ''}`
      );
      const csv = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...rows].join('\n');
      const link = document.createElement('a');
      link.href = encodeURI(csv);
      link.download = `${stock.name}_${stock.symbol}_分时数据.csv`;
      link.click();
    } else {
      if (!currentBars || currentBars.length === 0) return;
      const headers = ['日期,开盘,最高,最低,收盘,成交量(' + (stock.market === 'CN' && currentBars[0].volumeUnit === 'shares' ? '股' : '源单位') + '),成交额,MA5,MA20'];
      const rows = currentBars.map(
        (b) => `${b.date},${b.open},${b.high},${b.low},${b.close},${b.volume},${b.amountAvailable === false ? '' : b.amount},${b.ma5 ?? ''},${b.ma20 ?? ''}`
      );
      const csv = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...rows].join('\n');
      const link = document.createElement('a');
      link.href = encodeURI(csv);
      link.download = `${stock.name}_${stock.symbol}_${interval}_K线数据.csv`;
      link.click();
    }
  };

  const activeChange = activeBar ? candleChange(activeBar, currentBars[currentBars.indexOf(activeBar) - 1]) : null;
  const activeBarChange = activeChange?.amount || 0;
  const activeBarPercent = activeChange?.percent || 0;

  return (
    <div
      ref={containerRef}
      className={`bg-white border border-[#e1e5eb] rounded-2xl text-[#192333] min-w-0 ${
        isFullscreen ? 'fixed inset-2 sm:inset-4 z-50 overflow-auto shadow-xl' : 'relative overflow-hidden'
      }`}
    >
      {/* Chart Control Toolbar */}
      <div className="chart-toolbar flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-3 sm:px-4 py-3 border-b border-[#e1e5eb]">
        {/* Left: Timeframe Tabs */}
        <div role="group" aria-label="行情周期" onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          const list = Array.from(event.currentTarget.querySelectorAll('button'));
          const index = list.indexOf(event.target as HTMLButtonElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 :
            (index + (event.key === 'ArrowLeft' ? -1 : 1) + list.length) % list.length;
          event.preventDefault();
          list[next]?.focus();
        }} className="market-periods flex w-full items-center gap-0.5 overflow-x-auto">
          {[
            { id: 'timeline', label: '分时', icon: Activity },
            { id: '1m', label: '1分k', isCandle: true },
            { id: '5m', label: '5分k' },
            { id: '15m', label: '15分k' },
            { id: '30m', label: '30分k' },
            { id: '60m', label: '60分k' },
            { id: '120m', label: '120分' },
            { id: '1d', label: '日k' },
            { id: '1w', label: '周k' },
            { id: '1mo', label: '月k' },
            { id: '1q', label: '季k' },
            { id: '1y', label: '年k' },
          ].map((tab) => {
            const isSelected = interval === tab.id;
            return (
              <button
                key={tab.id}
                aria-pressed={isSelected}
                onClick={() => onChangeInterval(tab.id as KlineInterval)}
                className={`shrink-0 px-3 py-2 text-[13px] font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#255ad4] text-white font-semibold'
                    : 'text-[#556379] hover:text-[#2049ad] hover:bg-[#f1f4f9]'
                }`}
              >
                {tab.id === 'timeline' && <Activity className="w-3.5 h-3.5" />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="market-actions flex flex-wrap items-center gap-2">
          {/* Manual Refresh Button */}
          {onRefreshNow && (
            <button
              onClick={onRefreshNow}
              disabled={isRefreshing}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white hover:bg-[#f7f8fa] border border-[#e1e5eb] text-[#425067] hover:text-[#2049ad] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="重新获取报价、K 线与分时数据"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#255ad4]" />
              <span className="text-[11px]">刷新</span>
            </button>
          )}

          {/* Strategy Backtest Button */}
          {onOpenStrategyModal && (
            <button
              onClick={onOpenStrategyModal}
              disabled={isTimeline || chartEmpty}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#edf3ff] hover:bg-[#dfe9ff] border border-[#d2def8] text-[#255ad4] hover:text-[#2049ad] flex items-center gap-1.5 cursor-pointer transition-colors"
              title={isTimeline ? '切换至 K 线后可回测' : chartEmpty ? '加载 K 线后可回测' : '使用当前 K 线回测策略'}
            >
              <Zap className="w-3.5 h-3.5 text-[#255ad4]" />
              <span className="text-[11px]">策略回测</span>
            </button>
          )}

          {/* Color Switcher */}
          <button
            onClick={() => setIsChinaColor(!isChinaColor)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white hover:bg-[#f7f8fa] border border-[#e1e5eb] text-[#425067] hover:text-[#2049ad] flex items-center gap-1.5 cursor-pointer"
            title="切换涨跌颜色风格"
          >
            <Palette className="w-3.5 h-3.5 text-[#556379]" />
            <span className="text-[11px] min-w-[4em]">{isChinaColor ? 'A股红涨' : '国际绿涨'}</span>
          </button>

          {/* Export CSV */}
          <button
            onClick={handleExportCSV}
            disabled={chartEmpty}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white hover:bg-[#f7f8fa] border border-[#e1e5eb] text-[#425067] hover:text-[#2049ad] flex items-center gap-1.5 cursor-pointer"
            title="导出数据为 CSV 表格"
          >
            <Download className="w-3.5 h-3.5 text-[#556379]" />
            <span className="text-[11px]">导出CSV</span>
          </button>

          {/* Fullscreen */}
          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            aria-pressed={isFullscreen}
            className="p-1.5 text-[#556379] hover:text-[#2049ad] hover:bg-[#f1f4f9] rounded-lg cursor-pointer"
            title={isFullscreen ? '退出全屏' : '全屏看板'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>

        {/* Center: Chart Style & Indicators (Hidden in Timeline mode) */}
        {!isTimeline ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Chart Style Switcher (Candle vs Line) */}
            <div className="flex flex-wrap items-center gap-0.5 bg-[#f1f4f8] p-1 rounded-lg">
              <span className="text-[#657084] text-[11px] px-1.5">图形</span>
              <button
                aria-pressed={chartStyle === 'candle'}
                onClick={() => setChartStyle('candle')}
                className={`px-2 py-1.5 text-xs rounded-md font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                  chartStyle === 'candle'
                    ? 'bg-white text-[#255ad4] shadow-xs font-semibold'
                    : 'text-[#556379] hover:text-[#2049ad]'
                }`}
                title="标准蜡烛K线图（含开高低收柱体与上下影线）"
              >
                <BarChart2 className="w-3.5 h-3.5" />
                <span>蜡烛图</span>
              </button>
              <button
                aria-pressed={chartStyle === 'line'}
                onClick={() => setChartStyle('line')}
                className={`px-2 py-1.5 text-xs rounded-md font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                  chartStyle === 'line'
                    ? 'bg-white text-[#255ad4] shadow-xs font-semibold'
                    : 'text-[#556379] hover:text-[#2049ad]'
                }`}
                title="收盘价趋势折线图"
              >
                <LineChart className="w-3.5 h-3.5" />
                <span>折线</span>
              </button>
            </div>

            {/* Main Overlay */}
            <div className="flex flex-wrap items-center gap-0.5 bg-[#f1f4f8] p-1 rounded-lg">
              <span className="text-[#657084] text-[11px] px-1.5">主图</span>
              {(['MA', 'BOLL', 'NONE'] as MainOverlay[]).map((mo) => (
                <button
                  key={mo}
                  aria-pressed={mainOverlay === mo}
                  onClick={() => setMainOverlay(mo)}
                  className={`px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                    mainOverlay === mo ? 'bg-white text-[#255ad4] shadow-xs font-semibold' : 'text-[#556379] hover:text-[#2049ad]'
                  }`}
                >
                  {mo === 'MA' ? '均线(MA)' : mo === 'BOLL' ? '布林带' : '隐藏'}
                </button>
              ))}
            </div>

            {/* Sub Indicator */}
            <div className="flex flex-wrap items-center gap-0.5 bg-[#f1f4f8] p-1 rounded-lg">
              <span className="text-[#657084] text-[11px] px-1.5">副图</span>
              {(['MACD', 'RSI', 'VOLUME'] as SubIndicator[]).map((si) => (
                <button
                  key={si}
                  aria-pressed={subIndicator === si}
                  onClick={() => setSubIndicator(si)}
                  className={`px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                    subIndicator === si ? 'bg-white text-[#255ad4] shadow-xs font-semibold' : 'text-[#556379] hover:text-[#2049ad]'
                  }`}
                >
                  {si === 'MACD' ? 'MACD' : si === 'RSI' ? 'RSI' : '仅成交量'}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums">
            <span className="flex items-center gap-1.5 text-[#192333]">
              <span className="w-3 h-0.5 bg-[#255ad4] inline-block"></span>
              <span>现价分时线</span>
            </span>
            {timelineAvgPath && <span className="flex items-center gap-1.5 text-[#946009]">
              <span className="w-3 h-0.5 bg-[#ae730c] inline-block"></span>
              <span>当日均价线 (VWAP)</span>
            </span>}
            <span className="flex items-center gap-1.5 text-[#556379]">
              <span className="w-3 h-0.5 bg-[#8792a7] inline-block"></span>
              <span>{hasPreviousClose ? '昨收平盘线' : '首个分钟价参考'}: {prevClose > 0 ? prevClose.toFixed(2) : '--'}</span>
            </span>
          </div>
        )}

        <div className="hidden w-full items-center flex-wrap gap-2 sm:flex">
          {/* Market Trading Session Status Badge */}
          {(() => {
            const isUS = stock.market === 'US';
            const isHK = stock.market === 'HK';
            const label = isUS
              ? '美股行情'
              : isHK
              ? '港股行情'
              : isTradingOpen
              ? 'A股常规交易时段'
              : 'A股非连续竞价时段';
            const active = isUS || isHK || isTradingOpen;
            return (
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg border font-mono ${
                  active
                    ? 'text-[#255ad4] bg-[#eef3ff] border-[#d2def8]'
                    : 'text-[#556379] bg-[#f7f8fa] border-[#e1e5eb]'
                }`}
                title={label}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-[#255ad4]' : 'bg-[#8792a7]'}`} />
                <span>{label}</span>
              </span>
            );
          })()}


          <span className="text-[11px] text-[#657084]" title="图表数据来源；与上方报价时间分别显示">
            {apiSource}
          </span>

          {/* Last Updated Timestamp */}
          {lastUpdatedTime && (
            <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-[#556379] font-mono px-2 py-0.5 rounded bg-[#f7f8fa] border border-[#e1e5eb]">
              <Clock className="w-3 h-3 text-[#657084]" />
              <span title="最近成功拉取图表数据的时间；成交时间以图内时间为准">拉取 {lastUpdatedTime}</span>
            </span>
          )}

        </div>
      </div>


      {/* Stats Ribbon */}
      <div className="px-4 py-2 bg-[#f7f8fa] border-b border-[#e1e5eb] flex flex-wrap items-center justify-between text-xs font-mono tabular-nums gap-y-2 gap-x-4 select-none">
        {isTimeline && activeMinute ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[#425067]">
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-1.5 py-0.5 rounded bg-[#eef3ff] text-[#255ad4] text-[11px] font-semibold border border-[#d2def8] shrink-0">
                分时
              </span>
              <span className="font-mono text-[#28364c] whitespace-nowrap shrink-0 inline-block tabular-nums text-left font-medium">
                {day && day + ' '}{activeMinute.time}
              </span>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 font-mono tabular-nums">
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">现价: </span>
                <strong className={!hasPreviousClose ? 'text-[#425067]' : changeClass(activeMinute.changePercent >= 0)}>
                  {activeMinute.price.toFixed(2)}
                </strong>
              </span>
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">均价: </span>
                <strong className="text-[#946009] font-bold">{activeMinute.hasVwap === false ? '--' : activeMinute.avgPrice.toFixed(2)}</strong>
              </span>
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">涨跌: </span>
                <span className={!hasPreviousClose ? 'text-[#425067]' : changeClass(activeMinute.changePercent >= 0)}>
                  {!hasPreviousClose ? '--' : <>{activeMinute.changePercent >= 0 ? '+' : ''}{activeMinute.change.toFixed(2)} ({activeMinute.changePercent >= 0 ? '+' : ''}{activeMinute.changePercent.toFixed(2)}%)</>}
                </span>
              </span>
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">量: </span>
                <span className="text-[#425067]">
                  {formatChartVolume(activeMinute.volume, stock.market, activeMinute.volumeUnit)}
                </span>
              </span>

              {/* Timeline Historical Diff to Latest Price */}
              {historyDiff && (
                <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-[#e1e5eb] text-xs">
                  <span className="text-[#255ad4] font-sans font-medium flex items-center gap-1">
                    {lockedIndex !== null && <Lock className="w-3 h-3 text-[#946009]" />}
                    <span>距{sameSession ? '最新报价' : '分时末值'}:</span>
                  </span>
                  <strong className={changeClass(historyDiff.isUp)}>
                    {historyDiff.diffSign}{historyDiff.priceDiff.toFixed(2)} ({historyDiff.diffSign}{historyDiff.percentDiff.toFixed(2)}%)
                  </strong>
                  <span className="text-[#556379] text-[11px]">
                    (相隔 {historyDiff.barsCount} 根分钟线)
                  </span>
                  {lockedIndex !== null && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setLockedTime(null);
                      }}
                      className="ml-1 text-[11px] text-[#946009] hover:text-[#7b4302] underline cursor-pointer flex items-center gap-0.5"
                      title="点击解除固定"
                    >
                      <Unlock className="w-2.5 h-2.5" />
                      <span>解除</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : activeBar ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[#425067]">
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-1.5 py-0.5 rounded bg-[#eef3ff] text-[#255ad4] text-[11px] font-semibold border border-[#d2def8] shrink-0">
                {interval.toUpperCase()} {chartStyle === 'candle' ? '蜡烛' : '折线'}
              </span>
              <span className="font-mono text-[#28364c] whitespace-nowrap shrink-0 inline-block tabular-nums text-left font-medium">
                {activeBar.date}
              </span>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 font-mono tabular-nums">
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">开: </span>
                <strong className="text-[#192333]">{activeBar.open.toFixed(2)}</strong>
              </span>
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">高: </span>
                <strong className="text-[#192333]">{activeBar.high.toFixed(2)}</strong>
              </span>
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">低: </span>
                <strong className="text-[#192333]">{activeBar.low.toFixed(2)}</strong>
              </span>
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">收: </span>
                <strong className={changeClass(activeBarPercent >= 0)}>
                  {activeBar.close.toFixed(2)}
                </strong>
              </span>
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">{activeChange?.basis === 'previousClose' ? '较前收: ' : '较开盘: '}</span>
                <span className={changeClass(activeBarPercent >= 0)}>
                  {activeBarPercent >= 0 ? '+' : ''}{activeBarChange.toFixed(2)} ({activeBarPercent >= 0 ? '+' : ''}{activeBarPercent.toFixed(2)}%)
                </span>
              </span>
              <span className="inline-block whitespace-nowrap text-left">
                <span className="text-[#657084] font-sans">量: </span>
                <span className="text-[#425067]">
                  {formatChartVolume(activeBar.volume, stock.market, activeBar.volumeUnit)}
                </span>
              </span>

              {/* K-line Historical Diff to Latest Price */}
              {historyDiff && (
                <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-[#e1e5eb] text-xs">
                  <span className="text-[#255ad4] font-sans font-medium flex items-center gap-1">
                    {lockedIndex !== null && <Lock className="w-3 h-3 text-[#946009]" />}
                    <span>距{hasConfirmedQuote(stock) ? '最新报价' : '末根收盘'}:</span>
                  </span>
                  <strong className={changeClass(historyDiff.isUp)}>
                    {historyDiff.diffSign}{historyDiff.priceDiff.toFixed(2)} ({historyDiff.diffSign}{historyDiff.percentDiff.toFixed(2)}%)
                  </strong>
                  <span className="text-[#556379] text-[11px]">
                    (距今 {historyDiff.barsCount} 根K线)
                  </span>
                  {lockedIndex !== null && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setLockedTime(null);
                      }}
                      className="ml-1 text-[11px] text-[#946009] hover:text-[#7b4302] underline cursor-pointer flex items-center gap-0.5"
                      title="点击解除固定"
                    >
                      <Unlock className="w-2.5 h-2.5" />
                      <span>解除锁定</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* Legend */}
        {!isTimeline && activeBar && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            {mainOverlay === 'MA' && (
              <>
                <span className="text-[#946009]">MA5: {activeBar.ma5?.toFixed(2) ?? '-'}</span>
                <span className="text-[#186ba3]">MA10: {activeBar.ma10?.toFixed(2) ?? '-'}</span>
                <span className="text-[#8055b0]">MA20: {activeBar.ma20?.toFixed(2) ?? '-'}</span>
                <span className="text-[#b84d15]">MA60: {activeBar.ma60?.toFixed(2) ?? '-'}</span>
              </>
            )}
            {mainOverlay === 'BOLL' && (
              <>
                <span className="text-[#946009]">UPPER: {activeBar.bollUpper?.toFixed(2) ?? '-'}</span>
                <span className="text-[#425067]">MID: {activeBar.bollMid?.toFixed(2) ?? '-'}</span>
                <span className="text-[#186ba3]">LOWER: {activeBar.bollLower?.toFixed(2) ?? '-'}</span>
              </>
            )}
            {subIndicator === 'MACD' && (
              <>
                <span className="text-[#255ad4]">DIF: {activeBar.dif?.toFixed(3) ?? '-'}</span>
                <span className="text-[#946009]">DEA: {activeBar.dea?.toFixed(3) ?? '-'}</span>
                <span className={changeClass((activeBar.macd ?? 0) >= 0)}>
                  MACD: {activeBar.macd?.toFixed(3) ?? '-'}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* SVG Canvas */}
      <div className="relative w-full min-h-64 overflow-x-auto select-none bg-white">
      {/* Loading Overlay: Only for cold initial load when no bars exist yet */}
      {isLoading && (isTimeline ? timelinePoints.length === 0 : liveBars.length === 0) && (
        <div className="absolute inset-0 bg-white/95 z-30 flex flex-col items-center justify-center gap-3">
          <div className="flex items-center gap-2 text-[#255ad4]">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="text-sm font-semibold text-[#192333]">
              正在获取【{stock.name} ({stock.symbol})】行情...
            </span>
          </div>
          <span className="text-xs text-[#556379] font-mono">
            正在尝试可用行情来源，请稍候
          </span>
        </div>
      )}

        {!isLoading && (isTimeline ? timelinePoints.length === 0 : liveBars.length === 0) && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white text-center px-4">
            <span className="text-base font-semibold text-[#192333]">{hasApiKey ? '暂时没有可显示的行情数据' : '先设置行情 Key，再加载体验数据'}</span>
            <span className="max-w-md text-[13px] leading-relaxed text-[#556379]">
              {hasApiKey
                ? `免费 A 股建议先选择日K；分钟K或实时快照可能没有权限。接口反馈：${apiSource || '暂无'}`
                : '设置 Key 后会加载当前标的。刷新页面后需要重新输入，行情范围取决于套餐权限。'}
            </span>
            <span className="text-xs text-[#657084]">{isAutoPolling ? '自动刷新已开启。' : '自动刷新默认关闭；查询范围受当前套餐支持。'}</span>
            <button onClick={onRefreshNow} disabled={isRefreshing} className="rounded-xl bg-[#255ad4] hover:bg-[#1c48b4] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {isRefreshing ? '正在查询…' : hasApiKey ? '手动查询一次' : '设置行情 Key'}
            </button>
          </div>
        )}
        <svg
          viewBox={`0 0 ${svgWidth} ${chartHeight}`}
          className="w-full h-auto cursor-crosshair block"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
        >
          <defs>
            <linearGradient id="timelineGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#255ad4" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#255ad4" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* ------------------------------------------------------------- */}
          {/* TIMELINE SVG RENDERING (分时走势图)                           */}
          {/* ------------------------------------------------------------- */}
          {isTimeline ? (
            <g>
              {/* Reference Grid Lines */}
              {/* Upper Line (+Max%) */}
              <line
                x1={paddingLeft}
                y1={paddingTop}
                x2={svgWidth - paddingRight}
                y2={paddingTop}
                stroke="#e4e9f1"
                strokeDasharray="2 2"
              />
              <text x={svgWidth - paddingRight + 6} y={paddingTop + 3} fill={upColor} fontSize="10" fontFamily="monospace">
                +{maxDevPct.toFixed(2)}%
              </text>
              <text x={svgWidth - paddingRight + 52} y={paddingTop + 3} fill="#5b687e" fontSize="10" fontFamily="monospace">
                {timelineYMax.toFixed(2)}
              </text>

              {/* Zero Center Line (prevClose) */}
              <line
                x1={paddingLeft}
                y1={getTimelineYPrice(prevClose)}
                x2={svgWidth - paddingRight}
                y2={getTimelineYPrice(prevClose)}
                stroke="#9aa6bb"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={svgWidth - paddingRight + 6}
                y={getTimelineYPrice(prevClose) + 3}
                fill="#606e85"
                fontSize="10"
                fontFamily="monospace"
              >
                0.00%
              </text>
              <text
                x={svgWidth - paddingRight + 52}
                y={getTimelineYPrice(prevClose) + 3}
                fill="#606e85"
                fontSize="10"
                fontFamily="monospace"
              >
                {prevClose.toFixed(2)}
              </text>

              {/* Lower Line (-Max%) */}
              <line
                x1={paddingLeft}
                y1={upperTimelineH}
                x2={svgWidth - paddingRight}
                y2={upperTimelineH}
                stroke="#e4e9f1"
                strokeDasharray="2 2"
              />
              <text x={svgWidth - paddingRight + 6} y={upperTimelineH - 2} fill={downColor} fontSize="10" fontFamily="monospace">
                -{maxDevPct.toFixed(2)}%
              </text>
              <text x={svgWidth - paddingRight + 52} y={upperTimelineH - 2} fill="#5b687e" fontSize="10" fontFamily="monospace">
                {timelineYMin.toFixed(2)}
              </text>

              {/* Volume subchart divider line */}
              <line
                x1={paddingLeft}
                y1={upperTimelineH + volTimelineH}
                x2={svgWidth - paddingRight}
                y2={upperTimelineH + volTimelineH}
                stroke="#d0d7e2"
                strokeWidth="1"
              />

              {/* Vertical time grid lines (09:30, 10:30, 11:30/13:00, 14:00, 15:00) */}
              {timelineAxis.ticks.map(([m, timeLabel], idx) => {
                if (svgWidth < 415 && idx % 2) return null;
                const x = paddingLeft + m * timelineSlotW;
                return (
                  <g key={m}>
                    <line
                      x1={x}
                      y1={paddingTop}
                      x2={x}
                      y2={upperTimelineH + volTimelineH}
                      stroke="#e4e9f1"
                      strokeDasharray="2 2"
                      strokeWidth="0.8"
                    />
                    <text
                      x={x}
                      y={upperTimelineH + volTimelineH + 13}
                      fill="#5b687e"
                      fontSize="9.5"
                      fontFamily="monospace"
                      textAnchor={idx === 0 ? 'start' : idx === 4 ? 'end' : 'middle'}
                    >
                      {timeLabel}
                    </text>
                  </g>
                );
              })}

              {/* Translucent Area under price line */}
              {timelineAreaPath && <path d={timelineAreaPath} fill="url(#timelineGradient)" />}

              {/* Minute Volume Bars */}
              {timelinePoints.map((p, i) => {
                const x = getTimelineX(i);
                const yV = getTimelineYVol(p.volume);
                const bottom = upperTimelineH + volTimelineH;
                const h = Math.max(1, bottom - yV);
                const isUp = i === 0 ? p.price >= prevClose : p.price >= timelinePoints[i - 1].price;
                const col = isUp ? upColor : downColor;

                return (
                  <rect
                    key={i}
                    x={x}
                    y={yV}
                    width={timelineSlotW * 0.8}
                    height={h}
                    fill={col}
                    fillOpacity="0.7"
                  />
                );
              })}

              {/* Yellow VWAP line */}
              {timelineAvgPath && (
                <path d={timelineAvgPath} fill="none" stroke="#ae730c" strokeWidth="1.2" strokeLinecap="round" />
              )}

              {/* White Price line */}
              {timelinePricePath && (
                <path d={timelinePricePath} fill="none" stroke="#255ad4" strokeWidth="1.9" strokeLinecap="round" />
              )}

              {/* Interactive Crosshair for Timeline */}
              {effectiveIndex !== null && effectiveIndex < timelinePoints.length && (
                <g>
                  <line
                    x1={getTimelineX(effectiveIndex)}
                    y1={paddingTop}
                    x2={getTimelineX(effectiveIndex)}
                    y2={upperTimelineH + volTimelineH}
                    stroke={lockedIndex === effectiveIndex ? '#99590a' : '#606e85'}
                    strokeWidth={lockedIndex === effectiveIndex ? '1.5' : '1'}
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={paddingLeft}
                    y1={getTimelineYPrice(timelinePoints[effectiveIndex].price)}
                    x2={svgWidth - paddingRight}
                    y2={getTimelineYPrice(timelinePoints[effectiveIndex].price)}
                    stroke={lockedIndex === effectiveIndex ? '#99590a' : '#606e85'}
                    strokeWidth="0.8"
                    strokeDasharray="3 3"
                  />

                  {/* Price Tag */}
                  <rect
                    x={svgWidth - paddingRight + 2}
                    y={getTimelineYPrice(timelinePoints[effectiveIndex].price) - 9}
                    width={58}
                    height={18}
                    fill="#1f3560"
                    stroke="#9aa6bb"
                    strokeWidth="0.8"
                    rx="3"
                  />
                  <text
                    x={svgWidth - paddingRight + 5}
                    y={getTimelineYPrice(timelinePoints[effectiveIndex].price) + 3.5}
                    fill="#ffffff"
                    fontSize="9.5"
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    {timelinePoints[effectiveIndex].price.toFixed(2)}
                  </text>

                  {/* Floating Price Comparison Pill */}
                  {historyDiff && (
                    <g
                      transform={`translate(${Math.max(
                        paddingLeft,
                        Math.min(svgWidth - paddingRight - 190, getTimelineX(effectiveIndex) - 95)
                      )}, ${paddingTop + 6})`}
                    >
                      <rect
                        width={190}
                        height={22}
                        rx="5"
                        fill="#ffffff"
                        stroke={historyDiff.isUp ? upColor : downColor}
                        strokeWidth="1.2"
                      />
                      <text
                        x={95}
                        y={15}
                        className={changeClass(historyDiff.isUp)} fill="currentColor"
                        fontSize="10"
                        fontFamily="monospace"
                        fontWeight="bold"
                        textAnchor="middle"
                      >
                        {lockedIndex === effectiveIndex ? '🔒 ' : ''}距参考价 {historyDiff.diffSign}{historyDiff.priceDiff.toFixed(2)} ({historyDiff.diffSign}{historyDiff.percentDiff.toFixed(2)}%)
                      </text>
                    </g>
                  )}
                </g>
              )}
            </g>
          ) : (
            /* ------------------------------------------------------------- */
            /* CANDLESTICK RENDERING (1m, 5m, 15m, 60m, 1d, 1w)              */
            /* ------------------------------------------------------------- */
            <g>
              {/* Background Price Grid Lines */}
              {[0.2, 0.4, 0.6, 0.8].map((ratio) => {
                const y = paddingTop + ratio * (mainHeight - paddingTop);
                const priceVal = maxPrice - ratio * (maxPrice - minPrice);
                return (
                  <g key={ratio}>
                    <line
                      x1={paddingLeft}
                      y1={y}
                      x2={svgWidth - paddingRight}
                      y2={y}
                      stroke="#e4e9f1"
                      strokeDasharray="3 3"
                      strokeWidth="0.8"
                    />
                    <text x={svgWidth - paddingRight + 8} y={y + 3} fill="#5b687e" fontSize="10" fontFamily="monospace">
                      {priceVal.toFixed(2)}
                    </text>
                  </g>
                );
              })}

              {/* Dividers */}
              <line x1={paddingLeft} y1={mainHeight} x2={svgWidth - paddingRight} y2={mainHeight} stroke="#d0d7e2" strokeWidth="1" />
              <line
                x1={paddingLeft}
                y1={mainHeight + volumeHeight}
                x2={svgWidth - paddingRight}
                y2={mainHeight + volumeHeight}
                stroke="#d0d7e2"
                strokeWidth="1"
              />

              {/* Bollinger Band Shaded Area */}
              {mainOverlay === 'BOLL' && bollUpperPoints && bollLowerPoints && (
                <path
                  d={`M ${bollUpperPoints} L ${bollLowerPoints.split(' ').reverse().join(' ')} Z`}
                  fill="#255ad4"
                  fillOpacity="0.08"
                />
              )}

              {/* Mode: Line / Mountain Area Chart */}
              {chartStyle === 'line' && (
                <g>
                  {klineAreaPath && <path d={klineAreaPath} fill="url(#timelineGradient)" />}
                  {klineLinePath && (
                    <path d={klineLinePath} fill="none" stroke="#255ad4" strokeWidth="2" strokeLinecap="round" />
                  )}
                </g>
              )}

              {/* Candlesticks & Volume Bars */}
              {currentBars.map((b, i) => {
                const isUp = b.close >= b.open;
                const barColor = isUp ? upColor : downColor;
                const xCenter = paddingLeft + (i + 0.5) * candleSlotWidth;
                const yHigh = getYPrice(b.high);
                const yLow = getYPrice(b.low);
                const yOpen = getYPrice(b.open);
                const yClose = getYPrice(b.close);

                const candleTop = Math.min(yOpen, yClose);
                const candleH = Math.max(1.5, Math.abs(yClose - yOpen));

                const vY = getYVol(b.volume);
                const vBottom = mainHeight + volumeHeight;
                const vH = Math.max(1, vBottom - vY);

                return (
                  <g key={i}>
                    {/* Candlestick Wicks & Bodies (only in candle mode) */}
                    {chartStyle === 'candle' && (
                      <>
                        {/* Shadow / Wick */}
                        <line
                          x1={xCenter}
                          y1={yHigh}
                          x2={xCenter}
                          y2={yLow}
                          stroke={barColor}
                          strokeWidth={Math.min(1.2, candleBarWidth)}
                        />

                        {/* Candle Body */}
                        <rect
                          x={xCenter - candleBarWidth / 2}
                          y={candleTop}
                          width={candleBarWidth}
                          height={candleH}
                          fill={barColor}
                          stroke={barColor}
                          strokeWidth={Math.min(0.8, candleSlotWidth * 0.15)}
                          rx="1"
                        />
                      </>
                    )}

                    {/* Volume Bar */}
                    <rect
                      x={xCenter - candleBarWidth / 2}
                      y={vY}
                      width={candleBarWidth}
                      height={vH}
                      fill={barColor}
                      fillOpacity="0.65"
                      rx="0.5"
                    />

                    {/* MACD Histogram */}
                    {subIndicator === 'MACD' && b.macd !== undefined && (
                      <rect
                        x={xCenter - candleBarWidth / 2}
                        y={b.macd >= 0 ? getYSub(b.macd) : getYSub(0)}
                        width={candleBarWidth}
                        height={Math.max(1, Math.abs(getYSub(b.macd) - getYSub(0)))}
                        fill={b.macd >= 0 ? upColor : downColor}
                        fillOpacity="0.75"
                        rx="0.5"
                      />
                    )}
                  </g>
                );
              })}

              {/* Dynamic Real-time Price Line for latest tick */}
              {currentBars.length > 0 && (
                <g>
                  <line
                    x1={paddingLeft}
                    y1={getYPrice(referencePrice)}
                    x2={svgWidth - paddingRight}
                    y2={getYPrice(referencePrice)}
                    stroke={
                      referencePrice >= currentBars[currentBars.length - 1].open
                        ? upColor
                        : downColor
                    }
                    strokeDasharray="2 2"
                    strokeWidth="1"
                  />
                  <rect
                    x={svgWidth - paddingRight + 2}
                    y={getYPrice(referencePrice) - 8}
                    width={58}
                    height={16}
                    fill={
                      referencePrice >= currentBars[currentBars.length - 1].open
                        ? upColor
                        : downColor
                    }
                    rx="3"
                  />
                  <text
                    x={svgWidth - paddingRight + 6}
                    y={getYPrice(referencePrice) + 4}
                    fill="#FFFFFF"
                    fontSize="9.5"
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    {referencePrice.toFixed(2)}
                  </text>
                </g>
              )}

              {/* Moving Averages */}
              {mainOverlay === 'MA' && (
                <>
                  {ma5Points && <polyline points={ma5Points} fill="none" stroke="#ae730c" strokeWidth="1.5" strokeLinecap="round" />}
                  {ma10Points && <polyline points={ma10Points} fill="none" stroke="#186ba3" strokeWidth="1.5" strokeLinecap="round" />}
                  {ma20Points && <polyline points={ma20Points} fill="none" stroke="#8055b0" strokeWidth="1.5" strokeLinecap="round" />}
                  {ma60Points && <polyline points={ma60Points} fill="none" stroke="#b84d15" strokeWidth="1.5" strokeLinecap="round" />}
                </>
              )}

              {/* Bollinger Lines */}
              {mainOverlay === 'BOLL' && (
                <>
                  {bollUpperPoints && <polyline points={bollUpperPoints} fill="none" stroke="#ae730c" strokeWidth="1.2" strokeDasharray="2 2" />}
                  {bollMidPoints && <polyline points={bollMidPoints} fill="none" stroke="#606e85" strokeWidth="1.2" />}
                  {bollLowerPoints && <polyline points={bollLowerPoints} fill="none" stroke="#186ba3" strokeWidth="1.2" strokeDasharray="2 2" />}
                </>
              )}

              {/* MACD Lines */}
              {subIndicator === 'MACD' && (
                <>
                  <line x1={paddingLeft} y1={getYSub(0)} x2={svgWidth - paddingRight} y2={getYSub(0)} stroke="#9aa6bb" strokeWidth="0.8" strokeDasharray="2 2" />
                  {difPoints && <polyline points={difPoints} fill="none" stroke="#255ad4" strokeWidth="1.3" />}
                  {deaPoints && <polyline points={deaPoints} fill="none" stroke="#ae730c" strokeWidth="1.3" />}
                </>
              )}

              {/* RSI Lines */}
              {subIndicator === 'RSI' && (
                <>
                  <line x1={paddingLeft} y1={getYSub(80)} x2={svgWidth - paddingRight} y2={getYSub(80)} stroke="#d64049" strokeWidth="0.6" strokeDasharray="2 2" />
                  <line x1={paddingLeft} y1={getYSub(20)} x2={svgWidth - paddingRight} y2={getYSub(20)} stroke="#7182ab" strokeWidth="0.6" strokeDasharray="2 2" />
                  {rsi6Points && <polyline points={rsi6Points} fill="none" stroke="#ae730c" strokeWidth="1.3" />}
                  {rsi12Points && <polyline points={rsi12Points} fill="none" stroke="#186ba3" strokeWidth="1.3" />}
                  {rsi24Points && <polyline points={rsi24Points} fill="none" stroke="#8055b0" strokeWidth="1.3" />}
                </>
              )}

              {/* Candlestick Bottom X-Axis Time / Date Scale */}
              <g className="candlestick-x-axis">
                <line
                  x1={paddingLeft}
                  y1={chartHeight - 20}
                  x2={svgWidth - paddingRight}
                  y2={chartHeight - 20}
                  stroke="#e4e9f1"
                  strokeWidth="1"
                />
                {xTimeTicks.map((tick, i) => (
                  <g key={tick.index}>
                    <line
                      x1={tick.x}
                      y1={chartHeight - 20}
                      x2={tick.x}
                      y2={chartHeight - 15}
                      stroke="#d0d7e2"
                      strokeWidth="1"
                    />
                    <text
                      x={tick.x}
                      y={chartHeight - 5}
                      fill="#606e85"
                      fontSize="9.5"
                      fontFamily="monospace"
                      textAnchor={i === 0 ? 'start' : i === xTimeTicks.length - 1 ? 'end' : 'middle'}
                    >
                      {tick.label}
                    </text>
                  </g>
                ))}
              </g>

              {/* Crosshair */}
              {effectiveIndex !== null && effectiveIndex < nBars && (
                <g>
                  <line
                    x1={paddingLeft + (effectiveIndex + 0.5) * candleSlotWidth}
                    y1={paddingTop}
                    x2={paddingLeft + (effectiveIndex + 0.5) * candleSlotWidth}
                    y2={chartHeight - 20}
                    stroke={lockedIndex === effectiveIndex ? '#99590a' : '#606e85'}
                    strokeWidth={lockedIndex === effectiveIndex ? '1.5' : '1'}
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={paddingLeft}
                    y1={getYPrice(currentBars[effectiveIndex].close)}
                    x2={svgWidth - paddingRight}
                    y2={getYPrice(currentBars[effectiveIndex].close)}
                    stroke={lockedIndex === effectiveIndex ? '#99590a' : '#606e85'}
                    strokeWidth="0.8"
                    strokeDasharray="3 3"
                  />
                  <rect
                    x={svgWidth - paddingRight + 2}
                    y={getYPrice(currentBars[effectiveIndex].close) - 9}
                    width={58}
                    height={18}
                    fill="#1f3560"
                    stroke="#9aa6bb"
                    strokeWidth="0.8"
                    rx="3"
                  />
                  <text
                    x={svgWidth - paddingRight + 5}
                    y={getYPrice(currentBars[effectiveIndex].close) + 3.5}
                    fill="#ffffff"
                    fontSize="9.5"
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    {currentBars[effectiveIndex].close.toFixed(2)}
                  </text>

                  {/* Floating Price Comparison Pill */}
                  {historyDiff && (
                    <g
                      transform={`translate(${Math.max(
                        paddingLeft,
                        Math.min(svgWidth - paddingRight - 190, paddingLeft + (effectiveIndex + 0.5) * candleSlotWidth - 95)
                      )}, ${paddingTop + 6})`}
                    >
                      <rect
                        width={190}
                        height={22}
                        rx="5"
                        fill="#ffffff"
                        stroke={historyDiff.isUp ? upColor : downColor}
                        strokeWidth="1.2"
                      />
                      <text
                        x={95}
                        y={15}
                        className={changeClass(historyDiff.isUp)} fill="currentColor"
                        fontSize="10"
                        fontFamily="monospace"
                        fontWeight="bold"
                        textAnchor="middle"
                      >
                        {lockedIndex === effectiveIndex ? '🔒 ' : ''}距参考价 {historyDiff.diffSign}{historyDiff.priceDiff.toFixed(2)} ({historyDiff.diffSign}{historyDiff.percentDiff.toFixed(2)}%)
                      </text>
                    </g>
                  )}

                  {/* Bottom date badge */}
                  <rect
                    x={Math.max(paddingLeft, Math.min(svgWidth - paddingRight - 116, paddingLeft + (effectiveIndex + 0.5) * candleSlotWidth - 58))}
                    y={chartHeight - 20}
                    width={116}
                    height={18}
                    fill="#ffffff"
                    stroke={lockedIndex === effectiveIndex ? '#99590a' : '#255ad4'}
                    strokeWidth="1"
                    rx="3"
                  />
                  <text
                    x={Math.max(paddingLeft, Math.min(svgWidth - paddingRight - 116, paddingLeft + (effectiveIndex + 0.5) * candleSlotWidth - 58)) + 58}
                    y={chartHeight - 7}
                    fill={lockedIndex === effectiveIndex ? '#99590a' : '#255ad4'}
                    fontSize="9.5"
                    fontFamily="monospace"
                    fontWeight="bold"
                    textAnchor="middle"
                  >
                    {currentBars[effectiveIndex].date}
                  </text>
                </g>
              )}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};
