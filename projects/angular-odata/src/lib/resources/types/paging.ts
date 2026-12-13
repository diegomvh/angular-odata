import { concat, defer, EMPTY, Observable, throwError } from 'rxjs';
import { catchError, expand, map, reduce } from 'rxjs/operators';
import type { ODataEntitiesAnnotations } from '../../annotations';
import type { ODataResource } from '../resource';
import type { ODataEntities } from '../response';
import type { ODataOptions } from './options';

/**
 * Internal request option. When set, a cache miss of a `cache-only` request
 * skips the api `errorHandler` and is passed straight to the caller.
 * Not part of the public API.
 */
export const SILENT_CACHE_MISS = Symbol('angular-odata:silentCacheMiss');

export type ODataPagedEntities<T> = {
  entities: T[];
  annots: ODataEntitiesAnnotations<T>;
};

/**
 * Follow the next links of a paged collection and aggregate every page in one result.
 *
 * Every page gets its own clone of the resource, so concurrent pages never share state.
 * With `cache-and-network` (and a cache configured) the pages are walked twice:
 * first from the cache (emitted only when every page is cached), then from the network.
 * Every other fetch policy is applied page by page and emits one aggregated result.
 * The result holds the next link of the last page only, so it has none once the collection ends.
 *
 * With a `limit`, the next links are followed only until `limit` entities have been collected,
 * and the result never holds more than `limit` entities. A next link without `$top` then drops
 * the `$top` of the previous request instead of repeating it.
 * When the last page is cut, the next link is removed from the annotations, since it no longer
 * matches the end of the result.
 * @param resource The resource for the first page, with its paging already set
 * @param fetch Fetch one page of the given resource with the given options
 * @param options Options for the requests
 * @param limit Maximum number of entities to collect
 * @returns The aggregated entities and annotations
 */
export function fetchPages<T, R extends ODataResource<any>>(
  resource: R,
  fetch: (resource: R, options: ODataOptions) => Observable<ODataEntities<T>>,
  options: ODataOptions = {},
  limit?: number,
): Observable<ODataPagedEntities<T>> {
  if (limit !== undefined && !(Number.isInteger(limit) && limit >= 0)) {
    return throwError(
      () => new RangeError(`The limit must be a non-negative integer, got ${limit}`),
    );
  }
  const api = resource.api;
  const policy = options.fetchPolicy ?? api.options.fetchPolicy;
  if (api.cache === undefined || policy !== 'cache-and-network') {
    return walkPages(resource, fetch, options, limit);
  }
  const cached$ = walkPages(
    resource,
    fetch,
    {
      ...options,
      fetchPolicy: 'cache-only',
      [SILENT_CACHE_MISS]: true,
    } as ODataOptions,
    limit,
  ).pipe(catchError((error) => (api.isCacheMiss(error) ? EMPTY : throwError(() => error))));
  const network$ = walkPages(resource, fetch, { ...options, fetchPolicy: 'network-only' }, limit);
  return concat(cached$, network$);
}

function walkPages<T, R extends ODataResource<any>>(
  resource: R,
  fetch: (resource: R, options: ODataOptions) => Observable<ODataEntities<T>>,
  options: ODataOptions,
  limit?: number,
): Observable<ODataPagedEntities<T>> {
  return defer(() => {
    let collected = 0;
    const page = (res: R) =>
      fetch(res, options).pipe(
        map((response) => {
          collected += response.entities?.length ?? 0;
          return { res, response };
        }),
      );
    return page(resource).pipe(
      expand(({ res, response: { annots } }) => {
        if (limit !== undefined && collected >= limit) return EMPTY;
        if (!(annots.skip || annots.skiptoken)) return EMPTY;
        const next = res.clone() as R;
        next.query((q) =>
          q.paging(
            limit !== undefined
              ? { skip: annots.skip, skiptoken: annots.skiptoken, top: annots.top ?? null }
              : annots,
          ),
        );
        return page(next);
      }),
      map(({ response: { entities, annots } }) => ({ entities: entities ?? [], annots })),
      // The next link of the result is the one of the last page: an earlier page's link is stale.
      reduce((acc, { entities, annots }) => {
        const union = acc.annots.union(annots);
        return {
          entities: [...acc.entities, ...entities],
          annots: annots.nextLink === undefined ? union.withoutNextLink() : union,
        };
      }),
      map(({ entities, annots }) =>
        limit !== undefined && entities.length > limit
          ? { entities: entities.slice(0, limit), annots: annots.withoutNextLink() }
          : { entities, annots },
      ),
    );
  });
}
