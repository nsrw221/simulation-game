import { decodeOrganization, settleThrough, type Organization } from './organization.js';
import { sameJsonValue } from './save.js';

export const ORGANIZATION_ARCHIVE_VERSION = 1;

export type OrganizationArchiveTier = 'direct' | 'indirect' | 'background';

/** Sealed snapshot of a world-owned organization. It contains no player or world state. */
export interface OrganizationArchive {
  version: 1;
  runId: string;
  settledMonth: number;
  organization: Organization;
}

const TIERS: readonly OrganizationArchiveTier[] = ['direct', 'indirect', 'background'];

function nonnegative(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function validRunId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 240;
}

function exact(value: object, keys: string) {
  return Object.keys(value).sort().join(' ') === keys.split(' ').sort().join(' ');
}

/** Caller seals only at a real ending after the settled month. */
export function sealOrganizationArchive(
  organization: Organization,
  runId: string,
  settledMonth: number,
): OrganizationArchive {
  const decoded = decodeOrganization(organization);
  if (!decoded) throw new Error('Invalid organization');
  if (!validRunId(runId)) throw new Error('Invalid run');
  if (!nonnegative(settledMonth)) throw new Error('Invalid month');
  if (decoded.settledMonth !== settledMonth) throw new Error('Month mismatch');
  return {
    version: ORGANIZATION_ARCHIVE_VERSION,
    runId,
    settledMonth,
    organization: decoded,
  };
}

export function decodeOrganizationArchive(raw: unknown): OrganizationArchive | null {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (!exact(raw, 'version runId settledMonth organization')) return null;
    const value = raw as Partial<OrganizationArchive>;
    const runId = value.runId;
    const settledMonth = value.settledMonth;
    if (value.version !== ORGANIZATION_ARCHIVE_VERSION
      || !validRunId(runId)
      || !nonnegative(settledMonth)) return null;
    const organization = decodeOrganization(value.organization);
    if (!organization || organization.settledMonth !== settledMonth) return null;
    const decoded: OrganizationArchive = {
      version: ORGANIZATION_ARCHIVE_VERSION,
      runId,
      settledMonth,
      organization,
    };
    return sameJsonValue(raw, decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/** Continue a sealed organization without loading a player or world state. */
export function settleOrganizationArchive(
  archive: OrganizationArchive,
  target: number,
  tier: OrganizationArchiveTier = 'background',
  module?: { rules: string; advance: (org: Organization, target: number, tier: OrganizationArchiveTier) => Organization },
): OrganizationArchive {
  const start = decodeOrganizationArchive(archive);
  if (!start) throw new Error('Invalid archive');
  if (!TIERS.includes(tier)) throw new Error('Invalid tier');
  // Module-managed organizations may have recurring obligations. Never silently
  // downgrade them to a fixed-contract calculation when the module is absent.
  const { organization } = start;
  if (!nonnegative(target) || target < start.settledMonth || target-start.settledMonth > 12000) {
    throw new Error('Invalid month');
  }
  if ((module || organization.rules.startsWith('module:')) && module?.rules !== organization.rules) {
    throw new Error('Missing organization rules');
  }
  if (module) {
    const state = module.advance(structuredClone(organization),target,tier);
    if (state.rules !== organization.rules || state.id !== organization.id) throw new Error('Organization mismatch');
    return sealOrganizationArchive(state,start.runId,target);
  }
  const { state } = settleThrough(organization, target, tier);
  return {
    version: ORGANIZATION_ARCHIVE_VERSION,
    runId: start.runId,
    settledMonth: state.settledMonth,
    organization: state,
  };
}
