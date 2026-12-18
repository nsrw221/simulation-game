import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import type { GoalCategory } from './core/character-gen.js';
import { applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { nextRandom } from './core/rng.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Choice, Scenario, WorldState } from './core/types.js';
import {
  COMPANION_EXPERIENCE_TEXT,
  COMPANION_SCENES,
  applyCompanionSceneDisplay,
  companionRealmBand,
  companionSceneFor,
  renderCompanionText,
  type CompanionBaseChoiceId,
  type CompanionRealmBand,
  type CompanionSceneContent,
  type CompanionSceneKey,
} from './scenarios/companion-scenes.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { makeCompanion } from './scenarios/cultivation.js';

const COMPANION_REQUEST_ID = 'companion-request';
const SHARED_INHERITANCE_CHOICE_ID = 'use-shared-inheritance';
const SHARED_INHERITANCE_LEAD = '你忽然想起，洞府里那卷古修手书你们各抄了一份；眼前卡住的关口，正合手书里的旧注。';
const CATEGORIES: readonly GoalCategory[] = [
  'cultivation', 'exploration', 'livelihood', 'relationship', 'guard',
];
const BANDS: readonly CompanionRealmBand[] = ['early', 'foundation', 'advanced'];
const REALM_BY_BAND: Record<CompanionRealmBand, number> = {
  early: 1, foundation: 2, advanced: 3,
};
const BASE_CHOICE_IDS: Record<GoalCategory, readonly CompanionBaseChoiceId[]> = {
  cultivation: ['share-all', 'share-brief', 'decline'],
  exploration: ['join-trip', 'scout-first', 'decline'],
  livelihood: ['help-shop', 'decline'],
  relationship: ['help-inquire', 'decline'],
  guard: ['sit-listen', 'decline'],
};
const NPC_BY_CATEGORY: Record<GoalCategory, { id: string; name: string; goal: string }> = {
  cultivation: { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
  exploration: { id: 'npc_shen', name: '沈砚', goal: '寻访散落山间的古修洞府与残篇' },
  livelihood: { id: 'npc_liu', name: '柳青禾', goal: '在坊市开一间自己的药铺' },
  relationship: { id: 'npc_bai', name: '白芷', goal: '寻找失散多年的兄长' },
  guard: { id: 'npc_mo', name: '莫老樵', goal: '守着山门看尽人来人往' },
};
const KNOWN_NPC_NAMES = ['苏晚晴', '赵铁山', '沈砚', '柳青禾', '白芷', '莫老樵'];
const EXPECTED_SCENE_KEYS = CATEGORIES
  .flatMap((category) => BANDS.map((band) => `${category}/${band}` as CompanionSceneKey))
  .sort();
const EXPECTED_SCENE_LABELS: Record<CompanionSceneKey, string> = {
  'cultivation/early': '行气关口',
  'cultivation/foundation': '稳脉之法',
  'cultivation/advanced': '凝丹养婴',
  'exploration/early': '近郊旧路',
  'exploration/foundation': '遗迹机关',
  'exploration/advanced': '秘境探幽',
  'livelihood/early': '守铺帮工',
  'livelihood/foundation': '药铺进货',
  'livelihood/advanced': '灵材贸易',
  'relationship/early': '渡口打听',
  'relationship/foundation': '故人回信',
  'relationship/advanced': '南地寻亲',
  'guard/early': '门槛闲话',
  'guard/foundation': '守山见闻',
  'guard/advanced': '局势对谈',
};

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function companionState(
  category: GoalCategory,
  realmIndex: number,
  options: { flags?: string[]; spirit?: number } = {},
): { scenario: Scenario; state: WorldState; npc: { id: string; name: string; goal: string } } {
  const scenario = getBuiltinScenario('cultivation')!;
  const npc = NPC_BY_CATEGORY[category];
  const state = createGame(scenario, 'local', 42);
  state.characters = {
    player: state.characters.player,
    [npc.id]: makeCompanion({
      id: npc.id, name: npc.name, age: 20, goal: npc.goal,
      traits: ['勤恳'], realmIndex: 1, affinity: 50,
    }),
  };
  state.characters.player.realmIndex = realmIndex;
  state.flags = [...(options.flags ?? [])];
  if (options.spirit !== undefined) state.characters.player.stats.spirit = options.spirit;
  return { scenario, state, npc };
}

function resolveCompanion(scenario: Scenario, state: WorldState) {
  const event = scenario.buildDynamicEvents!(state).find((item) => item.id === COMPANION_REQUEST_ID);
  assert.ok(event, 'companion-request prototype missing');
  const resolved = scenario.resolveDynamicEvent!(state, event, state.rngState);
  assert.ok(resolved, 'companion request did not resolve');
  return resolved;
}

function sceneFields(scene: CompanionSceneContent): string[] {
  const fields = [scene.label, scene.narration];
  for (const text of Object.values(scene.choiceText ?? {})) {
    fields.push(text.label ?? '', text.outcomeText ?? '');
  }
  return fields;
}

test('[CONTRACT] all 15 accepted companion scenes have valid, unique display copy', () => {
  assert.deepEqual(Object.keys(COMPANION_SCENES).sort(), EXPECTED_SCENE_KEYS);
  const labels = new Set<string>();
  for (const key of EXPECTED_SCENE_KEYS) {
    const scene = COMPANION_SCENES[key];
    const [category] = key.split('/') as [GoalCategory, CompanionRealmBand];
    assert.equal(scene.label, EXPECTED_SCENE_LABELS[key], key);
    const label = scene.label.trim();
    assert.equal(label, scene.label, `${key} label must already be trimmed`);
    const labelLength = Array.from(label).length;
    assert.ok(labelLength >= 2 && labelLength <= 12, `${key} label length`);
    assert.ok(!label.includes('同道求助'), `${key} label prefix`);
    assert.ok(!label.includes('·'), `${key} label separator`);
    assert.ok(!/\s/u.test(label), `${key} label whitespace`);
    assert.ok(!label.includes('【'), `${key} label placeholder`);
    assert.equal(labels.has(label), false, `duplicate label ${label}`);
    labels.add(label);

    assert.ok(scene.narration.trim().length > 0, `${key} narration`);
    assert.deepEqual(
      Object.keys(scene.choiceText ?? {}).sort(),
      [...BASE_CHOICE_IDS[category]].sort(),
      `${key} choice IDs`,
    );
    for (const choiceId of BASE_CHOICE_IDS[category]) {
      const text = scene.choiceText?.[choiceId];
      assert.ok(text, `${key} missing ${choiceId} text`);
      assert.ok(text.label && text.label.trim(), `${key} ${choiceId} label`);
      assert.ok(text.outcomeText && text.outcomeText.trim(), `${key} ${choiceId} outcomeText`);
    }
    for (const field of sceneFields(scene)) {
      assert.doesNotMatch(field, /【(?!姓名】)[^】]*】/u, `${key} unknown placeholder`);
      assert.equal(field.includes('【玩家】'), false, `${key} leaked player placeholder`);
      assert.equal(field.includes('古修手书'), false, `${key} leaked shared-inheritance clue`);
      for (const name of KNOWN_NPC_NAMES) {
        assert.equal(field.includes(name), false, `${key} hard-coded NPC name ${name}`);
      }
    }
  }
  assert.equal(labels.size, 15);

  const experience = COMPANION_EXPERIENCE_TEXT[SHARED_INHERITANCE_CHOICE_ID];
  assert.ok(experience?.label && experience.outcomeText);
  assert.equal(experience.label.includes('【玩家】'), false);
  assert.equal(experience.outcomeText.includes('【玩家】'), false);
});

test('[CONTRACT] realm bands map from player realm and names replace literally', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 99].map(companionRealmBand), [
    'early', 'early', 'foundation', 'advanced', 'advanced', 'advanced', 'advanced',
  ]);
  assert.equal(companionSceneFor('cultivation', 0)?.label, '行气关口');
  assert.equal(companionSceneFor('cultivation', 1)?.label, '行气关口');
  assert.equal(companionSceneFor('cultivation', 2)?.label, '稳脉之法');
  assert.equal(companionSceneFor('cultivation', 5)?.label, '凝丹养婴');
  assert.equal(companionSceneFor('guard', 5)?.label, '局势对谈');
  assert.equal(companionSceneFor('cultivation', 2, {}), undefined);

  assert.equal(renderCompanionText('【姓名】与【姓名】', '$&'), '$&与$&');
  assert.equal(renderCompanionText('【姓名】', '【姓名】'), '【姓名】');
});

