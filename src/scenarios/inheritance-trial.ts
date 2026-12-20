import { resolveModularEvent } from '../core/event-composition.js';
import type { Choice, EventPredicate, EventSlot, Scenario } from '../core/types.js';
import { cultivationScenario } from './cultivation.js';

const routes = new Map([
  ['cross-check', 'study-cross'],
  ['split-work', 'study-split'],
  ['keep-core', 'study-kept'],
]);
const has = (flag: string): EventPredicate => ({ op: 'hasFlag', flag });
const lacks = (flag: string): EventPredicate => ({ op: 'notFlag', flag });
const all = (...nodes: EventPredicate[]): EventPredicate => ({ op: 'all', nodes });
const any = (...nodes: EventPredicate[]): EventPredicate => ({ op: 'any', nodes });
const trusted: EventPredicate = { op: 'npcAffinityGte', npcId: 'npc_su', value: 51 };
const cooperating = all(trusted, any(has('study-cross'), has('study-split'), has('study-returned')));
const dispute = all(has('study-kept'), lacks('study-returned'));
const closed = any(has('study-closed'), has('study-verified'));

function mark(choice: Choice, flag: string): Choice {
  return { ...choice, effect: { ...choice.effect, setFlags: [...choice.effect.setFlags ?? [], flag] } };
}

// 保留现有同道选人和求助成本。只有已经绑定苏晚晴的修炼请求才走这两个槽。
function studySlots(shared: Choice | undefined, brief: Choice): EventSlot[] {
  const hide = shared ? ['use-shared-inheritance'] : [];
  return [{
    id: 'agreement', priority: 2, exclusive: true, variants: [
      { id: 'finished', priority: 6, condition: closed, hideChoiceIds: hide,
        bodyOverride: '旧卷的事已经说定。苏晚晴这次只带了新写的行气笔记，想请你看一处关口。' },
      { id: 'ownership', priority: 5, condition: dispute,
        bodyOverride: '苏晚晴把几页浅注放下：「这一处又指回总纲。你若还要独藏，我就另找一条路。」',
        hideChoiceIds: [...hide, 'share-all', 'share-brief'],
        extraChoices: [
          { id: 'return-core', label: '交还总纲，补齐她缺的几页',
            outcomeText: '你把原卷交给她。她翻到缺页，约你各自验过再来对读。',
            effect: { setFlag: 'study-returned', npcEffects: [{ npcId: 'npc_su', affinity: 5, memory: '收到了你交还的总纲。' }] } },
          { id: 'keep-separate', label: '留下总纲，各自研读',
            outcomeText: '她划去合署的题签，把浅注收好。此后你们各读各的。',
            effect: { setFlag: 'study-closed', npcEffects: [{ npcId: 'npc_su', affinity: -1, memory: '约定各自研读，不再合校。' }] } },
        ] },
      { id: 'estranged', priority: 4, condition: { op: 'npcAffinityLte', npcId: 'npc_su', value: 49 },
        bodyOverride: '苏晚晴没把笔记摊开。「先说好，合校的注解，能不能各留一份？」',
        hideChoiceIds: [...hide, 'share-all', 'share-brief'],
        extraChoices: [{ id: 'share-rights', label: '两份并署，各自留存', outcomeText: '你们在两份题签上都写下了彼此的名字。',
          effect: { npcEffects: [{ npcId: 'npc_su', affinity: 2, memory: '约定校注共同署名。' }] } }] },
      { id: 'exchange', priority: 3, condition: all(cooperating, has('study-split')),
        bodyOverride: '苏晚晴把药引的剂量列成一行，恰好对上你心法里漏记的时辰。她等你拿出自己那半篇。',
        hideChoiceIds: [...hide, 'share-brief'],
        extraChoices: [{ ...mark(brief, 'study-closed'), id: 'exchange-notes',
          label: '交换分篇笔记，核对药引时辰', outcomeText: '你指出两处错位的时辰，她用朱笔把两半批注接在一起。' }] },
      { id: 'compare', priority: 2, condition: cooperating,
        bodyOverride: '两本校稿并排摆好，苏晚晴圈住同一句下的两道批注：「照你的次序运气，怎么反倒走得快些？」' },
      { id: 'ordinary', priority: 0, fallback: true, hideChoiceIds: hide,
        bodyOverride: '苏晚晴合上旧卷，想先和你谈谈近日修炼遇到的难处。' },
    ],
  }, {
    id: 'skill', priority: 1, exclusive: true, variants: [{
      id: 'verify', priority: 1,
      condition: all(cooperating, lacks('study-closed'), lacks('study-verified'),
        { op: 'stageGte', value: 3 }, { op: 'statGte', stat: 'spirit', value: 3 }),
      bodyAppend: '结丹以后，你已能分出一缕灵力，单独试走争议的那段经脉。',
      extraChoices: [{ id: 'verify-passage', label: '耗三点灵力，亲试难段',
        outcomeText: '灵力在第三处关口折返。苏晚晴记下这一步，把误抄的箭头倒了过来。',
        effect: { stats: { spirit: -3 }, setFlag: 'study-verified',
          npcEffects: [{ npcId: 'npc_su', affinity: 2, memory: '看你亲试了残篇的难段。' }] } }],
    }],
  }];
}

/** 内部试玩入口，不注册到正式世界。基础事件只加选择证据，槽在选人后解析。 */
export function inheritanceTrial(): Scenario {
  const base = cultivationScenario;
  const eventPool = structuredClone(base.eventPool);
  const study = eventPool.find(e => e.id === 'inheritance-study')!;
  study.choices = study.choices.map(c => mark(c, routes.get(c.id)!));
  return {
    ...base, eventPool,
    buildDynamicEvents(state) {
      const pool = base.buildDynamicEvents?.(state) ?? [];
      // 只有拥有明确拆篇记录的局才把这次求助交给模块事件的本地裁决。
      const route = [...routes.values()].find(f => state.flags.includes(f));
      return route ? pool.map(e => e.id === 'companion-request' ? { ...e, condition: has(route) } : e) : pool;
    },
    canAcceptApiEffect(state, effect) {
      return ![effect.setFlag, ...effect.setFlags ?? []].some(f => f?.startsWith('study-'))
        && (base.canAcceptApiEffect?.(state, effect) ?? true);
    },
    resolveDynamicEvent(state, event, rng) {
      const result = base.resolveDynamicEvent?.(state, event, rng);
      if (!result || ![...routes.values()].some(f => state.flags.includes(f))) return result;
      const original = result.presentation;
      const brief = original.choices.find(c => c.id === 'share-brief' &&
        c.effect.npcEffects?.some(n => n.npcId === 'npc_su'));
      if (!brief) return result;
      const shared = original.choices.find(c => c.id === 'use-shared-inheritance');
      const resolved = resolveModularEvent({
        ...event, narration: original.narration, exitChoiceId: 'decline',
        condition: { op: 'npcPresent', npcId: 'npc_su' },
        choices: original.choices.map(c => c === shared ? mark(c, 'study-closed') : c),
        slots: studySlots(shared, brief),
      }, state);
      if (!resolved) throw new Error('已绑定的研习求助缺少合法退出项');
      return { ...result, presentation: { ...original, narration: resolved.narration,
        choices: resolved.choices.map(c => ({ ...c, eventId: event.id })) } };
    },
  };
}
