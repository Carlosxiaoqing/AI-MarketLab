import { readProviderJson } from './recap-data.ts';

export interface Target {
  channel: 'weixin' | 'wecom' | 'feishu';
  target: string;
  secret?: string;
}

export type Delivery = 'sent' | 'rejected' | 'unknown';

// Accept only each provider's canonical form. In particular, never accept an
// arbitrary webhook host, port, userinfo, extra query key, fragment or redirect.
const endpoints = {
  weixin: /^SCT(?:[A-Za-z0-9]{6,180}|[0-9]{1,16}TA-[A-Za-z0-9_-]{6,160})$/,
  wecom: /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[a-zA-Z0-9_-]{6,160}$/,
  feishu: /^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9_-]{6,160}$/,
};

export function validateTarget(input: {channel: string; target: string; secret?: string}): Target {
  // Never include submitted credentials in validation errors.
  if (!input || typeof input.target !== 'string' || input.target.length > 256 ||
      (input.secret !== undefined && (typeof input.secret !== 'string' || input.secret.length > 160))) {
    throw new Error('推送配置格式错误');
  }
  const { channel } = input;
  if (channel !== 'weixin' && channel !== 'feishu' && channel !== 'wecom') throw new Error('不支持的推送渠道');
  const target = input.target.trim(), secret = input.secret?.trim();
  if (!endpoints[channel].test(target)) throw new Error('请检查推送凭据和官方地址');
  if (secret && (channel !== 'feishu' || !/^[a-zA-Z0-9_-]{1,160}$/.test(secret))) {
    throw new Error('请检查飞书签名密钥');
  }
  return secret ? { channel, target, secret } : { channel, target };
}

async function feishuSignature(secret: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  // Feishu signs an empty message with the timestamp and secret as the HMAC key.
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(timestamp + '\n' + secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new Uint8Array()));
  return { timestamp, sign: btoa(String.fromCharCode(...digest)) };
}

/** Only for server-produced content. Sent means the provider accepted the
 * request. Never retry an ambiguous result: the message may already exist. */
export async function sendRecap(input: Target, text: string, fetcher: typeof fetch = fetch): Promise<Delivery> {
  let destination: Target;
  try { destination = validateTarget(input); } catch { return 'rejected'; }
  if (typeof text !== 'string' || !text.trim() || new TextEncoder().encode(text).length > 2048) return 'rejected';
  const { channel, target, secret } = destination;
  try {
    const url = channel === 'weixin' ? 'https://sctapi.ftqq.com/' + target + '.send' : target;
    const payload = channel === 'weixin'
      ? { title: 'QuantDash｜A 股每日复盘', desp: text }
      : channel === 'wecom'
        ? { msgtype: 'text', text: { content: text } }
        : { msg_type: 'text', content: { text }, ...(secret ? await feishuSignature(secret) : {}) };
    const response = await fetcher(url, {
      method: 'POST', redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    if (!response.ok || response.redirected) {
      await response.body?.cancel();
      return response.status >= 300 && response.status < 500 && response.status !== 408 ? 'rejected' : 'unknown';
    }
    const result = await readProviderJson(response, 16 * 1024);
    const code = channel === 'wecom' ? result.errcode
      : channel === 'feishu' && !Object.hasOwn(result, 'code') ? result.StatusCode : result.code;
    if (!Number.isSafeInteger(code)) return 'unknown';
    return code === 0 ? 'sent' : 'rejected';
  } catch {
    // Network errors may contain the entire URL, including a bot key.
    return 'unknown';
  }
}
