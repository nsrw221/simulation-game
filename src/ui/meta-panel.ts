import {
  RARITY_NAMES,
  SLOT_NAMES,
  getEquipmentDef,
  effectiveEquipmentStats,
} from '../core/equipment.js';
import {
  STORE_EQUIPMENT_COST,
  STORE_TALENT_COST,
  buyEquipmentWithStardust,
  buyTalentWithStardust,
  loadMeta,
  saveMeta,
  setLoadoutEquipment,
  toggleLoadoutTalent,
  type MetaProgress,
} from '../core/meta.js';
import type { StorageWriteResult } from '../core/storage.js';
import {
  TALENT_CATEGORIES,
  checkSynthesis,
  effectiveTalentStats,
  getTalentDef,
  synthesizeTalents,
  synthesisFailureStardust,
  type TalentInstance,
  type TalentScope,
} from '../core/talents.js';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statText(stats: Record<string, number | undefined>): string {
  const label: Record<string, string> = { health: '气血', spirit: '灵力', comprehension: '悟性', mindset: '心性' };
  return Object.entries(stats)
    .filter(([, v]) => typeof v === 'number' && v !== 0)
    .map(([k, v]) => `${label[k] ?? k} +${v}`)
    .join(' · ');
}

function starsText(stars: number): string {
  return '★'.repeat(stars) + '☆'.repeat(Math.max(0, 5 - stars));
}

export interface MetaPanelOptions {
  initialMeta?: MetaProgress;
  /** 由应用层统一提交，返回明确成功/失败；失败时面板不得静默更新内存状态。 */
  commitMeta?: (next: MetaProgress) => StorageWriteResult;
}

