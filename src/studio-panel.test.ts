import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderStudioPanel, type StudioPanelView } from './studio-panel.js';

function makeView(): StudioPanelView {
  return {
    personalCash: 400,
    organizationVisibleCash: 800,
    receivables: [{ label: '小单回款', amount: 400, due: '本月', note: '已交付待收' }],
    payables: [
      { label: '员工工资', amount: 300, due: '本月' },
      { label: '月租', amount: 100, due: '下月' },
    ],
    staff: [{ name: '小林', wage: 300, workload: '本月 1/1 工时', status: '在岗' }],
    briefs: ['订单已交付，回款待确认。', '本月固定支出 400 元。'],
    actions: [
      {
        id: 'hire', label: '招募一名员工', cost: '工资 300/月 · 占用一个月',
        risk: '员工可能因欠薪离职',
      },
      {
        id: 'small', label: '承接小单', cost: '耗材 100 · 月租 100 · 占用一个月',
        risk: '客户可能延付，回款不等于到账',
      },
      {
        id: 'large', label: '承接大单', cost: '耗材 250 · 工资 300 · 月租 100 · 占用一个月',
        risk: '次月回款，可能延付或撤单', disabled: true, disabledReason: '组织现金不足，缺 250',
      },
      { id: 'back', label: '返回个人生活', cost: '仅切换视角，不推进时间' },
    ],
  };
}

function setup() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  return { dom, doc: dom.window.document };
}

test('[工作室面板] 渲染余额、应收应付、员工、简报、风险与不可选理由，回调只触发可选行动', () => {
  const { doc } = setup();
  const view = makeView();
  const snapshot = structuredClone(view);
  const calls: string[] = [];
  const root = renderStudioPanel(view, {
    hire: () => calls.push('hire'),
    small: () => calls.push('small'),
    large: () => calls.push('large'),
    back: () => calls.push('back'),
  }, doc);
  doc.body.appendChild(root);

  assert.equal(root.getAttribute('data-studio-panel'), '');
  assert.equal(root.querySelector('[data-studio-balance="personal"]')?.textContent, '个人余额¥400');
  assert.equal(root.querySelector('[data-studio-balance="organization"]')?.textContent, '组织可见余额¥800');
  const text = root.textContent ?? '';
  for (const expected of [
    '小单回款', '员工工资', '月租', '小林', '工资 ¥300/月', '本月 1/1 工时',
    '订单已交付，回款待确认。', '成本：', '风险：', '不可选：组织现金不足，缺 250',
    '占用一个月', '员工工资和月租按月结算', '延付或撤单', '个人资金不会自动补足组织缺口',
  ]) assert.ok(text.includes(expected), `面板应显示 ${expected}`);
  assert.match(root.querySelector('[data-studio-guidance]')?.textContent ?? '', /返回个人生活只切换视角/);

  const button = (id: string) => root.querySelector<HTMLButtonElement>(`[data-studio-action="${id}"]`)!;
  assert.equal(button('hire').disabled, false);
  assert.equal(button('small').disabled, false);
  assert.equal(button('large').disabled, true);
  assert.equal(button('back').disabled, false);
  button('hire').click();
  button('small').click();
  button('large').click();
  button('back').click();
  assert.deepEqual(calls, ['hire', 'small', 'back']);
  assert.deepEqual(view, snapshot, '渲染不改动视图数据');

  const enabledLarge = makeView();
  enabledLarge.actions = enabledLarge.actions.map(action => (
    action.id === 'large' ? { ...action, disabled: false, disabledReason: undefined } : action
  ));
  const rootWithLarge = renderStudioPanel(enabledLarge, {
    hire: () => calls.push('hire'),
    small: () => calls.push('small'),
    large: () => calls.push('large'),
    back: () => calls.push('back'),
  }, doc);
  rootWithLarge.querySelector<HTMLButtonElement>('[data-studio-action="large"]')!.click();
  assert.deepEqual(calls, ['hire', 'small', 'back', 'large']);
});

test('[工作室面板] 视图文本只通过 textContent 输出，不注入 HTML；空列表有稳定提示', () => {
  const { doc } = setup();
  const view = makeView();
  const payload = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
  view.staff = [{ name: payload, wage: 300, workload: payload, status: payload }];
  view.briefs = [payload];
  view.receivables = [];
  view.payables = [];
  view.actions = [{ ...view.actions[0], label: payload, cost: payload, risk: payload }];
  const root = renderStudioPanel(view, {
    hire: () => undefined, small: () => undefined, large: () => undefined, back: () => undefined,
  }, doc);
  doc.body.appendChild(root);

  assert.equal(root.querySelectorAll('img,script').length, 0);
  assert.ok((root.textContent ?? '').includes(payload));
  assert.match(root.querySelector('[data-studio-receivables]')?.textContent ?? '', /暂无/);
  assert.match(root.querySelector('[data-studio-payables]')?.textContent ?? '', /暂无/);
});

test('[工作室面板] 内嵌窄屏样式与自动换行布局，不依赖主界面样式', () => {
  const { doc } = setup();
  const root = renderStudioPanel(makeView(), {
    hire: () => undefined, small: () => undefined, large: () => undefined, back: () => undefined,
  }, doc);
  const style = root.querySelector('style')?.textContent ?? '';
  assert.match(style, /@media \(max-width: 520px\)/);
  assert.match(style, /flex-wrap:\s*wrap/);
  assert.match(style, /minmax\(150px,\s*1fr\)/);
  assert.match(style, /overflow-wrap:\s*anywhere/);
  assert.ok(root.querySelector('[data-studio-actions]'));
  assert.ok(root.querySelector('[data-studio-staff]'));
  assert.ok(root.querySelector('[data-studio-briefs]'));
});
