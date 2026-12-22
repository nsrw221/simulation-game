import type { Scenario, ScenarioEvent } from '../core/types.js';
import { storyEventsFor } from './story-events.js';
import { urbanStories, urbanWave2, urbanWave3, urbanWave4, urbanWave5, urbanWave6 } from './story-text.js';

// 已发布的六组文本及生成器由 phase1-integration 的目录指纹保护。
// 后续追加不进入本目录。修改既有内容必须保留 v1 输入及生成器。
const careerEvents = new Set(['urban-review', 'urban-lead', 'urban-partner']);
const gain = () => 'comprehension' as const;
function buildStories(): ScenarioEvent[] {
  const events = storyEventsFor({
    scenarioId: 'urban-life', idPrefix: 'story-urban',
    stories: urbanStories.slice(0, 16), wave2: urbanWave2.slice(0, 16),
    wave3: urbanWave3.slice(0, 32), wave4: urbanWave4.slice(0, 36),
    wave5: urbanWave5.slice(0, 24), wave6: urbanWave6.slice(0, 16),
    gainStat: gain, gainStat2: gain, gainStat3: gain, gainStat4: gain, gainStat5: gain, gainStat6: gain,
  });
  // 现金和物品只由目录交易结算。旧故事里未结算的交易调整为实际发生的行动。
  for (const event of events) {
    const [take, pass] = event.choices;
    switch (event.id) {
      case 'story-urban-33':
        pass.outcomeText = '第三天房东才来。你拍下起皮的地板，和他一起填了维修单。';
        break;
      case 'story-urban-33-return':
        event.narration = '房东来道谢，问你愿不愿意带邻居认一遍水阀，免得再出事时没人知道怎么关。';
        take.label = '挨家通知，带大家走一遍管线';
        take.outcomeText = '邻居把你画的管线图贴在楼道里，还把你拉进了楼栋联络群。';
        pass.outcomeText = '房东答应自己去联系维修师傅。';
        break;
      case 'story-urban-73':
        take.label = '征得同意，拍下地图册的批注';
        break;
      case 'story-urban-73-return':
        event.narration = '旧书摊主来信，说一位老人正在找年轻时的测绘笔记，问你是否还留着照片。';
        take.label = '带着批注照片去见老人';
        pass.label = '把照片请摊主转发给老人';
        pass.outcomeText = '摊主转来老人的谢意。那段老街旧事，你只读到了半截。';
        break;
      case 'story-urban-101-return':
        event.narration = event.narration.replace('退款到账那天', '团购纠纷解决那天');
        break;
    }
  }
  return events;
}

const stories = buildStories();

/** 注册表新局及从静态卡快照恢复的对局共用同一目录。 */
export function withUrbanCatalog(scenario: Scenario): Scenario {
  return {
    ...scenario,
    canPresentEvent(state, id) {
      if (state.life && careerEvents.has(id)) return false;
      return scenario.canPresentEvent?.(state, id) ?? true;
    },
    buildDynamicEvents(state) {
      if (!state.life) return scenario.buildDynamicEvents?.(state) ?? [];
      return (state.life.catalog === 'urban-v1' || state.life.catalog === 'urban-v2') && state.life.stories ? stories : [];
    },
  };
}
