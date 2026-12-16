import { applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { cultivationScenario } from './scenarios/cultivation.js';

/** 终端快速演示：node dist/index.js */
const state = createGame(cultivationScenario, 'local', 42);
const driver = new LocalDriver();
const { presentation } = await driver.presentTurn(state, cultivationScenario);
const choice = presentation.choices[0];
const next = applyChoice(state, choice, state.rngState, cultivationScenario);

console.log(`《${cultivationScenario.title}》 模式：${state.mode}`);
console.log(`【${presentation.title}】${presentation.narration}`);
console.log(`选择：${choice.label} -> ${choice.outcomeText}`);
console.log('当前属性：', next.characters.player.stats);
