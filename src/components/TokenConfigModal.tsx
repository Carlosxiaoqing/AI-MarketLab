import React, { useState, useEffect, useRef } from 'react';
import { X, KeyRound, ExternalLink, ShieldCheck, Check, Eye, EyeOff } from 'lucide-react';
import { validateMarketApiKey } from '../services/authenticatedMarketService';

interface TokenConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveKey: (key: string) => void;
}

export const TokenConfigModal: React.FC<TokenConfigModalProps> = ({
  isOpen,
  onClose,
  apiKey,
  onSaveKey,
}) => {
  const [inputValue, setInputValue] = useState(apiKey);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [isKeyVisible, setIsKeyVisible] = useState(false);
  const validationController = useRef<AbortController | null>(null);

  useEffect(() => {
    setInputValue(apiKey);
    setValidationError('');
    setIsKeyVisible(false);
  }, [apiKey, isOpen]);

  useEffect(() => () => validationController.current?.abort(), []);

  if (!isOpen) return null;

  const handleClose = () => {
    validationController.current?.abort();
    validationController.current = null;
    setIsValidating(false);
    onClose();
  };

  const handleSave = async () => {
    const key = inputValue.trim();
    if (!key) {
      setValidationError('请先粘贴 API Key。');
      return;
    }
    const controller = new AbortController();
    validationController.current?.abort();
    validationController.current = controller;
    setValidationError('');
    setIsValidating(true);
    try {
      await validateMarketApiKey(key, controller.signal);
      if (controller.signal.aborted) return;
      onSaveKey(key);
      setSavedSuccess(true);
      setTimeout(() => {
        setSavedSuccess(false);
        onClose();
      }, 700);
    } catch (error) {
      if (controller.signal.aborted) return;
      setValidationError(error instanceof Error ? error.message : 'Key 验证失败，请检查后重试。');
    } finally {
      if (validationController.current === controller) {
        validationController.current = null;
        setIsValidating(false);
      }
    }
  };

  const handleClear = () => {
    validationController.current?.abort();
    validationController.current = null;
    setIsValidating(false);
    setValidationError('');
    setSavedSuccess(false);
    setInputValue('');
    onSaveKey('');
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#121929] border border-slate-700/80 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">设置 QuantDash 行情 API Key</h3>
              <p className="text-xs text-slate-400">设置后，Python 代码会自动使用这个 Key</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          <div className="bg-slate-900/80 rounded-xl p-3.5 border border-slate-800 text-xs text-slate-300 space-y-2">
            <div className="flex items-start gap-2 text-slate-200 font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{apiKey ? 'Key 已设置' : '当前未设置 Key'}</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">Key 只保存在当前页面，刷新后需要重新输入。</p>
            <div className="border-t border-slate-800 pt-2 text-[11px] leading-relaxed text-slate-400">
              <p>免费 A 股：日 K 每分钟 10 次，每次 1 只，历史范围最多近一年，具体以账户权限为准。</p>
              <p>实时快照：每分钟 10 次，每次最多 5 只。</p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              API Key
            </label>
            <div className="relative">
              <input
                id="quantdash-api-key"
                type={isKeyVisible ? 'text' : 'password'} autoComplete="off" maxLength={8192}
                value={inputValue}
                disabled={isValidating}
                onChange={(e) => { setInputValue(e.target.value); setValidationError(''); setSavedSuccess(false); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleSave(); } }}
                placeholder="粘贴 API Key"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2.5 pl-3.5 pr-12 font-mono text-base text-white placeholder-slate-500 transition-colors focus:border-blue-500 focus:outline-none disabled:opacity-60 sm:text-xs"
              />
              <button
                type="button"
                onClick={() => setIsKeyVisible(visible => !visible)}
                disabled={isValidating}
                aria-label={isKeyVisible ? '隐藏 API Key' : '显示 API Key'}
                aria-pressed={isKeyVisible}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-slate-400 hover:text-white disabled:opacity-50"
              >
                {isKeyVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {validationError && <p role="alert" aria-live="polite" className="mt-2 rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs leading-relaxed text-rose-200">{validationError}{apiKey && ' 当前已保存的 Key 未更改。'}</p>}
          </div>

          <div className="flex items-center justify-between text-xs pt-1">
            <a
              href="https://quantdash.net/"
              target="_blank"
              rel="noreferrer"
              className="text-blue-400 hover:text-blue-300 flex items-center gap-1 transition-colors"
            >
              <span>注册并获取免费 Key</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            {apiKey && (
              <button
                type="button"
                onClick={handleClear}
                disabled={isValidating}
                className="text-slate-400 hover:text-rose-400 transition-colors"
              >
                清除当前 Key
              </button>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 bg-slate-900/60 border-t border-slate-800">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={savedSuccess || isValidating}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 active:bg-blue-700 rounded-lg transition-colors shadow-md shadow-blue-500/20 flex items-center gap-1.5"
          >
            {savedSuccess ? (
              <>
                <Check className="w-3.5 h-3.5 text-white" />
                <span>验证通过，已保存</span>
              </>
            ) : (
              <span>{isValidating ? '正在验证…' : '验证并保存'}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
