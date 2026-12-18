import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyLimit } from './agent-limit.mjs';

const cases = [
  ['quota', { status: 429, body: { error: { code: 'insufficient_quota' } } }],
  ['quota', { error: { type: 'usage_limit_reached' } }],
  ['quota', { ok: false, message: '本月额度已用尽' }],
  ['quota', { status: 403, error: 'You exceeded your current quota.' }],
  ['rate', { status: 429 }],
  ['rate', { error: { code: 'rate_limit_exceeded' } }],
  ['rate', { ok: false, message: '请求过于频繁' }],
  ['none', { ok: true, message: '示例：额度已用尽' }],
  ['none', { status: 200, body: 'Too many requests' }],
  ['unknown', { status: 401, error: 'invalid key' }],
  ['unknown', { status: 403, message: 'Forbidden' }],
  ['unknown', { status: 503, error: 'timeout' }],
  ['unknown', { ok: false, message: '无法获取剩余额度' }],
];
for (const [index, [kind, reply]] of cases.entries()) {
  test(`agent response ${index + 1} => ${kind}`, () => assert.equal(classifyLimit(reply), kind));
}
