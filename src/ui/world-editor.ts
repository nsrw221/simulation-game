import type { LoreEntry, RankStyle, WorldModule, WorldSnapshot } from '../core/types.js';
import { WORLD_CARD_FORMAT, WORLD_SCHEMA_VERSION } from '../core/types.js';
import {
  compileWorldModule,
  importWorldJson,
  newWorldId,
  restoreBuiltinScenario,
} from '../core/world-module.js';
import {
  clearCustomWorldList,
  loadCustomWorldList,
  saveCustomWorldList,
  type CustomWorldLoadResult,
} from '../core/world-store.js';
import {
  BUILTIN_WORLDS,
  getBuiltinWorld,
  withBuiltinScenarioExtensions,
} from '../scenarios/registry.js';

/** 自定义世界库视图；底层写入统一走版本信封与错误结果。 */
export function loadCustomWorlds(): WorldModule[] {
  return loadCustomWorldList(localStorage).worlds;
}

export function saveCustomWorlds(worlds: WorldModule[]) {
  return saveCustomWorldList(localStorage, worlds);
}

/** 解析时优先使用存档里的冻结快照；旧存档才回退到当前注册表。 */
export function resolveScenario(worldId: string, snapshot?: WorldSnapshot) {
  if (snapshot) {
    try {
      if (snapshot.source === 'card' && snapshot.module) {
        return withBuiltinScenarioExtensions(compileWorldModule(snapshot.module));
      }
      if (snapshot.source === 'builtin') {
        const builtin = getBuiltinWorld(snapshot.scenarioId);
        if (builtin) return withBuiltinScenarioExtensions(restoreBuiltinScenario(builtin.scenario, snapshot));
      }
    } catch {
      // 快照编译异常时保留启动降级；存档解码出的损坏快照会在读取阶段被拒绝。
    }
  }
  const builtin = getBuiltinWorld(worldId);
  if (builtin) return withBuiltinScenarioExtensions(builtin.scenario);
  const custom = loadCustomWorldList(localStorage).worlds.find((world) => world.id === worldId);
  if (custom) {
    try { return compileWorldModule(custom); } catch { /* 损坏卡不阻断内置世界 */ }
  }
  return getBuiltinWorld('cultivation')!.scenario;
}

const RANK_STYLE_OPTIONS: { value: RankStyle; label: string }[] = [
  { value: 'ancient', label: '古代时代 · 帝王谥号' },
  { value: 'cultivation', label: '修仙背景 · 道教仙神封号' },
  { value: 'fantasy', label: '西幻背景 · 传奇称号' },
  { value: 'modern', label: '现代背景 · 人生评级' },
];

