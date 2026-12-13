import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { lastValueFrom, Observable, of, throwError } from 'rxjs';
import { toArray } from 'rxjs/operators';
import { describe, expect, it, vi } from 'vitest';
import { ODataApi } from '../../api';
import { ODataInMemoryCache } from '../../cache/memory';
import { Person, TRIPPIN_NAMESPACE, TripPinConfig } from '../../trippin.config';
import { FetchPolicy } from '../../types';
import { ODataRequest } from '../request';

const ROOT = 'http://paging.test/';
const PAGE_SIZE = 2;
const PEOPLE = ['u1', 'u2', 'u3', 'u4', 'u5'].map((UserName) => ({ UserName }));

function respond(req: ODataRequest<any>) {
  const params = req.params;
  const skip = Number(params.get('$skip') ?? 0);
  const top = params.has('$top') ? Number(params.get('$top')) : Infinity;
  const value = PEOPLE.slice(skip, skip + Math.min(PAGE_SIZE, top));
  const next = skip + value.length;
  const body: { [name: string]: any } = { value };
  if (next < PEOPLE.length && top > value.length) {
    const topParam = top !== Infinity ? `$top=${top - value.length}&` : '';
    body['@odata.nextLink'] = `${ROOT}${req.path}?${topParam}$skip=${next}`;
  }
  return new HttpResponse({
    body,
    status: 200,
    url: req.urlWithParams,
    headers: new HttpHeaders({
      'Content-Type': 'application/json;odata.metadata=minimal;odata.streaming=true',
      'OData-Version': '4.0',
    }),
  });
}

function setup(
  {
    fetchPolicy,
    errorHandler,
  }: {
    fetchPolicy?: FetchPolicy;
    errorHandler?: (error: any, caught: Observable<any>) => Observable<never>;
  } = {},
  config: { [name: string]: any } = { serviceRootUrl: ROOT },
) {
  const requests: string[] = [];
  const api = new ODataApi({
    ...config,
    serviceRootUrl: ROOT,
    cache: new ODataInMemoryCache(),
    errorHandler,
    options: { ...config['options'], fetchPolicy },
  });
  api.configure();
  api.requester = (req: ODataRequest<any>) => {
    requests.push(req.pathWithParams);
    return of(respond(req));
  };
  return { api, requests };
}

const emissions = <T>(obs$: Observable<T>) => lastValueFrom(obs$.pipe(toArray()));
const names = ({ entities }: { entities: any[] }) => entities.map((e) => e.UserName);
const ALL = PEOPLE.map((p) => p.UserName);

