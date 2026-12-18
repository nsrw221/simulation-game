import { composeChoices, type ChoiceSource, type EventSituation } from '../core/event-composition.js';
import type { Choice, WorldModule } from '../core/types.js';
import { WORLD_CARD_FORMAT, WORLD_SCHEMA_VERSION } from '../core/types.js';

const lootReviewBaseChoices: Choice[] = [
  {
    id: 'recall',
    label: '凭记忆口述机关',
    outcomeText: '你沿着图上的左壁划了一道，指出半堵塌墙和墙根的翻板。执笔的人在箭孔旁打了个问号。“这一段，走到跟前再探。”',
    effect: { stats: { comprehension: 1 }, setFlags: ['loot-reviewed'] },
  },
  {
    id: 'leave',
    label: '退出核对',
    outcomeText: '你把笔搁回桌边，给后面的人让开位置。那道弯暂时空着，领队在图边添了一行小字，叫前哨带上探杆。',
    effect: { setFlags: ['loot-reviewed'] },
  },
];
const lootReviewBaseSource: ChoiceSource = {
  id: 'base',
  applies: () => true,
  choices: () => lootReviewBaseChoices,
};
const lootPresentSource: ChoiceSource = {
  id: 'present',
  applies: (situation) => situation.facts.holdsRelic === true,
  choices: () => [{
    id: 'present',
    label: '出示铜盘，核对后收回',
    outcomeText: '你把铜盘压在图上，转到缺口朝着塌墙。凹槽一一对上了，箭孔就在翻板后头。执笔的人把图上两个记号换了位置，将铜盘推还给你。你把它收回旧剑旁的皮囊。',
    effect: { stats: { comprehension: 2 }, setFlags: ['loot-reviewed'] },
  }],
};

/** 营地核对遗迹机关：持有遗物时可多一个出示选项；只把组合后的纯数据选项写入世界卡。 */
function lootReviewChoices(archetypeId: string, holdsRelic: boolean): Choice[] {
  const situation: EventSituation = {
    archetypeId,
    participants: [],
    motive: 'camp-verify-ruins',
    facts: { holdsRelic },
  };
  return composeChoices(situation, [lootReviewBaseSource, lootPresentSource]);
}

