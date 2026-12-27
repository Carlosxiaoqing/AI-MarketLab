import { signupUrl, trackLab } from "../services/labEvents";
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { StockSymbol, KlineInterval, CodeTab } from '../types/stock';
import { generateSnippet } from '../services/codeSnippetService';
import { executePythonSnippet, watchPythonJob, currentPythonJob, type ExecutionSession } from '../services/pythonRunnerService';
import { ExecutionAccess } from './ExecutionAccess';
import './python-workspace.css';
import { WEB_PREVIEW } from '../utils/deployment';
import { executeBrowserPython, type BrowserPythonResult } from '../services/browserPythonService';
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
  Code2,
  LoaderCircle,
  ChevronDown,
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
  const [executedCode, setExecutedCode] = useState<string | null>(null);
  const [framePage, setFramePage] = useState(0);
  const progress = (job: { state: string; position: number }) =>
    setRunMessage(job.state === 'queued' ? '正在排队（第 ' + job.position + ' 位）' : '正在运行 Python…');
  // Invalidating the controller before aborting prevents an old completion
  // (including a "stopped" result) from replacing the next template's output.
  const invalidateRun = useCallback(() => {
    const inFlight = runController.current;
    runController.current = null;
    inFlight?.abort();
  }, []);
  useEffect(() => invalidateRun, [invalidateRun]);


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

  const clearRun = useCallback(() => {
    invalidateRun();
    setRunMessage('');
    setIsRunning(false);
    setExecutionResult(null);
    setCompletedTemplate('');
    setExecutedCode(null);
    setOutputCopyStatus('idle');
  }, [invalidateRun]);

  // Handle external code injection from strategy showcase
  useEffect(() => {
    if (externalCode && externalCode.trim().length > 0) {
      if (WEB_PREVIEW) setActiveTab('sdk');
      clearRun();
      setCustomCode(externalCode);
      setUseRunKey(false); setIsEditing(true);
    }
  }, [externalCode, externalCodeTrigger, clearRun]);

  useEffect(()=>{ if(isEditing) setUseRunKey(false); },[apiKey,isEditing]);
  const activeCode = isEditing ? customCode : standardSnippet;
  const keyMissing = WEB_PREVIEW && !isEditing && ['sdk','requests'].includes(activeTab) && (!apiKey || !useRunKey);
  const strategyPrompt = `你是量化 Python 助教。请把下面的交易想法写成可在量研台 Python 工作台直接运行的完整代码。\n\n官方文档（必须严格依据此文档）：https://docs.quantdash.net/zh-Hans/sdk/python-quickstart\n\n要求：\n1. 只使用官方文档明确提供的 QuantDash Python SDK 接口、参数和返回字段。禁止猜测或编造；文档未说明时，先指出缺少的信息，不要生成虚构接口。\n2. 使用 \`from quantdash import QuantDash\` 和页面已设置的 \`QUANTDASH_API_KEY\`，不要向我索要、硬编码或打印密钥。\n3. 默认获取 A 股单只标的日 K（${stock.symbol}，周期 1d，最多请求一只标的）；免费方案日 K 支持每分钟 10 次、每次 1 只、历史范围最多近一年，具体以账户权限为准。代码只发起本次策略所需的查询。\n4. 只做历史分析或模拟回测，不连接券商、不提交真实订单、不自动买卖。\n5. 运行环境是浏览器 Python，已有 pandas、NumPy 和 QuantDash SDK。不要要求安装任意软件包或访问其他网站。\n6. 输出中文说明和一段完整、可直接粘贴运行的 Python 代码。若接口权限或参数不支持，应清楚说明，不要把接口问题伪装成代码错误。\n\n我的交易想法：\n${strategyIdea.trim() || '请先询问我希望使用的买入和卖出规则，不要自行假设策略条件。'}\n\n默认标的：${stock.name}（${stock.symbol}）\n`;
  useEffect(clearRun, [apiKey, session.user, clearRun]);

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
    if ((!WEB_PREVIEW && !session.user) || runController.current) return;
    if (keyMissing) {
      if (!apiKey) setRunMessage('请先设置行情 Key 后再运行。');
      else setRunMessage('请勾选“允许这段代码读取本页 Key”后运行。');
      return;
    }
    const controller = new AbortController(); runController.current = controller;
    setExecutedCode(activeCode);
    setIsRunning(true); setRunMessage('正在提交…'); setExecutionResult(null);
    setTerminalView('console'); setOutputCopyStatus('idle');
    try {
      const result = WEB_PREVIEW
        ? await executeBrowserPython(activeCode, selectBrowserApiKey(activeTab, isEditing, apiKey, useRunKey), {
          signal: controller.signal, onProgress: message => { if (runController.current === controller) setRunMessage(message); }, candles: [], redactionKey: apiKey,
          optionalPackageGroups,
        })
        : await executePythonSnippet(activeCode, useRunKey ? apiKey : "", { signal: controller.signal, onProgress: job => { if (runController.current === controller) progress(job); } });
      if (runController.current !== controller) return;
      setExecutionResult(result);
      setRunMessage('');
      const completed = WEB_PREVIEW && loadedTemplate && activeCode === externalCode && result.status !== 'error'
        && !result.stdout.some(line => line.includes('Traceback (most recent call last):') || /运行异常[:：]/.test(line));
      setCompletedTemplate(completed ? loadedTemplate : "");
      if (WEB_PREVIEW && result.status === 'success') trackLab('success', 'python');
      if (completed) trackLab("run", loadedTemplate.replace(/^average10$/, "average"));
    } catch {
      if (runController.current === controller) setRunMessage('运行服务暂不可用，请稍后重试。');
    } finally {
      if (runController.current === controller) { runController.current = null; setIsRunning(false); }
    }
  };
  const recoverJob = async () => {
    if (WEB_PREVIEW || !session.user || runController.current) return;
    const controller = new AbortController();
    runController.current = controller;
    setIsRunning(true);
    setRunMessage('正在恢复上一次任务…');
    try {
      const job = await currentPythonJob();
      if (runController.current !== controller) return;
      if (controller.signal.aborted) { setRunMessage('已停止恢复。'); return; }
      if (!job) { setRunMessage('此账户没有未完成的任务。'); return; }
      setExecutionResult(null);
      setExecutedCode(null);
      setTerminalView('console');
      const result = await watchPythonJob(job.id, { signal: controller.signal,
        onProgress: step => { if (runController.current === controller) progress(step); } });
      if (runController.current !== controller) return;
      setExecutionResult(result);
      setRunMessage('');
    } catch (error) {
      if (runController.current === controller) setRunMessage(error instanceof Error ? error.message : '无法恢复任务。');
    } finally {
      if (runController.current === controller) { runController.current = null; setIsRunning(false); }
    }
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
  const staleOutput = executedCode !== null && activeCode !== executedCode;
  const offerAiHelp = WEB_PREVIEW && !staleOutput && isLikelyUserCodeError(executionResult?.errorCode, aiErrorText);
  const aiPrompt = `请帮我排查并修复下面这段 Python 代码的报错。\n\n请先判断它属于 Python 代码错误、行情接口权限/请求频率问题，还是运行环境故障。只有代码本身有误时才改代码；其他情况请说明如何处理。\n\n请严格遵守：\n1. 先定位最可能的问题，再给出可整体替换运行的完整代码。\n2. QuantDash Python SDK 必须严格依据官方文档：https://docs.quantdash.net/zh-Hans/sdk/python-quickstart 。只使用文档明确提供的接口、参数和返回字段；不要猜测或编造，也不要使用 marketlab.Client。\n3. 使用 from quantdash import QuantDash 和页面提供的 QUANTDASH_API_KEY；不要索要、硬编码或打印密钥。\n4. 当前环境是浏览器里的 Python，默认提供 pandas、NumPy、QuantDash SDK、requests、httpx 和 openpyxl；不能假设能安装任意软件包或访问任意网站。\n5. 额外选择的依赖：${optionalPackageGroups.length ? optionalPackageGroups.join(', ') : '无'}。\n6. 当前套餐不支持所需行情接口或请求频率受限时，请说明需要检查套餐范围或稍后重试；不要将其当成代码错误。\n\n当前代码：\n\`\`\`python\n${redactKnownKey(activeCode, apiKey).slice(0, 12000)}${activeCode.length > 12000 ? '\\n# 代码过长，后续内容已省略' : ''}\n\`\`\`\n\n报错信息：\n\`\`\`text\n${redactKnownKey(aiErrorText, apiKey).slice(-12000)}\n\`\`\`\n`;
  const handleCopyAiPrompt = async () => {
    try {
      await navigator.clipboard.writeText(aiPrompt);
      setAiPromptCopyStatus('已复制');
    } catch {
      setAiPromptCopyStatus('复制失败');
    }
    window.setTimeout(() => setAiPromptCopyStatus('复制提问内容'), 2500);
  };
  const handleCopyStrategyPrompt = async () => {
    // 只把提示词写入剪贴板，不要关掉编辑状态，否则代码框会回到默认模板，覆盖用户已粘贴的代码。
    try {
      await navigator.clipboard.writeText(strategyPrompt);
      setStrategyPromptCopyStatus('已复制，请粘贴');
    } catch {
      setStrategyPromptCopyStatus('复制失败');
    }
    window.setTimeout(() => setStrategyPromptCopyStatus('复制策略提示词'), 2500);
  };

  const handleResetCode = () => {
    setIsEditing(false);
    setCustomCode(standardSnippet);
    clearRun();
  };

  const outputHasTraceback = executionResult?.stdout.some((line) =>
    line.includes('Traceback (most recent call last):') || /运行异常[:：]/.test(line)
  ) ?? false;
  const executionHasError = executionResult?.status === 'error' || outputHasTraceback;
  const failureSummary = executionFailureSummary(executionResult);
  const isEnvironmentFailure = !!executionResult && executionResult.status === 'error' && ['load_timeout', 'initialization_error', 'environment_error', 'start_error', 'unsupported'].includes(executionResult.errorCode || '');

  return (
    <section className="py-workspace" aria-labelledby="python-title">
      <div className="py-heading py-row">
        <h1 id="python-title">{WEB_PREVIEW ? 'AI + Python 工作台' : 'Python 代码编辑与独立运行环境'}</h1>
        <span className="py-environment">{WEB_PREVIEW ? '浏览器运行' : '独立运行环境'}</span>
        {!WEB_PREVIEW && (
          <div className="py-switch" role="group" aria-label="代码示例">
            {([['pandas_excel', 'Excel 导出示例'], ['sdk', 'QuantDash SDK'], ['requests', '原生 Requests']] as const).map(([tab, name]) => (
              <button key={tab} type="button" aria-pressed={activeTab === tab}
                onClick={() => { if (tab !== activeTab || isEditing) { clearRun(); setActiveTab(tab); setIsEditing(false); } }}>
                {name}
              </button>
            ))}
          </div>
        )}
      </div>

      {!WEB_PREVIEW && <ExecutionAccess busy={isRunning} onSession={onSession} />}

      <div className={WEB_PREVIEW ? 'py-layout' : undefined}>
        {WEB_PREVIEW && (
          <section className="py-panel py-idea">
            <label>
              你的交易想法
              <textarea value={strategyIdea} onChange={event => setStrategyIdea(event.target.value)} rows={3}
                placeholder="例如：5 日均线上穿 20 日均线时买入，下穿时卖出。" />
            </label>
            <p>把提示词粘贴到 DeepSeek，再将生成的代码放入编辑器，核对后运行。</p>
            <div className="py-actions">
              <button type="button" onClick={() => void handleCopyStrategyPrompt()} aria-live="polite">
                <Copy />{strategyPromptCopyStatus}
              </button>
              <a href="https://chat.deepseek.com/" target="_blank" rel="noreferrer">打开 DeepSeek <ExternalLink /></a>
            </div>

            <details className="py-deps">
              <summary>运行环境与依赖 <ChevronDown /></summary>
              <p>首次运行加载约 23 MB 的基础环境。每次运行相互独立，浏览器可缓存依赖。刷新页面会中断任务，代码和结果不会保存。</p>
              <p>内置 pandas、NumPy、QuantDash SDK、requests、httpx 和 openpyxl。暂不支持自行联网安装 pip 包或 TA-Lib。</p>
              <p>请在运行前勾选扩展库。机器学习和统计包已含 SciPy，共用依赖只加载一次。</p>
              {availableOptionalPackageGroups.map(group => (
                <label key={group} className="py-check">
                  <input type="checkbox" checked={optionalPackageGroups.includes(group)} disabled={isRunning}
                    onChange={event => setOptionalPackageGroups(groups => event.target.checked ? [...new Set([...groups, group])] : groups.filter(item => item !== group))} />
                  {({plotting:"Matplotlib 绘图 · 约 10 MB", scipy:"SciPy 科学计算 · 约 14 MB", sklearn:"scikit-learn 机器学习 · 约 19 MB", statistics:"statsmodels 统计 · 约 22 MB"} as Record<string,string>)[group]}
                </label>
              ))}
              {availableOptionalPackageGroups.length === 0 && <p>扩展依赖暂不可用。</p>}
            </details>
          </section>
        )}

        <section className="py-panel py-editor">
          <div className="py-row">
            <h2><Code2 />代码编辑器</h2>
            <div className={WEB_PREVIEW ? "py-actions py-editor-actions" : "py-actions"}>
              <button type="button" onClick={handleResetCode} disabled={!isEditing || isRunning} title="恢复为默认生成的代码">
                <RotateCcw />重置
              </button>
              <button type="button" onClick={handleCopy} aria-live="polite" title={copyFailed ? '复制失败，请手动选择代码' : '复制全部代码'}>
                {copied ? <Check /> : <Copy />}
                <span>{copied ? '已复制' : copyFailed ? '复制失败' : '一键复制代码'}</span>
              </button>
              <button type="button" className="py-primary" onClick={handleRunCode}
                disabled={isRunning || (!WEB_PREVIEW && !session.user)}>
                {isRunning ? <LoaderCircle className="py-spinner" /> : <Play fill="currentColor" />}
                <span>{isRunning ? '运行中…' : WEB_PREVIEW ? '运行代码' : !session.user ? '登录后运行 Python' : '在线运行 Python 代码'}</span>
              </button>
            </div>
          </div>

          {apiKey && (['sdk', 'requests'].includes(activeTab) || isEditing) && (
            <label className="py-check py-key">
              <input type="checkbox" checked={useRunKey} disabled={isRunning} onChange={event => setUseRunKey(event.target.checked)} />
              <span>允许这段代码读取本页 Key <small>自定义代码每次更改后需重新授权。</small></span>
            </label>
          )}

          {(session.user || WEB_PREVIEW) && (
            <div className="py-actions py-progress">
              {!WEB_PREVIEW && <button type="button" disabled={isRunning || !session.user} onClick={() => void recoverJob()}>恢复未完成任务</button>}
              {isRunning && <button type="button" onClick={() => runController.current?.abort()} className="py-danger">停止运行</button>}
              <span role="status" aria-live="polite">{runMessage}</span>
            </div>
          )}

          <textarea
            value={activeCode}
            onChange={(e) => {
              if (!isRunning) setRunMessage('');
              setUseRunKey(false); setIsEditing(true);
              setCustomCode(e.target.value);
            }}
            rows={13}
            aria-label="Python 代码编辑器"
            placeholder="在此粘贴或编辑 Python 代码"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
        </section>
      </div>

      {executionResult && (
        <section className="py-panel py-output" aria-labelledby="python-output-title">
          {completedTemplate && !executionHasError && activeCode === externalCode && (
            <div className="py-simulation py-row">
              <strong>模拟结果</strong>
              <div className="py-actions">
                <button type="button" className="py-primary" onClick={()=>onRealData?.(completedTemplate)}>换成真实行情</button>
                {!apiKey && <a href={signupUrl(completedTemplate)}
                  onClick={() => trackLab("signup", completedTemplate.replace(/^average10$/, "average"))} target="_blank" rel="noreferrer">
                  注册并获取行情 Key ↗
                </a>}
              </div>
            </div>
          )}

          <div className="py-row">
            <h2 id="python-output-title">{WEB_PREVIEW ? '运行结果' : '终端执行输出'}</h2>
            {!WEB_PREVIEW && <span className="py-muted">
              {executionResult.initializationTimeMs !== undefined && <>环境准备 {executionResult.initializationTimeMs} ms · </>}
              运行耗时 {executionResult.executionTimeMs} ms
            </span>}
            <div className="py-actions">
              <button type="button" className="py-copy-output" disabled={terminalView !== 'console'} onClick={handleCopyOutput} aria-live="polite" title="复制当前运行的全部控制台输出">
                  {outputCopyStatus === 'copied' ? <Check /> : <Copy />}
                  <span>{outputCopyStatus === 'copied' ? '已复制输出' : outputCopyStatus === 'failed' ? '复制失败' : '复制控制台输出'}</span>
              </button>
              <button type="button" onClick={() => { setExecutionResult(null); setOutputCopyStatus('idle'); }}
                title="清除本次运行输出，保留编辑器代码">
                <Trash2 />清除输出
              </button>
            </div>
          </div>

          <div className="py-switch" role="group" aria-label="结果显示方式">
            <button type="button" onClick={() => setTerminalView('console')} aria-pressed={terminalView === 'console'}>
              <Terminal /><span>{WEB_PREVIEW ? '文字结果' : '标准输出控制台'}</span>
            </button>
            {executionResult.dataFrame && (
              <button type="button" onClick={() => setTerminalView('dataframe')} aria-pressed={terminalView === 'dataframe'}>
                <Table />
                <span>{WEB_PREVIEW ? '数据表格（' + executionResult.dataFrame.totalRows + ' 行）' : 'Pandas DataFrame 表格 (' + executionResult.dataFrame.totalRows + ' 行)'}</span>
              </button>
            )}
          </div>

          {staleOutput && <p role="status" className="py-message py-warning">代码已修改，下方结果来自上次运行。重新运行可更新结果。</p>}
          {failureSummary && (
            <div role="alert" className="py-message py-error">
              <strong>运行失败</strong>
              <p>{failureSummary}</p>
              {isEnvironmentFailure && (
                <p>浏览器未能加载 Python 环境。首次运行需要下载约 23 MB 文件，网络较慢时可能超时。请检查网络后再次点击「运行代码」。已编辑的代码会保留。</p>
              )}
            </div>
          )}
          {!!executionResult.warnings?.length && <div role="status" className="py-message py-warning">
            {executionResult.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
          </div>}
          {offerAiHelp && <div className="py-row py-message">
            <strong>这次看起来是 Python 代码报错</strong>
            <div className="py-actions">
              <button type="button" onClick={() => void handleCopyAiPrompt()} aria-live="polite"><Copy />{aiPromptCopyStatus}</button>
              <a href="https://chat.deepseek.com/" target="_blank" rel="noreferrer">打开 DeepSeek 对话 <ExternalLink /></a>
            </div>
          </div>}
          {downloads.length > 0 && <div className="py-actions">
            {downloads.map(file => <a key={file.name} href={file.url} download={file.name}>下载 {file.name}</a>)}
          </div>}

          {terminalView === 'console' && (
            <div className="py-console" role="region" aria-label="控制台输出" tabIndex={0}>
              {executionResult.stdout.map((line, idx) => {
                let color = '';
                if (line.includes('[INFO]') || line.includes('[API]')) color = 'py-info';
                if (line.includes('[AUTH]')) color = 'py-auth';
                if (line.includes('[OK]')) color = 'py-positive';
                if (line.includes('===') || line.includes('---')) color = 'py-muted';
                if (line.includes('收益率') || line.includes('RSI') || line.includes('胜率') || line.includes('阿尔法')) color = 'py-highlight';
                if (line.includes('金叉') || line.includes('买入') || line.includes('▲')) color = 'py-rise';
                if (line.includes('死叉') || line.includes('平仓') || line.includes('▼')) color = 'py-fall';
                return <div key={idx} className={color}>{line}</div>;
              })}
            </div>
          )}

          {terminalView === 'dataframe' && executionResult.dataFrame && (
            <>
              {executionResult.dataFrame.totalRows > executionResult.dataFrame.rows.length && (
                <p className="py-message py-warning">
                  表格展示前 {executionResult.dataFrame.rows.length} 行，共 {executionResult.dataFrame.totalRows} 行。完整查询结果仍由 Python 代码处理。
                </p>
              )}
              <div className="py-table" role="region" aria-label="Python 数据表格" tabIndex={0}>
                <table>
                  <thead>
                    <tr>{executionResult.dataFrame.columns.map((col, idx) => <th key={idx} scope="col">{col}</th>)}</tr>
                  </thead>
                  <tbody>
                    {executionResult.dataFrame.rows.slice(framePage * 100, (framePage + 1) * 100).map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((val, cIdx) => <td key={cIdx}>{val == null ? '' : String(val)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="py-row py-pages">
                <button type="button" disabled={framePage === 0} onClick={() => setFramePage((p) => p-1)}>上一页</button>
                <span aria-live="polite">第 {framePage+1} / {Math.max(1, Math.ceil(executionResult.dataFrame.rows.length/100))} 页，每页 100 行</span>
                <button type="button" disabled={(framePage+1)*100 >= executionResult.dataFrame.rows.length} onClick={() => setFramePage((p) => p+1)}>下一页</button>
              </div>
            </>
          )}

          <div className="py-row py-muted">
            <div role="status" className={executionHasError ? 'py-failed' : 'py-positive'}>
              {executionHasError ? <AlertCircle /> : <CheckCircle2 />}
              <span>{executionResult.status === 'error' ? (failureSummary ? `运行失败：${failureSummary}` : '运行失败') : outputHasTraceback ? '运行结果包含异常，请查看报错信息' : '运行完成'}</span>
            </div>
            <span>{WEB_PREVIEW ? '页面刷新后清除结果' : '输出来自 Python 运行环境'}</span>
          </div>
        </section>
      )}
    </section>
  );
};
