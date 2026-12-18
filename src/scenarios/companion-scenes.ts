import type { GoalCategory } from '../core/character-gen.js';
import type { Choice } from '../core/types.js';

/** 玩家境界段；键由「NPC 目标类别 × 玩家境界段」组成，不是 NPC 自身境界。 */
export type CompanionRealmBand = 'early' | 'foundation' | 'advanced';

export type CompanionSceneKey = `${GoalCategory}/${CompanionRealmBand}`;

export type CompanionBaseChoiceId = 'share-all' | 'share-brief' | 'join-trip' | 'scout-first'
  | 'help-inquire' | 'help-shop' | 'sit-listen' | 'decline';

export interface CompanionChoiceText {
  readonly label?: string;
  readonly outcomeText?: string;
}

export interface CompanionSceneContent {
  /** 标题后缀，如「稳脉之法」；不写「同道求助」前缀，不写 NPC 名字。 */
  readonly label: string;
  /** 场景正文；显示层只替换【姓名】占位符。 */
  readonly narration: string;
  /** 只覆盖既有 base 选项的显示文案；ID、顺序、效果和记忆仍由代码拥有。 */
  readonly choiceText?: Readonly<Partial<Record<CompanionBaseChoiceId, CompanionChoiceText>>>;
}

/** 15 组共用的 decline 文案；【姓名】在显示时按字面替换。 */
const COMPANION_DECLINE_TEXT: CompanionChoiceText = {
  label: '婉言推辞，让【姓名】另想办法',
  outcomeText: '【姓名】愣了一下，随即摆摆手说无妨，转身照旧去忙自己的事。对方没有停下来等你——每个人都有自己要赶的路。',
};