function blankWorld(): WorldModule {
  return {
    format: WORLD_CARD_FORMAT,
    schemaVersion: WORLD_SCHEMA_VERSION,
    contentVersion: 1,
    id: newWorldId(),
    name: '新世界',
    description: '一个自定义的模拟世界',
    author: '',
    background: '这里是由你定义的世界观。AI 模式会将这段背景与世界书条目注入剧情生成。',
    realms: ['初入世界', '渐入佳境', '独当一面', '传奇'],
    attributes: [
      { key: 'health', label: '体力' },
      { key: 'spirit', label: '心力' },
      { key: 'comprehension', label: '能力' },
      { key: 'mindset', label: '意志' },
    ],
    playerName: '无名旅人',
    initialAge: 18,
    initialLifespan: 80,
    initialStats: { health: 70, spirit: 40, comprehension: 50, mindset: 50 },
    traits: ['初入世界'],
    rankStyle: 'modern',
    allowBreakthrough: false,
    lorebook: [
      {
        id: `lore-${Date.now().toString(36)}`,
        comment: '示例势力',
        keys: ['示例势力'],
        content: '这是世界书条目的示例，点击左侧编辑可替换为你的设定。',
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

function loadNotice(result: CustomWorldLoadResult): string {
  const parts: string[] = [];
  if (result.status === 'corrupted') {
    parts.push(result.error ?? '自定义世界存储损坏；内置世界不受影响，可重置损坏存档。');
  } else {
    if (result.warning) parts.push(result.warning);
    if (result.errors.length > 0) {
      parts.push(`已隔离 ${result.errors.length} 个不可用条目：${result.errors.slice(0, 3).join('；')}`);
    }
  }
  return parts.join(' ');
}

function usedWorldIds(worlds: readonly WorldModule[]): Set<string> {
  return new Set([...BUILTIN_WORLDS.map((entry) => entry.id), ...worlds.map((world) => world.id)]);
}

function freshId(): string {
  return newWorldId();
}

export function mountWorldManager(
  root: HTMLElement,
  initialActiveId: string,
  onExit: (activeWorldId: string) => void,
): void {
  let loaded = loadCustomWorldList(localStorage);
  let worlds = loaded.worlds;
  let activeId = getBuiltinWorld(initialActiveId) || worlds.some((world) => world.id === initialActiveId)
    ? initialActiveId : 'cultivation';
  let editing: WorldModule | null = null;
  let preview: WorldModule | null = null;
  let previewNote = '';
  let notice = loadNotice(loaded);

  function setActive(id: string): boolean {
    activeId = id;
    try {
      localStorage.setItem('simulation-game:active-world', id);
      return true;
    } catch {
      notice = '保存当前世界选择失败；本次仍可继续，但刷新后可能恢复旧选择。';
      return false;
    }
  }

  function persistWorlds(next: WorldModule[]): boolean {
    const saved = saveCustomWorldList(localStorage, next);
    if (!saved.ok) {
      notice = `保存自定义世界失败：${saved.error ?? '存储不可用'}`;
      return false;
    }
    worlds = next;
    loaded = { worlds: next, errors: [], status: 'ok', recovered: false };
    return true;
  }

  function render(): void {
    if (editing) {
      const w = editing;
      root.innerHTML = `
        <div class="wrap">
          <h1>编辑世界观</h1>
          <div class="sub">${escapeHtml(w.name)} · 协议 v${w.schemaVersion} · 内容 v${w.contentVersion}</div>
          ${notice ? `<div class="panel notice">${escapeHtml(notice)}</div>` : ''}
          <div class="panel">
            <label>世界名称</label>
            <input data-field="name" value="${escapeHtml(w.name)}" />
            <label>一句话简介</label>
            <input data-field="description" value="${escapeHtml(w.description)}" />
            <label>作者</label>
            <input data-field="author" value="${escapeHtml(w.author ?? '')}" />
            <label>常驻世界观背景（每次生成都会注入 AI）</label>
            <textarea data-field="background" rows="4">${escapeHtml(w.background)}</textarea>
            <label>成长阶段（用逗号分隔，至少 2 个；沿用 realms 字段以兼容旧卡）</label>
            <input data-field="realms" value="${escapeHtml(w.realms.join('，'))}" />
            <label>社会层级（可选，逗号分隔；留空则沿用成长阶段）</label>
            <input data-field="socialRanks" value="${escapeHtml((w.socialRanks ?? []).join('，'))}" />
            <label>属性定义（JSON 数组，3–4 项，key 为 health/spirit/comprehension/mindset）</label>
            <textarea data-field="attributesJson" rows="4">${escapeHtml(JSON.stringify(w.attributes ?? [], null, 2))}</textarea>
            <label>初始属性（JSON，键对应属性 key，数值 0–100）</label>
            <textarea data-field="initialStatsJson" rows="2">${escapeHtml(JSON.stringify(w.initialStats, null, 2))}</textarea>
            <label>结局评级体系</label>
            <select data-field="rankStyle">
              ${RANK_STYLE_OPTIONS.map((opt) => `<option value="${opt.value}" ${w.rankStyle === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
            </select>
            <label>寿命展示标签</label>
            <input data-field="lifespanLabel" value="${escapeHtml(w.lifespanLabel ?? '')}" placeholder="例如：寿元 / 人生 / 生命" />
            <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" data-field="allowBreakthrough" ${w.allowBreakthrough !== false ? 'checked' : ''} /> 允许通用突破流程（非修仙世界请关闭）</label>
            <label>世界铁律（JSON，可留空；格式同 worldRules）</label>
            <textarea data-field="worldRulesJson" rows="3">${escapeHtml(JSON.stringify(w.worldRules ?? {}, null, 2))}</textarea>
            <label>隐藏分支 / 条件结局（JSON，可留空；ending: immediate 表示条件达成即结局）</label>
            <textarea data-field="hiddenBranchesJson" rows="3">${escapeHtml(JSON.stringify(w.hiddenBranches ?? [], null, 2))}</textarea>
            <div class="grid-2">
              <div><label>主角名</label><input data-field="playerName" value="${escapeHtml(w.playerName)}" /></div>
              <div><label>性格标签（逗号分隔）</label><input data-field="traits" value="${escapeHtml(w.traits.join('，'))}" /></div>
              <div><label>初始年龄</label><input type="number" data-field="initialAge" value="${w.initialAge}" /></div>
              <div><label>初始寿命</label><input type="number" data-field="initialLifespan" value="${w.initialLifespan}" /></div>
            </div>
            <p class="sub" style="margin:8px 0 0">事件池、NPC 与完整协议字段通过导出 / 导入 JSON 编辑；本表单保存前会执行同一套严格校验。</p>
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
    } else if (preview) {
      const w = preview;
      root.innerHTML = `
        <div class="wrap">
          <h1>导入预览</h1>
          <div class="sub">${escapeHtml(w.name)} · 协议 v${w.schemaVersion} · 内容 v${w.contentVersion}</div>
          ${notice ? `<div class="panel notice">${escapeHtml(notice)}</div>` : ''}
          ${previewNote ? `<div class="panel notice">${escapeHtml(previewNote)}</div>` : ''}
          <div class="panel">
            <div class="meta"><strong>${escapeHtml(w.name)}</strong><span class="badge">${escapeHtml(w.id)}</span></div>
            <p class="sub">${escapeHtml(w.description)}</p>
            <p class="sub">作者：${escapeHtml(w.author || '未填写')} · 成长阶段：${escapeHtml(w.realms.join(' → '))}</p>
            <p class="sub">属性：${escapeHtml((w.attributes ?? []).map((attr) => `${attr.label}(${attr.key})`).join(' / '))}</p>
            <p class="sub">事件 ${w.eventPool.length} 个 · 世界书 ${w.lorebook.length} 条 · NPC ${w.npcs?.length ?? 0} 个 · 隐藏分支 ${w.hiddenBranches?.length ?? 0} 个</p>
            ${w.dependencies?.length ? `<p class="sub">依赖：${escapeHtml(w.dependencies.join('、'))}</p>` : ''}
            <p class="sub">初始属性：${escapeHtml(JSON.stringify(w.initialStats))} · 初始年龄 ${w.initialAge} / 寿命 ${w.initialLifespan}</p>
          </div>
          <div class="row">
            <button class="btn primary" data-action="import-confirm">确认导入</button>
            <button class="btn" data-action="import-edit">确认并编辑</button>
            <button class="btn" data-action="cancel-preview">取消</button>
          </div>
        </div>`;
    } else {
      const loadError = loaded.status === 'corrupted' || loaded.errors.length > 0;
      root.innerHTML = `
        <div class="wrap">
          <h1>世界观模块</h1>
          <div class="sub">选择剧本，或导入 / 编写自定义世界观与 SillyTavern 世界书</div>
          ${notice ? `<div class="panel notice">${escapeHtml(notice)}</div>` : ''}
          ${loadError ? `<div class="row">${loaded.status === 'corrupted' ? '<button class="btn danger" data-action="reset-storage">重置损坏的自定义世界存档</button>' : ''}</div>` : ''}
          <div class="mode-grid">
            ${BUILTIN_WORLDS.map((entry) => {
              const card = entry.card;
              const meta = card
                ? `协议 v${card.schemaVersion} · 内容 v${card.contentVersion} · ${card.lorebook.length} 条世界书 · ${card.eventPool.length} 个本地事件`
                : `${entry.scenario.eventPool.length} 个手写事件`;
              return `
                <div class="mode-card ${activeId === entry.id ? 'selected' : ''}">
                  <strong>📜 ${escapeHtml(entry.scenario.title)}（内置）</strong>
                  <span>${escapeHtml(entry.scenario.description)} · ${escapeHtml(meta)}</span>
                  <div class="row">
                    <button class="btn ${activeId === entry.id ? 'primary' : ''}" data-select="${escapeHtml(entry.id)}">${activeId === entry.id ? '✓ 当前使用' : '使用此世界'}</button>
                    ${card ? `<button class="btn" data-copy-builtin="${escapeHtml(entry.id)}">复制为自定义</button>` : ''}
                  </div>
                </div>`;
            }).join('')}
            ${worlds.map((w) => `
              <div class="mode-card ${activeId === w.id ? 'selected' : ''}">
                <strong>🌍 ${escapeHtml(w.name)}</strong>
                <span>${escapeHtml(w.description || '自定义世界')} · 协议 v${w.schemaVersion} · 内容 v${w.contentVersion} · ${RANK_STYLE_OPTIONS.find((o) => o.value === w.rankStyle)?.label ?? '自动检测'} · ${w.lorebook.length} 条世界书 · ${w.eventPool.length} 个本地事件</span>
                <div class="row">
                  <button class="btn ${activeId === w.id ? 'primary' : ''}" data-select="${escapeHtml(w.id)}">${activeId === w.id ? '✓ 当前使用' : '使用此世界'}</button>
                  <button class="btn" data-edit="${escapeHtml(w.id)}">编辑</button>
                  <button class="btn" data-copy="${escapeHtml(w.id)}">复制</button>
                  <button class="btn" data-export="${escapeHtml(w.id)}">导出</button>
                  <button class="btn danger" data-delete="${escapeHtml(w.id)}">删除</button>
                </div>
              </div>`).join('')}
          </div>
          <div class="row">
            <button class="btn primary" data-action="new">+ 新建世界观</button>
            <button class="btn" data-action="import">导入 JSON</button>
            <button class="btn" data-action="back">返回</button>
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
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-field]').forEach((el) => {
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
      if (key === 'attributesJson') {
        try {
          const parsed = el.value.trim() ? JSON.parse(el.value) : [];
          if (!Array.isArray(parsed)) throw new Error('attributes 必须是数组');
          w.attributes = parsed;
        } catch {
          throw new Error('属性定义 JSON 格式不正确');
        }
        return;
      }
      if (key === 'initialStatsJson') {
        try {
          const parsed = el.value.trim() ? JSON.parse(el.value) : {};
          if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error();
          w.initialStats = parsed;
        } catch {
          throw new Error('初始属性 JSON 格式不正确');
        }
        return;
      }
      if (key === 'allowBreakthrough') {
        w.allowBreakthrough = (el as HTMLInputElement).checked;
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
      } else if (key === 'author') {
        const value = el.value.trim();
        if (value) w.author = value;
        else delete w.author;
      } else if (key === 'lifespanLabel') {
        const value = el.value.trim();
        if (value) w.lifespanLabel = value;
        else delete w.lifespanLabel;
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

  function copyWorld(source: WorldModule): void {
    try {
      const copy = importWorldJson({
        ...structuredClone(source),
        id: freshId(),
        name: `${source.name}（副本）`,
        contentVersion: 1,
      });
      const next = [...worlds, copy];
      if (!persistWorlds(next)) { render(); return; }
      editing = structuredClone(copy);
      preview = null;
      notice = '已复制为新的自定义世界。';
    } catch (err) {
      notice = `复制失败：${err instanceof Error ? err.message : '格式错误'}`;
    }
    render();
  }

  function bindEvents(): void {
    root.querySelectorAll<HTMLElement>('[data-action="reset-storage"]').forEach((el) => {
      el.addEventListener('click', () => {
        const cleared = clearCustomWorldList(localStorage);
        if (!cleared.ok) {
          notice = `重置自定义世界存档失败：${cleared.error ?? '存储不可用'}`;
          render();
          return;
        }
        loaded = loadCustomWorldList(localStorage);
        worlds = loaded.worlds;
        if (activeId !== 'cultivation' && !getBuiltinWorld(activeId) && !worlds.some((world) => world.id === activeId)) {
          setActive('cultivation');
        }
        notice = '已清空损坏的自定义世界存档；内置世界仍可使用。';
        render();
      });
    });
    if (!editing) {
      root.querySelector('[data-action="back"]')?.addEventListener('click', () => onExit(activeId));
      root.querySelector('[data-action="new"]')?.addEventListener('click', () => {
        editing = blankWorld();
        preview = null;
        notice = '';
        render();
      });
      root.querySelector('[data-action="import"]')?.addEventListener('click', () => {
        const raw = window.prompt('请粘贴 SillyTavern 角色卡 / 世界书 JSON 文本：');
        if (!raw) return;
        try {
          const mod = importWorldJson(JSON.parse(raw));
          let candidate = mod;
          let note = '';
          const used = usedWorldIds(worlds);
          if (used.has(candidate.id)) {
            const oldId = candidate.id;
            candidate = { ...candidate, id: freshId() };
            note = `原世界 ID「${oldId}」已存在，预览将使用新 ID「${candidate.id}」。`;
          }
          const missingDependencies = (candidate.dependencies ?? []).filter((dependency) => !used.has(dependency));
          if (missingDependencies.length > 0) {
            throw new Error(`缺少依赖世界：${missingDependencies.join('、')}`);
          }
          preview = candidate;
          previewNote = note;
          notice = '';
          render();
        } catch (err) {
          notice = `导入失败：${err instanceof Error ? err.message : '格式不正确'}`;
          render();
        }
      });
      root.querySelector('[data-action="import-confirm"]')?.addEventListener('click', () => {
        if (!preview) return;
        const next = [...worlds, preview];
        if (!persistWorlds(next)) { render(); return; }
        notice = `已导入「${preview.name}」。`;
        preview = null;
        previewNote = '';
        render();
      });
      root.querySelector('[data-action="import-edit"]')?.addEventListener('click', () => {
        if (!preview) return;
        const next = [...worlds, preview];
        if (!persistWorlds(next)) { render(); return; }
        editing = structuredClone(preview);
        preview = null;
        previewNote = '';
        notice = `已导入「${editing.name}」，可继续编辑。`;
        render();
      });
      root.querySelector('[data-action="cancel-preview"]')?.addEventListener('click', () => {
        preview = null;
        previewNote = '';
        notice = '';
        render();
      });
      root.querySelectorAll<HTMLElement>('[data-select]').forEach((el) => {
        el.addEventListener('click', () => {
          setActive(el.dataset.select!);
          render();
        });
      });
      root.querySelectorAll<HTMLElement>('[data-edit]').forEach((el) => {
        el.addEventListener('click', () => {
          const found = worlds.find((world) => world.id === el.dataset.edit);
          if (found) { editing = structuredClone(found); notice = ''; render(); }
        });
      });
      root.querySelectorAll<HTMLElement>('[data-copy]').forEach((el) => {
        el.addEventListener('click', () => {
          const found = worlds.find((world) => world.id === el.dataset.copy);
          if (found) copyWorld(found);
        });
      });
      root.querySelectorAll<HTMLElement>('[data-copy-builtin]').forEach((el) => {
        el.addEventListener('click', () => {
          const entry = BUILTIN_WORLDS.find((item) => item.id === el.dataset.copyBuiltin);
          if (entry?.card) copyWorld(entry.card);
        });
      });
      root.querySelectorAll<HTMLElement>('[data-export]').forEach((el) => {
        el.addEventListener('click', () => {
          const found = worlds.find((world) => world.id === el.dataset.export);
          if (found) downloadJson(found);
        });
      });
      root.querySelectorAll<HTMLElement>('[data-delete]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.dataset.delete!;
          if (!window.confirm('确定删除这个自定义世界吗？进行中的对局会使用其冻结快照，不受影响。')) return;
          const next = worlds.filter((world) => world.id !== id);
          if (!persistWorlds(next)) { render(); return; }
          if (activeId === id) setActive('cultivation');
          notice = '已删除自定义世界。';
          render();
        });
      });
      return;
    }

    root.querySelector('[data-action="cancel-edit"]')?.addEventListener('click', () => {
      editing = null;
      notice = '';
      render();
    });
    root.querySelector('[data-action="save"]')?.addEventListener('click', () => {
      try { syncForm(); } catch (err) {
        notice = `保存失败：${err instanceof Error ? err.message : '表单格式不正确'}`;
        render();
        return;
      }
      if (!editing) return;
      const existing = worlds.find((world) => world.id === editing!.id);
      let candidate: WorldModule;
      try {
        candidate = importWorldJson({ ...editing, contentVersion: existing?.contentVersion ?? editing.contentVersion });
        if (existing && JSON.stringify(candidate) !== JSON.stringify(existing)) {
          candidate = importWorldJson({ ...candidate, contentVersion: existing.contentVersion + 1 });
        }
      } catch (err) {
        notice = `保存失败：${err instanceof Error ? err.message : '校验未通过'}`;
        render();
        return;
      }
      const next = existing
        ? worlds.map((world) => world.id === candidate.id ? candidate : world)
        : [...worlds, candidate];
      if (!persistWorlds(next)) { render(); return; }
      const activeSaved = setActive(candidate.id);
      editing = null;
      notice = activeSaved
        ? `世界观「${candidate.name}」已保存并启用。`
        : '世界观已保存，但当前世界选择写入失败；刷新后可能需要重新选择。';
      render();
    });
    root.querySelector('[data-action="export-editing"]')?.addEventListener('click', () => {
      try {
        syncForm();
        if (editing) {
          const canonical = importWorldJson(editing);
          downloadJson(canonical);
          notice = '已导出规范化 JSON。';
        }
      } catch (err) {
        notice = `导出失败：${err instanceof Error ? err.message : '格式不正确'}`;
      }
      render();
    });
    root.querySelector('[data-action="add-lore"]')?.addEventListener('click', () => {
      try { syncForm(); } catch (err) {
        notice = `添加失败：${err instanceof Error ? err.message : '表单格式不正确'}`;
        render();
        return;
      }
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
        try { syncForm(); } catch (err) {
          notice = `删除失败：${err instanceof Error ? err.message : '表单格式不正确'}`;
          render();
          return;
        }
        editing?.lorebook.splice(Number(el.dataset.delLore), 1);
        render();
      });
    });
  }

  render();
}
