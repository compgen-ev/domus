/**
 * Looks up whether HumanLineage has a public profile for a Wikidata item.
 *
 * HumanLineage holds no IDs on Wikidata, so a link can only be shown after
 * asking its lookup API (https://humanlineage.org/en/developers#api), which
 * answers anonymous cross-origin GETs. Living persons are never public there
 * and answer like unknown ones.
 */

const LOOKUP_API = 'https://humanlineage.org/api/persons/by-identifier';
const MAX_CONCURRENT = 6;
const TIMEOUT_MS = 8000;

/** Settled lookups per QID; `undefined` means HumanLineage has no profile. */
const cache = new Map<string, Promise<string | undefined>>();

let active = 0;
const waiting: Array<() => void> = [];

async function withSlot<T>(task: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await task();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

/** The profile link, `undefined` for no profile; throws when there is no answer. */
async function lookup(qid: string): Promise<string | undefined> {
  const params = new URLSearchParams({ system: 'wikidata', localId: qid });
  const res = await fetch(`${LOOKUP_API}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`HumanLineage lookup failed: ${res.status}`);
  const { personId } = (await res.json()) as { personId?: unknown };
  if (typeof personId !== 'string' || !personId) return undefined;
  // HumanLineage asked for this form so it can tell visits from Domus apart.
  return `https://humanlineage.org/search?${new URLSearchParams({ hl: personId, source: 'domus' })}`;
}

/**
 * The HumanLineage profile link for a Wikidata item, or `undefined` when
 * there is none or the lookup failed. Answers are cached for the session;
 * failures are not, so a later call asks again.
 */
export function humanLineageLink(qid: string): Promise<string | undefined> {
  const cached = cache.get(qid);
  if (cached) return cached;
  const pending = withSlot(() => lookup(qid)).catch(() => {
    cache.delete(qid);
    return undefined;
  });
  cache.set(qid, pending);
  return pending;
}

/** Forgets all cached answers. For tests. */
export function clearHumanLineageCache(): void {
  cache.clear();
}