test('[CONTRACT] all 15 scene keys resolve with new display copy and unchanged rule choices/RNG', () => {
  for (const category of CATEGORIES) {
    const effectsByChoice = new Map<string, Choice['effect']>();
    for (const band of BANDS) {
      const { scenario, state, npc } = companionState(category, REALM_BY_BAND[band]);
      const before = structuredClone(state);
      const resolved = resolveCompanion(scenario, state);
      const { presentation } = resolved;
      const scene = COMPANION_SCENES[`${category}/${band}`];

      assert.equal(presentation.eventId, COMPANION_REQUEST_ID);
      assert.equal(presentation.source, 'local');
      assert.equal(presentation.title, `同道求助 · ${npc.name} · ${scene.label}`);
      assert.equal(presentation.narration, renderCompanionText(scene.narration, npc.name));
      assert.ok(!presentation.narration.includes('古修手书'));
      assert.deepEqual(
        presentation.choices.map((choice) => choice.id),
        BASE_CHOICE_IDS[category],
      );
      assert.equal(presentation.choices.some((choice) => choice.id === 'listen'), false);
      assert.equal(
        presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID),
        false,
      );

      for (const choice of presentation.choices) {
        const text = scene.choiceText?.[choice.id as CompanionBaseChoiceId];
        assert.ok(text?.label && text.outcomeText);
        assert.equal(choice.eventId, COMPANION_REQUEST_ID);
        assert.equal(choice.label, renderCompanionText(text.label, npc.name));
        assert.equal(choice.outcomeText, renderCompanionText(text.outcomeText, npc.name));
        assert.equal(choice.label.includes('【姓名】'), false);
        assert.equal(choice.outcomeText.includes('【姓名】'), false);
        const previous = effectsByChoice.get(choice.id);
        if (previous) {
          assert.deepEqual(choice.effect, previous, `${category}/${band} changed ${choice.id} effect`);
        } else {
          effectsByChoice.set(choice.id, structuredClone(choice.effect));
        }
      }

      assert.deepEqual(state, before, 'resolving a scene must not mutate state');
      assert.equal(resolved.nextRngState, nextRandom(state.rngState).nextState);
    }
  }
});

