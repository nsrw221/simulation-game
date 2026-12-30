/**
 * Pure DOM studio panel. It accepts only a sanitized view and callbacks;
 * it must not read world state, storage, or main-app modules.
 */
export type StudioPanelActionId = 'hire' | 'small' | 'large' | 'back';

export interface StudioPanelAction {
  id: StudioPanelActionId;
  label: string;
  cost: string;
  risk?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export interface StudioPanelLedgerItem {
  label: string;
  amount: number;
  due?: string;
  note?: string;
}

export interface StudioPanelStaff {
  name: string;
  wage: number;
  workload?: string;
  status?: string;
}

export interface StudioPanelView {
  personalCash: number;
  organizationVisibleCash: number;
  receivables: StudioPanelLedgerItem[];
  payables: StudioPanelLedgerItem[];
  staff: StudioPanelStaff[];
  briefs: string[];
  actions: StudioPanelAction[];
}

export interface StudioPanelHandlers {
  hire: () => void;
  small: () => void;
  large: () => void;
  back: () => void;
}

const ACTIONS: readonly StudioPanelActionId[] = ['hire', 'small', 'large', 'back'];
const DEFAULT_LABELS: Record<StudioPanelActionId, string> = {
  hire: '招募一名员工',
  small: '承接小单',
  large: '承接大单',
  back: '返回个人生活',
};

const PANEL_STYLE = `
.studio-panel{box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;word-break:break-word;color:#e6e2d8;background:#171d25;border:1px solid #2a3340;border-radius:12px;padding:16px;margin-bottom:16px}
.studio-panel *{box-sizing:border-box;min-width:0}
.studio-panel h2{font-size:1.15rem;margin:0 0 8px;color:#d8c39a}
.studio-panel h3{font-size:.95rem;margin:14px 0 6px;color:#d8c39a}
.studio-panel ul{margin:6px 0 0;padding-left:20px;line-height:1.6}
.studio-panel li{margin:2px 0}
.studio-panel .sp-balances,.studio-panel .sp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.studio-panel .sp-balance{background:#11161d;border-radius:8px;padding:8px 10px}
.studio-panel .sp-balance b{display:block;font-size:1.05rem;color:#d8c39a}
.studio-panel .sp-label{color:#8b929c;font-size:.8rem}
.studio-panel .sp-note{color:#9aa4b2;font-size:.85rem;line-height:1.6;margin:4px 0}
.studio-panel .sp-risk{color:#e39a9a;font-size:.85rem;line-height:1.6;margin:4px 0}
.studio-panel .sp-reason{color:#edc28b;font-size:.85rem;line-height:1.6;margin:4px 0}
.studio-panel .sp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.studio-panel .sp-action-card{display:flex;flex:1 1 150px;flex-direction:column;gap:4px;min-width:0;background:#11161d;border-radius:8px;padding:8px}
.studio-panel .sp-action{width:100%;min-width:0;text-align:left;padding:10px 12px;border-radius:8px;border:1px solid #3a4757;background:#222b36;color:#d5dae1;font:inherit;cursor:pointer}
.studio-panel .sp-action:disabled{opacity:.55;cursor:not-allowed}
.studio-panel .sp-action strong{display:block}
.studio-panel .sp-empty{color:#8b929c;font-size:.85rem;margin:4px 0}
@media (max-width: 520px){
  .studio-panel{padding:12px}
  .studio-panel .sp-actions{flex-direction:column}
  .studio-panel .sp-action-card{flex:1 1 auto;width:100%}
}
`;

function isActionId(id: string): id is StudioPanelActionId {
  return (ACTIONS as readonly string[]).includes(id);
}

function formatMoney(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value < 0 ? '-' : '';
  const [whole, fraction] = Math.abs(value).toString().split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}¥${grouped}${fraction ? `.${fraction}` : ''}`;
}

export function renderStudioPanel(
  view: StudioPanelView,
  handlers: StudioPanelHandlers,
  doc: Document = document,
): HTMLElement {
  const root = doc.createElement('section');
  root.className = 'studio-panel';
  root.setAttribute('data-studio-panel', '');

  const style = doc.createElement('style');
  style.setAttribute('data-studio-panel-style', '');
  style.textContent = PANEL_STYLE;
  root.appendChild(style);

  const add = (parent: Node, tag: string, className?: string, text?: string): HTMLElement => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  };

  const title = add(root, 'h2', undefined, '都市工作室');
  title.setAttribute('data-studio-title', '');

  const balances = add(root, 'div', 'sp-balances');
  const balance = (label: string, value: number, key: string) => {
    const card = add(balances, 'div', 'sp-balance');
    card.setAttribute('data-studio-balance', key);
    add(card, 'span', 'sp-label', label);
    add(card, 'b', undefined, formatMoney(value));
  };
  balance('个人余额', view.personalCash, 'personal');
  balance('组织可见余额', view.organizationVisibleCash, 'organization');

  const ledger = (heading: string, items: StudioPanelLedgerItem[], key: string) => {
    const section = add(root, 'div', 'sp-ledger');
    section.setAttribute('data-studio-ledger', key);
    add(section, 'h3', undefined, heading);
    const list = add(section, 'ul');
    list.setAttribute('data-studio-' + key, '');
    if (items.length === 0) {
      add(list, 'li', 'sp-empty', '暂无');
      return;
    }
    for (const item of items) {
      const row = add(list, 'li');
      add(row, 'strong', undefined, item.label);
      add(row, 'span', undefined, ` ${formatMoney(item.amount)}`);
      if (item.due) add(row, 'span', 'sp-label', ` · 到期：${item.due}`);
      if (item.note) add(row, 'span', 'sp-label', ` · ${item.note}`);
    }
  };
  ledger('应收', view.receivables, 'receivables');
  ledger('应付', view.payables, 'payables');

  const staffSection = add(root, 'div', 'sp-staff-section');
  add(staffSection, 'h3', undefined, '员工');
  const staffList = add(staffSection, 'ul');
  staffList.setAttribute('data-studio-staff', '');
  if (view.staff.length === 0) {
    add(staffList, 'li', 'sp-empty', '暂无员工');
  } else {
    for (const member of view.staff) {
      const row = add(staffList, 'li');
      add(row, 'strong', undefined, member.name);
      add(row, 'span', 'sp-label', ` · 工资 ${formatMoney(member.wage)}/月`);
      if (member.workload) add(row, 'span', 'sp-label', ` · ${member.workload}`);
      if (member.status) add(row, 'span', 'sp-label', ` · ${member.status}`);
    }
  }

  const briefsSection = add(root, 'div', 'sp-briefs-section');
  add(briefsSection, 'h3', undefined, '简报');
  const briefList = add(briefsSection, 'ul');
  briefList.setAttribute('data-studio-briefs', '');
  if (view.briefs.length === 0) {
    add(briefList, 'li', 'sp-empty', '暂无简报');
  } else {
    for (const brief of view.briefs) add(briefList, 'li', undefined, brief);
  }

  const guidance = add(root, 'div', 'sp-guidance');
  guidance.setAttribute('data-studio-guidance', '');
  for (const line of [
    '每次经营行动占用一个月；返回个人生活只切换视角，不推进时间。',
    '员工工资和月租按月结算（首期月租 100）；未付部分记为应付。',
    '订单可能延付或撤单；应收不等于已到账现金，个人资金不会自动补足组织缺口。',
  ]) add(guidance, 'p', 'sp-note', line);

  add(root, 'h3', undefined, '本月行动');
  const actionList = add(root, 'div', 'sp-actions');
  actionList.setAttribute('data-studio-actions', '');
  const validActions = Array.isArray(view.actions)
    ? view.actions.filter(action => action && isActionId(action.id))
    : [];
  if (validActions.length === 0) {
    add(actionList, 'p', 'sp-empty', '暂无可用行动');
  }
  for (const action of validActions) {
    const card = add(actionList, 'div', 'sp-action-card');
    const button = add(card, 'button', 'sp-action') as HTMLButtonElement;
    button.type = 'button';
    button.setAttribute('data-studio-action', action.id);
    const label = typeof action.label === 'string' && action.label.trim()
      ? action.label : DEFAULT_LABELS[action.id];
    const labelNode = add(button, 'strong', undefined, label);
    labelNode.setAttribute('data-studio-action-label', '');
    const disabled = action.disabled === true || !!action.disabledReason?.trim();
    button.disabled = disabled;
    if (!disabled) button.addEventListener('click', () => handlers[action.id]());
    if (typeof action.cost === 'string' && action.cost.trim()) {
      add(card, 'p', 'sp-note', `成本：${action.cost}`);
    }
    if (typeof action.risk === 'string' && action.risk.trim()) {
      add(card, 'p', 'sp-risk', `风险：${action.risk}`);
    }
    if (disabled) {
      add(card, 'p', 'sp-reason', `不可选：${action.disabledReason?.trim() || '当前不可选'}`);
    }
  }

  return root;
}
