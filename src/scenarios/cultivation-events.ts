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
];