test('[CONTRACT] shared inheritance copy and exact 3/2 spirit boundary survive scene overrides', () => {
  const expectedEffect = {
    stats: { spirit: -3, comprehension: 3, mindset: 1 },
    addMemory: '取出与苏晚晴共抄的古修手书，借共同传承替她解开行气关口。',
    npcEffects: [{
      npcId: 'npc_su',
      affinity: 3,
      memory: '与你借共抄的古修手书拆解行气关口。',
      lastAction: '借共同传承解开了行气关口。',
    }],
  };
  const experience = COMPANION_EXPERIENCE_TEXT[SHARED_INHERITANCE_CHOICE_ID]!;
  for (const band of BANDS) {
    const { scenario, state } = companionState('cultivation', REALM_BY_BAND[band], {
      flags: ['shared-inheritance'], spirit: 3,
    });
    const resolved = resolveCompanion(scenario, state);
    const scene = COMPANION_SCENES[`cultivation/${band}`];
    assert.equal(
      resolved.presentation.title,
      `同道求助 · 苏晚晴 · ${scene.label}`,
    );
    assert.equal(
      resolved.presentation.narration,
      `${renderCompanionText(scene.narration, '苏晚晴')}${SHARED_INHERITANCE_LEAD}`,
    );
    assert.deepEqual(resolved.presentation.choices.map((choice) => choice.id), [
      ...BASE_CHOICE_IDS.cultivation,
      SHARED_INHERITANCE_CHOICE_ID,
    ]);
    const special = resolved.presentation.choices.at(-1)!;
    assert.equal(
      special.label,
      renderCompanionText(experience.label!, '苏晚晴'),
    );
    assert.equal(
      special.outcomeText,
      renderCompanionText(experience.outcomeText!, '苏晚晴'),
    );
    assert.equal(special.effect.setFlag, undefined);
    assert.equal(special.effect.setFlags, undefined);
    assert.deepEqual(special.effect, expectedEffect);
  }

  const below = companionState('cultivation', 2, {
    flags: ['shared-inheritance'], spirit: 2,
  });
  const belowResolved = resolveCompanion(below.scenario, below.state);
  assert.equal(
    belowResolved.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID),
    false,
  );
  assert.ok(!belowResolved.presentation.narration.includes('古修手书'));

  const atBoundary = companionState('cultivation', 2, {
    flags: ['shared-inheritance'], spirit: 3,
  });
  assert.equal(
    resolveCompanion(atBoundary.scenario, atBoundary.state).presentation.choices
      .some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID),
    true,
  );

  const sectOnly = companionState('cultivation', 2, { flags: ['sect-member'], spirit: 50 });
  assert.equal(
    resolveCompanion(sectOnly.scenario, sectOnly.state).presentation.choices
      .some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID),
    false,
  );

  const wrongMotive = companionState('relationship', 2, {
    flags: ['shared-inheritance'], spirit: 50,
  });
  assert.equal(
    resolveCompanion(wrongMotive.scenario, wrongMotive.state).presentation.choices
      .some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID),
    false,
  );
});

