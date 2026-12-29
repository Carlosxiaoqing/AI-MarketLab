import React, { useState } from 'react';
import { ArrowRight, ExternalLink, KeyRound } from 'lucide-react';
import { signupUrl, trackLab } from '../services/labEvents';
import { ModalFrame } from './ModalFrame';

interface QuickStartModalProps {
  isOpen: boolean;
  onClose: () => void;
  hasApiKey: boolean;
  onOpenKeyModal: () => void;
  onGoToPython: () => void;
  onDontRemindChange: (checked: boolean) => void;
}

export const QuickStartModal: React.FC<QuickStartModalProps> = ({ isOpen, ...props }) =>
  isOpen ? <QuickStartContent {...props} /> : null;

const QuickStartContent: React.FC<Omit<QuickStartModalProps, 'isOpen'>> = ({
  onClose,
  hasApiKey,
  onOpenKeyModal,
  onGoToPython,
  onDontRemindChange,
}) => {
  const [step, setStep] = useState(1);
  const [dontRemind, setDontRemind] = useState(() => {
    try { return localStorage.getItem('marketlab_quickstart_dismissed') === 'true'; }
    catch { return false; }
  });
  const steps = [
    {
      title: '先用示例练习策略',
      body: '在模板中心选择策略，用合成行情查看回测结果。也可以运行自己的 Python 代码。量研台不会自动交易。',
    },
    {
      title: hasApiKey ? '行情 Key 已设置' : '连接真实行情（可选）',
      body: hasApiKey
        ? '查询真实行情时会使用你的个人额度。刷新页面后，需要重新设置 Key。'
        : '量研台免注册。仅查询真实行情时需要 QuantDash Key，可跳过这一步。',
    },
    {
      title: '选择一种方式开始',
      body: hasApiKey
        ? '试试示例策略，或打开 AI + Python，把自己的思路写成代码。'
        : '在模板中心用合成行情练习，或打开 AI + Python 运行本地计算。',
    },
  ];
  const current = steps[step - 1];

  return (
    <ModalFrame titleId="quick-start-title" title="新手指引" closeLabel="关闭新手指引" onClose={onClose}>
      <div className="px-5 pt-5 pb-2 sm:px-6">
        <div className="mb-2 flex justify-between text-xs text-[#657084]">
          <span className="font-medium text-[#255ad4]">第 {step} / {steps.length} 步</span>
          <span>可随时跳过</span>
        </div>
        <div aria-hidden="true" className="flex gap-1.5">
          {steps.map((_, index) => (
            <span key={index} className={index < step ? 'h-1 flex-1 rounded-full bg-[#255ad4]' : 'h-1 flex-1 rounded-full bg-[#e1e5eb]'} />
          ))}
        </div>

        <div className="pt-6 pb-3 sm:min-h-48">
          <div aria-live="polite" aria-atomic="true">
            <h3 className="text-xl leading-snug font-semibold">{current.title}</h3>
            <p className="mt-2 text-sm leading-6 text-[#536074]">{current.body}</p>
          </div>
          {step === 2 && (
            <div className="mt-4 grid gap-2 text-sm font-medium text-[#255ad4] sm:grid-cols-2">
              <a href={signupUrl("guide")} onClick={() => trackLab("signup", "guide")} target="_blank" rel="noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#eef3ff] px-2 py-2 hover:bg-[#e1eaff]">
                获取 QuantDash Key <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
              <button type="button" onClick={onOpenKeyModal}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#e1e5eb] px-2 py-2 hover:bg-[#f7f8fa]">
                <KeyRound className="size-4" aria-hidden="true" />设置已获取的 Key
              </button>
            </div>
          )}
          {step === 3 && (
            <button type="button" onClick={onGoToPython}
              className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#eef3ff] px-4 text-sm font-medium text-[#255ad4] hover:bg-[#e1eaff]">
              打开 AI + Python <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-[#536074]">
          <input type="checkbox" checked={dontRemind} className="size-4 accent-[#255ad4]"
            onChange={event => {
              setDontRemind(event.target.checked);
              onDontRemindChange(event.target.checked);
            }}
          />
          下次不再自动打开
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[#e1e5eb] px-5 py-4 text-sm sm:px-6">
        <button type="button" onClick={onClose} className="mr-auto min-h-11 min-w-11 text-left text-[#536074] hover:text-[#255ad4]">
          跳过
        </button>
        {step > 1 && (
          <button type="button" onClick={() => setStep(step - 1)} className="min-h-11 rounded-xl px-2 text-[#536074] hover:bg-[#f7f8fa] sm:px-4">
            上一步
          </button>
        )}
        <button
          data-initial-focus
          type="button"
          onClick={step < steps.length ? () => setStep(step + 1) : onClose}
          className="inline-flex min-h-11 w-24 items-center justify-center gap-1.5 rounded-xl bg-[#255ad4] font-medium text-white transition-colors hover:bg-[#1d46ab] sm:w-28"
        >
          {step < steps.length
            ? <>下一步 <ArrowRight className="size-4" aria-hidden="true" /></>
            : '开始体验'}
        </button>
      </div>
    </ModalFrame>
  );
};
