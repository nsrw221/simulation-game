/** Internal world facts only. Never send this object or its ledger to a driver or UI. */
type RoleChange =
  | { kind: 'transfer'; actor: string; buyer: string }
  | { kind: 'leave' | 'revoke'; actor: string };
type Entry = {
  id: string; month: number; cause: string; delta: number;
  action: RoleChange | { kind: 'payment'; party: string; remaining: number };
};
type Obligation = {
  id: string; party: string; direction: 'in' | 'out'; due: number; remaining: number;
};
export interface Organization {
  version: 1;
  rules: string;
  id: string;
  settledMonth: number;
  owner: string;
  workers: string[];
  authority: { actor: string; scope: string; limit: number; through: number }[];
  cash: number;
  resources: Record<string, number>;
  contracts: Obligation[];
  status: 'active' | 'arrears';
  history: Entry[];
}

function nonnegative(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}

function validId(id: string) {
  return typeof id === 'string' && id.trim().length > 0;
}

// Preconditions for in-memory transitions. External save decoding belongs to the storage adapter.
function check(org: Organization) {
  const ids = org.contracts.map(c => c.id);
  if (org.version !== 1 || ![org.id, org.owner, org.rules, ...org.workers, ...ids].every(validId)
    || ![org.settledMonth, org.cash, ...Object.values(org.resources)].every(nonnegative)
    || !['active','arrears'].includes(org.status)
    || new Set(org.workers).size !== org.workers.length || new Set(ids).size !== ids.length
    || org.authority.some(a => !validId(a.actor) || !validId(a.scope) || !nonnegative(a.limit) || !nonnegative(a.through))
    || org.contracts.some(c => !nonnegative(c.remaining) || !nonnegative(c.due)
      || !validId(c.party) || !['in','out'].includes(c.direction))) throw new Error('Invalid organization');
}

/** Eligibility for one proposed task next month. Reserve expenditures separately at commit. */
export function canOperate(org: Organization, actor: string, scope: string, amount: number) {
  return nonnegative(amount) && org.authority.some(a => a.actor === actor && a.scope === scope
    && a.through > org.settledMonth && amount <= a.limit);
}

function record(org: Organization, cause: string, action: Entry['action'], delta = 0) {
  const id = JSON.stringify([org.id, org.settledMonth, org.history.length]);
  org.history.push({ id, month: org.settledMonth, cause, action: structuredClone(action), delta });
}

/** Apply an already authorized world fact. No money changes hands in this operation. */
export function changeRole(org: Organization, action: RoleChange): Organization {
  check(org);
  const next = structuredClone(org);
  const { actor, kind } = action;
  if (kind === 'transfer') {
    if (actor !== org.owner || !validId(action.buyer) || action.buyer === actor) throw new Error('Invalid transfer');
    next.owner = action.buyer;
  } else if (kind === 'leave') {
    if (!org.workers.includes(actor)) throw new Error('Not employed');
    next.workers = org.workers.filter(w => w !== actor);
  } else if (kind !== 'revoke' || !org.authority.some(a => a.actor === actor)) {
    throw new Error('Unknown mandate');
  }
  if (kind !== 'leave') next.authority = org.authority.filter(a => a.actor !== actor).map(a => ({ ...a }));
  record(next, actor, action);
  return next;
}

/** Fixed external obligations only. An incoming amount is a confirmed receipt, never a quote.
 * Array order is the frozen priority for payments with the same deadline.
 * Background skips idle periods without changing facts. The caller supplies the last completed world month.
 */
export function settleThrough(org: Organization, target: number, tier: 'direct' | 'indirect' | 'background') {
  check(org);
  if (!nonnegative(target) || target < org.settledMonth || target - org.settledMonth > 12000) throw new Error('Invalid month');
  const state = structuredClone(org);
  const summary = { paid: 0, received: 0 };
  const monthly: { month: number; cash: number }[] = [];
  const ordered = [...state.contracts].sort((a,b) => a.due - b.due);
  while (state.settledMonth < target) {
    // In this fixed-contract slice only new due dates can change an idle ledger.
    // An overdue payable can also be serviced immediately if funds were added.
    const current = state.settledMonth;
    const immediate = tier !== 'background' || ordered.some(c => c.remaining > 0
      && c.due <= current && (c.direction === 'in' || state.cash > 0));
    const due = ordered.find(c => c.remaining > 0 && c.due > current);
    state.settledMonth = immediate ? current + 1 : Math.min(target, due?.due ?? target);
    for (const direction of ['in','out'] as const) {
      for (const c of ordered) {
        if (c.direction !== direction || c.due > state.settledMonth || !c.remaining) continue;
        const incoming = direction === 'in';
        const amount = incoming ? c.remaining : Math.min(c.remaining, state.cash);
        if (!amount && c.due < state.settledMonth) continue;
        const delta = incoming || amount === 0 ? amount : -amount;
        c.remaining -= amount;
        state.cash += delta;
        const field = incoming ? 'received' : 'paid';
        summary[field] += amount;
        if (!nonnegative(state.cash) || !nonnegative(summary[field])) throw new Error('Amount overflow');
        record(state, c.id, { kind: 'payment', party: c.party, remaining: c.remaining }, delta);
      }
    }
    state.status = ordered.some(c => c.direction === 'out' && c.due <= state.settledMonth && c.remaining)
      ? 'arrears' : 'active';
    if (tier === 'direct') monthly.push({ month: state.settledMonth, cash: state.cash });
  }
  return { state, summary, monthly };
}