test('[CONTRACT] missing scene fields fall back to rule copy without adding options', () => {
  const baseChoice: Choice = {
    id: 'share-all', label: '规则标签', outcomeText: '规则结果',
    effect: { stats: { comprehension: 1 } },
  };
  const input = {
    category: 'cultivation' as const,
    realmIndex: 2,
    npcName: '测试人',
    fallbackNarration: '旧版正文',
    choices: [baseChoice],
    sharedInheritanceApplies: false,
  };
  const inputBefore = structuredClone(input);

  const missing = applyCompanionSceneDisplay(input, {}, {});
  assert.equal(missing.title, '同道求助 · 测试人');
  assert.equal(missing.narration, '旧版正文');
  assert.deepEqual(missing.choices, [baseChoice]);
  assert.deepEqual(input, inputBefore);

  const partialScenes: Partial<Record<CompanionSceneKey, CompanionSceneContent>> = {
    'cultivation/foundation': {
      label: '临时标题',
      narration: '   ',
      choiceText: { 'share-all': { label: '新标签' } },
    },
  };
  const partial = applyCompanionSceneDisplay({ ...input, sharedInheritanceApplies: true }, partialScenes, {});
  assert.equal(partial.title, '同道求助 · 测试人 · 临时标题');
  assert.equal(partial.narration, `旧版正文${SHARED_INHERITANCE_LEAD}`);
  assert.equal(partial.choices[0].label, '新标签');
  assert.equal(partial.choices[0].outcomeText, '规则结果');
  assert.deepEqual(partial.choices[0].effect, baseChoice.effect);

  const noLabel = applyCompanionSceneDisplay(input, {
    'cultivation/foundation': {
      label: '   ',
      narration: '【姓名】新正文',
      choiceText: {},
    },
  }, {});
  assert.equal(noLabel.title, '同道求助 · 测试人');
  assert.equal(noLabel.narration, '测试人新正文');

  const sharedChoice: Choice = {
    id: SHARED_INHERITANCE_CHOICE_ID, label: '旧共享标签', outcomeText: '旧共享结果',
    effect: { stats: { spirit: -3 } },
  };
  const noExperienceText = applyCompanionSceneDisplay({
    ...input,
    choices: [sharedChoice],
    sharedInheritanceApplies: true,
  }, {}, {});
  assert.equal(noExperienceText.title, '同道求助 · 测试人');
  assert.equal(noExperienceText.narration, `旧版正文${SHARED_INHERITANCE_LEAD}`);
  assert.deepEqual(noExperienceText.choices, [sharedChoice]);
});

