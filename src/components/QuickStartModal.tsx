import React, { useEffect, useState } from 'react';
import { X, BookOpen, ArrowRight, ShieldCheck, KeyRound, ExternalLink, Sparkles } from 'lucide-react';

interface QuickStartModalProps {
  isOpen: boolean;
  onClose: () => void;
  hasApiKey: boolean;
  onOpenKeyModal: () => void;
  onGoToPython: () => void;
  onDontRemindChange: (checked: boolean) => void;
}

const totalSteps = 3;

export const QuickStartModal: React.FC<QuickStartModalProps> = ({
  isOpen,
  onClose,
  hasApiKey,
  onOpenKeyModal,
  onGoToPython,
  onDontRemindChange,
}) => {
  const [step, setStep] = useState(1);
  const [dontRemind, setDontRemind] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    try { setDontRemind(localStorage.getItem('marketlab_quickstart_dismissed') === 'true'); }
    catch { setDontRemind(false); }
  }, [isOpen]);

  if (!isOpen) return null;

  const setReminderChoice = (checked: boolean) => {
    setDontRemind(checked);
    onDontRemindChange(checked);
  };

  const stepContent = [
    {
      icon: <ShieldCheck className="w-5 h-5 text-blue-400" />,
      title: '这里用来练策略，不会自动交易',
      body: '可以体验策略示例，也可以运行自己的 Python 代码。',
    },
    {
      icon: <KeyRound className="w-5 h-5 text-indigo-400" />,
      title: '注册并设置行情 Key',
      body: 'AI + Python 需要先设置行情 Key。获取后回到本页，点击下方 设置已获取的key 按钮粘贴保存；运行代码时会自动使用。',
    },
    {
      icon: <Sparkles className="w-5 h-5 text-emerald-400" />,
      title: '选择一种方式开始',
      body: hasApiKey ? '先试示例策略；有自己的想法时，可让 AI 帮你生成 Python 代码。' : '先设置行情 Key，解锁 AI + Python 工作台后，就能粘贴并运行 AI 生成的代码。',
    },
  ][step - 1];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200" role="dialog" aria-modal="true" aria-labelledby="quick-start-title">
      <div className="bg-[#121929] border border-slate-700/80 rounded-2xl w-full max-w-2xl h-[min(608px,calc(100dvh-32px))] overflow-hidden shadow-2xl flex flex-col">
        <div className="flex items-center justify-between px-5 sm:px-7 py-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/20"><BookOpen className="w-5 h-5 text-indigo-400" /></div>
            <div>
              <h3 id="quick-start-title" className="text-base font-bold text-white">新手指引</h3>
              <p className="text-xs text-slate-400">第 {step} / {totalSteps} 步 · 可随时跳过</p>
            </div>
          </div>
          <button type="button" aria-label="关闭新手指引" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-6 sm:py-8">
          <div className="flex gap-1.5 mb-6" aria-label={`第 ${step} 步，共 ${totalSteps} 步`}>
            {Array.from({ length: totalSteps }, (_, index) => <span key={index} className={`h-1.5 flex-1 rounded-full ${index < step ? 'bg-blue-500' : 'bg-slate-700'}`} />)}
          </div>
          <div className="min-h-[240px] flex items-start gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-slate-800 flex items-center justify-center">{stepContent.icon}</div>
            <div className="min-w-0 flex-1">
              <h4 className="text-base font-semibold text-white">{stepContent.title}</h4>
              {step === 2 ? (
                <div className="mt-3">
                  <p className="text-sm leading-relaxed text-slate-300">{stepContent.body}</p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <a href="https://quantdash.net/" target="_blank" rel="noreferrer" className="flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-2 py-2 text-center text-[11px] font-medium leading-tight text-white hover:bg-blue-500 sm:px-3 sm:text-xs">注册并获取免费 Key <ExternalLink className="h-3.5 w-3.5 shrink-0" /></a>
                    <button type="button" onClick={onOpenKeyModal} className="flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-blue-500/50 px-2 py-2 text-center text-[11px] font-medium leading-tight text-blue-200 hover:bg-blue-900/40 sm:px-3 sm:text-xs"><KeyRound className="h-3.5 w-3.5 shrink-0" />设置已获取的key</button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">{stepContent.body}</p>
                  {step === 3 && <button type="button" onClick={hasApiKey ? onGoToPython : onOpenKeyModal} className="inline-flex mt-5 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-600">{hasApiKey ? '打开 AI + Python' : '先设置行情 Key'} <ArrowRight className="w-3.5 h-3.5" /></button>}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0 px-5 sm:px-7 py-4 bg-slate-900/60 border-t border-slate-800">
          <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
            <input type="checkbox" checked={dontRemind} onChange={event => setReminderChoice(event.target.checked)} />
            下次不再自动打开
          </label>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3 items-center">
              <button type="button" onClick={onClose} className="px-1 py-2 text-sm text-slate-300 hover:text-white">跳过</button>
            </div>
            <div className="flex gap-2 ml-auto">
              {step > 1
                ? <button type="button" onClick={() => setStep(current => current - 1)} className="w-[60px] px-2 py-2 text-xs text-slate-300 hover:text-white">上一步</button>
                : <span aria-hidden="true" className="w-[60px]" />}
              {step < totalSteps
                ? <button type="button" onClick={() => setStep(current => current + 1)} className="w-[108px] px-2 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg flex items-center justify-center gap-1.5">下一步 <ArrowRight className="w-3.5 h-3.5" /></button>
                : <button type="button" onClick={onClose} className="w-[108px] px-2 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg">开始体验</button>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
