import { signupUrl, trackLab } from "../services/labEvents";
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { StockSymbol, KlineInterval, CodeTab } from '../types/stock';
import { generateSnippet } from '../services/codeSnippetService';
import { executePythonSnippet, watchPythonJob, currentPythonJob, type ExecutionSession } from '../services/pythonRunnerService';
import { ExecutionAccess } from './ExecutionAccess';
import { WEB_PREVIEW } from '../utils/deployment';
import { executeBrowserPython, prefetchBrowserPythonAssets, type BrowserPythonResult } from '../services/browserPythonService';
import { selectBrowserApiKey } from '../services/browserKeyPolicy';
import { redactKnownKey, isLikelyUserCodeError, executionFailureSummary } from '../services/browserResultUtils';
import browserPythonAssets from '../../deploy/browser-python-assets.json';
import {
  Copy,
  Check,
  Terminal,
  Play,
  RotateCcw,
  Table,
  CheckCircle2,
  AlertCircle,
  Trash2,

  ExternalLink,
} from 'lucide-react';

const preparedOptionalPackageGroups = new Set<string>((browserPythonAssets as { preparedPackageGroups?: string[] }).preparedPackageGroups || []);
const availableOptionalPackageGroups = Object.keys(browserPythonAssets.packageGroups || {}).filter(group => preparedOptionalPackageGroups.has(group));

interface CodeGeneratorDrawerProps {
  onRealData?: (id:string)=>void;
  loadedTemplate?: string;
  stock: StockSymbol;
  interval: KlineInterval;
  apiKey: string;
  onClearKey: () => void;
  externalCode?: string;
  externalCodeTrigger?: number;
}

