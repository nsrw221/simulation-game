import type { ScenarioEvent } from '../core/types.js';

/** 《缥缈仙途》本地事件池：场景、感官、心理与后果都写进正文，避免一句设定式摘要。 */
export const cultivationEvents: ScenarioEvent[] = [
  {
    id: 'herb-valley',
    title: '灵药谷奇遇',
    narration:
      '后山的雾还没散，你拨开齐腰的野草，在岩缝里看见一株紫得发暗的灵芝。叶脉上凝着露水，药香清苦，隔着三步也能闻见。守在一旁的黑鳞妖兽伏在石上，鼻翼随着呼吸轻轻起伏，尾巴尖却时不时抽动一下。',
    weight: 3,
    choices: [
      {
        id: 'sneak',
        label: '屏住呼吸，摸到岩缝边采下灵芝',
        outcomeText:
          '你踩着松软的腐叶一点点挪过去，指尖刚碰到菌柄，妖兽的耳朵便抖了一下。你攥着灵芝滚进草窠，掌心被碎石划开一道口子，直到跑出半里地，心跳才慢慢落回去。',
        effect: { stats: { spirit: 15, health: -5 }, addMemory: '灵药谷采得紫灵芝' },
      },
      {
        id: 'fight',
        label: '握紧短剑，正面斩下这头妖兽',
        outcomeText:
          '妖兽扑起的瞬间，腥风扑面。你迎着它的爪子挥剑，肩头被撕开一道血口，终于将它逼退。灵芝到手时，你的手还在发抖，心里却比从前沉定了几分。',
        effect: { stats: { spirit: 10, health: -20, mindset: 8 } },
      },
      {
        id: 'leave',
        label: '记下位置，悄悄退回山道',
        outcomeText:
          '你最后看了一眼那抹紫色，把位置记在心里，沿原路退了下去。风从背后吹来，药香淡了，你说不清是庆幸还是遗憾。',
        effect: { stats: { mindset: 2 } },
      },
    ],
  },
  {
    id: 'sect-invite',
    title: '宗门招新',
    narration:
      '青云宗的山门在晨雾里显出一角飞檐，石阶上挤满了前来应试的少年。执事立在阶前，青袍被山风吹得猎猎作响，目光从众人脸上一一扫过，在你面前停了一息，递来一张墨迹未干的符诏。「根骨尚可。」他声音不高，却让周围安静下来。',
    weight: 2,
    excludedFlag: 'sect-member',
    choices: [
      {
        id: 'join',
        label: '接过符诏，在玉册上留下名字',
        outcomeText:
          '朱笔落下的那一刻，你听见身后有人轻轻吸了口气。执事把一枚刻着青云纹的玉牌放进你手里，又瞥了一眼人群中的苏晚晴：「明日卯时，外门演武场。」山风卷起香灰，你忽然觉得自己与这座山门有了牵连。',
        effect: { stats: { spirit: 12, mindset: 5 }, lifespan: 5, setFlag: 'sect-member', society: { stability: 2 } },
      },
      {
        id: 'refuse',
        label: '把符诏还回去，拱手道谢',
        outcomeText:
          '执事挑了下眉，还是接回了符诏。你转身走下石阶，人群的声音渐渐远了。没有宗门庇护，往后的路要自己一步一步走出来。',
        effect: { stats: { comprehension: 6 } },
      },
    ],
  },
  {
    id: 'inner-demon',
    title: '心魔滋生',
    narration:
      '又是一夜闭关。丹田里的灵气尚在，识海却像被人扔进了一块烧红的炭，杂念一个接一个往外冒：你想起村口那盏没来得及点的灯，也想起苏晚晴侧过脸时没说出口的话。等你回过神，手心里已全是冷汗。',
    weight: 2,
    minRealm: 1,
    choices: [
      {
        id: 'meditate',
        label: '立刻收功，默诵清心咒镇住灵台',
        outcomeText:
          '你把呼吸一点点放慢，直到那团炭火在识海里冷下去。窗外天色泛白，你像从深水里浮出来，心有余悸，却看清了自己急功近利的影子。',
        effect: { stats: { mindset: 12, comprehension: 5, spirit: -5 } },
      },
      {
        id: 'force',
        label: '咬牙把那点杂念压进丹田，继续冲关',
        outcomeText:
          '灵气被你硬生生拧成一束，经脉里传来细碎的刺痛。杂念暂时沉寂下去，可你很清楚，它们只是躲进了更深处。',
        effect: { stats: { health: -25, spirit: 10, mindset: -8 } },
      },
    ],
  },
  {
    id: 'ancient-cave',
    title: '古修洞府',
    narration:
      '一场山雨过后，溪边的泥土塌下去半截，露出一道被青苔封住的老石门。门上的纹路像干涸的河床，缝里渗着冷气。你把手按上去，能感觉到石后有什么东西在极慢地呼吸，像被惊醒了。',
    weight: 1,
    minRealm: 2,
    choices: [
      {
        id: 'explore',
        label: '以灵力探入纹路，试着解开禁制',
        outcomeText:
          '你沿着纹路逐寸梳理，指尖被反震得发麻。石室开启时，一股陈年的药香与尘土一同涌出，石壁上留着的丹方被水汽洇湿了边角，却还认得出大半。',
        effect: { stats: { spirit: 20, comprehension: 10, health: -5 }, addMemory: '古修洞府觅得丹方' },
      },
      {
        id: 'seal',
        label: '搬来石块把洞口重新封好，记住位置',
        outcomeText:
          '你把洞口掩回原样，又在附近的歪脖子树上刻了一道不起眼的记号。这处洞府像一枚未拆的封蜡，安静地留在那里，等你哪天再来。',
        effect: { setFlag: 'cave-secret', stats: { mindset: 5 } },
      },
    ],
  },
  {
    id: 'cave-return',
    title: '重返洞府',
    narration:
      '你按着树上的暗记找回那里时，石门已被雨水和藤蔓磨去了大半禁制。洞内比记忆中更冷，石壁上的旧痕像在等人。内室的门虚掩着，门缝里没有风，却有一缕极淡的灯火似的微光。',
    weight: 3,
    minRealm: 2,
    requiredFlag: 'cave-secret',
    once: true,
    choices: [
      {
        id: 'open',
        label: '推开内室的门，独自接下这份机缘',
        outcomeText:
          '门轴发出一声干涩的呻吟。蒲团上端坐着一具早已风化的遗蜕，膝头摊着一卷手书，墨色如新。你俯身看去，里面的法诀像一条已经被人走过一遍的路，清清楚楚地铺在你眼前。',
        effect: { stats: { comprehension: 15, spirit: 15 }, setFlag: 'inheritance', addMemory: '获得古修传承' },
      },
      {
        id: 'share',
        label: '下山请苏晚晴同来，一起打开内室',
        outcomeText:
          '苏晚晴踩着湿滑的石阶赶来，看到内室时眼睛亮了一瞬，又很快收住。她先说这份机缘该归你，直到你摇头，她才认真行了一礼。你们并肩站在遗蜕前，谁也没先伸手。',
        effect: { stats: { comprehension: 8 }, setFlag: 'shared-inheritance' },
      },
    ],
  },
  {
    id: 'inheritance-study',
    title: '青灯拆篇',
    narration:
      '洞府里的手书被你们各抄了一份，带回山后在灯下摊开。苏晚晴把两叠纸并在一起，指尖点着几处对不上的行气路数：「内门考核在即，我想把这篇东西真正弄懂。你呢，打算怎么拆？」灯芯噼啪响了一声，谁都没有先伸手去拿总纲。',
    weight: 3,
    minRealm: 2,
    requiredFlag: 'shared-inheritance',
    once: true,
    choices: [
      {
        id: 'cross-check',
        label: '逐句互校，把残卷拆成可各自验证的注疏',
        outcomeText:
          '你们把行气、药引和关口逐条对过，凡是有分歧的地方都标上记号，约好各自印证后再碰一次。苏晚晴在总纲末尾写下两人的名字，吹了吹未干的墨迹：「这样谁也不算白来一趟。」',
        effect: {
          stats: { comprehension: 8, spirit: 6, mindset: 3 },
          setFlag: 'inheritance-studied',
          addMemory: '与苏晚晴互校古修残篇，约定各自验证后再对答案。',
          npcEffects: [{
            npcId: 'npc_su', affinity: 4,
            memory: '与你在青灯下互校古修残篇，约定各自验证后再对答案。',
            lastAction: '在灯下校读古修注疏。',
          }],
        },
      },
      {
        id: 'split-work',
        label: '按各自所长分篇研读，定期交换心得',
        outcomeText:
          '你留下最费推演的心法，苏晚晴拿走偏重药石与经络的残页。她看完自己那叠，又抬头看了看你手边的总纲：「等我理出头绪，别嫌我问得多。」窗外的山风翻过一页，你们各自做了记号。',
        effect: {
          stats: { comprehension: 5, spirit: 10 },
          setFlag: 'inheritance-studied',
          addMemory: '与苏晚晴约定古修残篇分篇研读、按期交换心得。',
          npcEffects: [{
            npcId: 'npc_su', affinity: 2,
            memory: '与你约定古修残篇分篇研读、按期交换心得。',
            lastAction: '整理分篇研读的目录。',
          }],
        },
      },
      {
        id: 'keep-core',
        label: '把最晦涩的总纲留在自己手里，只给她看浅层注文',
        outcomeText:
          '你把总纲压进袖中，只将几页注文推了过去。苏晚晴翻了两页便停下来，抬眼看你：「原来你要一个人留后路。」她没再争，把属于自己的那部分收进怀里，临走前吹灭了桌上的灯。',
        effect: {
          stats: { spirit: 12, mindset: -2 },
          addMemory: '你把古修总纲留给自己，只给苏晚晴看了浅层注文。',
          npcEffects: [{
            npcId: 'npc_su', affinity: -3,
            memory: '你把古修总纲留给自己，只给她看了浅层注文。',
            lastAction: '独自揣摩残篇注文。',
          }],
        },
      },
    ],
  },
  {
    id: 'world-event',
    title: '天地异象',
    narration:
      '夜里你被一种奇怪的静惊醒。推门望去，东边的天穹泛着一层淡淡的紫，云层像被谁从中间缓缓拨开，极远处有似有似无的钟声落下。院子里养的鸡缩在墙角，连虫鸣都停了。',
    weight: 1,
    choices: [
      {
        id: 'listen',
        label: '收拾行装，循着紫气的方向往东去',
        outcomeText:
          '你走了很远，鞋底磨薄了一层。等终于听清那声音时，它并不宏大，反倒像有人坐在你对面，把一段道理慢慢掰开来讲。你在路边坐了整整一夜，起身时天已经亮了。',
        effect: { stats: { comprehension: 12, spirit: 8 }, society: { prosperity: 3 } },
      },
      {
        id: 'cultivate',
        label: '关好门窗，借着这股异象静坐悟道',
        outcomeText:
          '寒气被阻在门外，你守着那一缕共鸣坐了一夜。天亮时丹田里的灵气比平日更活，像被雨水洗过的溪流。',
        effect: { stats: { spirit: 14, mindset: 3 } },
      },
      {
        id: 'fly',
        label: '祭起飞剑，踏空向东方追去',
        outcomeText:
          '你踏上剑身的瞬间，脚下猛地一轻，随即被迎面而来的风压得向后一仰。勉强稳住身形时，山道上的行人已在脚下缩成小小的黑点。',
        effect: { stats: { spirit: 12, health: 2 }, addMemory: '初次御剑飞行' },
      },
    ],
  },
  {
    id: 'old-friend',
    title: '故人来访',
    narration:
      '莫老樵提着一只旧酒壶坐在门槛上，鞋边沾着新泥。他抬头看了看天，把壶往你面前一递：「山下的桃花今年开得早，可惜没几个人有心思看。」酒香混着炭火气，在傍晚的院子里慢慢散开。',
    weight: 2,
    choices: [
      {
        id: 'drink',
        label: '接过酒壶，挨着他坐下听他讲古',
        outcomeText:
          '酒不算好，辣得人喉咙发紧。老人讲起年轻时见过的一位剑修，又讲起山门后那棵雷劈过的老松，讲到后来声音渐渐低下去。你听着听着，心里某处绷紧的东西松开了。',
        effect: { stats: { mindset: 6, comprehension: 4 }, addMemory: '听莫老樵讲古' },
      },
      {
        id: 'decline',
        label: '推说还要练功，起身回屋',
        outcomeText:
          '莫老樵没有挽留，只把酒壶收回怀里，慢慢站起身。走到院门口时他停下脚步：「弦绷得太紧，迟早会断。」门外的晚风吹动了他的旧衣角。',
        effect: { stats: { spirit: 6, mindset: -3 } },
      },
    ],
  },
  {
    id: 'rival-duel',
    title: '同门论剑',
    narration:
      '演武场的青石被晒得发白，周围一圈弟子连呼吸都放轻了。苏晚晴立在十步之外，剑尖斜指地面，鬓边被汗打湿了一缕。她看着你，眼睛里有一点笑意，也有一点认真：「让我看看，这些年你到底走了多远。」',
    weight: 2,
    minRealm: 1,
    requiredFlag: 'sect-member',
    choices: [
      {
        id: 'accept',
        label: '拔剑上前，全力应下这一战',
        outcomeText:
          '剑锋相撞的声音在演武场上空传开。你们从石台中央打到边缘，谁也没留手，最后一剑同时停在对方肩前半寸。她收剑时长出一口气，笑得比平时都亮。',
        effect: { stats: { health: -8, mindset: 6, comprehension: 4 } },
      },
      {
        id: 'yield',
        label: '接下三招后，收剑含笑认输',
        outcomeText:
          '第三招落定时，你后退半步，干脆地收了剑。四周响起几声低低的议论，苏晚晴却愣了一下，收剑时嘴角慢慢翘起来：「算你识趣。」',
        effect: { stats: { mindset: 4 } },
      },
    ],
  },
  {
    id: 'tribulation',
    title: '雷劫将至',
    narration:
      '劫云压下来的时候，整座山都暗了一截。你体内的灵力不再听使唤，沿着经脉一遍遍冲撞，连骨头缝里都透着雷火将临的灼意。远处云层间亮起第一道紫电，山风把草木压得贴到了地上。',
    weight: 3,
    minRealm: 3,
    requiredFlag: 'inheritance',
    once: true,
    choices: [
      {
        id: 'face',
        label: '咬紧牙关，引天雷入体淬炼道基',
        outcomeText:
          '第一道紫雷落下时，你几乎听见自己骨架发出的响声。血从唇角溢出来，被雷火一激便化作白气。等最后一道雷散去，你仍站着，衣衫焦黑，丹田却像被重新锻过一遍。',
        effect: { stats: { health: -15, spirit: 20, mindset: 8 }, setFlag: 'thunder-tempered', society: { stability: 3 } },
      },
      {
        id: 'array',
        label: '抛出阵旗布下避雷阵，将雷火分流',
        outcomeText:
          '阵旗入地的瞬间，四面腾起一层淡淡的光罩。紫雷落在光罩上，像雨点砸在荷叶，震得你五脏发麻。大阵撑到雷云散尽，旗面已经焦黑，灵石也碎了一地。',
        effect: { stats: { health: -5, spirit: -8, mindset: 3 } },
      },
    ],
  },
  {
    id: 'market-day',
    title: '坊市晨雾',
    narration:
      '天刚亮，山脚坊市已经支起了摊子。蒸笼里白气腾腾，混着药草和铁锈的味道。你走过一排摊位时，卖符纸的老头正把一沓黄纸一张张理平，抬眼打量了你一下，又看了看你腰间空空的储物袋。',
    weight: 3,
    choices: [
      {
        id: 'buy',
        label: '花几块灵石买一张火符防身',
        outcomeText:
          '老头数灵石的动作很慢，末了从最底下抽出一张符角有些卷的递给你：「火候差点，紧要关头够用。」你把符贴身收好，心里踏实了些。',
        effect: { stats: { spirit: 3, mindset: 2 }, addMemory: '坊市购得一张火符' },
      },
      {
        id: 'browse',
        label: '不急着买，沿着摊位慢慢看',
        outcomeText:
          '你从卖旧书的摊子前走过，又在卖灵草的竹筐边停了一会儿。摊主们说的闲话里混着远山的消息，你听了一路，倒比买到什么更有用处。',
        effect: { stats: { comprehension: 4 } },
      },
      {
        id: 'leave',
        label: '闻不惯这股味道，转身离开',
        outcomeText:
          '你走出坊市时，蒸笼的白气还在身后往上冒。街上的喧闹慢慢远了，山里安静得能听见鞋底踩过碎石的声音。',
        effect: { stats: { mindset: 1 } },
      },
    ],
  },
  {
    id: 'mountain-rain',
    title: '山雨夜话',
    narration:
      '雨从傍晚下到深夜，屋檐下漏水，滴在门槛边的破碗里，一声一声。油灯的火苗摇得厉害，你翻着那半卷残破功法，纸页受潮发软，字迹像在水里泡过。远处的山路完全黑了下去。',
    weight: 2,
    choices: [
      {
        id: 'read',
        label: '借着灯火，把残卷上的字再读一遍',
        outcomeText:
          '你把残页凑近灯下，一字一字地念。念到第三遍时，某句原本拗口的法诀忽然顺了，像卡在喉咙里的鱼刺终于咽了下去。',
        effect: { stats: { comprehension: 5, spirit: 2 } },
      },
      {
        id: 'sleep',
        label: '吹灭油灯，听雨睡去',
        outcomeText:
          '你躺下时，雨声把整座山都裹住了。这一夜无梦，醒来时天光从窗缝里漏进来，身上竟比平日轻快。',
        effect: { stats: { health: 5, mindset: 2 } },
      },
      {
        id: 'repair',
        label: '找些茅草，冒雨补一补漏雨的屋顶',
        outcomeText:
          '雨水顺着领口灌进来，你踮着脚把茅草一层层压好。等补完最后一块，屋里果然不再滴水。你看着自己湿透的袖子，忍不住笑了一下。',
        effect: { stats: { health: 2, mindset: 3 }, addMemory: '雨夜修补屋顶' },
      },
    ],
  },
  {
    id: 'sect-duty',
    title: '外门当值',
    narration:
      '外门执事把一摞名册撂在你面前，纸角被翻得起了毛边。「今日起你负责清点药圃，少一株，拿你是问。」他说完便背着手走了。药圃里泥土刚翻过，嫩苗成行，角落里却蹲着一个面生的外门弟子，正把手往袖子里缩。',
    weight: 2,
    minRealm: 1,
    requiredFlag: 'sect-member',
    choices: [
      {
        id: 'report',
        label: '照规矩记下他的名字，报给执事',
        outcomeText:
          '执事看完名册，只淡淡应了一声。那弟子被罚去挑了一个月水，路过你身边时低着头，没敢看你。',
        effect: { stats: { mindset: 3 }, setFlag: 'sect-strict' },
      },
      {
        id: 'let-go',
        label: '装作没看见，只清点剩下的药苗',
        outcomeText:
          '你低头数完药圃，把名册合上。那弟子在拐角处朝你飞快地点了下头，跑远了。',
        effect: { stats: { mindset: 2, comprehension: 1 }, setFlag: 'sect-kind' },
      },
      {
        id: 'inspect',
        label: '先问他为什么偷药苗',
        outcomeText:
          '那弟子涨红了脸，说家里母亲病重，想拿几株药回去熬。你看了看他袖口露出的半截旧布，沉默了一会儿。',
        effect: { stats: { comprehension: 3 }, setFlag: 'heard-poor-disciple' },
      },
    ],
  },
  {
    id: 'sect-exam',
    title: '宗门大比',
    narration:
      '青云宗三年一次的大比在演武峰上开坛。十二座擂台依次排开，峰下挤满了看热闹的弟子。你的名字被写在第七座擂台旁，墨迹还没干。远处的看台上，苏晚晴抱剑而立，目光越过人群落在你身上。',
    weight: 1,
    minRealm: 2,
    requiredFlag: 'sect-member',
    once: true,
    choices: [
      {
        id: 'fight',
        label: '登台应战，一场一场打上去',
        outcomeText:
          '第七座擂台的青石上留下了几道新痕。你打了整整一日，最后一场结束时，握剑的手抖得几乎握不住，台下却有人开始记住你的名字。',
        effect: { stats: { health: -10, comprehension: 5, mindset: 5 }, setFlag: 'sect-tournament' },
      },
      {
        id: 'watch',
        label: '只在一旁观战，记下各人的路数',
        outcomeText:
          '你在人群里站了一整日，把每一场交手都默默记下。夜里回到屋中，那些招式在脑子里一遍遍重演，你忽然明白了自己缺的是什么。',
        effect: { stats: { comprehension: 6 } },
      },
    ],
  },
  {
    id: 'refugees',
    title: '流民入城',
    narration:
      '山下的青石镇忽然多了许多生面孔。他们背着破旧的行囊，在粮铺门口排成长队，孩子们缩在屋檐下，眼睛盯着蒸笼不敢出声。镇上的人开始把门板一扇扇合上，议论声里带着不安。',
    weight: 2,
    choices: [
      {
        id: 'help',
        label: '取出自己的存粮，在镇口支一口粥棚',
        outcomeText:
          '粥棚支起来时，木勺在锅里搅动的声音传出去很远。有人接过碗时手一直在抖，也有人喝完默默朝你作了一揖。热气模糊了你的眉眼，镇口的风似乎没那么冷了。',
        effect: { stats: { health: -3, mindset: 3 }, society: { prosperity: 3, stability: 2 }, addMemory: '镇口施粥' },
      },
      {
        id: 'call',
        label: '去请镇上的里正出面安置流民',
        outcomeText:
          '里正听完你的话，皱着眉沉吟很久，终于叫人打开了祠堂的偏院。流民被一户户登记下来，嘈杂的人群慢慢有了次序。',
        effect: { stats: { comprehension: 2 }, society: { stability: 3, prosperity: 1 } },
      },
      {
        id: 'leave',
        label: '不愿卷进麻烦，绕路离开青石镇',
        outcomeText:
          '你沿着镇外的小路走远，身后的喧哗渐渐听不清了。风里偶尔还飘来一点粮米的香气，你没有回头。',
        effect: { stats: { mindset: -1 } },
      },
    ],
  },
  {
    id: 'night-sword',
    title: '夜半剑鸣',
    narration:
      '半夜里，你被一声极轻的剑鸣惊醒。声音像是从床头那柄旧剑的鞘里传出来的，又像是从很远的地方传来。屋子里没有风，油灯也没有晃，可你分明觉得有什么东西在黑暗里看着你。',
    weight: 1,
    minRealm: 1,
    choices: [
      {
        id: 'listen',
        label: '什么也不做，闭上眼去听那声剑鸣',
        outcomeText:
          '你重新闭上眼，那声音便慢慢清晰起来，一声长，一声短，像有人在夜色里练一套看不见的剑。你听着听着，呼吸不知不觉跟上了它的节奏。',
        effect: { stats: { comprehension: 4, mindset: 2 } },
      },
      {
        id: 'draw',
        label: '伸手握住剑柄，起身查看',
        outcomeText:
          '剑身出鞘时发出一声轻响，月光顺着剑脊滑下来。院子里空无一人，只有树影在地上轻轻摇。你把剑在手里掂了掂，忽然觉得它的分量比从前熟悉。',
        effect: { stats: { health: 2, comprehension: 2, mindset: 1 }, addMemory: '夜半闻剑鸣' },
      },
    ],
  },
  {
    id: 'mortal-labor',
    title: '帮工换米',
    narration:
      '山下的粮铺缺人手扛包，掌柜看了你一眼，掂了掂你的胳膊：「一上午半升米，做不做？」汗水顺着前头帮工的后颈往下淌，米袋在地上拖出两道白痕。这点力气活，是你眼下为数不多能抓得住的进项。',
    weight: 3,
    choices: [
      {
        id: 'work',
        label: '挽起袖子扛米袋',
        outcomeText:
          '米袋比看起来沉。你把它们一袋袋码上阁楼，肩膀被麻绳勒出红印。收工时掌柜把米倒进你的布袋，又额外抓了一小把。回山路上你一直在想，修道的人也得先吃饱。',
        effect: { stats: { health: -4, mindset: 4 }, addMemory: '在粮铺帮工换了半升米。' },
      },
      {
        id: 'ask-else',
        label: '问问掌柜附近可有别的活路',
        outcomeText:
          '掌柜拨着算盘头也没抬：「东头木匠铺收学徒，西山要人砍柴，就看你肯不肯弯腰。」你道了谢，把这几条活路记在心里。',
        effect: { stats: { comprehension: 3 } },
      },
    ],
  },
  {
    id: 'roadside-tomb',
    title: '路旁孤坟',
    narration:
      '山道转弯处立着一座矮坟，碑上的字被雨水洗得只剩半行。坟前摆着几只干瘪的野果，不知是谁路过时留下的。风穿过松林，像有人在很低的地方叹了一口气。',
    weight: 1,
    choices: [
      {
        id: 'offer',
        label: '停下来拢土除草，敬一炷清香',
        outcomeText:
          '你把坟头的杂草拔净，又用石块把塌了的边角垫好。起身时衣摆沾了泥，心里却莫名安定，仿佛替某个素未谋面的人收好了路。',
        effect: { stats: { mindset: 4 }, addMemory: '为路旁孤坟拢土上香。' },
      },
      {
        id: 'pass',
        label: '远远揖了一礼，继续赶路',
        outcomeText:
          '你朝那座矮坟揖了一礼便转身离开。走出很远回头再看，野果还摆在原地，风也还在松林间绕着。',
        effect: { stats: { mindset: 1 } },
      },
    ],
  },
  {
    id: 'beggar-alms',
    title: '遇乞者',
    narration:
      '镇口的老槐树下坐着个瘦得脱了形的老乞儿，破碗里只有两枚发硬的饼渣。他听见脚步声抬起眼皮，浑浊的眼睛在你身上停了一瞬，又慢慢垂下去，连讨好的话都懒得说了。',
    weight: 2,
    choices: [
      {
        id: 'share',
        label: '把干粮分他一半',
        outcomeText:
          '老乞儿捧着半块饼愣了半晌，忽然咧开没剩几颗牙的嘴笑了。他没说什么，只在你转身时含糊地念了句「好人呐」。你的午饭没了着落，心里却不觉得亏。',
        effect: { stats: { health: -2, mindset: 5 }, addMemory: '在镇口与老乞儿分食干粮。' },
      },
      {
        id: 'teach-water',
        label: '去井边替他打一碗水，再指条去粥棚的路',
        outcomeText:
          '你把水碗塞到他手里，告诉他里正家的粥棚每日午后施粥。他捧着碗连声道谢，踉踉跄跄去了。你站在原地想，这也许比半块饼有用。',
        effect: { stats: { mindset: 3, comprehension: 1 } },
      },
      {
        id: 'ignore',
        label: '握紧了行囊绕开',
        outcomeText:
          '你低头从老槐树边走开，鞋底碾过一地碎叶。走出十几步你回头看了一眼，老人还坐在原处，像一块被遗忘的旧石头。',
        effect: { stats: { mindset: -1 } },
      },
    ],
  },
  {
    id: 'broken-umbrella',
    title: '破伞共渡',
    narration:
      '过溪时赶上山雨骤至，你挤在一株老松底下，旁边还有个没带雨具的散修，怀里死死护着一把散了架的破伞。他冲你尴尬一笑：「伞是破了点，挡挡雨还是行的——要不，一起？」',
    weight: 2,
    choices: [
      {
        id: 'share-umbrella',
        label: '与他共撑破伞渡溪',
        outcomeText:
          '两个人挤在破伞底下，半边肩膀都湿了，却一路说着各自的来历。到对岸时雨也停了，他把伞骨掰正一根递给你看，像展示自己的宝贝。',
        effect: { stats: { mindset: 3, comprehension: 1 }, addMemory: '山雨中与一位散修共伞渡溪。' },
      },
      {
        id: 'wait-alone',
        label: '婉拒好意，独自等雨停',
        outcomeText:
          '他耸耸肩，把破伞举过头顶自己走了。雨点砸在溪面上，你在松树下蹲到双腿发麻，倒把这山雨看了个仔细。',
        effect: { stats: { mindset: 2 } },
      },
    ],
  },
  {
    id: 'bottleneck',
    title: '瓶颈困顿',
    narration:
      '丹田里的灵气到了一处怎么也冲不开的关口，一连几日原地打转。打坐时经络隐隐发胀，收功后对着镜子，你几乎能听见自己心里那声不耐烦的叹气。再进一步，还是缓一缓？',
    weight: 3,
    minRealm: 1,
    choices: [
      {
        id: 'push',
        label: '一鼓作气强行冲关',
        outcomeText:
          '你把灵气拧成一股往关口撞，脑子里嗡的一声，喉头泛起腥甜。关口纹丝没动，倒是经脉里添了几道隐痛。',
        effect: { stats: { health: -8, spirit: 4, mindset: -2 } },
      },
      {
        id: 'slow-down',
        label: '放下执念，先把根基打磨一遍',
        outcomeText:
          '你索性停了冲关，回头把入门心法逐字重读。读到第三遍时，忽然发现自己从前漏掉了一句平平无奇的话。',
        effect: { stats: { mindset: 5, comprehension: 3 } },
      },
      {
        id: 'ask-friend',
        label: '去寻相熟的人讨一句实话',
        outcomeText:
          '对方听完没给什么灵丹妙药，只说：「你急什么？山在那里又不会跑。」你被噎了一下，回去的路上脚步反倒轻了。',
        effect: { stats: { mindset: 3, comprehension: 2 }, addMemory: '瓶颈困顿时被一句「山不会跑」点醒。' },
      },
    ],
  },
  {
    id: 'night-cold-pond',
    title: '寒潭洗髓',
    narration:
      '听说后山深处有一眼寒潭，潭水经年不冻，却冷得能咬碎骨头。你在潭边站了很久，雾气贴着水面流动，像一层不肯散去的银灰。老人们说，敢下去的人，要么脱胎换骨，要么落下一身寒疾。',
    weight: 1,
    minRealm: 1,
    once: true,
    choices: [
      {
        id: 'dive',
        label: '咬咬牙，整个人没入寒潭',
        outcomeText:
          '入水的一瞬间，冷意像一万根针同时扎进骨髓。你几乎听不见自己的心跳，却在一片死白中抓住了那一点将熄未熄的暖意。爬上岸时你抖得像一片叶子，丹田却前所未有地清透。',
        effect: { stats: { health: -12, spirit: 18, mindset: 6 }, addMemory: '在寒潭中洗髓脱胎换骨。' },
      },
      {
        id: 'step-back',
        label: '在潭边打坐一炷香，知难而退',
        outcomeText:
          '你只把手伸进潭水试了试，便被那股冷意激得缩了回来。不逞强也算一种知止。你在潭边坐到雾气漫过脚背，才起身回去。',
        effect: { stats: { mindset: 3 } },
      },
    ],
  },
  {
    id: 'dream-wander',
    title: '梦入旧山',
    narration:
      '这一夜你梦见自己回到了离开的那个山村，灶膛里的火还亮着，屋檐下挂着成串的苞谷。梦里有人站在村口朝你招手，你使劲跑，却怎么也跑不到跟前。惊醒时天还没亮，枕畔一片凉意。',
    weight: 1,
    minRealm: 1,
    choices: [
      {
        id: 'write-home',
        label: '索性披衣起身，给家里写一封平安信',
        outcomeText:
          '信写得很短，只说自己一切都好，勿念。封好口时天边泛了白，你忽然觉得胸口那块发紧的地方松开了一些。',
        effect: { stats: { mindset: 5 }, addMemory: '梦回乡里后给家里写了平安信。' },
      },
      {
        id: 'meditate-dream',
        label: '收摄心神，把这缕牵挂一并炼去',
        outcomeText:
          '你盘膝坐下，把梦里那盏灶火一遍遍看清，再一遍遍放开。睁眼时窗外鸟声四起，你知道自己并没有真的放下，只是学会了带着它往前走。',
        effect: { stats: { mindset: 3, comprehension: 3 } },
      },
    ],
  },
  {
    id: 'sword-rust',
    title: '磨洗旧剑',
    narration:
      '从山村带出来的那柄旧剑，剑脊上已经起了星星点点的锈。你把它抽出来架在膝上，刃口映出窗外的天光。这些年它跟着你，倒更像一个沉默的老伙计。',
    weight: 1,
    choices: [
      {
        id: 'polish',
        label: '取来磨石，细细把锈迹磨去',
        outcomeText:
          '磨石一下下刮过剑身，锈粉簌簌落在脚边。磨到月上中天，剑脊重新映出一点冷光，你的掌心却磨出了两个水泡。旧物认人，它值得。',
        effect: { stats: { comprehension: 3, mindset: 2 }, addMemory: '把随身的旧剑磨去锈迹。' },
      },
      {
        id: 'sheath',
        label: '擦一擦便收回鞘中，剑不在利在用',
        outcomeText:
          '你用软布把剑身擦了一遍便还剑入鞘。锈迹仍在，可你握着剑柄时，忽然想起它陪自己走过的每一段山路。',
        effect: { stats: { mindset: 3 } },
      },
    ],
  },
  {
    id: 'caravan-escort',
    title: '护送商队',
    narration:
      '一支去府城的药材商队在渡口雇短工护卫，管事上下打量你：「山里不太平，多一个人多一分胆。跑这一趟，包两顿饭。」车辕上的药材香气混着牲口味，路还长。',
    weight: 2,
    choices: [
      {
        id: 'escort',
        label: '接下这趟护送，跟着商队走一程',
        outcomeText:
          '路上果真遇上两处塌方的泥坡，你帮着把药材一箱箱抬过去，肩头磨得生疼。到镇上交割时，管事多塞给你一把炒豆子，说山里的汉子靠得住。',
        effect: { stats: { health: -5, spirit: 6, mindset: 2 }, addMemory: '护送药材商队翻山进府城。' },
      },
      {
        id: 'decline-escort',
        label: '谢过管事，继续走自己的路',
        outcomeText:
          '你婉拒了差事，站在渡口看商队走远。风把药材味吹散在河面上，你想，各有各的活法。',
        effect: { stats: { mindset: 1 } },
      },
    ],
  },
  {
    id: 'wolf-trail',
    title: '山狼踪迹',
    narration:
      '清晨进山采药，溪边的泥地上印着一串新鲜的狼爪印，比巴掌还大，一路朝着药谷方向去了。远处林子里有鸟扑棱棱惊起，又很快安静下来。',
    weight: 2,
    choices: [
      {
        id: 'track-wolf',
        label: '握紧短剑循着爪印摸过去',
        outcomeText:
          '你在岩缝边和那头独狼迎面撞上。一番缠斗后你胳膊上多了三道血痕，狼拖着尾巴跑了，药谷里的药童却没再丢过鸡。下山时你走得一瘸一拐，心里倒踏实。',
        effect: { stats: { health: -8, spirit: 6, mindset: 3 }, addMemory: '循狼迹入山，驱走了伤人的独狼。' },
      },
      {
        id: 'warn-village',
        label: '回镇上报信，让大家这几日别进药谷',
        outcomeText:
          '你把狼踪报给了镇上的猎户，几个老猎户扛着弓去了。第二日狼患平了，猎户请你喝了顿酒，酒烈得像火。',
        effect: { stats: { mindset: 2, comprehension: 2 }, society: { stability: 1 } },
      },
      {
        id: 'detour',
        label: '记下方位，绕路采完药就走',
        outcomeText:
          '你没有逞英雄，贴着溪流的另一侧绕了过去。狼是山里的王，人是客，这点分寸你一直有。',
        effect: { stats: { mindset: 1 } },
      },
    ],
  },
  {
    id: 'ferry-crossing',
    title: '渡口风波',
    narration:
      '渡口风浪忽起，渡船停开了。岸边一个背着药篓的老妇人急得直跺脚——对岸的孙子还发着热。船老大抱着胳膊摇头：「这水势，谁爱下谁下。」',
    weight: 2,
    choices: [
      {
        id: 'row-her',
        label: '替她求船老大，自己跟着压船护一趟',
        outcomeText:
          '你帮着稳住船尾，浪头劈头盖脸砸过来，胳膊酸得抬不起来。上岸后老妇人抓着你的手腕直念好，硬把一包治风寒的药草塞进你怀里。',
        effect: { stats: { health: -4, mindset: 5 }, addMemory: '风浪尖上护送背药老妇渡河。' },
      },
      {
        id: 'wait-tide',
        label: '陪她在岸边等风头过去',
        outcomeText:
          '你们在渡口守了半个时辰，风终于小了。老妇人上船前回头看了你一眼，那一眼里有松了口气的光。',
        effect: { stats: { mindset: 2 } },
      },
    ],
  },
  {
    id: 'traveler-news',
    title: '行脚商消息',
    narration:
      '茶棚里来了个走南闯北的行脚商，货担一撂就开始讲：府城新开了丹药行，北边大旱流民南迁，还有人说在哪个山头见过会发光的泉眼。棚子里的人听得有滋有味。',
    weight: 2,
    choices: [
      {
        id: 'listen-close',
        label: '挪过去坐近些，把有用的都记下',
        outcomeText:
          '你听得极仔细，把流民南迁的路线和丹药行的位置都记在了心里。世道在变，消息有时比灵石值钱。',
        effect: { stats: { comprehension: 4 }, society: { stability: -1 } },
      },
      {
        id: 'buy-tea',
        label: '请他喝碗茶，单独多问几句修行路数',
        outcomeText:
          '行脚商喝了你的茶，话匣子彻底打开，把各派收徒的讲究说了个大概。临走他拍拍你的肩：「小兄弟，眼光放长些，别在一座山上吊死。」',
        effect: { stats: { comprehension: 3, mindset: 1 }, addMemory: '从行脚商处听来各地收徒的门道。' },
      },
    ],
  },
  {
    id: 'sect-meal',
    title: '伙房闲话',
    narration:
      '宗门伙房里热气腾腾，几名外门弟子边吃边聊：谁在内门考核里露了脸，哪个执事最近脾气见长，还有人压低声音说藏经阁三层新添了一批旧籍。你端着碗，耳朵竖了起来。',
    weight: 2,
    minRealm: 1,
    requiredFlag: 'sect-member',
    choices: [
      {
        id: 'join-talk',
        label: '凑过去一起聊，听听门里的门道',
        outcomeText:
          '你端着碗坐过去，听他们把内门考核的路数讲了个七七八八。有人说到得意处比划起来，汤都洒了。散伙时有人喊你下次还来。',
        effect: { stats: { mindset: 3, comprehension: 2 }, addMemory: '在伙房听来内门考核的门道。' },
      },
      {
        id: 'quiet-meal',
        label: '默默吃完饭，把话头记在心里',
        outcomeText:
          '你没插话，只把「藏经阁三层」四个字记下了。回廊上你放慢脚步想，下次得空该去看看。',
        effect: { stats: { comprehension: 3 } },
      },
    ],
  },
  {
    id: 'sect-night-watch',
    title: '值夜巡逻',
    narration:
      '今夜轮到你在外门巡值。山门静得只剩虫鸣，灯笼的光在石板路上晃出一圈又一圈。巡到后山围墙时，你隐约听见墙外草丛里有一声极轻的窸窣。',
    weight: 2,
    minRealm: 1,
    requiredFlag: 'sect-member',
    choices: [
      {
        id: 'check',
        label: '提灯过去，仔细查一查动静',
        outcomeText:
          '草丛里只有一只夜狸，被你惊得窜上了树。你松了口气，把围墙的缺口记在巡值簿上。回屋时天快亮了，腿肚子直发酸，心里却安稳。',
        effect: { stats: { health: -2, mindset: 3, comprehension: 2 }, addMemory: '值夜时记下后山围墙的缺口。' },
      },
      {
        id: 'drowse',
        label: '靠着廊柱眯一会儿，天亮自然没事',
        outcomeText:
          '你靠着柱子打了个盹，梦里山门起了一场大雾。醒来时晨钟正好敲响，你拍拍衣摆，装作什么都没发生过。',
        effect: { stats: { mindset: -1, comprehension: 1 } },
      },
    ],
  },
  {
    id: 'sect-library',
    title: '藏经阁抄书',
    narration:
      '执事给了你一个抄书的差事：把二层几部受潮的旧籍誊录一遍。阁里满是陈年纸墨的味道，窗棂漏进来的光里浮着细尘。抄到一卷游记时，你的手忽然慢了下来。',
    weight: 2,
    minRealm: 2,
    requiredFlag: 'sect-member',
    choices: [
      {
        id: 'copy-carefully',
        label: '静下心来逐字誊录，顺便把游记读完',
        outcomeText:
          '你抄得很慢，也很稳。那卷游记记的是前人在各处山水间寻道问药的经历，有几处地名你从未听过。收工时执事翻了翻你的字，难得点了点头。',
        effect: { stats: { comprehension: 5, mindset: 2 }, addMemory: '在藏经阁誊录旧籍，读罢前人行山游记。' },
      },
      {
        id: 'peek-forbidden',
        label: '趁执事不在，偷偷翻两眼三层的禁书',
        outcomeText:
          '你刚把楼梯踩响第一声，执事的咳嗽就从背后传来。你讪讪收回脚，被罚多抄了两卷。禁书没看成，倒把「规矩」两个字抄进了心里。',
        effect: { stats: { mindset: -2, comprehension: 3 } },
      },
    ],
  },
  {
    id: 'sect-rival-taunt',
    title: '同门挑衅',
    narration:
      '演武场边，一个平日眼高于顶的同门拦住你，剑鞘往你肩上一搭：「听说你近来风头不小？正好，陪我过两招，让大家看看你这风头是不是纸糊的。」周围已经有人停下脚步看热闹。',
    weight: 1,
    minRealm: 1,
    requiredFlag: 'sect-member',
    choices: [
      {
        id: 'fight-back',
        label: '抽剑应战，让他看看真章',
        outcomeText:
          '你们打了三十多招，谁都占不到大便宜，最后他先收了剑，甩下一句「算你有点东西」。你胳膊被震得发麻，围观的弟子看你的眼神却不一样了。',
        effect: { stats: { health: -6, mindset: 4, comprehension: 2 }, addMemory: '演武场接下同门挑衅，打了个平手。' },
      },
      {
        id: 'laugh-off',
        label: '拱手一笑，说自己还要去打水',
        outcomeText:
          '你没接这个茬，笑着绕开他走了。身后有人嗤笑，也有人低声说这人不简单。你把水桶挑上山，心里琢磨的是方才他剑鞘上那道新裂痕。',
        effect: { stats: { mindset: 2, comprehension: 1 } },
      },
    ],
  },
  {
    id: 'sect-elder-advice',
    title: '执事点拨',
    narration:
      '教习执事把你叫到廊下，翻了翻你上月交的心得手记，眉毛拧在一起：「灵气有余，章法不足。你是想靠蛮力筑一辈子的基，还是想听听路该怎么走？」',
    weight: 1,
    minRealm: 1,
    requiredFlag: 'sect-member',
    choices: [
      {
        id: 'ask-humbly',
        label: '恭恭敬敬请执事指点章法',
        outcomeText:
          '执事用你的手记当例子，把行气里三处急躁的毛病一条条点出来。你听得后背冒汗，回房后把这几页翻烂了才睡。',
        effect: { stats: { comprehension: 5, mindset: 2 }, addMemory: '得执事点破行气三处急躁。' },
      },
      {
        id: 'own-way',
        label: '谢过执事，仍想按自己的路子试一段',
        outcomeText:
          '执事盯了你半晌，摆摆手让你去了。走出很远你听见他在背后叹气。路是自己的，对错也得自己趟出来。',
        effect: { stats: { spirit: 3, mindset: -1 } },
      },
    ],
  },
  {
    id: 'old-friend-letter',
    title: '故人书信',
    narration:
      '山下捎来一封莫老樵的信，字迹歪歪扭扭：山上可还住得惯？老柴房的屋顶修好了，门前的老松今年又窜了一截。信尾画了个笑脸，像你离家那日他在村口的样子。',
    weight: 1,
    minRealm: 1,
    choices: [
      {
        id: 'reply',
        label: '认认真真回一封信，说说近况',
        outcomeText:
          '你写了两张纸，把山上的见闻和没说完的话都装了进去。托人捎下山时，你仿佛已经看见老人戴着老花镜在门槛上读信的样子。',
        effect: {
          stats: { mindset: 3 },
          npcEffects: [{ npcId: 'npc_mo', affinity: 3, memory: '收到你从山上传来的回信。', lastAction: '在门槛上读你的回信。' }],
        },
      },
      {
        id: 'keep-quiet',
        label: '把信收进怀里，等混出个样子再回',
        outcomeText:
          '你把信压在了箱底最上面一层。不是不想回，是想等自己真的走出点名堂，再堂堂正正站在老人面前。',
        effect: { stats: { mindset: 2, spirit: 2 } },
      },
    ],
  },
  {
    id: 'su-sparring-note',
    title: '晚晴约战帖',
    narration:
      '大比之后不久，一张字条被送到了你的案头，字迹清瘦锋利：「擂台那日你收着打的，我心里有数。明日辰时，老地方，别迟到。——晚晴」纸角还沾着一点演武场上的青灰。',
    weight: 1,
    minRealm: 2,
    requiredFlag: 'sect-member',
    requirement: { requiredFlags: ['sect-tournament'] },
    choices: [
      {
        id: 'accept-spar',
        label: '准时赴约，这一次不再收着',
        outcomeText:
          '这一回谁都没有留手。剑光在晨雾里来去五十余合，她的剑锋停在你喉前半寸，你的也抵在她肩头。她收剑时眼睛亮得惊人：「这才像话。」',
        effect: {
          stats: { health: -5, comprehension: 5, mindset: 2 },
          npcEffects: [{ npcId: 'npc_su', affinity: 4, memory: '与你全力切磋五十余合，酣畅淋漓。', lastAction: '与你全力切磋了一场。' }],
        },
      },
      {
        id: 'decline-spar',
        label: '回帖推说自己另有安排，改日再约',
        outcomeText:
          '第二日你没去，远远看见她一个人收剑下山。第三日她的字条又来了，只有四个字：「胆小如鼠。」你哭笑不得地把字条收好。',
        effect: {
          stats: { mindset: 1 },
          npcEffects: [{ npcId: 'npc_su', affinity: -2, memory: '你推了她的约战帖。', lastAction: '独自练剑。' }],
        },
      },
    ],
  },
  {
    id: 'beast-cub',
    title: '受伤幼兽',
    narration:
      '溪边的芦苇丛里卧着一只受伤的幼兽，后腿被捕兽夹咬得血肉模糊，见你来也不躲，只用一双湿漉漉的眼睛看着你。它身边散落着几根漂亮的翎羽，显然不是寻常山物。',
    weight: 1,
    minRealm: 1,
    choices: [
      {
        id: 'release',
        label: '撬开捕兽夹，放它回山林',
        outcomeText:
          '你费了好大力气才撬开铁夹，幼兽跛着腿钻进林子，跑出几步又回头看你一眼，才消失在雾气里。你把那只害人的夹子踩扁，丢进了溪里。',
        effect: { stats: { mindset: 5 }, addMemory: '在溪边放生了一只带翎羽的幼兽。' },
      },
      {
        id: 'bandage',
        label: '撕下衣角替它包扎，送去坊市求兽医',
        outcomeText:
          '坊市的兽医看了看伤口，说养些日子能好。你把买伤药的钱付了，兜里顿时轻了不少。小家伙舔你手心的时候，你觉得值。',
        effect: { stats: { spirit: -3, mindset: 4, comprehension: 1 }, addMemory: '救下幼兽并送去坊市医治。' },
      },
      {
        id: 'hunt',
        label: '翎羽值钱，动手取了便是',
        outcomeText:
          '翎羽确实卖了个好价钱。可那天夜里你总梦见那双湿漉漉的眼睛。第二天醒来，枕边的铜钱冰得扎手。',
        effect: { stats: { spirit: 5, comprehension: 2, mindset: -3 }, addMemory: '取翎羽换钱，夜里梦见那双眼睛。' },
      },
    ],
  },
  {
    id: 'spirit-vein',
    title: '灵脉泉眼',
    narration:
      '你在断崖下发现了一眼灵泉，泉水只有碗口粗细，却莹润得像碎月。方圆十步之内草木疯长，连石头缝里都沁着灵气。这样的地方，一个人独占是缘，分润出去也是缘。',
    weight: 1,
    minRealm: 1,
    once: true,
    choices: [
      {
        id: 'draw',
        label: '在泉边闭关三日，把灵髓引进丹田',
        outcomeText:
          '泉水入喉的那一刻，四肢百骸像被温水一寸寸熨开。三日后你睁开眼，丹田里灵气盈满欲溢，泉眼却肉眼可见地细了一圈。你对着泉水郑重道了声谢。',
        effect: { stats: { spirit: 20, comprehension: 5, health: -4 }, addMemory: '在断崖灵泉闭关三日，灵力大涨。' },
      },
      {
        id: 'share',
        label: '只取一瓢，在泉边立一块「请勿竭泽」的石牌',
        outcomeText:
          '你只灌满了随身的水囊，又用碎石在泉眼旁垒了个标记。天地的好东西不该断在你手里。转身离开时，你觉得这泉水以后会记得你。',
        effect: { stats: { spirit: 6, mindset: 4 }, addMemory: '灵泉边立牌劝人莫要竭泽而渔。' },
      },
    ],
  },
  {
    id: 'hermit-hut',
    title: '山中隐者',
    narration:
      '在一条地图上根本不存在的岔路尽头，你看见了一间矮茅屋，屋前晒着草药，一个须发花白的老人正坐在门槛上给一只断腿的竹鸡喂水。他抬头看你，眼神清亮得不像老人：「迷路了？进来喝口茶。」',
    weight: 1,
    minRealm: 2,
    once: true,
    choices: [
      {
        id: 'ask-dao',
        label: '向老人讨教一个问题：道究竟在何处',
        outcomeText:
          '老人没有直接答，只把竹鸡放到你的掌心，让你等它自己愿意飞。你在茅屋住了一晚，离开时竹鸡还蹲在你的肩头。老人笑着说：「看，它认了路，你也快了。」',
        effect: { stats: { comprehension: 8, mindset: 6 }, addMemory: '山中隐者以一羽点化，疑窦初开。' },
      },
      {
        id: 'ask-sword',
        label: '请老人看一遍自己的剑招',
        outcomeText:
          '老人折了根竹枝陪你拆了三式，每一式都只动你手腕半寸，你的剑招却一下子活了。收势时他摆摆手：「够了，去忙你的吧，记得回来杀鸡。」你愣了半天才反应过来是竹鸡。',
        effect: { stats: { health: -6, comprehension: 6, mindset: 3 }, addMemory: '隐者以竹枝点拨剑招三式。' },
      },
    ],
  },
  {
    id: 'bandit-raid',
    title: '劫修掠道',
    narration:
      '下山办事，走到半路听见前头传来哭喊——三个散修打扮的劫修拦住了一支商队，刀已经架在掌柜脖子上了。路只有一条，绕不过去，要么挺身而出，要么假装没看见。',
    weight: 1,
    minRealm: 1,
    choices: [
      {
        id: 'intervene',
        label: '拔剑上前，把商队护在身后',
        outcomeText:
          '一场恶斗，你肩头挨了一刀，到底把三个劫修打跑了。掌柜瘫坐在地上，哆哆嗦嗦从货里拣了两包伤药塞给你。你捂着伤口想，这一刀挨得还算值。',
        effect: { stats: { health: -8, mindset: 5, spirit: 3 }, society: { stability: 2 }, addMemory: '路见劫修，拔剑护下商队。' },
      },
      {
        id: 'report-fast',
        label: '不逞匹夫之勇，转身快马回镇上报信',
        outcomeText:
          '你一路狂奔回镇，带着猎户赶回去时，商队还在原处——劫修还没来得及跑。掌柜后来逢人便说，是那个报信的小伙子救了他们。',
        effect: { stats: { health: -3, mindset: 3, comprehension: 2 }, society: { stability: 1 } },
      },
      {
        id: 'bypass',
        label: '绕进林子，从另一侧下山',
        outcomeText:
          '你贴着林子的阴影绕了过去，身后的哭喊声渐渐听不见了。下了山你的手还在抖，也不知道是后怕还是别的什么。',
        effect: { stats: { mindset: -2 } },
      },
    ],
  },
  {
    id: 'aging-mortal',
    title: '岁月感怀',
    narration:
      '晨起梳头，你在鬓角发现了几根白发。镜子里的人眉眼还是旧时眉眼，只是眼角已经有了细纹。这些年你在山里进进出出，岁月也在你身上进进出出。',
    weight: 1,
    requirement: { minAge: 40 },
    choices: [
      {
        id: 'accept-age',
        label: '把白发别到耳后，日子照过',
        outcomeText:
          '你没有拔那几根白发，反而仔细把它们拢进了发髻。岁月给的东西，不全是坏的。这一天你修炼格外安稳，连风都慢了下来。',
        effect: { stats: { mindset: 6, comprehension: 2 }, addMemory: '四十岁这年，学会了与白发和平共处。' },
      },
      {
        id: 'fight-age',
        label: '不甘心，闭关冲一把年轻十岁的修为',
        outcomeText:
          '你把自己关了七天七夜，出关时眼底乌青，修为涨了一截，鬓角的白发却一根没少。看着镜子你忽然笑了——原来岁月认的不是脸，是心。',
        effect: { stats: { spirit: 8, health: -6, mindset: 2 } },
      },
    ],
  },
];