/** 已验收的 15 组展示文案（docs/content-authoring/COMPANION_SCENES.md §3）。 */
export const COMPANION_SCENES: Readonly<Record<CompanionSceneKey, CompanionSceneContent>> = {
  'cultivation/early': {
    label: '行气关口',
    narration: '【姓名】揣着一卷写满记号的笔记来找你：「这处行气关口我琢磨了好几日，越琢磨越觉得还差一层窗户纸。你肯不肯同我对一对各自的路数？」纸页边角都翻毛了，看得出是真卡住了。',
    choiceText: {
      'share-all': { label: '摊开手札，把自己的心得倾囊相授', outcomeText: '你们从日上三竿说到掌灯，笔记摊了一桌。【姓名】越听眼睛越亮，末了郑重地把你的手札还回来：「这一课我记下了。」你自己也说得嗓子发干，思路却被逼得更清楚了。' },
      'share-brief': { label: '点到为止，只挑两处要害提点', outcomeText: '你没有把自己的路数全数交出，只挑了两处最容易走岔的地方说了说。【姓名】若有所思地记下，告辞时脚步明显快了些。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'cultivation/foundation': {
    label: '稳脉之法',
    narration: '【姓名】来时带着一身没散尽的浮躁灵气，坐下便直奔主题：「近来行气，经脉总有些浮躁不稳，温养的法子我试过几种，都差些火候。你走过这一段，是怎么稳下来的？」',
    choiceText: {
      'share-all': { label: '把自己温养经脉的体会从头到尾讲一遍', outcomeText: '你把自己行气浮躁时如何一点点温养平顺的经过从头讲起，连走过的弯路也没略过。【姓名】听到要紧处直接取出笔记逐条记下，临走时那身浮躁气已经敛去了大半。' },
      'share-brief': { label: '只说两处行气上最容易走岔的要害', outcomeText: '你只点了两处行气上最容易走岔的要害。【姓名】追问了两句，见你不再深说，也不纠缠，郑重记下便告辞了。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'cultivation/advanced': {
    label: '凝丹养婴',
    narration: '【姓名】这次没有带笔记，只带了一壶茶。坐定之后，对方把近来修行里几处拿不准的关隘一一说来，末了看着你：「走到高处，各人的路数都不同，书上的话我不敢尽信，想听听你亲身走过来的印证。」',
    choiceText: {
      'share-all': { label: '把自己走过这些关隘的印证与忌讳尽数相告', outcomeText: '你没有藏私，从行气入微处的气血流转，到高处关口最忌讳的几处心浮，都按亲身经历讲了。茶续了三遍，【姓名】起身长揖到地：「今日这一席话，抵我三年独修。」你目送对方下山，自己那些久未回想的关口，也在讲述里重新过了一遍。' },
      'share-brief': { label: '只点破两处最关键的要害', outcomeText: '高处的事说多了反而误人，你只点破了两处最容易走岔的要害。【姓名】闭目默想了半晌，再睁眼时也不多问，把这两句话收了，郑重作别。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'exploration/early': {
    label: '近郊旧路',
    narration: '【姓名】把一张画满记号的旧图铺在你面前：「这条旧路我打听了半年，一个人去心里没底。你若得空，咱们结伴走一趟？所得见闻一人一半。」图上的墨迹还很新。',
    choiceText: {
      'join-trip': { label: '收拾行囊，结伴走这一趟', outcomeText: '你们沿旧路走了三日，攀上断崖时【姓名】抢先替你探了落脚的石缝。夜里守火时对方把见闻分你一半，天亮时你们都对这座山有了新的认识。' },
      'scout-first': { label: '让对方先去探明前段，你随后接应', outcomeText: '你们约好标记，【姓名】先行半日。入夜时你循着记号赶上，前段的路已被探得七七八八，省了你不少脚力。对方嘴上抱怨你来得慢，递水囊的动作却不慢。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'exploration/foundation': {
    label: '遗迹机关',
    narration: '【姓名】带来的是几张从山外旧路深处拓回来的图样：「旧路尽头那处石壁上刻着些机关图样，我一个人辨不出深浅。你见过的阵纹比我多，帮我认一认——哪些是能拆的，哪些是碰不得的？」',
    choiceText: {
      'join-trip': { label: '随对方同去旧路，当面核对机关', outcomeText: '你们沿旧路走到那处石壁前，核对了整整两日。你指出图样上一处画反的枢轴，【姓名】惊出一身冷汗——照原图动手，先要断了半边衣袖。出山时，对方把核过的要点一条条讲给你听，权当谢礼。' },
      'scout-first': { label: '让对方先行探明石壁外围，你随后接应', outcomeText: '你们约好标记，【姓名】先行半日。入夜时你循着记号赶上，外围的机括对方已试了分寸。你借着火光圈出两处碰不得的死门，对方看了半晌，把原先的计划划掉了一小半。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'exploration/advanced': {
    label: '秘境探幽',
    narration: '【姓名】这次带来的是一则关于秘境的传闻，连同一张画得极细的进路图：「传闻是真是假，我自己也没有把握，一个人不敢去验证。你若肯同去走一趟最好；不成的话，至少帮我看看这进路图，哪里画得不通。」',
    choiceText: {
      'join-trip': { label: '应下同往，把这条进路探个明白', outcomeText: '你们按图走了大半，旧路比传闻更深，秘境的影子却没见着，倒是在沿途几处险地互相照拂了一路。出山时谁都没有失落——探明白此路不通，本身就是这一趟的收获。' },
      'scout-first': { label: '让对方先行踩勘，你随后接应压阵', outcomeText: '你们约好标记，【姓名】先行半日。入夜时你循着记号赶上，对方带着一身尘土，把沿路灵气走向与几处凶地的位置一一说清。你据此改了两处进路，对方看着新图，连说了两声「稳」。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'livelihood/early': {
    label: '守铺帮工',
    narration: '【姓名】风风火火地拦住你：「邻县的药商今日到货，我得亲自去验，铺子没人看。你能不能替我守一日？出了岔子也不怪你。」身后的药铺门板才上了一半。',
    choiceText: {
      'help-shop': { label: '替对方守一日铺面', outcomeText: '你守在铺子里，按留好的单子给人抓药，认错了两味相近的草，赔了笑脸才送走客人。傍晚【姓名】验完货回来，清点完没说什么，只把铺里的规矩和几味容易认错的草仔细讲给你听。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'livelihood/foundation': {
    label: '药铺进货',
    narration: '【姓名】风风火火地拦住你：「邻县的药商今日到货，我得亲自去验，铺子没人看。这批货里有几味，看着像灵草，又怕只是长得像的凡草——你见识比我广，替我守一日铺面，等我回来一起参详参详？」身后的药铺门板才上了一半。',
    choiceText: {
      'help-shop': { label: '替对方守一日铺面', outcomeText: '你守在铺子里，按留好的单子给人抓药，遇上两味容易混淆的草，照着方子上的注记没出岔子。傍晚【姓名】验完货回来，你们对着新到的药材一一比对，对方把你白天认草的门道记了个全。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'livelihood/advanced': {
    label: '灵材贸易',
    narration: '【姓名】如今经手的已不只是凡间药材，规矩却没变：「有一批灵材今日到货，我得亲自去验，铺子没人看。灵材的门道你比我熟——替我守一日铺面，回来咱们一起参详。」',
    choiceText: {
      'help-shop': { label: '替对方守一日铺面', outcomeText: '你守在铺子里，把留好的单子和几味待验的灵材样品一一对过，有客人来问也按铺里的规矩应付了过去。傍晚【姓名】验完货回来，你们就着灯火把灵材的年份与药性分辨了一遍，对方连声道谢，说下回到货还请你来坐镇。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'relationship/early': {
    label: '渡口打听',
    narration: '【姓名】在你面前站了很久才开口：「我打听到，南边渡口有人见过像我兄长的人。我走不开……你常下山，能不能替我带句话、问一声？」一个旧布包被对方攥得发皱。',
    choiceText: {
      'help-inquire': { label: '应下这件事，下次下山替对方打听', outcomeText: '你记下了那人的样貌和渡口的名字。【姓名】听到你应下，长长松了口气，郑重地把布包里的旧物件一样样拿出来给你认看。这份托付很重，你记在了心里。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'relationship/foundation': {
    label: '故人回信',
    narration: '【姓名】这次手里捏着一封薄薄的信：「前回托人打听，总算有了回音——可只有寥寥几行，说人曾在邻县落脚，再往下就断了。你认得的人比我多，能不能帮我把这条线接上？」信纸的边角已经被摩挲得起了毛。',
    choiceText: {
      'help-inquire': { label: '应下这条线索，替对方把线续上', outcomeText: '你把那几行字反复看了几遍，记下邻县的地名与信里提到的一个绰号。【姓名】一直悬着的那口气松了些，郑重地把誊好的抄件拿出来与你比对，约好有了下文再通气。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'relationship/advanced': {
    label: '南地寻亲',
    narration: '【姓名】这次来，带来的是一件压了许多年的事：「南边有人提起一个小名，跟我家里喊兄长的叫法一样。隔了这么多年，光凭这个，我不敢认。你能不能替我打听打听，那人从哪儿来，家乡还有些什么人？」',
    choiceText: {
      'help-inquire': { label: '应下这件事，替对方先把消息打听清楚', outcomeText: '你把那个小名和传来消息的地名一一记下。【姓名】交代得极慢，像是怕漏掉哪一条。应下之后，对方站在门口朝你深深一揖，什么也没再说。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'guard/early': {
    label: '门槛闲话',
    narration: '【姓名】提着旧酒壶在门口朝你招手：「忙什么，过来坐会儿。今年山上的事、山下的事，总得有个人说道说道。」门槛被太阳晒得温热。',
    choiceText: {
      'sit-listen': { label: '挨着门槛坐下，听对方讲一讲今年的事', outcomeText: '【姓名】讲山下谁家添了丁、哪条溪今年水浅，讲到兴起处把酒壶塞给你。你喝了一口，辣得直咳嗽，对方笑得直拍大腿。这一坐，就是半日。' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'guard/foundation': {
    label: '守山见闻',
    narration: '【姓名】在门槛上挪了挪，给你让出半个身位：「坐。山下赶集的人来来往往，同一味药，我倒听了三种价。你说，是药有分别，还是各人有各人的算法？」',
    choiceText: {
      'sit-listen': { label: '坐下陪对方聊一阵山门内外的动静', outcomeText: '你们从坊市物价聊到山下人家的近况，又聊到近来山门的进出。【姓名】听得仔细，时不时插一句当年旧事作对照。临走时对方拍了拍你的肩：「下回再来，我给你留着新茶。」' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
  'guard/advanced': {
    label: '局势对谈',
    narration: '【姓名】见你过来，难得没有先倒茶：「坐。坐在这门槛上，看人来人往，听来的消息总是零零碎碎。你如今站得高、看得远，同我说说山外这些年的事——哪些是真的变了，哪些只是过路人的风言风语？」',
    choiceText: {
      'sit-listen': { label: '坐下与对方细细分辨这些传闻的真假', outcomeText: '你请对方把听来的消息按先后讲了一遍。两人细细一对，几桩看似互相印证的事，竟都出自同一个过路人的口。【姓名】听完沉默半晌，给你斟了满满一碗茶：「有你这番话，我往后听风，也知道该信几分了。」' },
      decline: COMPANION_DECLINE_TEXT,
    },
  },
};

/** 已有历史来源选项的展示文案；只覆盖 label/outcomeText，不新增选项。 */
export const COMPANION_EXPERIENCE_TEXT: Readonly<Partial<Record<'use-shared-inheritance', CompanionChoiceText>>> = {
  'use-shared-inheritance': {
    label: '取出共抄的古修手书，借共同传承替对方拆解关口',
    outcomeText: '你从箱底翻出两人各抄一份的古修手书，把其中关于行气关口的旧注逐条指给苏晚晴看。苏晚晴顺着批注推演了半日，忽而闭目调息，再睁眼时眉眼都松开了。你陪着核对到深夜，丹田有些发虚，那几处旧注却看得更透。',
  },
};

const COMPANION_SHARED_INHERITANCE_NOTE = '你忽然想起，洞府里那卷古修手书你们各抄了一份；眼前卡住的关口，正合手书里的旧注。';

/** 0–1 为 early，2 为 foundation，3 及以上为 advanced。 */
export function companionRealmBand(realmIndex: number): CompanionRealmBand {
  if (realmIndex >= 3) return 'advanced';
  if (realmIndex === 2) return 'foundation';
  return 'early';
}

export function companionSceneFor(
  category: GoalCategory,
  realmIndex: number,
  scenes: Readonly<Partial<Record<CompanionSceneKey, CompanionSceneContent>>> = COMPANION_SCENES,
): CompanionSceneContent | undefined {
  return scenes[`${category}/${companionRealmBand(realmIndex)}`];
}

/** 显示字段只做【姓名】字面替换，不解析表达式，也不读取其他状态。 */
export function renderCompanionText(template: string, npcName: string): string {
  return template.replaceAll('【姓名】', () => npcName);
}

export interface CompanionDisplayInput {
  readonly category: GoalCategory;
  readonly realmIndex: number;
  readonly npcName: string;
  /** 场景缺失时退回现有代码变体正文。 */
  readonly fallbackNarration: string;
  /** composeChoices 的结果；本函数只覆盖显示字段，不改 ID、顺序或效果。 */
  readonly choices: readonly Choice[];
  readonly sharedInheritanceApplies: boolean;
}

export interface CompanionDisplayResult {
  readonly title: string;
  readonly narration: string;
  readonly choices: Choice[];
}

/**
 * 在规则选项组合之后应用场景展示覆盖。缺键、缺字段时退回规则层原文；
 * 共享传承尾句只在对应来源适用时追加。
 */
export function applyCompanionSceneDisplay(
  input: CompanionDisplayInput,
  scenes: Readonly<Partial<Record<CompanionSceneKey, CompanionSceneContent>>> = COMPANION_SCENES,
  experienceText: Readonly<Partial<Record<'use-shared-inheritance', CompanionChoiceText>>> =
    COMPANION_EXPERIENCE_TEXT,
): CompanionDisplayResult {
  const scene = companionSceneFor(input.category, input.realmIndex, scenes);
  const sceneLabel = scene?.label?.trim();
  const title = sceneLabel
    ? `同道求助 · ${input.npcName} · ${sceneLabel}`
    : `同道求助 · ${input.npcName}`;
  const baseNarration = scene?.narration?.trim()
    ? renderCompanionText(scene.narration, input.npcName)
    : input.fallbackNarration;
  const narration = input.sharedInheritanceApplies
    ? `${baseNarration}${COMPANION_SHARED_INHERITANCE_NOTE}`
    : baseNarration;
  const choices = input.choices.map((choice) => {
    const text = choice.id === 'use-shared-inheritance'
      ? experienceText['use-shared-inheritance']
      : scene?.choiceText?.[choice.id as CompanionBaseChoiceId];
    if (!text) return choice;
    return {
      ...choice,
      label: text.label?.trim() ? renderCompanionText(text.label, input.npcName) : choice.label,
      outcomeText: text.outcomeText?.trim()
        ? renderCompanionText(text.outcomeText, input.npcName)
        : choice.outcomeText,
    };
  });
  return { title, narration, choices };
}
