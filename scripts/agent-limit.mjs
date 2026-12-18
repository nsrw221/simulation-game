// 仅接收开发客户端的脱敏失败回执，不读取会话、凭据或游戏请求。
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function classifyLimit(reply) {
  const status = Number(reply?.status ?? reply?.statusCode);
  const error = reply?.error ?? reply?.body?.error;
  const failed = reply?.ok === false || status >= 400 || !!error;
  if (!failed || reply?.ok === true || reply?.status === 'completed') return 'none';

  const codes = [error?.code, error?.type, reply?.code, reply?.type]
    .filter(value => typeof value === 'string').map(value => value.toLowerCase());
  const message = [typeof error === 'string' ? error : error?.message, reply?.message]
    .filter(value => typeof value === 'string').join(' ');
  if (codes.some(code => /^(insufficient_quota|quota_exceeded|usage_limit_reached|billing_hard_limit_reached|insufficient_balance|credit_balance_exhausted)$/.test(code))
    || /(?:quota|usage limit|spending limit|credit balance) (?:has been |is )?(?:exceeded|exhausted|reached|too low)|(?:exceeded|reached|hit) (?:your |the )?(?:current |weekly |daily )?(?:quota|usage limit)|(?:额度|配额|用量|余额|限额)(?:已|已经)?(?:用尽|耗尽|用完|不足|超限|达到上限|达上限)|(?:达到|超过|超出)(?:本周|本月|今日|当前)?(?:用量上限|使用上限|限额|配额|额度上限)/i.test(message)) return 'quota';
  if (status === 429 || codes.some(code => /^(rate_limit_exceeded|rate_limit_error|too_many_requests)$/.test(code))
    || /too many requests|rate limit(?:ed| exceeded| reached)|请求过于频繁|请求频率过高|触发限流/i.test(message)) return 'rate';
  return 'unknown';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const kind = classifyLimit(JSON.parse(readFileSync(0, 'utf8')));
    console.log(JSON.stringify({ kind, handoff: kind === 'quota' || kind === 'rate' }));
  } catch {
    console.error('无法解析脱敏 JSON 回执，请核对原任务状态。');
    process.exitCode = 1;
  }
}
