#!/usr/bin/env node
/**
 * Phase 1 M2.4 50 回合四策略适配对照（默认 4 × 200 = 800 局，显式 phase1Rules）。
 * 输出与 docs/phase1/m0-baseline.json 同口径的前后差异，不修改原脚本或原 JSON。
 * 用法示例：
 *   node scripts/phase1-compare.mjs > /tmp/phase1-m24-compare.json
 *   node scripts/phase1-compare.mjs --seeds=1-2 --max-turns=3 --no-traces
 */
import { resolve } from 'node:path';
import {
  buildCompareOutput, COMPARE_MAX_TURNS, COMPARE_POLICY_IDS,
  DEFAULT_SEED_FROM, DEFAULT_SEED_TO,
} from './phase1-strategies.mjs';

function parseOptions(argv) {
  const options = {
    policyIds: [...COMPARE_POLICY_IDS],
    seedFrom: DEFAULT_SEED_FROM, seedTo: DEFAULT_SEED_TO,
    maxTurns: COMPARE_MAX_TURNS, includeTraces: true,
    m0Path: resolve(process.cwd(), 'docs/phase1/m0-baseline.json'),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) throw new Error(`未知参数 ${arg}`);
    const eq = arg.indexOf('=');
    const key = eq >= 0 ? arg.slice(2, eq) : arg.slice(2);
    let value = eq >= 0 ? arg.slice(eq + 1) : undefined;
    if (value === undefined) {
      if (key === 'no-traces') value = '1';
      else if (index + 1 < argv.length && !argv[index + 1].startsWith('--')) {
        index += 1; value = argv[index];
      } else throw new Error(`参数 --${key} 需要值`);
    }
    if (key === 'seeds') {
      const match = /^(\d+)(?:-(\d+))?$/.exec(value);
      if (!match) throw new Error('--seeds 必须是 1 或 1-200 形式');
      options.seedFrom = Number(match[1]);
      options.seedTo = match[2] === undefined ? Number(match[1]) : Number(match[2]);
      if (options.seedFrom < 1 || options.seedTo < options.seedFrom) throw new Error('--seeds 范围非法');
    } else if (key === 'max-turns') {
      options.maxTurns = Number(value);
      if (!Number.isInteger(options.maxTurns) || options.maxTurns < 1) throw new Error('--max-turns 必须是正整数');
    } else if (key === 'policies') {
      const ids = value.split(',').map((item) => item.trim()).filter(Boolean);
      if (ids.length === 0) throw new Error('--policies 不能为空');
      for (const id of ids) if (!COMPARE_POLICY_IDS.includes(id)) throw new Error(`未知策略 ${id}`);
      options.policyIds = ids;
    } else if (key === 'no-traces') {
      options.includeTraces = !(value === '1' || value === 'true');
    } else if (key === 'm0-baseline') {
      options.m0Path = resolve(process.cwd(), value);
    } else {
      throw new Error(`未知参数 --${key}`);
    }
  }
  return options;
}

try {
  const options = parseOptions(process.argv.slice(2));
  const output = await buildCompareOutput(options);
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
