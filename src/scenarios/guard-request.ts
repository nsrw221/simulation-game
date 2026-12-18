import type { ChoiceSource } from '../core/event-composition.js';
import type { ChoiceEffect } from '../core/types.js';

const investigated = 'guard-prices-checked';
const settled = 'guard-prices-settled';

export function carriesGuardProgress(effect: ChoiceEffect): boolean {
  return [effect.setFlag, ...(effect.setFlags ?? [])].some(flag => flag === investigated || flag === settled);
}

// 复用同一人物和回合。先实地核价，后续再次见到莫老樵时才能处置。
export const guardRequestSource: ChoiceSource = {
  id: 'guard-market',
  applies({ archetypeId, participants, motive, facts }) {
    return archetypeId === 'companion-request' && motive === 'guard'
      && participants.some(npc => npc.id === 'npc_mo' && npc.alive)
      && typeof facts.playerRealm === 'number' && facts.playerRealm >= 2
      && Array.isArray(facts.flags) && facts.flags.includes('sect-member')
      && (facts.flags.includes(investigated) || (typeof facts.playerHealth === 'number' && facts.playerHealth > 2))
      && !facts.flags.includes(settled);
  },
  choices({ facts }) {
    if (!Array.isArray(facts.flags) || !facts.flags.includes(investigated)) {
      return [{
        id: 'check-herb-prices',
        label: '拿宗门药单走访三家铺子，核实药价（气血 −2）',
        outcomeText: '你跑了三家铺子，才发现报价里有的算了脚钱，有的没算。莫老樵收下抄单，约你下回再商量怎么用。',
        effect: { stats: { health: -2 }, setFlag: investigated,
          npcEffects: [{ npcId: 'npc_mo', affinity: 2, memory: '与你逐项核过山下三家药铺的报价。' }] },
      }];
    }
    const shortage = typeof facts.prosperity === 'number' && facts.prosperity < 50;
    return [{
      id: shortage ? 'pool-herb-orders' : 'post-herb-prices',
      label: shortage ? '按上回的抄单合并宗门采购，替散户分摊脚钱' : '在山门张贴上回核过的药价和脚钱',
      outcomeText: shortage
        ? '市面清淡，莫老樵照抄单把几笔小单并进宗门的车队。药农少跑了两趟空路。'
        : '莫老樵把抄单贴上门柱。赶集的人先看清脚钱再议价，摊前少了几场争执。',
      effect: { society: shortage ? { prosperity: 2 } : { stability: 2 }, setFlag: settled },
    }];
  },
};
