// 从待测工作树运行（先 npm run build）。模拟请求，不发网络流量，不打印正文。
// 仅统计 messages.content，字符和 UTF-8 字节不能直接换算模型计费 token。
// 可选离线估算。npm i --prefix /tmp/estimate js-tiktoken@1.0.21
// NODE_PATH=/tmp/estimate/node_modules node scripts/prompt-budget.mjs --estimate
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const encoder = process.argv.includes('--estimate')
  ? createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base') : null;
const load = name => import(pathToFileURL(resolve('dist', name + '.js')));
const { ApiDriver } = await load('core/api-driver');
const { LocalDriver } = await load('core/local-driver');
const { createGame, applyAutoTurn } = await load('core/engine');
const { BUILTIN_WORLDS } = await load('scenarios/registry');

for (const profile of ['start', 'turn5', 'long']) {
  let estimatedTokens = 0;
  let chars = 0;
  let bytes = 0;
  for (const { scenario } of BUILTIN_WORLDS) {
    let state = createGame(scenario, 'api', 1);
    if (profile === 'turn5') {
      const local = new LocalDriver();
      for (let i = 0; i < 5; i++) {
        const { result, nextRngState } = await local.presentAutoTurn(state, scenario);
        state = applyAutoTurn(state, result, nextRngState, scenario);
      }
      assert.equal(state.status, 'playing');
      assert.equal(state.turn, 5);
    }
    if (profile === 'long') {
      state.log = Array.from({ length: 5 }, (_, i) => ({ text: i + '旧记录。'.repeat(125) }));
    }
    const lengths = [];
    const driver = new ApiDriver({
      baseUrl: 'https://example.invalid/v1', apiKey: 'mock', model: scenario.id,
      fallbackToLocal: false,
      fetchImpl: async (_, options) => {
        const parts = JSON.parse(options.body).messages.map(m => m.content);
        if (encoder) for (const part of parts) estimatedTokens += encoder.encode(part).length;
        const content = parts.join('');
        lengths.push(content.length);
        chars += content.length;
        bytes += Buffer.byteLength(content);
        const reply = {
          title: '路口', narration: '你停住脚步。', actionType: 'rest', outcome: '稍歇', effect: {},
          choices: ['走', '停'].map(label => ({ label, outcomeText: label === '走' ? '继续赶路' : '稍歇', effect: {} })),
        };
        return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
      },
    });
    await driver.presentTurn(state, scenario);
    await driver.presentAutoTurn(state, scenario);
    await driver.interpretAction(state, scenario, '休息');
    await driver.enhanceNarration({ title: '路口', narration: '你停住脚步。' });
    assert.equal(lengths.length, 4, scenario.id);
    const [turn, auto, intent, narration] = lengths;
    console.log(profile, scenario.id, { turn, auto, intent, narration });
  }
  if (encoder) console.log(profile, 'o200k_base', estimatedTokens);
  console.log(profile, 'total', { chars, bytes });
}