export function mountMetaPanel(
  root: HTMLElement,
  scope: TalentScope,
  onExit: () => void,
  options: MetaPanelOptions = {},
): void {
  let meta: MetaProgress = options.initialMeta ?? loadMeta(localStorage);
  const commit = options.commitMeta ?? ((next: MetaProgress) => saveMeta(localStorage, next));
  let synthSelected: string[] = [];
  let notice = '';

  function render(): void {
    const selectedTalents = synthSelected
      .map((uid) => meta.talents.find((t) => t.uid === uid))
      .filter((t): t is TalentInstance => Boolean(t));
    let synthHtml = '';
    if (selectedTalents.length === 0) {
      synthHtml = '<p class="sub">从下方选择两个同类、同星级的天赋进行合成。</p>';
    } else if (selectedTalents.length === 1) {
      const t = selectedTalents[0];
      const def = getTalentDef(t.defId);
      synthHtml = `<p class="sub">已选主天赋：${esc(def?.name ?? t.defId)}（${starsText(t.stars)}，${esc(def ? TALENT_CATEGORIES[def.category] : '')}），再选一个同类同星天赋。</p>`;
    } else {
      const [a, b] = selectedTalents;
      const check = checkSynthesis(a, b);
      const da = getTalentDef(a.defId);
      const db = getTalentDef(b.defId);
      if (check.ok) {
        const failureStardust = synthesisFailureStardust(a.stars);
        synthHtml = `
          <p class="sub">${esc(da?.name ?? '')} + ${esc(db?.name ?? '')} → 同类（${esc(TALENT_CATEGORIES[check.category!])}）★${check.nextStars} 天赋</p>
          <p class="synth-rate">成功率 <b>${Math.round((check.rate ?? 0) * 100)}%</b></p>
          <p class="synth-warn">⚠ 将消耗「${esc(da?.name ?? '')}」与「${esc(db?.name ?? '')}」两颗天赋；失败时全部消失，获得 ${failureStardust} 星尘。</p>`;
      } else {
        synthHtml = `<p class="sub">无法合成：${esc(check.reason ?? '')}</p>`;
      }
    }

    root.innerHTML = `
      <div class="wrap">
        <h1>天赋与装备</h1>
        <div class="sub">星尘：${meta.stardust} · 天赋 ${meta.talents.length} · 装备 ${meta.equipment.length}</div>
        ${notice ? `<div class="panel notice">${esc(notice)}</div>` : ''}
        <div class="panel">
          <div class="meta"><strong>同类天赋合成</strong><span class="sub" style="margin:0">逐级概率：75% / 50% / 30% / 15%</span></div>
          ${synthHtml}
          <div class="row">
            <button class="btn primary" data-action="synthesize" ${selectedTalents.length === 2 && checkSynthesis(selectedTalents[0], selectedTalents[1]).ok ? '' : 'disabled'}>${selectedTalents.length === 2 ? '合成（真随机）' : '合成'}</button>
            <button class="btn" data-action="clear-synth">清空选择</button>
          </div>
        </div>
        <div class="panel">
          <div class="meta"><strong>星尘商店</strong><span class="sub" style="margin:0">星尘 ${meta.stardust}</span></div>
          <div class="row">
            <button class="btn" data-action="buy-talent" ${meta.stardust >= STORE_TALENT_COST ? '' : 'disabled'}>兑换随机天赋（${STORE_TALENT_COST} 星尘）</button>
            <button class="btn" data-action="buy-equipment" ${meta.stardust >= STORE_EQUIPMENT_COST ? '' : 'disabled'}>兑换随机装备（${STORE_EQUIPMENT_COST} 星尘）</button>
          </div>
        </div>
        <div class="panel">
          <strong>天赋仓库</strong>
          ${meta.talents.length === 0 ? '<p class="sub">还没有天赋。完成一局模拟并领取结算奖励吧。</p>' : meta.talents.map((t) => {
            const def = getTalentDef(t.defId);
            if (!def) return '';
            const carried = meta.loadout.talentUids.includes(t.uid);
            const picked = synthSelected.includes(t.uid);
            return `
              <div class="talent-card ${picked ? 'picked' : ''}">
                <div class="talent-head">
                  <strong>${esc(def.name)}</strong>
                  <span class="talent-stars">${starsText(t.stars)}</span>
                  <span class="tag">${esc(TALENT_CATEGORIES[def.category])}</span>
                </div>
                <div class="talent-desc">${esc(def.description)}</div>
                <div class="talent-stats">${esc(statText(effectiveTalentStats(t) as Record<string, number>))}</div>
                <div class="row">
                  <button class="btn ${carried ? 'primary' : ''}" data-loadout-talent="${t.uid}">${carried ? '✓ 已携带' : '携带（下一局）'}</button>
                  <button class="btn ${picked ? 'primary' : ''}" data-synth-pick="${t.uid}">${picked ? '✓ 已选作合成' : '选作合成'}</button>
                </div>
              </div>`;
          }).join('')}
        </div>
        <div class="panel">
          <strong>装备仓库</strong>
          ${meta.equipment.length === 0 ? '<p class="sub">还没有装备。</p>' : meta.equipment.map((e) => {
            const def = getEquipmentDef(e.defId);
            if (!def) return '';
            const carried = meta.loadout.equipmentUid === e.uid;
            return `
              <div class="talent-card">
                <div class="talent-head">
                  <strong>${esc(def.name)}</strong>
                  <span class="tag">${esc(RARITY_NAMES[def.rarity])} · ${esc(SLOT_NAMES[def.slot])}</span>
                </div>
                <div class="talent-desc">${esc(def.description)}</div>
                <div class="talent-stats">${esc(statText(effectiveEquipmentStats(def) as Record<string, number>))}${def.lifespan ? ` · 寿元 +${def.lifespan}` : ''}</div>
                <div class="row">
                  <button class="btn ${carried ? 'primary' : ''}" data-loadout-equip="${e.uid}">${carried ? '✓ 已携带' : '携带（下一局）'}</button>
                </div>
              </div>`;
          }).join('')}
        </div>
        <div class="row">
          <button class="btn" data-action="back">返回</button>
        </div>
      </div>`;

    root.querySelector('[data-action="back"]')?.addEventListener('click', () => {
      const saved = commit(meta);
      if (!saved.ok) {
        notice = saved.error ?? '保存失败，请重试。';
        render();
        return;
      }
      onExit();
    });
    root.querySelector('[data-action="clear-synth"]')?.addEventListener('click', () => {
      synthSelected = [];
      notice = '';
      render();
    });
    root.querySelector('[data-action="synthesize"]')?.addEventListener('click', () => {
      if (synthSelected.length !== 2) return;
      const a = meta.talents.find((t) => t.uid === synthSelected[0]);
      const b = meta.talents.find((t) => t.uid === synthSelected[1]);
      if (!a || !b) return;
      const check = checkSynthesis(a, b);
      if (!check.ok) return;
      const da = getTalentDef(a.defId);
      const db = getTalentDef(b.defId);
      const failureStardust = synthesisFailureStardust(a.stars);
      if (!window.confirm(`合成成功率 ${Math.round((check.rate ?? 0) * 100)}%。\n将消耗：${da?.name ?? a.defId}（★${a.stars}） + ${db?.name ?? b.defId}（★${b.stars}）\n失败结果：两颗天赋全部消失，获得 ${failureStardust} 星尘。\n确定合成？`)) return;
      try {
        const { inventory, result } = synthesizeTalents(meta.talents, a.uid, b.uid);
        const next: MetaProgress = {
          ...meta,
          talents: inventory,
          stardust: meta.stardust + result.stardustGained,
          loadout: { ...meta.loadout, talentUids: meta.loadout.talentUids.filter((u) => u !== a.uid && u !== b.uid) },
        };
        const saved = commit(next);
        if (!saved.ok) {
          notice = saved.error ?? '保存失败，请重试。';
          render();
          return;
        }
        meta = next;
        synthSelected = [];
        if (result.success && result.result) {
          const def = getTalentDef(result.result.defId);
          notice = `合成成功！获得 ${def?.name ?? ''}（★${result.result.stars}）。`;
        } else {
          notice = `合成失败，两颗天赋化为 ${result.stardustGained} 星尘。`;
        }
      } catch (err) {
        notice = err instanceof Error ? err.message : '合成失败';
      }
      render();
    });
    root.querySelector('[data-action="buy-talent"]')?.addEventListener('click', () => {
      const { meta: next, talent } = buyTalentWithStardust(meta, scope);
      if (!talent) { notice = '星尘不足'; render(); return; }
      const saved = commit(next);
      if (!saved.ok) { notice = saved.error ?? '保存失败，请重试。'; render(); return; }
      meta = next;
      const def = getTalentDef(talent.defId);
      notice = `兑换成功：${def?.name ?? '天赋'}（★1）。`;
      render();
    });
    root.querySelector('[data-action="buy-equipment"]')?.addEventListener('click', () => {
      const { meta: next, equipment } = buyEquipmentWithStardust(meta, scope);
      if (!equipment) { notice = '星尘不足'; render(); return; }
      const saved = commit(next);
      if (!saved.ok) { notice = saved.error ?? '保存失败，请重试。'; render(); return; }
      meta = next;
      const def = getEquipmentDef(equipment.defId);
      notice = `兑换成功：${def?.name ?? '装备'}。`;
      render();
    });
    root.querySelectorAll<HTMLElement>('[data-loadout-talent]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.dataset.loadoutTalent!;
        const next = toggleLoadoutTalent(meta, uid);
        if (next === meta) {
          notice = meta.loadout.talentUids.includes(uid) ? '' : '最多携带 3 个天赋';
        } else {
          const saved = commit(next);
          if (saved.ok) {
            meta = next;
            notice = '';
          } else {
            notice = saved.error ?? '保存失败，请重试。';
          }
        }
        render();
      });
    });
    root.querySelectorAll<HTMLElement>('[data-synth-pick]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.dataset.synthPick!;
        if (synthSelected.includes(uid)) {
          synthSelected = synthSelected.filter((u) => u !== uid);
        } else if (synthSelected.length >= 2) {
          notice = '最多选择两个天赋进行合成';
        } else {
          synthSelected = [...synthSelected, uid];
          notice = '';
        }
        render();
      });
    });
    root.querySelectorAll<HTMLElement>('[data-loadout-equip]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.dataset.loadoutEquip!;
        const next = setLoadoutEquipment(meta, meta.loadout.equipmentUid === uid ? undefined : uid);
        const saved = commit(next);
        if (saved.ok) meta = next;
        else notice = saved.error ?? '保存失败，请重试。';
        render();
      });
    });
  }

  render();
}