test('[LEGACY] old-title companion pending with a dead participant stays frozen and settles once', async () => {
  const { scenario, state } = companionState('cultivation', 2);
  const resolved = resolveCompanion(scenario, state);
  const legacy = structuredClone(resolved.presentation);
  legacy.title = '同道求助 · 苏晚晴';
  legacy.narration = '旧版冻结正文。';
  legacy.choices = legacy.choices.map((choice, index) => ({
    ...choice,
    label: `旧版选项${index + 1}`,
    outcomeText: `旧版结果${index + 1}`,
  }));

  // 当前状态已满足共享传承并进入下一境界段，且原参与者已故；刷新仍必须用旧待选。
  state.flags = ['shared-inheritance'];
  state.characters.player.stats.spirit = 30;
  state.characters.npc_su.stats.health = 0;
  const pendingState: WorldState = {
    ...state, pending: legacy, rngState: resolved.nextRngState,
  };
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', pendingState).ok, true);
  const loaded = loadGameResult(storage, 'save').value!;
  assert.deepEqual(loaded.pending, legacy);

  const driver = new LocalDriver();
  const presented = await driver.presentTurn(loaded, scenario);
  assert.deepEqual(presented.presentation, legacy);
  assert.equal(presented.nextRngState, loaded.rngState);
  assert.equal(presented.presentation.choices.some(
    (choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID,
  ), false);

  const before = structuredClone(loaded);
  const choice = legacy.choices.find((item) => item.id === 'share-brief')!;
  const next = applyChoice(loaded, choice, loaded.rngState, scenario);
  assert.equal(next.pending, undefined);
  assert.equal(next.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);
  assert.equal(next.timeline.at(-1)?.title, '同道求助 · 苏晚晴');
  assert.equal(next.timeline.at(-1)?.outcome, '旧版选项2——旧版结果2');
  assert.equal(next.characters.npc_su.stats.health, 0);
  assert.equal(next.characters.npc_su.affinity, before.characters.npc_su.affinity);
  assert.equal(
    next.characters.npc_su.memory.length,
    before.characters.npc_su.memory.length,
    'dead participant must not receive frozen choice effects',
  );
});

test('[CONTRACT] API success keeps its own copy while local fallback resolves the new scene', async () => {
  const { scenario, state } = companionState('cultivation', 0);
  const localOnly: Scenario = { ...scenario, eventPool: [] };
  const apiPayload = {
    title: '同道求助 · 苏晚晴 · 行气关口',
    narration: '模型给出的另一段处境。',
    choices: [
      { label: '模型选项一', outcomeText: '结果一', effect: { stats: { comprehension: 1 } } },
      { label: '模型选项二', outcomeText: '结果二', effect: { stats: { mindset: 1 } } },
      { label: '模型选项三', outcomeText: '结果三', effect: {} },
    ],
  };
  const successFetch: typeof fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(apiPayload) } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const api = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'companion-api-success',
    model: 'test-model', fetchImpl: successFetch, fallbackToLocal: true,
  });
  const success = await api.presentTurn(state, localOnly);
  assert.equal(success.presentation.source, 'api');
  assert.equal(success.presentation.title, apiPayload.title);
  assert.equal(success.presentation.narration, apiPayload.narration);
  assert.deepEqual(
    success.presentation.choices.map((choice) => choice.label),
    apiPayload.choices.map((choice) => choice.label),
  );
  assert.equal(success.presentation.choices.some((choice) => choice.id === 'share-all'), false);

  const failedFetch: typeof fetch = async () => new Response('upstream failed', { status: 500 });
  const fallbackApi = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'companion-api-fallback',
    model: 'test-model', fetchImpl: failedFetch, fallbackToLocal: true,
  });
  const fallback = await fallbackApi.presentTurn(state, localOnly);
  assert.equal(fallback.presentation.source, 'local');
  assert.equal(fallback.presentation.title, '同道求助 · 苏晚晴 · 行气关口');
  assert.deepEqual(
    fallback.presentation.choices.map((choice) => choice.id),
    BASE_CHOICE_IDS.cultivation,
  );
  assert.ok(fallback.presentation.narration.includes('苏晚晴'));
  assert.equal(fallback.presentation.narration.includes('【姓名】'), false);
});