describe('fetchPages', () => {
  describe('fetchAll', () => {
    it('should emit the cached and the network result once each with cache-and-network', async () => {
      const { api, requests } = setup();
      const people = api.entitySet<any>('People');
      await emissions(people.fetchAll({ fetchPolicy: 'network-only' }));
      expect(requests.length).toBe(3);

      requests.length = 0;
      const results = await emissions(people.fetchAll({ fetchPolicy: 'cache-and-network' }));
      expect(results.length).toBe(2);
      expect(names(results[0])).toEqual(ALL);
      expect(names(results[1])).toEqual(ALL);
      expect(requests).toEqual(['People', 'People?$skip=2', 'People?$skip=4']);
    });

    it('should emit only the network result with cache-and-network and a cold cache', async () => {
      const errorHandler = vi.fn((error: any) => throwError(() => error));
      const { api, requests } = setup({ errorHandler });
      const results = await emissions(
        api.entitySet<any>('People').fetchAll({ fetchPolicy: 'cache-and-network' }),
      );
      expect(results.length).toBe(1);
      expect(names(results[0])).toEqual(ALL);
      expect(requests.length).toBe(3);
      expect(errorHandler).not.toHaveBeenCalled();
    });

    it('should emit only the network result with cache-and-network and a partial cache', async () => {
      const errorHandler = vi.fn((error: any) => throwError(() => error));
      const { api, requests } = setup({ errorHandler });
      const people = api.entitySet<any>('People');
      await emissions(people.fetch({ fetchPolicy: 'network-only' }));

      requests.length = 0;
      const results = await emissions(people.fetchAll({ fetchPolicy: 'cache-and-network' }));
      expect(results.length).toBe(1);
      expect(names(results[0])).toEqual(ALL);
      expect(requests.length).toBe(3);
      expect(errorHandler).not.toHaveBeenCalled();
    });

    it('should use the api fetch policy when the call has none', async () => {
      const { api, requests } = setup({ fetchPolicy: 'cache-and-network' });
      const people = api.entitySet<any>('People');
      expect((await emissions(people.fetchAll())).length).toBe(1);

      requests.length = 0;
      const results = await emissions(people.fetchAll());
      expect(results.length).toBe(2);
      expect(names(results[1])).toEqual(ALL);
      expect(requests.length).toBe(3);
    });

    it('should not request the server with cache-first and a warm cache', async () => {
      const { api, requests } = setup();
      const people = api.entitySet<any>('People');
      const first = await emissions(people.fetchAll({ fetchPolicy: 'cache-first' }));
      expect(requests.length).toBe(3);

      requests.length = 0;
      const second = await emissions(people.fetchAll({ fetchPolicy: 'cache-first' }));
      expect(requests.length).toBe(0);
      expect(second.length).toBe(1);
      expect(names(second[0])).toEqual(names(first[0]));
    });

    it('should emit once with cache-only and a warm cache', async () => {
      const { api, requests } = setup();
      const people = api.entitySet<any>('People');
      await emissions(people.fetchAll({ fetchPolicy: 'network-only' }));

      requests.length = 0;
      const results = await emissions(people.fetchAll({ fetchPolicy: 'cache-only' }));
      expect(results.length).toBe(1);
      expect(names(results[0])).toEqual(ALL);
      expect(requests.length).toBe(0);
    });

    it('should fail with cache-only and a partial cache', async () => {
      const errorHandler = vi.fn((error: any) => throwError(() => error));
      const { api } = setup({ errorHandler });
      const people = api.entitySet<any>('People');
      await emissions(people.fetch({ fetchPolicy: 'network-only' }));

      const error = await emissions(people.fetchAll({ fetchPolicy: 'cache-only' })).catch((e) => e);
      expect(api.isCacheMiss(error)).toBe(true);
      expect(errorHandler).toHaveBeenCalledTimes(1);
    });

    it('should follow a composite skiptoken through every page', async () => {
      const { api } = setup();
      const tokens: (string | null)[] = [];
      const links = [
        "EventUsers?$skiptoken=EventId-1,UserId-'u%2C2'",
        'EventUsers?$skiptoken=EventId-2,UserId-%27u%263%27',
      ];
      api.requester = (req: ODataRequest<any>) => {
        tokens.push(req.params.get('$skiptoken'));
        const next = links[tokens.length - 1];
        const body: { [name: string]: any } = { value: [{ UserName: `u${tokens.length}` }] };
        if (next) body['@odata.nextLink'] = `${ROOT}${next}`;
        return of(new HttpResponse({ body, status: 200 }));
      };
      const results = await emissions(api.entitySet<any>('EventUsers').fetchAll());
      expect(tokens).toEqual([null, "EventId-1,UserId-'u,2'", "EventId-2,UserId-'u&3'"]);
      expect(names(results[0])).toEqual(['u1', 'u2', 'u3']);
    });

    it('should page through a navigation property with cache-and-network', async () => {
      const { api, requests } = setup();
      const friends = api
        .entitySet<any>('People')
        .entity('russell')
        .navigationProperty<any>('Friends');
      await emissions(friends.fetchAll({ fetchPolicy: 'network-only' }));

      requests.length = 0;
      const results = await emissions(friends.fetchAll({ fetchPolicy: 'cache-and-network' }));
      expect(results.length).toBe(2);
      expect(names(results[0])).toEqual(ALL);
      expect(names(results[1])).toEqual(ALL);
      expect(requests).toEqual([
        "People('russell')/Friends",
        "People('russell')/Friends?$skip=2",
        "People('russell')/Friends?$skip=4",
      ]);
    });
  });

  describe('fetchMany', () => {
    it('should emit the cached and the network result once each with cache-and-network', async () => {
      const { api, requests } = setup();
      const people = api.entitySet<any>('People');
      await emissions(people.fetchMany(3, { fetchPolicy: 'network-only' }));
      expect(requests.length).toBe(2);
      expect(requests[0]).toBe('People?$top=3');

      requests.length = 0;
      const results = await emissions(people.fetchMany(3, { fetchPolicy: 'cache-and-network' }));
      expect(results.length).toBe(2);
      expect(names(results[0])).toEqual(['u1', 'u2', 'u3']);
      expect(names(results[1])).toEqual(['u1', 'u2', 'u3']);
      expect(requests.length).toBe(2);
    });

    it('should emit only the network result with cache-and-network and a cold cache', async () => {
      const errorHandler = vi.fn((error: any) => throwError(() => error));
      const { api, requests } = setup({ errorHandler });
      const results = await emissions(
        api.entitySet<any>('People').fetchMany(3, { fetchPolicy: 'cache-and-network' }),
      );
      expect(results.length).toBe(1);
      expect(names(results[0])).toEqual(['u1', 'u2', 'u3']);
      expect(requests.length).toBe(2);
      expect(errorHandler).not.toHaveBeenCalled();
    });

    it('should not request the server with cache-first and a warm cache', async () => {
      const { api, requests } = setup();
      const people = api.entitySet<any>('People');
      await emissions(people.fetchMany(3, { fetchPolicy: 'cache-first' }));

      requests.length = 0;
      const results = await emissions(people.fetchMany(3, { fetchPolicy: 'cache-first' }));
      expect(requests.length).toBe(0);
      expect(names(results[0])).toEqual(['u1', 'u2', 'u3']);
    });

    it('should emit once with cache-only and a warm cache', async () => {
      const { api, requests } = setup();
      const people = api.entitySet<any>('People');
      await emissions(people.fetchMany(3, { fetchPolicy: 'network-only' }));

      requests.length = 0;
      const results = await emissions(people.fetchMany(3, { fetchPolicy: 'cache-only' }));
      expect(results.length).toBe(1);
      expect(requests.length).toBe(0);
    });
  });

  describe('ODataCollection', () => {
    it('should end with every model once after fetchAll with cache-and-network', async () => {
      const { api, requests } = setup({}, TripPinConfig);
      const people = api.entitySet<Person>('People');
      expect(people.incomingType()).toBe(`${TRIPPIN_NAMESPACE}.Person`);
      await emissions(people.fetchAll({ fetchPolicy: 'network-only' }));

      requests.length = 0;
      const collection = people.asCollection([]);
      const results = await emissions(collection.fetchAll({ fetchPolicy: 'cache-and-network' }));
      expect(results.length).toBe(2);
      expect(requests.length).toBe(3);
      expect(collection.length).toBe(PEOPLE.length);
      expect(collection.models().map((m) => (m as any).UserName)).toEqual(ALL);
    });
  });
});