/** 西幻冒险：边陲佣兵的巡逻、遗迹与团长之路。 */
export const fantasyWorld: WorldModule = {
  format: WORLD_CARD_FORMAT,
  schemaVersion: WORLD_SCHEMA_VERSION,
  contentVersion: 2,
  id: 'fantasy-adventure',
  name: '边陲佣兵',
  description: '在边境废墟与佣兵团之间求生的冒险故事。',
  author: '内置',
  background: '王国边境的旧路早被荒草覆盖，遗迹与流民都不少见。你背着旧剑，来到灰石镇佣兵营地，决定在这里闯出自己的名字。',
  realms: ['流浪佣兵', '注册佣兵', '资深佣兵', '佣兵团长'],
  socialRanks: ['无名佣兵', '边境佣兵', '资深佣兵', '佣兵团长'],
  attributes: [
    { key: 'health', label: '生命', description: '身体与伤势的承受能力。' },
    { key: 'spirit', label: '战技', description: '剑术、身手与临场反应。' },
    { key: 'comprehension', label: '洞察', description: '辨认痕迹、地形与遗迹机关的能力。' },
    { key: 'mindset', label: '意志', description: '面对危险与抉择时的坚定程度。' },
  ],
  playerName: '艾德',
  rankStyle: 'fantasy',
  initialAge: 19,
  initialLifespan: 60,
  initialStats: { health: 75, spirit: 45, comprehension: 40, mindset: 50 },
  traits: ['警觉', '实干'],
  lifespanLabel: '生命',
  allowBreakthrough: false,
  lorebook: [
    {
      id: 'fantasy-camp', comment: '佣兵营地', keys: ['营地', '佣兵团', '灰石镇'], content: '灰石镇佣兵营地接受边境巡逻、护商与遗迹探索委托，按任务记录职级。',
      constant: false, enabled: true, order: 100,
    },
    {
      id: 'fantasy-ruins', comment: '遗迹', keys: ['遗迹', '石廊', '古墙'], content: '边境遗迹多有机关与旧时代的守卫，也可能藏着值钱的遗物。',
      constant: true, enabled: true, order: 90,
    },
  ],
  npcs: [
    {
      id: 'npc-captain', name: '格里姆', age: 41, goal: '带佣兵团在边陲活下去',
      affinity: 50, traits: ['寡言', '可靠'], lastAction: '在营帐里修补旧甲。',
    },
  ],
  eventPool: [
    {
      id: 'fantasy-patrol', title: '边境巡逻', weight: 4, narration: '清晨的泥路上留着新鲜足迹，远处林线里有鸟群惊起。',
      choices: [
        {
          id: 'track', label: '沿着足迹追查', outcomeText: '你在溪边发现了丢弃的营地痕迹。',
          effect: {
            stats: { comprehension: 4, health: -3 }, setFlags: ['scouted'],
            npcEffects: [{ npcId: 'npc-captain', affinity: 2, memory: '听你汇报了巡逻发现', lastAction: '听你汇报巡逻发现。' }],
          },
        },
        { id: 'report', label: '先回营地报告', outcomeText: '格里姆听完，让你补记了路线。', effect: { stats: { mindset: 2, spirit: 1 } } },
        { id: 'rest', label: '在哨位休整', outcomeText: '你靠着木桩闭目养神，恢复了体力。', effect: { stats: { health: 4 } } },
      ],
    },
    {
      id: 'fantasy-ruins', title: '遗迹入口', weight: 3, once: true,
      requirement: { requiredFlags: ['scouted'] },
      narration: '巡逻尽头，一堵被藤蔓遮住的石墙露出半扇门。门缝里吹出带着尘土味的风。',
      choices: [
        { id: 'enter', label: '举着火把进入', outcomeText: '你避开石廊里的机关，带回一件旧时代的遗物。', effect: { stats: { comprehension: 3, health: -5 }, setFlags: ['ruin-loot'] } },
        { id: 'mark', label: '做好标记就返回', outcomeText: '你记下位置，没有贸然深入。', effect: { stats: { mindset: 2, comprehension: 1 } } },
      ],
    },
    {
      id: 'fantasy-trial', title: '佣兵考核', weight: 2, once: true,
      requirement: { minRealm: 0, requiredFlags: ['scouted'], stats: { comprehension: 45 } },
      narration: '营地开始新一轮正式佣兵考核，格里姆把木剑抛给你。',
      choices: [
        { id: 'pass', label: '通过考核', outcomeText: '你的名字被写进了营地名册。', effect: { stats: { spirit: 2, health: -2 }, setStage: 1, setFlag: 'ranked' } },
        { id: 'defer', label: '再练一段时间', outcomeText: '你把木剑收了回去，准备下一次。', effect: { stats: { mindset: 1 } } },
      ],
    },
    {
      id: 'fantasy-captain', title: '副团长考验', weight: 2, once: true,
      requirement: { minRealm: 1, requiredFlags: ['ranked'] },
      narration: '一支商队请求护送，格里姆决定让你独当一面。',
      choices: [
        { id: 'accept', label: '接下护送任务', outcomeText: '你带着几名同伴穿过风沙，把商队安全送到。', effect: { stats: { spirit: 3, health: -3 }, setStage: 2, setFlag: 'trusted' } },
        { id: 'decline', label: '留在营地值守', outcomeText: '你把机会留给别人，自己继续磨炼。', effect: { stats: { health: 2, comprehension: 1 } } },
      ],
    },
    {
      id: 'fantasy-legend', title: '团长之位', weight: 2, once: true,
      requirement: { minRealm: 2, requiredFlags: ['trusted'], stats: { mindset: 55, comprehension: 50 } },
      narration: '格里姆把旧旗放在桌上，营地的人围成一圈，等着有人站出来。',
      choices: [
        { id: 'lead', label: '接过旧旗', outcomeText: '你把旗子系在长杆上，决定带这支队伍继续走下去。', effect: { stats: { mindset: 4 }, setStage: 3, setFlags: ['captain'] } },
        { id: 'step-back', label: '把旗交给更合适的人', outcomeText: '你退到人群里，觉得这样也不错。', effect: { stats: { health: 2 } } },
      ],
    },
    {
      id: 'fantasy-oath-break', title: '旧路来客', weight: 2, once: true,
      requirement: { minRealm: 1 },
      narration: '一个蒙着斗篷的陌生人拦住你，把一袋金币放在石头上，问起营地巡逻的路线。',
      choices: [
        { id: 'take-coin', label: '收下金币，保持沉默', outcomeText: '你把知道的事咽了回去，金币压在行囊最底下。', effect: { stats: { spirit: 1, mindset: -4 }, setFlags: ['oath-broken'] } },
        { id: 'refuse', label: '拒绝并报告格里姆', outcomeText: '你把金币推了回去，转身走向营帐。', effect: { stats: { mindset: 2 }, npcEffects: [{ npcId: 'npc-captain', affinity: 2, lastAction: '听你报告了陌生人的来意。' }] } },
      ],
    },
    {
      id: 'fantasy-loot-disposition', title: '石廊余物', weight: 3, once: true,
      requirement: { requiredFlags: ['ruin-loot'], excludedFlags: ['loot-decided', 'loot-reviewed'] },
      narration: '从石廊带回的铜盘，边缘磨得发亮。翻到背面，那圈凹槽倒像极了翻板旁的刻痕。营地正收遗物，准备送去灰石镇登记。药棚外，几个脚夫也在凑钱，给旧路上摔伤腿的驮夫买药。',
      choices: [
        {
          id: 'keep', label: '自己留下铜盘', outcomeText: '你把铜盘收进旧剑旁的皮囊。隔着皮子，拇指还能摸出盘边那道缺口。下回有人问起石廊的机关，你手里有件能对照的东西。',
          effect: { setFlags: ['loot-decided', 'loot-kept'] },
        },
        {
          id: 'hand-over', label: '把铜盘交给营地登记', outcomeText: '你把铜盘放进收件匣。记账的佣兵在名册上填了你的名字，照着盘背拓下一圈纹路。匣子封好，随这批遗物一起运往灰石镇。',
          effect: { setFlags: ['loot-decided', 'loot-handed', 'loot-gone'] },
        },
        {
          id: 'lose', label: '拿铜盘换药，救下驮夫', outcomeText: '药商掂了掂铜盘，把药包推过来。你帮着把驮夫抬进药棚，守到后半夜。他退了烧，伸手找水喝。你俯身去够水壶，腰侧的皮囊空了。',
          effect: { setFlags: ['loot-decided', 'loot-lost', 'loot-gone'] },
        },
      ],
    },
    {
      id: 'fantasy-loot-held', title: '纹盘对证', weight: 2, once: true,
      requirement: {
        requiredFlags: ['ruin-loot', 'loot-decided', 'loot-kept'],
        excludedFlags: ['loot-handed', 'loot-lost', 'loot-gone', 'loot-reviewed'],
      },
      narration: '下一队进石廊的人把旧图摊在营地的长桌上。图上那道弯，翻板和箭孔挤在一处，谁也说不准先碰上哪个。你摸到旧剑旁的铜盘，盘背那圈凹槽，恰好能和图上的刻痕对一对。',
      choices: lootReviewChoices('fantasy-loot-held', true),
    },
    {
      id: 'fantasy-loot-gone', title: '空手说廊', weight: 2, once: true,
      requirement: {
        requiredFlags: ['ruin-loot', 'loot-decided', 'loot-gone'],
        excludedFlags: ['loot-kept', 'loot-reviewed'],
      },
      narration: '下一队进石廊的人在营地摊开旧图。画到那道弯，笔尖停了下来。“先是翻板，还是先有箭孔？”铜盘已经不在你手边。桌上留了块空白，等你说说当时走的是哪一侧。',
      choices: lootReviewChoices('fantasy-loot-gone', false),
    },
  ],
  hiddenBranches: [
    {
      id: 'fantasy-captain-ending', title: '佣兵团的旗帜', narration: '你接过旧旗，成为边陲佣兵团的新团长。远方还有无数条路等着你。',
      requirement: { minRealm: 3, requiredFlags: ['captain'] }, reward: { addMemory: '成为佣兵团长。' }, ending: 'immediate',
    },
    {
      id: 'fantasy-oath-ending', title: '背誓者', narration: '你离开了营地，身后是再也回不去的旧路。',
      requirement: { requiredFlags: ['oath-broken'] }, reward: { addMemory: '背弃了佣兵誓约。' }, ending: 'immediate',
    },
  ],
  worldRules: {
    taboo: ['背弃誓约', '出卖同伴'],
    constraints: [
      {
        id: 'fantasy-oath', description: '背弃佣兵誓约', message: '边陲的誓约不是摆设。',
        forbiddenKeywords: ['背弃誓约', '出卖同伴'],
        penalty: { stats: { mindset: -5 }, addMemory: '做了背弃誓约的事。' },
      },
    ],
  },
};
