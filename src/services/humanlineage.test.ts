import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { humanLineageLink, clearHumanLineageCache } from './humanlineage';

describe('humanLineageLink', () => {
  beforeEach(() => clearHumanLineageCache());
  afterEach(() => vi.unstubAllGlobals());

  function stubFetch(impl: (url: string) => Promise<Response>) {
    const fetchMock = vi.fn(impl);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('returns the Domus-tagged profile link when a profile exists', async () => {
    const fetchMock = stubFetch(async () => new Response(JSON.stringify({ personId: 'HL63V7697C7Y' })));
    await expect(humanLineageLink('Q7186')).resolves.toBe(
      'https://humanlineage.org/search?hl=HL63V7697C7Y&source=domus',
    );
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://humanlineage.org/api/persons/by-identifier');
    expect(url.searchParams.get('system')).toBe('wikidata');
    expect(url.searchParams.get('localId')).toBe('Q7186');
  });

  it('returns undefined for 404 and caches that answer', async () => {
    const fetchMock = stubFetch(async () => new Response('{"error":"Not found"}', { status: 404 }));
    await expect(humanLineageLink('Q1')).resolves.toBeUndefined();
    await expect(humanLineageLink('Q1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caches found profiles and shares a pending lookup', async () => {
    const fetchMock = stubFetch(async () => new Response(JSON.stringify({ personId: 'HLX' })));
    const [a, b] = await Promise.all([humanLineageLink('Q2'), humanLineageLink('Q2')]);
    expect(a).toBe(b);
    await humanLineageLink('Q2');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a server error', async () => new Response('', { status: 503 })],
  ])('returns undefined on %s and asks again next time', async (_name, failure) => {
    const fetchMock = stubFetch(failure);
    await expect(humanLineageLink('Q3')).resolves.toBeUndefined();
    await humanLineageLink('Q3');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('runs at most six lookups at once', async () => {
    let active = 0;
    let peak = 0;
    stubFetch(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return new Response('', { status: 404 });
    });
    await Promise.all(Array.from({ length: 15 }, (_, i) => humanLineageLink(`Q${100 + i}`)));
    expect(peak).toBe(6);
  });
});
