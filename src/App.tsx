import { applyQuoteSnapshot, markQuoteFailure, hasConfirmedQuote } from './utils/quoteSnapshot';
import { metricsOff, trackLab } from "./services/labEvents";
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Research, toolFromURL } from "./components/Research";
import { ToolFinder, sdkUrl } from './components/ToolFinder';
import { Launchpad } from './components/Launchpad';
import { Studio } from './components/Studio';
import { Header } from './components/Header';
import { StockSearchSelector } from './components/StockSearchSelector';
import { CodeGeneratorDrawer } from './components/CodeGeneratorDrawer';
import { StrategyShowcase } from './components/StrategyShowcase';
import { StrategyBacktestModal } from './components/StrategyBacktestModal';
import { TokenConfigModal } from './components/TokenConfigModal';
import { UnusualActivityTool } from './components/UnusualActivityTool';
import { QuickStartModal } from './components/QuickStartModal';
import { ToolsList } from './components/ToolsList';
import { ReviewSessionPanel } from './components/ReviewSessionPanel';
import { STRATEGY_TEMPLATES } from './data/strategyTemplates';
import { StockSymbol, KlineInterval, KlineBar, IntradayMinutePoint } from './types/stock';
import { ALL_SUPPORTED_STOCKS, resolveStockSymbol } from './services/quantdashService';
import { QuantDashMarketClient, MARKET_POLL_MS, retryDelay, MarketApiError } from './services/authenticatedMarketService';
import { asAShare } from './services/unusualActivityService';
import { generateKlineData } from './data/mockStocks';
import {
  parseWorkspaceHash,
  serializeWorkspaceHash,
  sameRoute,
  type AppRoute,
  type Workspace,
} from './utils/workspaceRoute';
import {
  addToReviewBasket,
  isInReviewBasket,
  loadRecentViews,
  loadReviewBasket,
  recordRecentView,
  removeFromReviewBasket,
  type ReviewItem,
} from './utils/reviewSession';

const CandleChart = React.lazy(async () => ({default: (await import('./components/CandleChart')).CandleChart}));
const STRATEGY_DEMO_STOCK = ALL_SUPPORTED_STOCKS[0];

function initialRoute(): AppRoute {
  return parseWorkspaceHash(typeof window !== 'undefined' ? window.location.hash : '');
}

