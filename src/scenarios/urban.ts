import { composeChoices, type ChoiceSource, type EventSituation } from '../core/event-composition.js';
import type { Choice, WorldModule } from '../core/types.js';
import { WORLD_CARD_FORMAT, WORLD_SCHEMA_VERSION } from '../core/types.js';

// 两版调整共用基础选项与结果标记，防止先留任、后团建时再经历一次合并。
const restructureBaseChoices: Choice[] = [
  { id: 'accept-package', label: '接受补偿离开', outcomeText: '你签下协议，把工牌放进纸箱。', effect: { stats: { mindset: 2, health: 2 }, setFlags: ['laid-off', 'restructure-done'] } },
  { id: 'stay', label: '申请留下', outcomeText: '你写下申请，继续留在原来的团队。', effect: { stats: { spirit: 1, mindset: -2 }, setFlags: ['restructure-done'] } },
];
const restructureBaseSource: ChoiceSource = {
  id: 'base',
  applies: () => true,
  choices: () => restructureBaseChoices,
};
const restructureReferralSource: ChoiceSource = {
  id: 'referral',
  applies: (situation) => situation.facts.networked === true,
  choices: () => [{
    id: 'apply-transfer',
    label: '请林岚内推，申请转组',
    outcomeText: '人事收下申请，说还得等产品组点头。你把充电宝塞进包里，想着哪天顺路还她。',
    effect: {
      setFlags: ['restructure-done', 'transfer-applied'],
      addMemory: '通过团建认识的林岚申请转去产品组，等候答复。',
    },
  }],
};

/** 静态建卡时用同一组合函数组装普通与内推选项；选项效果各自克隆，不共享可变对象。 */
function restructureChoices(networked: boolean): Choice[] {
  const situation: EventSituation = {
    archetypeId: 'urban-restructure',
    participants: [],
    motive: 'department-restructure',
    facts: { networked },
  };
  return composeChoices(situation, [restructureBaseSource, restructureReferralSource]);
}