/** 固定选项契约（docs/content-authoring/COMPANION_SCENES.md §2），任何变体不得改数值。 */
function frozenEffects(
  category: GoalCategory,
  npc: { id: string; name: string },
  playerName: string,
): Record<string, Choice['effect']> {
  const { id, name } = npc;
  switch (category) {
    case 'cultivation':
      return {
        'share-all': {
          stats: { spirit: -2, comprehension: 4 },
          addMemory: `与${name}对谈修炼心得，互为印证。`,
          npcEffects: [{ npcId: id, affinity: 3, memory: `与${playerName}对谈修炼心得，获益良多。`, lastAction: '与你对谈修炼心得。' }],
        },
        'share-brief': {
          stats: { comprehension: 2 },
          npcEffects: [{ npcId: id, affinity: 1, memory: `听${playerName}点了两处行气要害。` }],
        },
        decline: { npcEffects: [{ npcId: id, affinity: -1, memory: `${playerName}婉拒了讨教心得的请求。` }] },
      };
    case 'exploration':
      return {
        'join-trip': {
          stats: { health: -3, comprehension: 5 },
          addMemory: `与${name}结伴探查山外旧路。`,
          npcEffects: [{ npcId: id, affinity: 2, memory: `与${playerName}结伴探查旧路，互有照拂。`, lastAction: '与你结伴探路归来。' }],
        },
        'scout-first': {
          stats: { health: -1, comprehension: 3, mindset: 1 },
          npcEffects: [{ npcId: id, affinity: -1, memory: `${playerName}让他先行探路，入夜才赶上。` }],
        },
        decline: { npcEffects: [{ npcId: id, affinity: -1, memory: `${playerName}推掉了结伴探路的邀约。` }] },
      };
    case 'livelihood':
      return {
        'help-shop': {
          stats: { health: -2, mindset: 2, comprehension: 2 },
          addMemory: `替${name}守了一日药铺，学着认了几味药。`,
          npcEffects: [{ npcId: id, affinity: 3, memory: `${playerName}替他守了一日铺面。`, lastAction: '验完货回来，谢你看铺。' }],
        },
        decline: { npcEffects: [{ npcId: id, affinity: -1, memory: `${playerName}推掉了守铺的请求。` }] },
      };
    case 'relationship':
      return {
        'help-inquire': {
          stats: { comprehension: 2, mindset: 2 },
          addMemory: `应下替${name}打听亲人下落的托付。`,
          npcEffects: [{ npcId: id, affinity: 4, memory: `${playerName}应下替他打听亲人的下落。`, lastAction: '托你打听亲人的下落。' }],
        },
        decline: { npcEffects: [{ npcId: id, affinity: -2, memory: `${playerName}没有应下打听亲人的请求。` }] },
      };
    case 'guard':
      return {
        'sit-listen': {
          stats: { mindset: 3, health: 1 },
          addMemory: `听${name}讲今年山里山外的事。`,
          npcEffects: [{ npcId: id, affinity: 2, memory: `与${playerName}门槛闲话半日。`, lastAction: '与你门槛闲话。' }],
        },
        decline: { npcEffects: [{ npcId: id, affinity: -1, memory: `${playerName}赶着修炼，没留下闲话。` }] },
      };
  }
}