function stockFromRoute(route: AppRoute): StockSymbol {
  if (route.symbol) {
    const resolved = resolveStockSymbol(route.symbol);
    return { ...resolved, quoteStatus: 'loading', quoteTimestamp: undefined, quoteSource: undefined };
  }
  return { ...ALL_SUPPORTED_STOCKS[0], quoteStatus: 'loading' };
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(initialRoute);
  const activeWorkspace = route.workspace;
  const [currentStock, setCurrentStock] = useState<StockSymbol>(() => stockFromRoute(initialRoute()));
  const [basket, setBasket] = useState<ReviewItem[]>(() => loadReviewBasket());
  const [recent, setRecent] = useState<ReviewItem[]>(() => loadRecentViews());
  const [strategyBars] = useState<KlineBar[]>(() => generateKlineData(STRATEGY_DEMO_STOCK, '1d', 240));
  const [interval, setKlineInterval] = useState<KlineInterval>('1d');
  // Credentials live in this page's memory only, never in durable browser storage.
  const researchReturn = useRef("");
  const [research,setResearch] = useState(toolFromURL);
  const [studio, setStudio] = useState(()=>toolFromURL() ? "" : new URLSearchParams(location.search).get('template') || '');

  const [apiKey, setApiKey] = useState('');
  const [icpRecord, setIcpRecord] = useState('');
  useEffect(() => {
    try { localStorage.removeItem('quantdash_api_key'); } catch {}
    const controller = new AbortController();
    fetch('/api/config', { signal: controller.signal }).then((r) => r.ok ? r.json() : null)
      .then((data) => { if (typeof data?.icpRecord === 'string') setIcpRecord(data.icpRecord); }).catch(() => {});
    return () => controller.abort();
  }, []);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [isQuickStartOpen, setIsQuickStartOpen] = useState(false);
  const [isStrategyModalOpen, setIsStrategyModalOpen] = useState(false);
  const [strategyModalSource, setStrategyModalSource] = useState<'teaching' | 'market'>('teaching');
  const [activeStrategyId, setActiveStrategyId] = useState<string>('dual_ma');
  const [loadedTemplate, setLoadedTemplate] = useState("");
  const [drawerExternalCode, setDrawerExternalCode] = useState<string>('');
  const [drawerLoadTrigger, setDrawerLoadTrigger] = useState<number>(0);

  const handleOpenStrategyModal = useCallback((strategyId?: string, source: 'teaching' | 'market' = 'teaching') => {
    trackLab("open","backtest");
    setStrategyModalSource(source);
    if (strategyId) {
      setActiveStrategyId(strategyId);
    }
    setIsStrategyModalOpen(true);
  }, []);

  const handleLoadStrategyCodeToDrawer = useCallback(
    (strategyId: string) => {
      const tmpl = STRATEGY_TEMPLATES.find((t) => t.id === strategyId);
      if (tmpl) {
        const code = tmpl.getPythonCode(STRATEGY_DEMO_STOCK, '', '1d', strategyBars.length);
        setLoadedTemplate(""); setDrawerExternalCode(code);
        setDrawerLoadTrigger((prev) => prev + 1);
        navigate({ workspace: 'python', toolsView: 'list' });
      }
    },
    [strategyBars.length]
  );

  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAutoPolling, setIsAutoPolling] = useState(false);
  const previousPolling = useRef(false);
  const pollingRef = useRef(isAutoPolling); pollingRef.current = isAutoPolling;
  const [lastUpdatedTime, setLastUpdatedTime] = useState('尚未查询');
  const [bars, setBars] = useState<KlineBar[]>([]);
  const [minutePoints, setMinutePoints] = useState<IntradayMinutePoint[]>([]);
  const [chartTradeDate, setChartTradeDate] = useState('');
  const [prevClose, setPrevClose] = useState(0);
  const [latencyMs, setLatencyMs] = useState(0);
  const [chartIsStale, setChartIsStale] = useState(false);
  const [chartLoadedAt, setChartLoadedAt] = useState<string | null>(null);
  const [apiSource, setApiSource] = useState('请先设置行情 Key');
  const [quoteError, setQuoteError] = useState('');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const currentStockRef = useRef(currentStock); currentStockRef.current = currentStock;
  const barsRef = useRef(bars); barsRef.current = bars;
  const previousKeyRef = useRef('');
  const handleSaveKey = (key: string) => setApiKey(key);
  const handleClearKey = useCallback(() => setApiKey(''), []);

  const navigate = useCallback((next: AppRoute, options?: { replace?: boolean }) => {
    setRoute((current) => {
      const hash = serializeWorkspaceHash(next);
      if (options?.replace) {
        window.history.replaceState(null, '', hash);
      } else if (!sameRoute(current, next)) {
        window.history.pushState(null, '', hash);
      }
      return next;
    });
  }, []);

  const rememberStock = useCallback((stock: Pick<StockSymbol, 'symbol' | 'name' | 'market'>) => {
    setRecent((items) => recordRecentView(items, stock));
  }, []);

  const addBasket = useCallback((stock: Pick<StockSymbol, 'symbol' | 'name' | 'market'>) => {
    setBasket((items) => addToReviewBasket(items, stock));
  }, []);

  const removeBasket = useCallback((symbol: string) => {
    setBasket((items) => removeFromReviewBasket(items, symbol));
  }, []);

  const handleSelectWorkspace = useCallback((workspace: Workspace) => {
    if (workspace === 'tools') {
      navigate({ workspace: 'tools', toolsView: 'list' });
      return;
    }
    if (workspace === 'market') {
      navigate({ workspace: 'market', toolsView: 'list', symbol: currentStockRef.current.symbol });
      return;
    }
    navigate({ workspace, toolsView: 'list' });
  }, [navigate]);

  useEffect(() => {
    const sync = () => setRoute(parseWorkspaceHash(window.location.hash));
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);


  useEffect(() => {
    const justPaused = previousPolling.current && !isAutoPolling;
    previousPolling.current = isAutoPolling;
    // The previous effect has disposed both requests. Pausing is not a new query.
    if (justPaused && activeWorkspace === 'market' && apiKey && previousKeyRef.current === apiKey) {
      setIsLoading(false); setIsRefreshing(false);
      return;
    }
    const client = new QuantDashMarketClient(apiKey);
    let active = true, historyTimer: ReturnType<typeof setTimeout>, quoteTimer: ReturnType<typeof setTimeout>;
    let historyFailures = 0, quoteFailures = 0;
    const stock = currentStockRef.current;
    const keyChanged = previousKeyRef.current !== apiKey;
    previousKeyRef.current = apiKey;
    if (keyChanged || !apiKey) {
      setBars([]); setMinutePoints([]); setChartTradeDate(''); setPrevClose(0);
      setChartLoadedAt(null); setChartIsStale(false); setLastUpdatedTime('尚未查询');
      setCurrentStock(previous => ({ ...previous, quoteStatus: 'loading', quoteTimestamp: undefined, quoteSource: undefined }));
    }
    setQuoteError('');
    if (!apiKey) {
      setIsLoading(false); setIsRefreshing(false); setApiSource('请先设置行情 Key');
      return () => { active = false; client.dispose(); };
    }
    if (activeWorkspace !== 'market') {
      setIsLoading(false); setIsRefreshing(false);
      return () => { active = false; client.dispose(); };
    }
    const errorText = (error: unknown) => error instanceof MarketApiError ? error.message : '行情暂不可用，请检查网络后重试。';
    const historyPoll = async (first = false) => {
      if (!active) return;
      if (!first && !pollingRef.current) return;
      if (!first && document.hidden) return;
      const started = Date.now(); let delay = MARKET_POLL_MS;
      if (first) setIsLoading(true);
      setIsRefreshing(true);
      try {
        const response = await client.history(stock, interval);
        if (!active) return;
        if (first && (response.data.bars.length || response.data.minutePoints?.length)) trackLab("success", "market");
        setBars(response.data.bars); setMinutePoints(response.data.minutePoints || []);
        setChartTradeDate(response.data.tradeDate || ''); setLatencyMs(response.latencyMs);
        setApiSource(response.source); setChartIsStale(false); setChartLoadedAt(new Date().toISOString());
        setLastUpdatedTime(new Date().toLocaleTimeString('zh-CN', { hour12: false }));
        historyFailures = 0;
      } catch (error) {
        if (!active) return;
        setChartIsStale(true); setApiSource(errorText(error));
        delay = retryDelay(error, ++historyFailures);
      } finally {
        if (active) {
          setIsLoading(false); setIsRefreshing(false);
          if (isAutoPolling && Number.isFinite(delay)) historyTimer = setTimeout(historyPoll, Math.max(0, started + delay - Date.now()));
        }
      }
    };
    const quotePoll = async (first = false) => {
      if (!active) return;
      if (!first && !pollingRef.current) return;
      if (!first && document.hidden) return;
      const started = Date.now(); let delay = MARKET_POLL_MS;
      try {
        // Query only the selected symbol, within the snapshot frequency in the current plan.
        const quotes = await client.quotes([stock]);
        if (!active) return;
        const quote = quotes[stock.symbol];
        setCurrentStock(previous => previous.symbol !== stock.symbol ? previous : quote ? applyQuoteSnapshot(previous, quote) : markQuoteFailure(previous));
        if (quote) setPrevClose(quote.prevClose);
        setQuoteError(quote ? '' : '接口未返回当前标的报价，请检查查询权限。'); quoteFailures = 0;
      } catch (error) {
        if (!active) return;
        setCurrentStock(previous => markQuoteFailure(previous)); setQuoteError(errorText(error));
        delay = retryDelay(error, ++quoteFailures);
      } finally {
        if (active && isAutoPolling && Number.isFinite(delay)) quoteTimer = setTimeout(quotePoll, Math.max(0, started + delay - Date.now()));
      }
    };
    void historyPoll(true); void quotePoll(true);
    const visible = () => { if (!document.hidden && pollingRef.current) setRefreshNonce(n => n + 1); };
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; clearTimeout(historyTimer); clearTimeout(quoteTimer); client.dispose(); document.removeEventListener('visibilitychange', visible); };
  }, [apiKey, currentStock.symbol, interval, refreshNonce, isAutoPolling, activeWorkspace]);

  const clearChart = () => { setLastUpdatedTime("尚未查询"); setLatencyMs(0); setBars([]); setMinutePoints([]); setChartTradeDate(''); setChartLoadedAt(null); setChartIsStale(false); };
  const applyStock = (stock: StockSymbol, record = true) => {
    if (stock.symbol !== currentStockRef.current.symbol) {
      clearChart(); setPrevClose(0); setApiSource(apiKey ? '行情加载中' : '请先设置行情 Key');
      const selected: StockSymbol = { ...stock, quoteStatus: 'loading', quoteTimestamp: undefined, quoteSource: undefined };
      currentStockRef.current = selected; setCurrentStock(selected);
    }
    if (record) rememberStock(stock);
  };
  const handleSelectStock = (stock: StockSymbol) => {
    applyStock(stock);
    if (route.workspace === 'market') {
      navigate({ workspace: 'market', toolsView: 'list', symbol: stock.symbol }, { replace: true });
    }
  };

  useEffect(() => {
    if (route.workspace !== 'market' || !route.symbol) return;
    if (route.symbol.toUpperCase() === currentStockRef.current.symbol.toUpperCase()) return;
    applyStock(resolveStockSymbol(route.symbol));
  }, [route.workspace, route.symbol]);

  const openMarketForItem = (item: { symbol: string; name: string }) => {
    const resolved = resolveStockSymbol(item.symbol);
    const stock = { ...resolved, name: item.name || resolved.name };
    applyStock(stock);
    navigate({ workspace: 'market', toolsView: 'list', symbol: stock.symbol });
  };

  const openUnusualForItem = (item: { symbol: string; name: string; market?: StockSymbol['market'] }) => {
    const resolved = resolveStockSymbol(item.symbol);
    const stock = { ...resolved, name: item.name || resolved.name };
    const ashare = asAShare(stock);
    if (!ashare) return;
    rememberStock(ashare);
    navigate({ workspace: 'tools', toolsView: 'unusual', symbol: ashare.symbol });
  };
  const handleChangeInterval = (freq: KlineInterval) => {
    if (freq === interval) return;
    clearChart(); setKlineInterval(freq); setApiSource(apiKey ? '行情加载中' : '请先设置行情 Key');
  };
  const handleRefreshNow = () => { if (!apiKey) setIsKeyModalOpen(true); else setRefreshNonce(n => n + 1); };


  const [finding, setFinding] = useState(false);
  useEffect(() => { if (finding) trackLab("open","finder"); }, [finding]);
  useEffect(() => {
    const section = activeWorkspace === "strategy" ? "practice"
      : activeWorkspace === "tools" && route.toolsView === "unusual" ? "unusual" : activeWorkspace;
    trackLab("open",section);
  }, [activeWorkspace, route.toolsView]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeWorkspace, route.toolsView]);

  useEffect(() => {
    const search = (event: KeyboardEvent) => {
      if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      if (document.querySelector('dialog[open], [role="dialog"]') ||
          (event.target instanceof Element && event.target.closest('textarea,input,select,[contenteditable]'))) return;
      event.preventDefault();
      setFinding(true);
    };
    window.addEventListener('keydown', search);
    return () => window.removeEventListener('keydown', search);
  }, []);

  const openTool = (target: string) => {
    if (target === 'key') setIsKeyModalOpen(true);
    else if (target === 'guide') setIsQuickStartOpen(true);
    else if (target === 'route:python') handleSelectWorkspace('python');
    else if (target === 'route:market') handleSelectWorkspace('market');
    else if (target === 'unusual') navigate({ workspace: 'tools', toolsView: 'unusual' });
    else if (target.startsWith('strategy:')) handleOpenStrategyModal(target.slice(9));
    else if (target.startsWith('research:')) setResearch(target.slice(9));
    else if (target === 'research') setResearch('all');
    else setStudio(target === 'api' ? 'real:average' : target);
  };

  return (
    <div data-release={import.meta.env.VITE_RELEASE_ID} className="min-h-screen flex flex-col">
      {finding && <ToolFinder close={() => setFinding(false)} onOpen={openTool} />}
      {research && <Research initial={research} suspended={isKeyModalOpen} apiKey={apiKey}
        close={()=>setResearch("")} openKey={()=>setIsKeyModalOpen(true)}
        load={(code,id,choice,live)=>{
          researchReturn.current=id+":"+choice;
          setLoadedTemplate(live?"":id);
          setDrawerExternalCode(code);
          setDrawerLoadTrigger(n=>n+1);
          setResearch("");
          navigate({workspace:"python",toolsView:"list"});
          window.scrollTo(0,0);
        }}/>}
      {studio && <Studio initial={studio} suspended={isKeyModalOpen} apiKey={apiKey}
        close={()=>setStudio("")} openKey={()=>setIsKeyModalOpen(true)}
        load={(code,template)=>{
          setLoadedTemplate(template);
          setDrawerExternalCode(code);
          setDrawerLoadTrigger(n=>n+1);
          setStudio("");
          navigate({workspace:'python',toolsView:'list'});
          window.scrollTo(0,0);
        }}/>}
      <Header onFind={() => setFinding(true)} onStudio={()=>setStudio('average')}
        hasCustomKey={apiKey.trim().length > 0}
        activeWorkspace={activeWorkspace}
        onSelectWorkspace={handleSelectWorkspace}
        onOpenKeyModal={() => setIsKeyModalOpen(true)}
        onOpenQuickStart={() => setIsQuickStartOpen(true)}
      />

      <main className="shell app-main flex-1">
        {activeWorkspace === 'strategy' && <>
          <Launchpad open={openTool} onFind={() => setFinding(true)} />
          <StrategyShowcase
            stock={STRATEGY_DEMO_STOCK}
            bars={strategyBars}
            interval="1d"
            onOpenBacktestModal={handleOpenStrategyModal}
            onLoadStrategyCodeToDrawer={handleLoadStrategyCodeToDrawer}
          />
        </>}

        <div id="code-drawer" hidden={activeWorkspace !== 'python'}>
            <CodeGeneratorDrawer
              stock={STRATEGY_DEMO_STOCK}
              interval="1d"
              apiKey={apiKey}
              onClearKey={handleClearKey}
              externalCode={drawerExternalCode}
              onRealData={id=>researchReturn.current.startsWith(id+":")?setResearch(researchReturn.current):setStudio("real:"+id)}
              loadedTemplate={loadedTemplate}
              externalCodeTrigger={drawerLoadTrigger}
            />
        </div>

        {activeWorkspace === 'tools' && route.toolsView === 'list' && (
          <ToolsList open={setResearch} onOpenUnusual={() => navigate({ workspace: 'tools', toolsView: 'unusual' })} />
        )}

        {(activeWorkspace === 'market' || (activeWorkspace === 'tools' && route.toolsView === 'unusual')) && (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-5 lg:items-start space-y-5 lg:space-y-0">
        <div className="space-y-5 min-w-0">
        {activeWorkspace === 'market' && <>
          <section className="flex flex-wrap items-center gap-4 justify-between">
            <h1 className="text-2xl font-semibold">行情数据</h1>
            {!apiKey && <button type="button" onClick={() => setIsKeyModalOpen(true)} className="lab-secondary">连接真实行情</button>}
            {apiKey && <div className="market-status flex flex-wrap items-center gap-3 text-sm">
              <span className="text-[#566277]">{apiSource}</span>
              <button type="button" aria-pressed={isAutoPolling} onClick={() => setIsAutoPolling(value => !value)} className="text-[var(--accent)] underline underline-offset-2">{isAutoPolling ? '暂停自动刷新' : '开启每分钟自动刷新'}</button>
              {quoteError && <span role="status" className="text-amber-800">{quoteError}</span>}
            </div>}
          </section>
          <div className="flex flex-wrap items-center justify-between gap-4 surface p-4">
            <StockSearchSelector hasApiKey={Boolean(apiKey)} currentStock={currentStock} onSelectStock={handleSelectStock} isLoading={isLoading} />
            <div className="flex flex-wrap items-center gap-2">
              {isInReviewBasket(basket, currentStock.symbol) ? (
                <button type="button" onClick={() => removeBasket(currentStock.symbol)} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-[var(--accent)] hover:bg-blue-100">
                  已在本次复盘
                </button>
              ) : (
                <button type="button" onClick={() => addBasket(currentStock)} className="rounded-lg border border-[#dbe1ea] px-3 py-1.5 text-xs text-[#232e41] hover:bg-[#eef3ff]">
                  加入本次复盘
                </button>
              )}
              {asAShare(currentStock) && (
                <button type="button" onClick={() => openUnusualForItem(currentStock)} className="rounded-lg border border-[#dbe1ea] px-3 py-1.5 text-xs text-[#232e41] hover:bg-[#eef3ff]">
                  查看异动空间
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs tabular-nums text-[#566277]">
              <span>开盘 {hasConfirmedQuote(currentStock) && currentStock.open > 0 ? currentStock.open.toFixed(2) : '--'}</span>
              <span>最高 {hasConfirmedQuote(currentStock) && currentStock.high > 0 ? currentStock.high.toFixed(2) : '--'}</span>
              <span>最低 {hasConfirmedQuote(currentStock) && currentStock.low > 0 ? currentStock.low.toFixed(2) : '--'}</span>
              <span>成交额 {hasConfirmedQuote(currentStock) ? (currentStock.amount / 100000000).toFixed(2) + ' 亿' : '--'}</span>
            </div>
          </div>
          <section id="market-chart" aria-label="行情与指标">
            <React.Suspense fallback={<p role="status" className="p-4 text-sm">正在加载行情图…</p>}>
              <CandleChart
                stock={currentStock} bars={bars} minutePoints={minutePoints}
                prevClose={prevClose} tradeDate={chartTradeDate}
                interval={interval} onChangeInterval={handleChangeInterval}
                onOpenCode={() => navigate({ workspace: 'python', toolsView: 'list' })}
                isLoading={isLoading} latencyMs={latencyMs} apiSource={apiSource}
                hasApiKey={Boolean(apiKey)} isAutoPolling={isAutoPolling}
                lastUpdatedTime={lastUpdatedTime} onRefreshNow={handleRefreshNow}
                isRefreshing={isRefreshing} onOpenStrategyModal={() => handleOpenStrategyModal(undefined, 'market')}
              />
            </React.Suspense>
          </section>
        </>}

        {activeWorkspace === 'tools' && route.toolsView === 'unusual' && (
          <UnusualActivityTool
            apiKey={apiKey}
            onOpenKeyModal={() => setIsKeyModalOpen(true)}
            onBackToTools={() => navigate({ workspace: 'tools', toolsView: 'list' })}
            initialSymbol={route.symbol}
            onOpenMarket={openMarketForItem}
            basket={basket}
            onAddToBasket={addBasket}
            onRemoveFromBasket={removeBasket}
            onViewedStock={rememberStock}
          />
        )}
        </div>
        <ReviewSessionPanel
          basket={basket}
          recent={recent}
          onRemoveFromBasket={removeBasket}
          onAddToBasket={addBasket}
          onOpenMarket={openMarketForItem}
          onOpenUnusual={openUnusualForItem}
        />
        </div>
        )}
      </main>

      <footer className="site-footer">
        <div className="shell">
          <div className="footer-links">
            <strong>量研台 · MarketLab</strong>
            {icpRecord && <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">{icpRecord}</a>}
            <a href={sdkUrl} target="_blank" rel="noreferrer">Python SDK 快速入门 ↗</a>
            <button onClick={() => setIsQuickStartOpen(true)}>新手指南</button>
            {import.meta.env.VITE_WEB_PREVIEW && <a href="/admin/" rel="noreferrer" target="_blank">管理后台</a>}
          </div>
          <details>
            <summary>统计与隐私</summary>
          <p>仅上报预设的功能、操作和来源标签。不记录 Key、持仓、搜索词或代码。支持 DNT 和 GPC。</p>
          {metricsOff() ? <p>当前浏览器已停用操作统计。</p> :
            <button className="py-3 text-[var(--accent)]" onClick={e=>{
              try { localStorage.setItem("qd_no_metrics","1"); e.currentTarget.textContent="已关闭操作统计"; }
              catch { e.currentTarget.textContent="无法保存，请开启浏览器 DNT 或 GPC"; }
            }}>关闭当前浏览器的操作统计</button>}
          </details>
        </div>
      </footer>

      {/* 7. Modals */}
      <TokenConfigModal
        isOpen={isKeyModalOpen}
        onClose={() => setIsKeyModalOpen(false)}
        apiKey={apiKey}
        onSaveKey={handleSaveKey}
      />

      <QuickStartModal
        isOpen={isQuickStartOpen}
        onClose={() => setIsQuickStartOpen(false)}
        hasApiKey={Boolean(apiKey)}
        onOpenKeyModal={() => setIsKeyModalOpen(true)}
        onGoToPython={() => { navigate({ workspace: 'python', toolsView: 'list' }); setIsQuickStartOpen(false); }}
        onDontRemindChange={(checked) => {
          try {
            if (checked) localStorage.setItem('marketlab_quickstart_dismissed', 'true');
            else localStorage.removeItem('marketlab_quickstart_dismissed');
          } catch {}
        }}
      />

      <StrategyBacktestModal
        isOpen={isStrategyModalOpen}
        onClose={() => setIsStrategyModalOpen(false)}
        stock={strategyModalSource === 'teaching' ? STRATEGY_DEMO_STOCK : currentStock}
        bars={strategyModalSource === 'teaching' ? strategyBars : bars}
        interval={strategyModalSource === 'teaching' ? '1d' : interval}
        initialStrategyId={activeStrategyId}
        dataStale={strategyModalSource === 'market' && chartIsStale}
        onOpenCodeDrawer={(code?: string) => {
          if (code) {
            setLoadedTemplate(""); setDrawerExternalCode(code);
            setDrawerLoadTrigger((prev) => prev + 1);
          }
          setIsStrategyModalOpen(false);
          navigate({ workspace: 'python', toolsView: 'list' });
          window.scrollTo(0, 0);
        }}
      />
    </div>
  );
}