/** 现实都市：职场生存与晋升。属性/阶段/事件/结局均由世界卡定义。 */
export const urbanWorld: WorldModule = {
  format: WORLD_CARD_FORMAT,
  schemaVersion: WORLD_SCHEMA_VERSION,
  contentVersion: 2,
  id: 'urban-life',
  name: '都市浮沉',
  description: '从职场新人到合伙人的城市生存模拟。',
  author: '内置',
  background: '你在沿海大城市的一家公司入职。房租、业绩、人情与选择，都会影响你在这里能走多远。',
  realms: ['职场新人', '业务骨干', '部门主管', '合伙人'],
  socialRanks: ['普通职员', '中产', '管理层', '行业精英'],
  attributes: [
    { key: 'health', label: '精力', description: '身心状态，耗尽会让人暂时离场。' },
    { key: 'spirit', label: '人脉', description: '同事、客户与行业里的可用关系。' },
    { key: 'comprehension', label: '专业能力', description: '解决问题、做出成果的本事。' },
    { key: 'mindset', label: '心态', description: '面对压力与变化时的稳定程度。' },
  ],
  playerName: '林舟',
  rankStyle: 'modern',
  initialAge: 24,
  initialLifespan: 65,
  initialStats: { health: 70, spirit: 35, comprehension: 45, mindset: 55 },
  traits: ['细心', '要强'],
  lifespanLabel: '人生',
  allowBreakthrough: false,
  lorebook: [
    {
      id: 'urban-company', comment: '公司', keys: ['公司', '部门', '项目'], content: '公司以项目制运转，季度评审决定资源与晋升机会。',
      constant: false, enabled: true, order: 100,
    },
    {
      id: 'urban-city', comment: '城市', keys: ['城市', '房租', '通勤'], content: '这座城市节奏很快，机会与压力一样多。',
      constant: true, enabled: true, order: 90,
    },
  ],
  npcs: [
    {
      id: 'npc-mentor', name: '周主管', age: 38, goal: '带好新人，稳住部门业绩',
      affinity: 55, traits: ['务实', '严格'], lastAction: '在会议室准备季度汇报。',
    },
  ],
  eventPool: [
    {
      id: 'urban-overtime', title: '加班夜', weight: 4, narration: '方案明早就要交付，办公室里只剩几盏灯还亮着。周主管路过你的工位，停了一下。',
      choices: [
        {
          id: 'stay', label: '留下把方案做完', outcomeText: '你逐页改完方案，窗外已经泛白。',
          effect: {
            stats: { health: -4, comprehension: 5, mindset: -1 }, setFlags: ['proven-skill'],
            npcEffects: [{ npcId: 'npc-mentor', affinity: 3, memory: '见过你在加班夜赶完方案', lastAction: '注意到你留到最后。' }],
          },
        },
        { id: 'leave', label: '准点下班', outcomeText: '你按时离开，回去睡了个好觉。', effect: { stats: { health: 3, mindset: 2 } } },
        { id: 'ask', label: '请周主管把关', outcomeText: '周主管帮你指出了两处关键问题。', effect: { stats: { spirit: 2, comprehension: 2, health: -1 }, npcEffects: [{ npcId: 'npc-mentor', affinity: 2, lastAction: '被你请去把关方案。' }] } },
      ],
    },
    {
      id: 'urban-dinner', title: '部门团建', weight: 3, narration: '部门订了晚饭，席间有人聊起下个季度的项目，也有人只是低头看手机。',
      choices: [
        { id: 'join', label: '主动加入聊天', outcomeText: '你认识了几个其它组的同事，也听到了不少消息。', effect: { stats: { spirit: 5, health: -2 }, setFlags: ['networked'] } },
        { id: 'early', label: '吃完饭早些回去', outcomeText: '你保存了精力，夜里把书翻完了。', effect: { stats: { mindset: 2, health: 2 } } },
      ],
    },
    {
      id: 'urban-review', title: '晋升评审', weight: 2, once: true,
      requirement: { requiredFlags: ['proven-skill'], stats: { comprehension: 50 } },
      narration: '季度评审开始，名单上出现了你的名字。周主管让你准备一份述职。',
      choices: [
        { id: 'apply', label: '认真准备述职', outcomeText: '你把做过的项目讲清楚，评审组给了你新的职级。', effect: { stats: { comprehension: 3, health: -2 }, setStage: 1, setFlag: 'promoted' } },
        { id: 'wait', label: '主动把机会让给别人', outcomeText: '你说自己还需要再积累一段时间。', effect: { stats: { mindset: 1 } } },
      ],
    },
    {
      id: 'urban-lead', title: '带队机会', weight: 2, once: true,
      requirement: { minRealm: 1, requiredFlags: ['promoted'] },
      narration: '新的项目组成立，负责人位置空着。有人提议让你试试。',
      choices: [
        { id: 'take', label: '接下项目负责人', outcomeText: '你开始带人、排期、对客户，忙得脚不沾地，却也真正掌握了项目。', effect: { stats: { spirit: 4, comprehension: 2, health: -3 }, setStage: 2, setFlag: 'lead' } },
        { id: 'decline', label: '继续专注本职工作', outcomeText: '你婉言谢绝，继续打磨自己的手艺。', effect: { stats: { comprehension: 2, health: 1 } } },
      ],
    },
    {
      id: 'urban-partner', title: '合伙邀请', weight: 2, once: true,
      requirement: { minRealm: 2, requiredFlags: ['lead'], stats: { comprehension: 60, spirit: 45 } },
      narration: '一个合作方找到你，提出一起成立新团队。周主管把一份合伙协议推到你面前。',
      choices: [
        { id: 'accept', label: '签下合伙协议', outcomeText: '你签下名字。从今天起，你不再只是执行者。', effect: { stats: { mindset: 3 }, setStage: 3, setFlags: ['partner'] } },
        { id: 'stay', label: '暂时留在原公司', outcomeText: '你把协议收进抽屉，决定再观察一段时间。', effect: { stats: { health: 2 } } },
      ],
    },
    {
      id: 'urban-restructure', title: '部门调整', weight: 2, once: true,
      requirement: { minRealm: 1, excludedFlags: ['networked', 'restructure-done'] },
      narration: '公司宣布部门合并，人事把两份文件推到你面前：一份是补偿协议，一份是留任申请。',
      choices: restructureChoices(false),
    },
    {
      id: 'urban-restructure-referral', title: '并组之后', weight: 2, once: true,
      requirement: { minRealm: 1, requiredFlags: ['networked'], excludedFlags: ['restructure-done'] },
      narration: '部门合并，人事把补偿协议和留任申请推到你面前。手机亮了。团建时认识的产品组同事林岚发来消息：“我们组缺人，我提了你的名字。”她那晚借给你的充电宝还躺在抽屉里。',
      choices: [
        ...restructureChoices(true),
      ],
    },
    {
      id: 'urban-handover', title: '一张交接单', weight: 3, once: true,
      requirement: { requiredFlags: ['transfer-applied'], excludedFlags: ['laid-off', 'partner', 'transfer-closed'] },
      narration: '转组申请终于有了回音。林岚带来一张交接单，产品组要你从头接手一批积压的客户反馈。原组也给你留了位子。签名栏空着，笔搁在旁边。',
      choices: [
        {
          id: 'take', label: '签字，接下积压的工作',
          outcomeText: '你把充电宝还给林岚。她把椅子拉到你旁边，两个人挨条回拨客户电话，直到楼下的便利店熄了灯。',
          effect: { stats: { health: -3, spirit: 2 }, setFlags: ['transfer-closed', 'joined-product'], addMemory: '转到产品组，和林岚接手了积压的客户反馈。' },
        },
        {
          id: 'withdraw', label: '撤回申请，留在原组',
          outcomeText: '你把撤回单交给人事，亲自去还充电宝。林岚收下了，笑着说：“下回团建记得带条线。”',
          effect: { stats: { mindset: 2 }, setFlags: ['transfer-closed'], addMemory: '撤回转组申请，留在原组。' },
        },
      ],
    },
  ],
  hiddenBranches: [
    {
      id: 'urban-partner-ending', title: '合伙人之路', narration: '你成为新团队合伙人，终于在这座城市拥有自己的一席之地。',
      requirement: { minRealm: 3, requiredFlags: ['partner'] }, reward: { addMemory: '成为团队合伙人。' }, ending: 'immediate',
    },
    {
      id: 'urban-exit-ending', title: '离开写字楼', narration: '你带着自己的积蓄和经验离开公司，决定换一种活法。',
      requirement: { requiredFlags: ['laid-off'] }, reward: { addMemory: '离开了写字楼。' }, ending: 'immediate',
    },
  ],
  worldRules: {
    taboo: ['伪造履历', '篡改报表'],
    constraints: [
      {
        id: 'urban-fraud', description: '职场造假', message: '简历与业绩造假会让职业生涯蒙上污点。',
        forbiddenKeywords: ['伪造学历', '篡改报表'],
        penalty: { stats: { mindset: -5 }, addMemory: '做了违背职业底线的事。' },
      },
    ],
  },
};
