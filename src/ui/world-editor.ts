import type { LoreEntry, RankStyle } from '../core/types.js';
import {
  compileWorldModule,
  importWorldJson,
  type WorldModule,
} from '../core/world-module.js';
import { cultivationScenario } from '../scenarios/cultivation.js';

const WORLDS_KEY = 'simulation-game:worlds:v1';

export function loadCustomWorlds(): WorldModule[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(WORLDS_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as WorldModule[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomWorlds(worlds: WorldModule[]): void {
  localStorage.setItem(WORLDS_KEY, JSON.stringify(worlds));
}

export function resolveScenario(worldId: string) {
  const custom = loadCustomWorlds().find((w) => w.id === worldId);
  return custom ? compileWorldModule(custom) : cultivationScenario;
}

const RANK_STYLE_OPTIONS: { value: RankStyle; label: string }[] = [
  { value: 'ancient', label: '古代时代 · 帝王谥号' },
  { value: 'cultivation', label: '修仙背景 · 道教仙神封号' },
  { value: 'fantasy', label: '西幻背景 · 传奇称号' },
  { value: 'modern', label: '现代背景 · 人生评级' },
];

function blankWorld(): WorldModule {
  return {
    version: 1,
    id: `world-${Date.now().toString(36)}`,
    name: '新世界',
    description: '一个自定义的模拟世界',
    background: '这里是由你定义的世界观。AI 模式会将这段背景与世界书条目注入剧情生成。',
    realms: ['凡人', '炼气', '筑基', '金丹', '元婴', '化神'],
    playerName: '无名旅人',
    initialAge: 16,
    initialLifespan: 80,
    initialStats: { health: 80, spirit: 30, comprehension: 50, mindset: 50 },
    traits: ['初入世界'],
    rankStyle: 'modern',
    lorebook: [
      {
        id: `lore-${Date.now().toString(36)}`,
        comment: '示例势力',
        keys: ['青云宗', '宗门'],
        content: '青云宗是此地正道魁首，门下弟子以剑修为主。',
        constant: false,
        enabled: true,
        order: 100,
      },
    ],
    eventPool: [],
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function mountWorldManager(
  root: HTMLElement,
  initialActiveId: string,
  onExit: (activeWorldId: string) => void,
): void {
  let worlds = loadCustomWorlds();
  let activeId = initialActiveId;
  let editing: WorldModule | null = null;
  let notice = '';

  function render(): void {
    if (!editing) {
      root.innerHTML = `
        <div class="wrap">
          <h1>世界观模块</h1>
          <div class="sub">选择剧本，或导入 / 编写自定义世界观与 SillyTavern 世界书</div>
          ${notice ? `<div class="panel notice">${notice}</div>` : ''}
          <div class="mode-grid">
            <div class="mode-card ${activeId === 'cultivation' ? 'selected' : ''}">
              <strong>📜 ${cultivationScenario.title}（内置）</strong>
              <span>${cultivationScenario.description} · ${cultivationScenario.eventPool.length} 个手写事件</span>
              <div class="row">
                <button class="btn ${activeId === 'cultivation' ? 'primary' : ''}" data-select="cultivation">${activeId === 'cultivation' ? '✓ 当前使用' : '使用此世界'}</button>
              </div>
            </div>
            ${worlds.map((w) => `
              <div class="mode-card ${activeId === w.id ? 'selected' : ''}">
                <strong>🌍 ${escapeHtml(w.name)}</strong>
                <span>${escapeHtml(w.description || '自定义世界')} · ${RANK_STYLE_OPTIONS.find((o) => o.value === w.rankStyle)?.label ?? '自动检测'} · ${w.lorebook.length} 条世界书 · ${w.eventPool.length} 个本地事件</span>
                <div class="row">
                  <button class="btn ${activeId === w.id ? 'primary' : ''}" data-select="${w.id}">${activeId === w.id ? '✓ 当前使用' : '使用此世界'}</button>
                  <button class="btn" data-edit="${w.id}">编辑</button>
                  <button class="btn" data-export="${w.id}">导出</button>
                  <button class="btn danger" data-delete="${w.id}">删除</button>
                </div>
              </div>`).join('')}
          </div>
          <div class="row">
            <button class="btn primary" data-action="new">+ 新建世界观</button>
            <button class="btn" data-action="import">导入 JSON</button>
            <button class="btn" data-action="back">返回</button>
          </div>
        </div>`;
    } else {
      const w = editing;
      root.innerHTML = `
        <div class="wrap">
          <h1>编辑世界观</h1>
          <div class="sub">${escapeHtml(w.name)}</div>
          <div class="panel">
            <label>世界名称</label>
            <input data-field="name" value="${escapeHtml(w.name)}" />
            <label>一句话简介</label>
            <input data-field="description" value="${escapeHtml(w.description)}" />
            <label>常驻世界观背景（每次生成都会注入 AI）</label>
            <textarea data-field="background" rows="4">${escapeHtml(w.background)}</textarea>
            <label>境界 / 成长阶段（用逗号分隔，至少 2 个）</label>
            <input data-field="realms" value="${escapeHtml(w.realms.join('，'))}" />
            <label>社会层级（可选，逗号分隔；留空则沿用成长阶段）</label>
            <input data-field="socialRanks" value="${escapeHtml((w.socialRanks ?? []).join('，'))}" />
            <label>结局评级体系</label>
            <select data-field="rankStyle">
              ${RANK_STYLE_OPTIONS.map((opt) => `<option value="${opt.value}" ${w.rankStyle === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
            </select>
            <label>世界铁律（JSON，可留空；格式同 worldRules）</label>
            <textarea data-field="worldRulesJson" rows="3">${escapeHtml(JSON.stringify(w.worldRules ?? {}, null, 2))}</textarea>
            <label>隐藏分支（JSON，可留空；格式同 hiddenBranches）</label>
            <textarea data-field="hiddenBranchesJson" rows="3">${escapeHtml(JSON.stringify(w.hiddenBranches ?? [], null, 2))}</textarea>
            <div class="grid-2">
              <div><label>主角名</label><input data-field="playerName" value="${escapeHtml(w.playerName)}" /></div>
              <div><label>性格标签（逗号分隔）</label><input data-field="traits" value="${escapeHtml(w.traits.join('，'))}" /></div>
              <div><label>初始年龄</label><input type="number" data-field="initialAge" value="${w.initialAge}" /></div>
              <div><label>初始寿元</label><input type="number" data-field="initialLifespan" value="${w.initialLifespan}" /></div>
            </div>
          </div>
          <div class="panel">
            <div class="meta"><strong>世界书条目（关键词触发 / 常驻）</strong><button class="btn" data-action="add-lore">+ 添加条目</button></div>
            ${w.lorebook.map((entry, i) => renderLoreEditor(entry, i)).join('') || '<p class="sub">暂无条目，AI 将仅依据常驻背景生成。</p>'}
          </div>
          <div class="row">
            <button class="btn primary" data-action="save">保存并使用</button>
            <button class="btn" data-action="export-editing">导出 JSON</button>
            <button class="btn" data-action="cancel-edit">取消</button>
          </div>
        </div>`;
    }
    bindEvents();
  }

  function renderLoreEditor(entry: LoreEntry, index: number): string {
    return `
      <div class="lore-card">
        <div class="meta">
          <input style="flex:1" data-lore="${index}" data-lfield="comment" placeholder="条目标题（仅自己可见）" value="${escapeHtml(entry.comment)}" />
          <label style="margin:0;display:flex;align-items:center;gap:4px"><input type="checkbox" style="width:auto" data-lore="${index}" data-lfield="constant" ${entry.constant ? 'checked' : ''} /> 常驻</label>
          <button class="btn danger" data-del-lore="${index}">删除</button>
        </div>
        <label>触发关键词（逗号分隔；支持 /正则/）</label>
        <input data-lore="${index}" data-lfield="keys" value="${escapeHtml(entry.keys.join('，'))}" />
        <label>插入内容（注入 AI 的世界设定）</label>
        <textarea data-lore="${index}" data-lfield="content" rows="3">${escapeHtml(entry.content)}</textarea>
        <label>优先级 Order（数字越大越优先保留）</label>
        <input type="number" data-lore="${index}" data-lfield="order" value="${entry.order}" />
      </div>`;
  }

  function syncForm(): void {
    if (!editing) return;
    const w = editing;
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-field]').forEach((el) => {
      const key = el.dataset.field!;
      if (key === 'worldRulesJson') {
        const raw = el.value.trim();
        try {
          const parsed = raw ? JSON.parse(raw) : undefined;
          if (parsed === undefined) delete w.worldRules;
          else w.worldRules = parsed;
        } catch {
          throw new Error('世界铁律 JSON 格式不正确');
        }
        return;
      }
      if (key === 'hiddenBranchesJson') {
        const raw = el.value.trim();
        try {
          const parsed = raw ? JSON.parse(raw) : undefined;
          if (parsed === undefined) delete w.hiddenBranches;
          else if (!Array.isArray(parsed)) throw new Error('hiddenBranches 必须是数组');
          else w.hiddenBranches = parsed;
        } catch (err) {
          throw new Error(err instanceof Error && err.message.includes('数组') ? err.message : '隐藏分支 JSON 格式不正确');
        }
        return;
      }
      if (key === 'realms' || key === 'traits' || key === 'socialRanks') {
        if (key === 'socialRanks') {
          const ranks = el.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
          if (ranks.length >= 2) w.socialRanks = ranks;
          else delete w.socialRanks;
          return;
        }
        w[key] = el.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      } else if (key === 'initialAge' || key === 'initialLifespan') {
        w[key] = Math.max(1, Number(el.value) || 1);
      } else if (key === 'rankStyle') {
        const value = el.value as RankStyle;
        if (RANK_STYLE_OPTIONS.some((o) => o.value === value)) w.rankStyle = value;
      } else {
        (w as unknown as Record<string, string>)[key] = el.value;
      }
    });
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-lore]').forEach((el) => {
      const index = Number(el.dataset.lore);
      const field = el.dataset.lfield as keyof LoreEntry;
      const entry = w.lorebook[index];
      if (!entry) return;
      if (field === 'keys') entry.keys = el.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      else if (field === 'constant') entry.constant = (el as HTMLInputElement).checked;
      else if (field === 'order') entry.order = Number(el.value) || 100;
      else (entry as unknown as Record<string, string>)[field] = el.value;
    });
  }

  function downloadJson(mod: WorldModule): void {
    const blob = new Blob([JSON.stringify(mod, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${mod.name}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function bindEvents(): void {
    if (!editing) {
      root.querySelector('[data-action="back"]')?.addEventListener('click', () => onExit(activeId));
      root.querySelector('[data-action="new"]')?.addEventListener('click', () => {
        editing = blankWorld();
        render();
      });
      root.querySelector('[data-action="import"]')?.addEventListener('click', () => {
        const raw = window.prompt('请粘贴 SillyTavern 角色卡 / 世界书 JSON 文本：');
        if (!raw) return;
        try {
          const mod = importWorldJson(JSON.parse(raw));
          worlds.push(mod);
          saveCustomWorlds(worlds);
          editing = mod;
          notice = `已导入「${mod.name}」，包含 ${mod.lorebook.length} 条世界书。`;
          render();
        } catch (err) {
          notice = `导入失败：${err instanceof Error ? err.message : '格式不正确'}`;
          render();
        }
      });
      root.querySelectorAll<HTMLElement>('[data-select]').forEach((el) => {
        el.addEventListener('click', () => {
          activeId = el.dataset.select!;
          localStorage.setItem('simulation-game:active-world', activeId);
          render();
        });
      });
      root.querySelectorAll<HTMLElement>('[data-edit]').forEach((el) => {
        el.addEventListener('click', () => {
          const found = worlds.find((w) => w.id === el.dataset.edit);
          if (found) { editing = structuredClone(found); render(); }
        });
      });
      root.querySelectorAll<HTMLElement>('[data-export]').forEach((el) => {
        el.addEventListener('click', () => {
          const found = worlds.find((w) => w.id === el.dataset.export);
          if (found) downloadJson(found);
        });
      });
      root.querySelectorAll<HTMLElement>('[data-delete]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.dataset.delete!;
          if (!window.confirm('确定删除这个自定义世界吗？')) return;
          worlds = worlds.filter((w) => w.id !== id);
          if (activeId === id) activeId = 'cultivation';
          saveCustomWorlds(worlds);
          render();
        });
      });
      return;
    }

    root.querySelector('[data-action="cancel-edit"]')?.addEventListener('click', () => {
      editing = null;
      render();
    });
    root.querySelector('[data-action="save"]')?.addEventListener('click', () => {
      try { syncForm(); } catch (err) {
        window.alert(err instanceof Error ? err.message : '表单格式不正确');
        return;
      }
      if (!editing) return;
      const idx = worlds.findIndex((w) => w.id === editing!.id);
      if (idx >= 0) worlds[idx] = editing;
      else worlds.push(editing);
      saveCustomWorlds(worlds);
      activeId = editing.id;
      localStorage.setItem('simulation-game:active-world', activeId);
      editing = null;
      notice = '世界观已保存并启用。';
      render();
    });
    root.querySelector('[data-action="export-editing"]')?.addEventListener('click', () => {
      try { syncForm(); } catch (err) {
        window.alert(err instanceof Error ? err.message : '表单格式不正确');
        return;
      }
      if (editing) downloadJson(editing);
    });
    root.querySelector('[data-action="add-lore"]')?.addEventListener('click', () => {
      syncForm();
      editing?.lorebook.push({
        id: `lore-${Date.now().toString(36)}`,
        comment: '',
        keys: [],
        content: '',
        constant: false,
        enabled: true,
        order: 100,
      });
      render();
    });
    root.querySelectorAll<HTMLElement>('[data-del-lore]').forEach((el) => {
      el.addEventListener('click', () => {
        syncForm();
        editing?.lorebook.splice(Number(el.dataset.delLore), 1);
        render();
      });
    });
  }

  render();
}