export const CodeGeneratorDrawer: React.FC<CodeGeneratorDrawerProps> = ({
  stock,
  interval,
  apiKey,
  onClearKey,
  externalCode,
  externalCodeTrigger,
  onRealData,
  loadedTemplate,
}) => {
  const [activeTab, setActiveTab] = useState<CodeTab>('sdk');
  const [optionalPackageGroups, setOptionalPackageGroups] = useState<string[]>([]);
  const [useRunKey, setUseRunKey] = useState(true);
  const [strategyIdea, setStrategyIdea] = useState('5 日均线上穿 20 日均线时买入，下穿时卖出。');
  const [copyFailed, setCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [aiPromptCopyStatus, setAiPromptCopyStatus] = useState('复制提问内容');
  const [strategyPromptCopyStatus, setStrategyPromptCopyStatus] = useState('复制策略提示词');
  const [isEditing, setIsEditing] = useState(false);
  const [customCode, setCustomCode] = useState('');

  const [session, setSession] = useState<ExecutionSession>({ user: null });
  const previousUser = useRef<string | null>(null);
  const onSession = useCallback((next: ExecutionSession) => {
    if (previousUser.current && previousUser.current !== next.user) onClearKey();
    previousUser.current = next.user; setSession(next);
    if (!next.user) { setExecutionResult(null); setRunMessage(''); }
  },[onClearKey]);
  const runController = useRef<AbortController | null>(null);
  const [runMessage, setRunMessage] = useState('');
  const [framePage, setFramePage] = useState(0);
  const progress = (job: { state: string; position: number }) =>
    setRunMessage(job.state === 'queued' ? '正在排队（第 ' + job.position + ' 位）' : '正在运行 Python…');
  useEffect(() => () => { runController.current?.abort(); }, []);
  useEffect(() => { if (WEB_PREVIEW) prefetchBrowserPythonAssets(); }, []);

  // Execution state
  const [isRunning, setIsRunning] = useState(false);
  const [completedTemplate, setCompletedTemplate] = useState("");
  const [executionResult, setExecutionResult] = useState<BrowserPythonResult | null>(null);
  const [downloads, setDownloads] = useState<{ name: string; url: string }[]>([]);
  useEffect(() => {
    const links = (executionResult?.files || []).map(file => ({ name: file.name, url: URL.createObjectURL(new Blob([new Uint8Array(file.bytes)])) }));
    setDownloads(links);
    return () => links.forEach(link => URL.revokeObjectURL(link.url));
  }, [executionResult]);
  useEffect(() => { setFramePage(0); }, [executionResult]);
  const [terminalView, setTerminalView] = useState<'console' | 'dataframe'>('console');
  const [outputCopyStatus, setOutputCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  // Generate standard snippet
  const standardSnippet = generateSnippet({
    symbol: stock.symbol,
    stockName: stock.name,
    interval,
    apiKey,
    tab: activeTab,
  });

  // Keep customCode updated if not explicitly modified
  useEffect(() => {
    if (!isEditing) {
      setCustomCode(standardSnippet);
    }
  }, [standardSnippet, isEditing]);

  // Handle external code injection from strategy showcase
  useEffect(() => {
    if (externalCode && externalCode.trim().length > 0) {
      if (WEB_PREVIEW) setActiveTab('sdk');
      setExecutionResult(null); setCompletedTemplate("");
      setCustomCode(externalCode);
      setUseRunKey(false); setIsEditing(true);
    }
  }, [externalCode, externalCodeTrigger]);

  useEffect(()=>{ if(isEditing) setUseRunKey(false); },[apiKey,isEditing]);
  const activeCode = isEditing ? customCode : standardSnippet;
  const keyMissing = WEB_PREVIEW && !isEditing && ['sdk','requests'].includes(activeTab) && (!apiKey || !useRunKey);
  const strategyPrompt = `你是量化 Python 助教。请把下面的交易想法写成可在量研台 Python 工作台直接运行的完整代码。\n\n官方文档（必须严格依据此文档）：https://docs.quantdash.net/zh-Hans/sdk/python-quickstart\n\n要求：\n1. 只使用官方文档明确提供的 QuantDash Python SDK 接口、参数和返回字段。禁止猜测或编造；文档未说明时，先指出缺少的信息，不要生成虚构接口。\n2. 使用 \`from quantdash import QuantDash\` 和页面已设置的 \`QUANTDASH_API_KEY\`，不要向我索要、硬编码或打印密钥。\n3. 默认获取 A 股单只标的日 K（${stock.symbol}，周期 1d，最多请求一只标的）；免费方案日 K 支持每分钟 10 次、每次 1 只、历史范围最多近一年，具体以账户权限为准。代码只发起本次策略所需的查询。\n4. 只做历史分析或模拟回测，不连接券商、不提交真实订单、不自动买卖。\n5. 运行环境是浏览器 Python，已有 pandas、NumPy 和 QuantDash SDK。不要要求安装任意软件包或访问其他网站。\n6. 输出中文说明和一段完整、可直接粘贴运行的 Python 代码。若接口权限或参数不支持，应清楚说明，不要把接口问题伪装成代码错误。\n\n我的交易想法：\n${strategyIdea.trim() || '请先询问我希望使用的买入和卖出规则，不要自行假设策略条件。'}\n\n默认标的：${stock.name}（${stock.symbol}）\n`;
  useEffect(() => { runController.current?.abort(); setExecutionResult(null); setRunMessage(''); }, [apiKey]);

  const handleCopy = async () => {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false); setCopyFailed(true);
      setTimeout(() => setCopyFailed(false), 2500);
    }
  };

  const handleRunCode = async () => {
    if ((!WEB_PREVIEW && !session.user) || isRunning) return;
    if (keyMissing) {
      if (!apiKey) setRunMessage('请先设置行情 Key 后再运行。');
      else setRunMessage('请勾选“允许这段代码读取本页 Key”后运行。');
      return;
    }
    const controller = new AbortController(); runController.current = controller;
    setIsRunning(true); setRunMessage('正在提交…'); setExecutionResult(null);
    setTerminalView('console'); setOutputCopyStatus('idle');
    try {
      const result = WEB_PREVIEW
        ? await executeBrowserPython(activeCode, selectBrowserApiKey(activeTab, isEditing, apiKey, useRunKey), {
          signal: controller.signal, onProgress: setRunMessage, candles: [], redactionKey: apiKey,
          optionalPackageGroups,
        })
        : await executePythonSnippet(activeCode, useRunKey ? apiKey : "", { signal: controller.signal, onProgress: progress });
      setExecutionResult(result);
      const completed = WEB_PREVIEW && loadedTemplate && activeCode === externalCode && result.status !== 'error'
        && !result.stdout.some(line => line.includes('Traceback (most recent call last):') || /运行异常[:：]/.test(line));
      setCompletedTemplate(completed ? loadedTemplate : "");
      if (completed) trackLab("run", loadedTemplate.replace(/^average10$/, "average"));
    } finally { runController.current = null; setIsRunning(false); setRunMessage(''); }
  };
  const recoverJob = async () => {
    if (WEB_PREVIEW || !session.user || isRunning) return;
    try {
      const job = await currentPythonJob();
      if (!job) { setRunMessage('此账户没有未完成的任务。'); return; }
      const controller = new AbortController(); runController.current = controller;
      setIsRunning(true); setExecutionResult(null); setRunMessage('正在恢复上一次任务…');
      try { setExecutionResult(await watchPythonJob(job.id, { signal: controller.signal, onProgress: progress })); }
      finally { setIsRunning(false); runController.current = null; setRunMessage(''); }
    } catch (error) { setRunMessage(error instanceof Error ? error.message : '无法恢复任务。'); }
  };
  const handleCopyOutput = async () => {
    if (!executionResult) return;
    try {
      await navigator.clipboard.writeText(executionResult.stdout.join('\n'));
      setOutputCopyStatus('copied');
    } catch {
      setOutputCopyStatus('failed');
    }
    window.setTimeout(() => setOutputCopyStatus('idle'), 1800);
  };

  const aiErrorText = executionResult?.stdout.join('\n') || '';
  const offerAiHelp = WEB_PREVIEW && isLikelyUserCodeError(executionResult?.errorCode, aiErrorText);
  const aiPrompt = `请帮我排查并修复下面这段 Python 代码的报错。\n\n请先判断它属于 Python 代码错误、行情接口权限/请求频率问题，还是运行环境故障。只有代码本身有误时才改代码；其他情况请说明如何处理。\n\n请严格遵守：\n1. 先定位最可能的问题，再给出可整体替换运行的完整代码。\n2. QuantDash Python SDK 必须严格依据官方文档：https://docs.quantdash.net/zh-Hans/sdk/python-quickstart 。只使用文档明确提供的接口、参数和返回字段；不要猜测或编造，也不要使用 marketlab.Client。\n3. 使用 from quantdash import QuantDash 和页面提供的 QUANTDASH_API_KEY；不要索要、硬编码或打印密钥。\n4. 当前环境是浏览器里的 Python，默认提供 pandas、NumPy、QuantDash SDK、requests、httpx 和 openpyxl；不能假设能安装任意软件包或访问任意网站。\n5. 额外选择的依赖：${optionalPackageGroups.length ? optionalPackageGroups.join(', ') : '无'}。\n6. 当前套餐不支持所需行情接口或请求频率受限时，请说明需要检查套餐范围或稍后重试；不要将其当成代码错误。\n\n当前代码：\n\`\`\`python\n${redactKnownKey(activeCode, apiKey).slice(0, 12000)}${activeCode.length > 12000 ? '\\n# 代码过长，后续内容已省略' : ''}\n\`\`\`\n\n报错信息：\n\`\`\`text\n${redactKnownKey(aiErrorText, apiKey).slice(-12000)}\n\`\`\`\n`;
  const handleCopyAiPrompt = async () => {
    try {
      await navigator.clipboard.writeText(aiPrompt);
      setAiPromptCopyStatus('已复制，可以粘贴给 AI');
    } catch {
      setAiPromptCopyStatus('复制失败，请手动复制下方报错');
    }
    window.setTimeout(() => setAiPromptCopyStatus('复制提问内容'), 2500);
  };
  const handleCopyStrategyPrompt = async () => {
    // 只把提示词写入剪贴板，不要关掉编辑状态，否则代码框会回到默认模板，覆盖用户已粘贴的代码。
    try {
      await navigator.clipboard.writeText(strategyPrompt);
      setStrategyPromptCopyStatus('已复制，粘贴到 DeepSeek');
    } catch {
      setStrategyPromptCopyStatus('复制失败，请重试');
    }
    window.setTimeout(() => setStrategyPromptCopyStatus('复制策略提示词'), 2500);
  };

  const handleResetCode = () => {
    setIsEditing(false);
    setCustomCode(standardSnippet);
    setExecutionResult(null);
    setOutputCopyStatus('idle');
  };

  const outputHasTraceback = executionResult?.stdout.some((line) =>
    line.includes('Traceback (most recent call last):') || /运行异常[:：]/.test(line)
  ) ?? false;
  const executionHasError = executionResult?.status === 'error' || outputHasTraceback;
  const failureSummary = executionFailureSummary(executionResult);
  const isEnvironmentFailure = !!executionResult && executionResult.status === 'error' && ['load_timeout', 'initialization_error', 'environment_error', 'start_error', 'unsupported'].includes(executionResult.errorCode || '');

  return (
    <div className="relative">
      <div>
      <div className="bg-[#0F172A]/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl space-y-0">
      {/* 1. Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 border-b border-slate-800 bg-[#12192B]">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
            <Terminal className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span>{WEB_PREVIEW ? 'AI + Python 工作台' : 'Python 代码编辑与独立运行环境'}</span>
              <span className="text-[11px] font-normal text-emerald-400 px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-800/40">
                {WEB_PREVIEW ? '浏览器运行' : '独立运行环境'}
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-1">
              {WEB_PREVIEW ? '这里只运行策略分析代码，不会自动买卖。' : '当前股票和周期只用于预填示例代码；运行时只提交编辑器里的代码，查询范围与结果由代码及其 SDK/API 决定。'}
            </p>
          </div>
        </div>

        {/* Tab Switcher */}
        {!WEB_PREVIEW && <div className="flex flex-wrap items-center bg-slate-900/90 p-1 rounded-xl border border-slate-800">

          {WEB_PREVIEW && <button
            onClick={() => { setActiveTab('snapshot'); setIsEditing(false); }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${activeTab === 'snapshot' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
          >
            图表数据练习
          </button>}
          <button
            onClick={() => {
              setActiveTab('pandas_excel');
              setIsEditing(false);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              activeTab === 'pandas_excel' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {WEB_PREVIEW ? '导出图表数据' : 'Excel 导出示例'}
          </button>
          <button
            onClick={() => {
              setActiveTab('sdk');
              setIsEditing(false);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              activeTab === 'sdk' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            QuantDash SDK
          </button>
          <button
            onClick={() => {
              setActiveTab('requests');
              setIsEditing(false);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              activeTab === 'requests' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            原生 Requests
          </button>
        </div>}
      </div>

      {WEB_PREVIEW ? <div className="p-4 border-b border-slate-800 bg-slate-900/40 space-y-3">
        <p className="text-sm text-slate-300">写下你的交易想法，复制提示词交给 AI，再把生成的代码粘贴到下方运行。</p>
        <label className="block text-xs text-slate-400">
          你的交易想法
          <textarea value={strategyIdea} onChange={event => setStrategyIdea(event.target.value)} rows={2}
            placeholder="例如：5 日均线上穿 20 日均线时买入，下穿时卖出。"
            className="mt-1.5 w-full resize-y rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none" />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void handleCopyStrategyPrompt()} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500">{strategyPromptCopyStatus}</button>
          <a href="https://chat.deepseek.com/" target="_blank" rel="noreferrer" className="rounded-lg border border-indigo-500/50 px-3 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-900/40">打开 DeepSeek</a>
          <span className="text-xs text-slate-500">生成代码后粘贴到下方</span>
        </div>
        <details className="text-xs text-slate-500">
          <summary className="w-fit cursor-pointer hover:text-slate-300">运行环境与依赖</summary>
          <div className="mt-2 space-y-2 leading-relaxed">
            <p>首次使用需下载约 22 MB 运行环境；每次运行都会重新准备临时环境，文件通常可从浏览器缓存读取。刷新页面会中断任务，代码和结果不会保存。</p>
            <p>默认提供 pandas、NumPy、QuantDash SDK、requests、httpx 和 openpyxl。绘图（Matplotlib）或统计（SciPy、scikit-learn、statsmodels）扩展包可按需下载，其他软件包暂不支持。</p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {availableOptionalPackageGroups.includes('plotting') && <label className="flex items-center gap-2"><input type="checkbox" checked={optionalPackageGroups.includes('plotting')} disabled={isRunning} onChange={event => setOptionalPackageGroups(groups => event.target.checked ? [...new Set([...groups, 'plotting'])] : groups.filter(group => group !== 'plotting'))} />绘图（Matplotlib）</label>}
              {availableOptionalPackageGroups.includes('statistics') && <label className="flex items-center gap-2"><input type="checkbox" checked={optionalPackageGroups.includes('statistics')} disabled={isRunning} onChange={event => setOptionalPackageGroups(groups => event.target.checked ? [...new Set([...groups, 'statistics'])] : groups.filter(group => group !== 'statistics'))} />统计与机器学习（SciPy 等）</label>}
              {availableOptionalPackageGroups.length === 0 && <p className="basis-full text-amber-200">扩展依赖暂不可用。</p>}
            </div>
          </div>
        </details>
      </div> : <ExecutionAccess busy={isRunning} onSession={onSession} />}
      {(session.user || WEB_PREVIEW) && <div className="px-4 py-2 flex flex-wrap gap-3 text-xs text-slate-400">
        {!WEB_PREVIEW && <button type="button" disabled={isRunning || !session.user} onClick={() => void recoverJob()} className="text-blue-400 disabled:opacity-50">恢复未完成任务</button>}
        {isRunning && <button type="button" onClick={() => runController.current?.abort()} className="text-rose-400">停止运行</button>}
        <span role="status" aria-live="polite">{runMessage}</span>
      </div>}



      {apiKey && (['sdk', 'requests'].includes(activeTab) || isEditing) && <label className="px-4 py-3 flex items-start gap-2 text-xs text-slate-300 border-b border-slate-800">
        <input type="checkbox" checked={useRunKey} disabled={isRunning} onChange={event => setUseRunKey(event.target.checked)} />
        <span>允许这段代码读取本页 Key<span className="block mt-1 text-slate-500">自定义代码每次更改后需重新授权。</span></span>
      </label>}

      {/* 2. Code Editor Area */}
      <div className="relative bg-[#090D16] p-4 font-mono text-xs text-slate-200">
        {/* Top Right Action Buttons */}
        <div className="flex flex-wrap justify-end gap-2 mb-3">
          {isEditing && (
            <button
              onClick={handleResetCode}
              className="px-2.5 py-1.5 rounded-lg text-xs font-sans font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 flex items-center gap-1 cursor-pointer"
              title="恢复为默认生成的代码"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重置</span>
            </button>
          )}

          <button
            onClick={handleCopy}
            className={`px-3 py-1.5 rounded-lg text-xs font-sans font-medium transition-all flex items-center gap-1.5 shadow-md cursor-pointer ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>已复制全部代码！</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>{copyFailed ? '复制失败，请手动选择代码' : '一键复制代码'}</span>
              </>
            )}
          </button>

          {/* RUN BUTTON */}
          <button
            onClick={() => handleRunCode()}
            disabled={isRunning || (!WEB_PREVIEW && !session.user)}
            className="px-4 py-1.5 rounded-lg text-xs font-sans font-semibold transition-all flex items-center gap-1.5 shadow-lg bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
          >
            <Play className={`w-3.5 h-3.5 fill-current ${isRunning ? 'animate-spin' : ''}`} />
          <span>{isRunning ? '运行中…' : WEB_PREVIEW ? '运行代码' : !session.user ? '登录后运行 Python' : '在线运行 Python 代码'}</span>
          </button>
        </div>

        {/* Editable Textarea / Code Area */}
        <div>
          {WEB_PREVIEW && <p className="mb-2 font-sans text-[11px] text-slate-500">代码框 · 可粘贴 AI 生成的代码</p>}
          <textarea
            value={activeCode}
            onChange={(e) => {
              setUseRunKey(false); setIsEditing(true);
              setCustomCode(e.target.value);
            }}
            rows={13}
            className="w-full bg-transparent font-mono text-base sm:text-xs text-slate-300 leading-relaxed focus:outline-none resize-y selection:bg-blue-600 selection:text-white"
            aria-label="Python 代码编辑器"
            placeholder="在此粘贴或编辑 Python 代码"
            spellCheck={false}
          />
        </div>
      </div>

      {/* 3. In-Browser Interactive Execution Terminal Output */}
      {executionResult && (
        <div className="border-t border-slate-800 bg-[#060A12] p-4 space-y-3">
          {completedTemplate && !executionHasError && activeCode === externalCode && (
            <div className="flex flex-wrap gap-2 items-center justify-between rounded-lg bg-sky-950/50 px-3 py-2 text-sm text-slate-300">
              <span>当前结果来自模拟行情。</span>
              <button className="lab-primary" onClick={()=>onRealData?.(completedTemplate)}>换成真实行情</button>
              {!apiKey && <a className="text-sky-300 hover:underline" href={signupUrl(completedTemplate)}
                onClick={() => trackLab("signup", completedTemplate.replace(/^average10$/, "average"))} target="_blank" rel="noreferrer">
                注册并获取行情 Key ↗
              </a>}
            </div>
          )}
          {/* Terminal Title Bar */}
          <div className="flex flex-wrap gap-3 items-center justify-between pb-2 border-b border-slate-800/80">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${executionHasError ? 'bg-rose-500' : 'bg-emerald-500'}`}></span>
              <span className="text-xs font-bold text-white font-mono">
                {WEB_PREVIEW ? '运行结果' : '终端执行输出'}
              </span>
              {!WEB_PREVIEW && <span className="text-[11px] font-mono text-slate-400">
                {executionResult.initializationTimeMs !== undefined && <>· 环境准备: {executionResult.initializationTimeMs}ms </>}
                · 运行耗时: {executionResult.executionTimeMs}ms
              </span>}
            </div>

            {/* View switcher between console logs and DataFrame table */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {terminalView === 'console' && (
                <button
                  type="button"
                  onClick={handleCopyOutput}
                  className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
                    outputCopyStatus === 'copied'
                      ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300'
                      : outputCopyStatus === 'failed'
                        ? 'border-rose-700 bg-rose-950/50 text-rose-300'
                        : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                  title="复制当前运行的全部控制台输出"
                >
                  {outputCopyStatus === 'copied' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{outputCopyStatus === 'copied' ? '已复制输出' : outputCopyStatus === 'failed' ? '复制失败' : '复制控制台输出'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setExecutionResult(null);
                  setOutputCopyStatus('idle');
                }}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:bg-rose-950/50 hover:border-rose-800 hover:text-rose-300 transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                title="清除本次运行输出，保留编辑器代码"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>清除输出</span>
              </button>
              <div className="flex flex-wrap items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
              <button
                onClick={() => setTerminalView('console')}
                className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  terminalView === 'console' ? 'bg-slate-700 text-white font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Terminal className="w-3 h-3" />
                <span>{WEB_PREVIEW ? '文字结果' : '标准输出控制台'}</span>
              </button>
              {executionResult.dataFrame && (
                <button
                  onClick={() => setTerminalView('dataframe')}
                  className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                    terminalView === 'dataframe' ? 'bg-blue-600 text-white font-medium' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Table className="w-3 h-3" />
                  <span>{WEB_PREVIEW ? '数据表格（' + executionResult.dataFrame.totalRows + ' 行）' : 'Pandas DataFrame 表格 (' + executionResult.dataFrame.totalRows + ' 行)'}</span>
                </button>
              )}
              </div>
            </div>
          </div>

          {failureSummary && (
            <div role="alert" className="rounded-lg border border-rose-800/60 bg-rose-950/30 p-3 text-sm text-rose-100 space-y-1.5">
              <p className="font-semibold">运行失败</p>
              <p className="leading-relaxed whitespace-pre-wrap break-words">{failureSummary}</p>
              {isEnvironmentFailure && (
                <p className="text-xs leading-relaxed text-rose-200/90">这是浏览器 Python 环境加载问题，不是这段策略代码本身的语法报错。首次运行需要下载约 20 MB 环境文件，网络较慢时可能超时。请检查网络后再次点击「运行代码」。已编辑的代码不会被清除。</p>
              )}
            </div>
          )}
          {!!executionResult.warnings?.length && <div role="status" className="rounded-lg border border-amber-800/40 bg-amber-950/20 p-3 text-xs text-amber-200 space-y-1">
            {executionResult.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
          </div>}
          {offerAiHelp && <section className="rounded-xl border border-indigo-700/50 bg-indigo-950/25 p-4 space-y-2">
            <h4 className="text-sm font-semibold text-indigo-200">这次看起来是 Python 代码报错</h4>
            <p className="text-xs leading-relaxed text-slate-300">可以把代码和报错整理成提问发给 AI。当前页面的行情 Key 会在复制内容中遮盖；粘贴前仍请检查是否有你自己写入的其他密钥。</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => void handleCopyAiPrompt()} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500">{aiPromptCopyStatus}</button>
              <a href="https://chat.deepseek.com/" target="_blank" rel="noreferrer" className="rounded-lg border border-indigo-500/50 px-3 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-900/40">打开 DeepSeek 对话</a>
            </div>
          </section>}
          {downloads.length > 0 && <div className="flex flex-wrap gap-3 text-xs">
            {downloads.map(file => <a key={file.name} href={file.url} download={file.name} className="text-blue-400 underline">下载 {file.name}</a>)}
          </div>}

          {/* Terminal Console View */}
          {terminalView === 'console' && (
            <div className="p-3 bg-black/60 rounded-xl border border-slate-800 font-mono text-xs text-slate-300 space-y-1 overflow-x-auto max-h-60 leading-relaxed">
              {executionResult.stdout.map((line, idx) => {
                let color = 'text-slate-300';
                if (line.includes('[INFO]')) color = 'text-cyan-400';
                if (line.includes('[AUTH]')) color = 'text-amber-400';
                if (line.includes('[API]')) color = 'text-blue-400';
                if (line.includes('[OK]')) color = 'text-emerald-400 font-semibold';
                if (line.includes('===') || line.includes('---')) color = 'text-slate-500 font-bold';
                if (line.includes('收益率') || line.includes('RSI') || line.includes('胜率') || line.includes('阿尔法')) color = 'text-amber-400 font-semibold';
                if (line.includes('金叉') || line.includes('买入') || line.includes('▲')) color = 'text-red-400 font-semibold';
                if (line.includes('死叉') || line.includes('平仓') || line.includes('▼')) color = 'text-emerald-400 font-semibold';
                return (
                  <div key={idx} className={`${color} whitespace-pre-wrap break-words`}>
                    {line}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pandas DataFrame Table View */}
          {terminalView === 'dataframe' && executionResult.dataFrame && (
            <div className="space-y-2">
              {executionResult.dataFrame.totalRows > executionResult.dataFrame.rows.length && (
                <p className="text-[11px] text-amber-300">
                  表格展示前 {executionResult.dataFrame.rows.length} 行，共 {executionResult.dataFrame.totalRows} 行；完整查询结果仍由 Python 代码处理。
                </p>
              )}
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <button type="button" disabled={framePage === 0} onClick={() => setFramePage((p) => p-1)} className="text-blue-400 disabled:opacity-40">上一页</button>
                <span>第 {framePage+1} / {Math.max(1, Math.ceil(executionResult.dataFrame.rows.length/100))} 页，每页 100 行</span>
                <button type="button" disabled={(framePage+1)*100 >= executionResult.dataFrame.rows.length} onClick={() => setFramePage((p) => p+1)} className="text-blue-400 disabled:opacity-40">下一页</button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-60">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-[#121B2F] text-slate-400 text-[11px] uppercase tracking-wider sticky top-0">
                  <tr>
                    {executionResult.dataFrame.columns.map((col, idx) => (
                      <th key={idx} className="p-2 border-b border-slate-800 font-semibold">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 bg-black/40">
                  {executionResult.dataFrame.rows.slice(framePage * 100, (framePage + 1) * 100).map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-800/30 transition-colors">
                      {row.map((val, cIdx) => (
                        <td key={cIdx} className="p-2 text-slate-300">
                          {val == null ? '' : String(val)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {/* Success Banner */}
          <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
            <div className={`flex items-center gap-1.5 ${executionHasError ? 'text-rose-400' : 'text-emerald-400'}`}>
              {executionHasError ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{executionResult.status === 'error' ? (failureSummary ? `运行失败：${failureSummary}` : '运行失败') : outputHasTraceback ? '运行结果包含异常，请查看报错信息' : '运行完成'}</span>
            </div>
            <span className="text-slate-500">{WEB_PREVIEW ? '页面刷新后清除结果' : '输出来自 Python 运行环境'}</span>
          </div>
        </div>
      )}
      </div>
      </div>
    </div>
  );
};
