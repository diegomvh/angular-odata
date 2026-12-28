import { computed, Injector, ResourceRef, Signal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import type { ODataEntitiesAnnotations, ODataEntityAnnotations } from '../annotations';
import type {
  ODataEntities,
  ODataEntity,
  ODataEntityResource,
  ODataEntitySetResource,
  ODataNavigationPropertyResource,
  ODataOptions,
  ODataSingletonResource,
} from '../resources';
import type { QueryOption } from '../types';

/**
 * An Angular resource whose value comes from an OData resource.
 * @experimental It is built on `rxResource`, which is experimental in Angular 21.
 */
export type ODataResourceRef<V, A> = ResourceRef<V> & {
  /**
   * The annotations of the last response, `undefined` when there is no value.
   * Unlike `value()`, it never throws.
   */
  readonly annots: Signal<A | undefined>;
};

/** Options of `odataResource` for one entity. */
export type ODataEntityResourceOptions = ODataOptions & {
  etag?: string;
  /** The injector to use when it is called outside of an injection context. */
  injector?: Injector;
};

/** Options of `odataResource` for a list of entities. */
export type ODataEntitiesResourceOptions<T> = ODataOptions & {
  withCount?: boolean;
  bodyQueryOptions?: QueryOption[];
  /** The value while there is no response, `undefined` by default. */
  defaultValue?: T[];
  /** The injector to use when it is called outside of an injection context. */
  injector?: Injector;
};

type Fetchable = {
  fetch(options: any): Observable<ODataEntity<any> | ODataEntities<any>>;
};

/**
 * Fetch an OData resource reactively.
 *
 * The request function is reactive: when a signal it reads changes and the resulting resource
 * is different, the request in progress is cancelled and the new resource is fetched.
 * Return `undefined` to not make any request.
 * @param request Function that returns the resource to fetch
 * @param options Options for the request
 * @returns An Angular resource with the entity or entities, and their annotations
 * @experimental
 * @example
 * people = odataResource(
 *   () => this.service.entities().query((q) => q.skip(this.page() * 10)),
 *   { withCount: true },
 * );
 */
export function odataResource<T>(
  request: () => ODataNavigationPropertyResource<T> | undefined,
  options: ODataEntitiesResourceOptions<T> & { responseType: 'entities'; defaultValue: T[] },
): ODataResourceRef<T[], ODataEntitiesAnnotations<T>>;
export function odataResource<T>(
  request: () => ODataNavigationPropertyResource<T> | undefined,
  options: ODataEntitiesResourceOptions<T> & { responseType: 'entities' },
): ODataResourceRef<T[] | undefined, ODataEntitiesAnnotations<T>>;
export function odataResource<T>(
  request: () => ODataNavigationPropertyResource<T> | undefined,
  options: ODataEntityResourceOptions & { responseType: 'entity' },
): ODataResourceRef<T | null | undefined, ODataEntityAnnotations<T>>;
export function odataResource<T>(
  request: () => ODataEntitySetResource<T> | undefined,
  options: ODataEntitiesResourceOptions<T> & { defaultValue: T[] },
): ODataResourceRef<T[], ODataEntitiesAnnotations<T>>;
export function odataResource<T>(
  request: () => ODataEntitySetResource<T> | undefined,
  options?: ODataEntitiesResourceOptions<T>,
): ODataResourceRef<T[] | undefined, ODataEntitiesAnnotations<T>>;
export function odataResource<T>(
  request: () => ODataEntityResource<T> | ODataSingletonResource<T> | undefined,
  options?: ODataEntityResourceOptions,
): ODataResourceRef<T | null | undefined, ODataEntityAnnotations<T>>;
export function odataResource(
  request: () =>
    | ODataEntitySetResource<any>
    | ODataEntityResource<any>
    | ODataSingletonResource<any>
    | ODataNavigationPropertyResource<any>
    | undefined,
  { defaultValue, injector, ...options }: { [name: string]: any } = {},
): ODataResourceRef<any, any> {
  // Resources are mutable: the clone keeps the state that was requested
  const params = computed(() => request()?.clone(), {
    equal: (a, b) =>
      a === b || (a !== undefined && b !== undefined && a.api === b.api && a.isEqualTo(b)),
  });
  const last = signal<any>(undefined);
  const ref = rxResource<any, any>({
    params,
    defaultValue,
    injector,
    stream: ({ params: resource }) =>
      (resource as Fetchable).fetch(options).pipe(
        map((response) => {
          last.set(response.annots);
          return 'entities' in response ? (response.entities ?? []) : response.entity;
        }),
      ),
  });
  const annots = computed(() => {
    const status = ref.status();
    return status === 'idle' || status === 'loading' || status === 'error' ? undefined : last();
  });
  return Object.assign(ref, { annots });
}