test('[CONTRACT] per-motive choice effects match the approved frozen contract', () => {
  for (const category of CATEGORIES) {
    const { scenario, state, npc } = companionState(category, REALM_BY_BAND.early);
    const { presentation } = resolveCompanion(scenario, state);
    const expected = frozenEffects(category, npc, state.characters.player.name);
    assert.deepEqual(
      presentation.choices.map((choice) => [choice.id, choice.effect]),
      Object.entries(expected),
      `${category} effects must stay on the frozen contract`,
    );
  }
});

test('[CONTRACT] settling the shared inheritance choice applies frozen deltas and writes no flag', () => {
  const { scenario, state } = companionState('cultivation', REALM_BY_BAND.foundation, {
    flags: ['shared-inheritance'], spirit: 3,
  });
  const resolved = resolveCompanion(scenario, state);
  const special = resolved.presentation.choices.at(-1)!;
  const before = structuredClone(state.characters);
  const settled = applyChoice({ ...state, pending: resolved.presentation }, special, resolved.nextRngState, scenario);
  assert.equal(settled.characters.player.stats.spirit, before.player.stats.spirit - 3);
  assert.equal(settled.characters.player.stats.comprehension, before.player.stats.comprehension + 3);
  assert.equal(settled.characters.player.stats.mindset, before.player.stats.mindset + 1);
  assert.equal(settled.characters.npc_su.affinity, (before.npc_su.affinity ?? 50) + 3);
  assert.equal(settled.characters.npc_su.lastAction, '借共同传承解开了行气关口。');
  assert.deepEqual(settled.flags, state.flags, 'shared option must not write any flag');
  assert.ok(settled.characters.player.memory.some((line) => line.includes('借共同传承替她解开行气关口')));
  assert.ok(settled.characters.npc_su.memory.some((line) => line.includes('借共抄的古修手书拆解行气关口')));
});

test('[CONTRACT] scene titles are unique and never collide with the static event pool', () => {
  const staticTitles = new Set(getBuiltinScenario('cultivation')!.eventPool.map((event) => event.title));
  const titles = new Set<string>();
  for (const category of CATEGORIES) {
    for (const band of BANDS) {
      const { scenario, state, npc } = companionState(category, REALM_BY_BAND[band]);
      const { presentation } = resolveCompanion(scenario, state);
      assert.ok(!titles.has(presentation.title), `duplicate title ${presentation.title}`);
      titles.add(presentation.title);
      assert.ok(!staticTitles.has(presentation.title), `${presentation.title} collides with a static event`);
      assert.equal(presentation.title.split(' · ').length, 3);
    }
  }
  assert.equal(titles.size, 15);
});

test('[CONTRACT] unknown choice ids in content never leak into displayed choices', () => {
  const baseChoices: Choice[] = [
    { id: 'share-all', label: '旧倾囊', outcomeText: '旧倾囊结果', effect: { stats: { comprehension: 4 } } },
    { id: 'share-brief', label: '旧提点', outcomeText: '旧提点结果', effect: { stats: { comprehension: 2 } } },
    { id: 'decline', label: '旧婉拒', outcomeText: '旧婉拒结果', effect: {} },
  ];
  const result = applyCompanionSceneDisplay({
    category: 'cultivation', realmIndex: 2, npcName: '柳青禾',
    fallbackNarration: '旧正文', choices: baseChoices, sharedInheritanceApplies: false,
  }, {
    'cultivation/foundation': {
      label: '稳脉之法', narration: '新正文',
      choiceText: { 'listen': { label: '伪造选项' } } as never,
    },
  });
  assert.deepEqual(result.choices.map((choice) => choice.id), ['share-all', 'share-brief', 'decline']);
  assert.ok(!result.choices.some((choice) => choice.label === '伪造选项'));
  assert.deepEqual(
    result.choices.map((choice) => choice.label),
    ['旧倾囊', '旧提点', '旧婉拒'],
    'unknown ids in content are ignored, keeping the code copy',
  );
});