describe('fetchPages with a limit', () => {
  const MANY = Array.from({ length: 10 }, (_, i) => ({ UserName: `u${i}` }));
  type NextLink = 'skiptoken' | 'skip' | 'remaining' | 'none';

  // A server with pages of `pageSize` entities. `nextLink` controls how it builds the next link:
  // with a `$skiptoken` or a `$skip` (both without `$top`), with the remaining `$top`, or not at all.
  function serve(
    api: ODataApi,
    {
      nextLink,
      pageSize = 2,
      ignoreTop = false,
    }: { nextLink: NextLink; pageSize?: number; ignoreTop?: boolean },
  ) {
    const requests: string[] = [];
    const headers: (string | null)[] = [];
    api.requester = (req: ODataRequest<any>) => {
      requests.push(decodeURIComponent(req.pathWithParams));
      headers.push(req.headers.get('X-Test'));
      const params = req.params;
      const token = params.get('$skiptoken');
      const start = token !== null ? Number(token.slice(1)) : Number(params.get('$skip') ?? 0);
      const top = params.has('$top') && !ignoreTop ? Number(params.get('$top')) : Infinity;
      const value = MANY.slice(start, start + Math.min(pageSize, top));
      const next = start + value.length;
      const body: { [name: string]: any } = { value };
      const path = `${ROOT}${req.path}`;
      if (next < MANY.length && top > value.length && nextLink !== 'none') {
        body['@odata.nextLink'] =
          nextLink === 'skiptoken'
            ? `${path}?$skiptoken=k${next}`
            : nextLink === 'skip'
              ? `${path}?$skip=${next}`
              : `${path}?$top=${top - value.length}&$skip=${next}`;
      }
      return of(new HttpResponse({ body, status: 200 }));
    };
    return { requests, headers };
  }

  function people(nextLink: NextLink, opts: { pageSize?: number; ignoreTop?: boolean } = {}) {
    const { api } = setup();
    return { set: api.entitySet<any>('People'), ...serve(api, { nextLink, ...opts }) };
  }

  it('should stop at the limit when the next link has a skiptoken without $top', async () => {
    const { set, requests } = people('skiptoken');
    const [result] = await emissions(set.fetchMany(3, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2']);
    expect(requests).toEqual(['People?$top=3', 'People?$skiptoken=k2']);
    expect(result.annots.nextLink).toBeUndefined();
  });

  it('should stop at the limit when the next link has a $skip without $top', async () => {
    const { set, requests } = people('skip');
    const [result] = await emissions(set.fetchMany(3, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2']);
    expect(requests).toEqual(['People?$top=3', 'People?$skip=2']);
  });

  it('should follow the remaining $top of the next link', async () => {
    const { set, requests } = people('remaining');
    const [result] = await emissions(set.fetchMany(3, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2']);
    expect(requests).toEqual(['People?$top=3', 'People?$top=1&$skip=2']);
  });

  it('should collect several pages smaller than the limit', async () => {
    const { set, requests } = people('skiptoken');
    const [result] = await emissions(set.fetchMany(5, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2', 'u3', 'u4']);
    expect(requests).toEqual(['People?$top=5', 'People?$skiptoken=k2', 'People?$skiptoken=k4']);
  });

  it('should not request another page when the limit ends on a page boundary', async () => {
    const { set, requests } = people('skiptoken');
    const [result] = await emissions(set.fetchMany(4, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2', 'u3']);
    expect(requests.length).toBe(2);
    expect(result.annots.nextLink).toBe(`${ROOT}People?$skiptoken=k4`);
  });

  it('should cut a response larger than the limit', async () => {
    const { set, requests } = people('none', { pageSize: 10, ignoreTop: true });
    const [result] = await emissions(set.fetchMany(3, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2']);
    expect(requests).toEqual(['People?$top=3']);
  });

  it('should remove the next link when a page with a next link is cut', async () => {
    const { set, requests } = people('skiptoken', { pageSize: 5, ignoreTop: true });
    const [result] = await emissions(set.fetchMany(3, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2']);
    expect(requests.length).toBe(1);
    expect(result.annots.nextLink).toBeUndefined();
  });

  it('should end with the collection when it is shorter than the limit', async () => {
    const { set, requests } = people('skiptoken');
    const [result] = await emissions(set.fetchMany(20, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(MANY.map((p) => p.UserName));
    expect(requests.length).toBe(5);
    expect(result.annots.nextLink).toBeUndefined();
  });

  it('should send a single request with a limit of 0', async () => {
    const { set, requests } = people('skiptoken');
    const [result] = await emissions(set.fetchMany(0, { fetchPolicy: 'network-only' }));
    expect(result.entities).toEqual([]);
    expect(requests).toEqual(['People?$top=0']);
  });

  it('should fail without requests when the limit is not a non-negative integer', async () => {
    for (const top of [-1, 1.5, NaN]) {
      const { set, requests } = people('skiptoken');
      await expect(emissions(set.fetchMany(top))).rejects.toBeInstanceOf(RangeError);
      expect(requests).toEqual([]);
    }
  });

  it('should keep the query and the request options on every page', async () => {
    const { set, requests, headers } = people('skiptoken');
    set.query((q) => {
      q.filter({ UserName: { ne: 'x' } });
      q.orderBy('UserName');
    });
    await emissions(
      set.fetchMany(5, { fetchPolicy: 'network-only', headers: { 'X-Test': 'yes' } }),
    );
    expect(requests).toEqual([
      "People?$filter=UserName ne 'x'&$orderby=UserName&$top=5",
      "People?$skiptoken=k2&$filter=UserName ne 'x'&$orderby=UserName",
      "People?$skiptoken=k4&$filter=UserName ne 'x'&$orderby=UserName",
    ]);
    expect(headers).toEqual(['yes', 'yes', 'yes']);
  });

  it('should apply the limit to the cached and the network result with cache-and-network', async () => {
    const { set, requests } = people('skiptoken');
    await emissions(set.fetchMany(3, { fetchPolicy: 'network-only' }));

    requests.length = 0;
    const results = await emissions(set.fetchMany(3, { fetchPolicy: 'cache-and-network' }));
    expect(results.map(names)).toEqual([
      ['u0', 'u1', 'u2'],
      ['u0', 'u1', 'u2'],
    ]);
    expect(requests).toEqual(['People?$top=3', 'People?$skiptoken=k2']);
  });

  it('should limit a navigation property', async () => {
    const { api } = setup();
    const { requests } = serve(api, { nextLink: 'skiptoken' });
    const friends = api
      .entitySet<any>('People')
      .entity('russell')
      .navigationProperty<any>('Friends');
    const [result] = await emissions(friends.fetchMany(3, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2']);
    expect(requests).toEqual([
      "People('russell')/Friends?$top=3",
      "People('russell')/Friends?$skiptoken=k2",
    ]);
  });

  it('should keep following every next link in fetchAll', async () => {
    const { set, requests } = people('skiptoken');
    const [result] = await emissions(set.fetchAll({ fetchPolicy: 'network-only' }));
    expect(result.entities.length).toBe(MANY.length);
    expect(requests.length).toBe(5);
    expect(result.annots.nextLink).toBeUndefined();
  });
});

describe('ODataFunctionResource paging', () => {
  const ITEMS = Array.from({ length: 5 }, (_, i) => ({
    '@odata.etag': `W/"e${i}"`,
    UserName: `u${i}`,
  }));

  // A function returning pages of 2 entities with skiptoken next links without `$top`.
  function setupFunction() {
    const { api } = setup();
    const requests: string[] = [];
    const headers: (string | null)[] = [];
    api.requester = (req: ODataRequest<any>) => {
      requests.push(decodeURIComponent(req.pathWithParams));
      headers.push(req.headers.get('X-Test'));
      const token = req.params.get('$skiptoken');
      const start = token !== null ? Number(token.slice(1)) : 0;
      const top = req.params.has('$top') ? Number(req.params.get('$top')) : Infinity;
      const value = ITEMS.slice(start, start + Math.min(2, top));
      const next = start + value.length;
      const body: { [name: string]: any } = { value };
      if (start === 0) body['@odata.count'] = ITEMS.length;
      if (next < ITEMS.length && top > value.length)
        body['@odata.nextLink'] = `${ROOT}${req.path}?$skiptoken=k${next}`;
      return of(new HttpResponse({ body, status: 200 }));
    };
    const find = api.entitySet<any>('People').function<{ q: string }, any>('NS.Find');
    return { find, requests, headers };
  }

  it('should follow every next link with callAll', async () => {
    const { find, requests } = setupFunction();
    const [result] = await emissions(find.callAll({ q: 'a' }, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(ITEMS.map((i) => i.UserName));
    expect(requests).toEqual([
      "People/NS.Find(q='a')",
      "People/NS.Find(q='a')?$skiptoken=k2",
      "People/NS.Find(q='a')?$skiptoken=k4",
    ]);
    expect(result.annots.count).toBe(ITEMS.length);
    expect(result.annots.nextLink).toBeUndefined();
  });

  it('should keep the entity etags of every page with callAll', async () => {
    const { find } = setupFunction();
    const [result] = await emissions(find.callAll({ q: 'a' }, { fetchPolicy: 'network-only' }));
    expect(result.entities.map((e: any) => e['@odata.etag'])).toEqual(
      ITEMS.map((i) => i['@odata.etag']),
    );
  });

  it('should keep aliased parameters, the query and the request options on every page', async () => {
    const { find, requests, headers } = setupFunction();
    find.query((q) => {
      q.filter({ UserName: { ne: 'x' } });
      q.top(1);
    });
    await emissions(
      find.callAll(
        { q: 'a' },
        { alias: true, fetchPolicy: 'network-only', headers: { 'X-Test': 'yes' } },
      ),
    );
    expect(requests).toEqual([
      "People/NS.Find(q=@q)?@q='a'&$filter=UserName ne 'x'",
      "People/NS.Find(q=@q)?@q='a'&$skiptoken=k2&$filter=UserName ne 'x'",
      "People/NS.Find(q=@q)?@q='a'&$skiptoken=k4&$filter=UserName ne 'x'",
    ]);
    expect(headers).toEqual(['yes', 'yes', 'yes']);
  });

  it('should emit the cached and the network result once each with cache-and-network', async () => {
    const { find, requests } = setupFunction();
    await emissions(find.callAll({ q: 'a' }, { fetchPolicy: 'network-only' }));

    requests.length = 0;
    const results = await emissions(find.callAll({ q: 'a' }, { fetchPolicy: 'cache-and-network' }));
    expect(results.length).toBe(2);
    expect(names(results[0])).toEqual(ITEMS.map((i) => i.UserName));
    expect(names(results[1])).toEqual(ITEMS.map((i) => i.UserName));
    expect(requests.length).toBe(3);
  });

  it('should stop at the limit with callMany', async () => {
    const { find, requests } = setupFunction();
    const [result] = await emissions(find.callMany(3, { q: 'a' }, { fetchPolicy: 'network-only' }));
    expect(names(result)).toEqual(['u0', 'u1', 'u2']);
    expect(requests).toEqual([
      "People/NS.Find(q='a')?$top=3",
      "People/NS.Find(q='a')?$skiptoken=k2",
    ]);
    expect(result.annots.nextLink).toBeUndefined();
  });
});
