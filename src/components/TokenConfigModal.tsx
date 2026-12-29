import React, { useState, useEffect, useRef } from 'react';
import { ExternalLink, ShieldCheck, Check, Eye, EyeOff } from 'lucide-react';
import { signupUrl, trackLab } from '../services/labEvents';
import { ModalFrame } from './ModalFrame';
import { validateMarketApiKey } from '../services/authenticatedMarketService';

interface TokenConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveKey: (key: string) => void;
}

export const TokenConfigModal: React.FC<TokenConfigModalProps> = ({ isOpen, ...props }) =>
  isOpen ? <TokenConfigContent {...props} /> : null;

const TokenConfigContent: React.FC<Omit<TokenConfigModalProps, 'isOpen'>> = ({
  onClose,
  apiKey,
  onSaveKey,
}) => {
  const [inputValue, setInputValue] = useState(apiKey);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [isKeyVisible, setIsKeyVisible] = useState(false);
  const keyInput = useRef<HTMLInputElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const validationController = useRef<AbortController | null>(null);

  useEffect(() => {
    setInputValue(apiKey);
    setValidationError('');
    setIsKeyVisible(false);
  }, [apiKey]);

  useEffect(() => {
    if (validationError && !isValidating) keyInput.current?.focus();
  }, [validationError, isValidating]);

  useEffect(() => () => {
    validationController.current?.abort();
    window.clearTimeout(closeTimer.current);
  }, []);

  const handleSave = async () => {
    if (isValidating || savedSuccess) return;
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
      trackLab("verified", "key");
      setSavedSuccess(true);
      closeTimer.current = window.setTimeout(onClose, 700);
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
    window.clearTimeout(closeTimer.current);
    setValidationError('');
    setSavedSuccess(false);
    setInputValue('');
    onSaveKey('');
    keyInput.current?.focus();
  };

  return (
    <ModalFrame
      titleId="key-config-title"
      title="设置行情 Key"
      closeLabel="关闭 API Key 设置"
      onClose={onClose}
    >
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <label htmlFor="quantdash-api-key" className="text-sm font-medium">API Key</label>
            <span className={apiKey ? 'text-xs text-[#255ad4]' : 'text-xs text-[#657084]'}>
              {apiKey ? 'Key 已设置' : '当前未设置 Key'}
            </span>
          </div>
          <div className="relative">
            <input
              ref={keyInput}
              id="quantdash-api-key"
              data-initial-focus
              type={isKeyVisible ? 'text' : 'password'}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={8192}
              value={inputValue}
              disabled={isValidating}
              aria-invalid={Boolean(validationError)}
              aria-describedby={validationError ? 'key-config-error key-config-note' : 'key-config-note'}
              onChange={event => {
                window.clearTimeout(closeTimer.current);
                setInputValue(event.target.value);
                setValidationError('');
                setSavedSuccess(false);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void handleSave();
                }
              }}
              placeholder="粘贴 API Key"
              className="min-h-11 w-full rounded-xl border border-[#cbd3df] bg-white py-2.5 pr-12 pl-3 font-mono text-base placeholder:font-sans placeholder:text-[#657084] focus:border-[#255ad4] focus:ring-3 focus:ring-[#255ad4]/10 focus:outline-none disabled:bg-[#f7f8fa] aria-invalid:border-rose-600 sm:text-sm"
            />
            <button
              type="button"
              onClick={() => setIsKeyVisible(visible => !visible)}
              disabled={isValidating}
              aria-label={isKeyVisible ? '隐藏 API Key' : '显示 API Key'}
              aria-pressed={isKeyVisible}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-[#657084] hover:text-[#255ad4] disabled:opacity-50"
            >
              {isKeyVisible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          {validationError && (
            <p id="key-config-error" role="alert" className="mt-2 text-sm leading-relaxed wrap-anywhere text-rose-700">
              {validationError}{apiKey && ' 当前已保存的 Key 未更改。'}
            </p>
          )}
          <p id="key-config-note" className="mt-3 flex items-start gap-1.5 text-[13px] leading-relaxed text-[#536074]">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#255ad4]" />
            Key 仅在当前页面有效，刷新后需重新输入。运行自定义 Python 代码前，需单独授权读取 Key。
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-[13px]">
            <a
              href={signupUrl("key")} onClick={() => trackLab("signup", "key")}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1 font-medium text-[#255ad4] hover:underline"
            >
              获取 QuantDash Key <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
            {apiKey && (
              <button type="button" onClick={handleClear} disabled={isValidating}
                className="min-h-11 text-[#536074] hover:text-rose-700 disabled:opacity-50">
                清除当前 Key
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1 rounded-xl bg-[#f7f8fa] px-4 py-3 text-[13px] leading-relaxed text-[#536074]">
          <p className="font-medium text-[#192333]">免费 A 股额度 <span className="font-normal text-[#657084]">· 以账户权限为准</span></p>
          <p>日 K 每分钟 10 次，每次 1 只。</p>
          <p>实时快照每分钟 10 次，每次最多 5 只。</p>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-[#e1e5eb] px-5 py-4 sm:px-6">
        <button type="button" onClick={onClose}
          className="min-h-11 rounded-xl px-4 text-sm text-[#536074] hover:bg-[#f7f8fa]">
          取消
        </button>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={savedSuccess || isValidating}
          aria-live="polite"
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#255ad4] px-5 text-sm font-medium text-white transition-colors enabled:hover:bg-[#1d46ab] disabled:cursor-default"
        >
          {savedSuccess && <Check className="size-4" aria-hidden="true" />}
          {savedSuccess ? '验证通过，已保存' : isValidating ? '正在验证…' : '验证并保存'}
        </button>
      </div>
    </ModalFrame>
  );
};
