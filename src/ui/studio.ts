import { loadGameResult, sameJsonValue } from '../core/save.js';
import type { KeyValueStorage, StorageWriteResult } from '../core/storage.js';
import { formatDate } from '../core/time.js';
import { getTalentDef } from '../core/talents.js';
import { canFoundStudio } from '../scenarios/studio-entry.js';
import { studioSlot, type StudioSnapshot } from '../scenarios/studio-save.js';
import { renderStudioPanel } from '../studio-panel.js';
import { canViewStudioPanel, studioPanelView } from '../studio-view.js';

type Operation = () => StorageWriteResult | Promise<StorageWriteResult>;

// Standalone route. No main session, meta callbacks or API driver are mounted.
export async function mountStudio(root: HTMLElement, storage: KeyValueStorage) {
  const doc = root.ownerDocument;
  const slot = studioSlot(storage);
  const source = () => loadGameResult(storage,'simulation-game:save:v1').value;
  let personal = false;
  let generation = 0;
  const page = doc.createElement('main');
  page.className = 'wrap studio-trial';
  root.replaceChildren(page);
  function add<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '', parent: HTMLElement = page) {
    const node = doc.createElement(tag);
    node.textContent = text;
    node.className = cls;
    parent.append(node);
    return node;
  }
  function button(id: string, text: string, click: () => void, parent = page) {
    const b = add('button',text,'btn',parent);
    b.type = 'button';
    b.dataset.trial = id;
    b.onclick = () => { if (root.contains(b)) click(); };
    return b;
  }
  function ending(s: StudioSnapshot) {
    add('h2','人生终局 · 工作室已封存');
    add('p',s.world.ending);
    const reward = s.rewards?.pendingRewards?.[0];
    if (!reward) {
      if (s.rewards?.claimedRunIds?.length) add('p','本局试验奖励已领取。');
      return;
    }
    add('p','选择 '+reward.pickCount+' 项试验奖励，仅保存在本局。');
    const chosen = new Set<string>();
    for (const id of reward.candidateIds) {
      const talent = getTalentDef(id)!;
      const row = add('label','','panel');
      const input = add('input','','',row);
      input.type = 'checkbox';
      input.style.width = 'auto';
      input.onchange = () => { if (input.checked) chosen.add(id); else chosen.delete(id); };
      row.append(talent.name+' · '+talent.description);
    }
    button('claim','领取试验奖励',()=>void update(()=>slot.claim(s,[...chosen])));
  }
  function start() {
    add('h1','都市工作室');
    add('p','试验槽独立保存一局。开局后可随时切回个人生活，时间和账单照常推进。正式存档和局外奖励保持原样。');
    const current = source();
    const eligible = current && canFoundStudio(current).ok && current.pending && !current.autoPlay
      && (current.timeUnit ?? 'month') === 'month' && current.characters[current.playerId].stats.health > 4;
    const found = add('section','','panel');
    add('h2','从当前人生创业','',found);
    add('p',eligible ? '复制当前进度，使用独立机会，出资 800，耗时一月、精力 4，当月付租 100。'
      : '需在本地都市人生按月手动游玩，完成独立准备，独立机会开放，资金至少 800 且精力充足。','sub',found);
    button('found','创办工作室',()=>void update(()=>{
      const latest = source();
      if (!latest || !sameJsonValue(current,latest)) return {ok:false,error:'来源进度已变，请重新确认。'};
      return slot.found(latest);
    }),found).disabled = !eligible;
    const direct = add('section','','panel');
    add('h2','以创始人开局','',direct);
    add('p','从个人积蓄 1,200 中出资 800，个人留存 400。每月租金 100，首月可独自接小单。','sub',direct);
    button('direct','直接经营',()=>void update(()=>slot.direct(Date.now() >>> 0)),direct).classList.add('primary');
  }
  function play(s: StudioSnapshot) {
    const {world} = s;
    const visible = canViewStudioPanel(s);
    const me = world.characters[world.playerId];
    add('p',formatDate(world.year,world.month)+' · 精力 '+me.stats.health+' · 个人现金 '+world.life!.cash,'meta');
    const recent = world.timeline.at(-1);
    if (recent) add('p','上回合 · '+(recent.outcome || recent.title),'panel');
    if (world.status === 'ended') return ending(s);
    if (world.autoPlay) {
      button('manual','切回手动',()=>void update(()=>slot.execute(s,{kind:'auto',enabled:false})));
      return;
    }
    if (!world.pending) {
      button('retry','重试恢复待选',()=>void update());
      return;
    }
    const nav = add('div','','row');
    if (visible) {
      button('studio','工作室',()=>{personal=false; void update();},nav).disabled = !personal;
      button('life','个人生活',()=>{personal=true; void update();},nav).disabled = personal;
      const view = studioPanelView(s);
      if (!personal) {
        const current = generation;
        const manage = (action:'hire'|'small'|'large') => {
          if (current === generation) void update(()=>slot.manage(s,action));
        };
        page.append(renderStudioPanel(view,{
          hire:()=>manage('hire'), small:()=>manage('small'), large:()=>manage('large'),
          back:()=>{if (generation===current) {personal=true; void update();}},
        },doc));
        return;
      }
      add('p','组织现金 '+view.organizationVisibleCash+' · '+view.payables.length+' 笔应付。个人行动期间工作室继续结算。','sub');
      for (const line of view.briefs.slice(2)) add('p',line,'panel');
    }
    add('h2',world.pending.title);
    add('p',world.pending.narration);
    const list = add('div','','choices');
    for (const choice of world.pending.choices) {
      button(choice.id,choice.label,()=>void update(()=>slot.execute(s,{kind:'choose',id:choice.id})),list).className='choice';
    }
    if (world.life?.work === 'normal') {
      const form = add('form','','panel');
      const input = add('input','','',form);
      input.placeholder = '想做点别的？写下你的行动';
      input.setAttribute('aria-label','自由行动');
      const submit = add('button','提交行动','btn',form);
      submit.type = 'submit';
      form.onsubmit = event=>{
        event.preventDefault();
        const text = input.value.trim();
        if (text && page.contains(form)) void update(()=>slot.execute(s,{kind:'action',text}));
      };
    }
  }
  async function update(operation?: Operation) {
    generation++;
    page.replaceChildren();
    add('p','正在恢复本月进度…').setAttribute('role','status');
    let error = '';
    try {
      if (operation) {
        const result = await operation();
        if (!result.ok) error = result.error ?? '行动失败';
      }
      let read = slot.load();
      const recovered = read.recovered;
      const current = read.value;
      if (current?.world.status==='playing' && !current.world.pending && !current.world.autoPlay) {
        const result = await slot.execute(current,{kind:'resume'});
        if (!result.ok) error = result.error ?? '恢复失败';
        read = slot.load();
      }
      page.replaceChildren();
      const nav = add('div','','meta');
      add('strong','都市经营 · 隔离试验', '',nav);
      add('a','返回正式游戏','',nav).href = './';
      if (error) add('p',error,'panel').setAttribute('role','alert');
      if (recovered || read.recovered) add('p','已从试验备份恢复，请核对进度。','panel');
      if (read.status==='empty') start();
      else if (read.value) play(read.value);
      else add('p',read.status==='unsupported'?'试验档版本不支持，已保留。':'试验档损坏或读取失败，已保留原档。','panel');
    } catch {
      page.replaceChildren();
      add('p','无法读取试验进度，请重试。');
      button('retry','重试',()=>void update());
    }
  }
  await update();
}
