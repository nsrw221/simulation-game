/** Internal world facts only. Never send this object or its ledger to a driver or UI. */
type RoleChange =
  | { kind: 'transfer'; actor: string; buyer: string }
  | { kind: 'leave' | 'revoke'; actor: string };
type Entry = {
  id: string; month: number; cause: string; delta: number;
  action: RoleChange | { kind: 'contribution'; actor: string } | { kind: 'payment'; party: string; remaining: number };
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

/** Used only inside a candidate transaction with a matching debit. */
export function receiveCapital(org: Organization, actor: string, amount: number): Organization {
  check(org);
  if (org.owner !== actor || !nonnegative(amount) || !amount || !nonnegative(org.cash + amount)) {
    throw new Error('Invalid contribution');
  }
  const next = structuredClone(org);
  next.cash += amount;
  record(next, actor, { kind: 'contribution', actor }, amount);
  return next;
}

function exact(obj: object, keys: string) {
  return Object.keys(obj).sort().join(' ') === keys.split(' ').sort().join(' ');
}

/** Structural validation for the independent fixed-obligation snapshot. */
export function decodeOrganization(raw: unknown): Organization | null {
  try {
    const o = raw as Organization;
    if (!exact(o, 'version rules id settledMonth owner workers authority cash resources contracts status history')
      || ![o.workers,o.authority,o.contracts,o.history].every(Array.isArray)
      || !o.resources || typeof o.resources !== 'object' || Array.isArray(o.resources)
      || !Object.keys(o.resources).every(validId)) return null;
    check(o);
    if (o.authority.some(a => !exact(a,'actor scope limit through'))
      || o.contracts.some(c => !exact(c,'id party direction due remaining'))) return null;
    const contracts = new Map(o.contracts.map(c => [c.id,c]));
    if (o.contracts.some(c => c.due <= o.settledMonth && c.remaining && c.direction === 'in')
      || (o.status === 'arrears') !== o.contracts.some(c => c.due <= o.settledMonth && c.remaining > 0)) return null;
    let balance = o.cash;
    let month = o.settledMonth;
    const remaining = new Map(o.contracts.map(c => [c.id,c.remaining]));
    for (let i = o.history.length - 1; i >= 0; i--) {
      const e = o.history[i];
      const a = e.action;
      if (!exact(e,'id month cause delta action') || !nonnegative(e.month) || e.month > month
        || e.id !== JSON.stringify([o.id,e.month,i]) || !Number.isSafeInteger(e.delta)
        || !validId(e.cause)) return null;
      month = e.month;
      balance -= e.delta;
      if (!nonnegative(balance)) return null;
      if (a.kind === 'payment') {
        const c = contracts.get(e.cause);
        if (!c || !exact(a,'kind party remaining') || c.party !== a.party || c.due > month
          || remaining.get(c.id) !== a.remaining || (c.direction === 'in' ? e.delta <= 0 : e.delta > 0)
          || !nonnegative(a.remaining + Math.abs(e.delta))) return null;
        remaining.set(c.id, a.remaining + Math.abs(e.delta));
      } else {
        if (e.cause !== a.actor || !exact(a,a.kind === 'transfer' ? 'kind actor buyer' : 'kind actor')) return null;
        if (a.kind === 'transfer' && (!validId(a.buyer) || a.buyer === a.actor)) return null;
        if (a.kind === 'contribution' ? e.delta <= 0
          : e.delta !== 0 || !['transfer','leave','revoke'].includes(a.kind)) return null;
      }
    }
    return structuredClone(o);
  } catch { return null; }
}
