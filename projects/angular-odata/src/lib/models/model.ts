import { untracked } from '@angular/core';
import { defer, forkJoin, NEVER, Observable, throwError } from 'rxjs';
import { finalize, map } from 'rxjs/operators';
import {
  EntityKey,
  ODataActionOptions,
  ODataEntityResource,
  ODataFunctionOptions,
  ODataNavigationPropertyResource,
  ODataOptions,
  ODataPropertyResource,
  ODataQueryOptionsHandler,
  ODataQueryableOptions,
  ODataResource,
  ODataSingletonResource,
} from '../resources';
import type { ODataStructuredType } from '../schema';
import { Objects, Strings, Types } from '../utils';
import { ODataCollection } from './collection';
import {
  INCLUDE_DEEP,
  ModelOptions,
  ODataModelField,
  ODataModelOptions,
  ODataModelAttribute,
  ODataModelEventType,
  ODataModelEventEmitter,
  ModelInterface,
  ODataModelState,
} from './options';
import { ODataReactive, Untracked } from './reactive';
import type { EdmType, ParserOptions } from '../types';
import type { ODataEntityAnnotations } from '../annotations';
import type { ODataEntity } from '../resources/response';

export class ODataModel<T> extends ODataReactive {
  // Properties
  static options: ModelOptions;
  static meta: ODataModelOptions<any>;
  // Parent
  _parent:
    | [ODataModel<any> | ODataCollection<any, ODataModel<any>>, ODataModelField<any> | null]
    | null = null;
  _resource: ODataResource<T> | null = null;
  _resources: {
    parent:
      | [ODataModel<any> | ODataCollection<any, ODataModel<any>>, ODataModelField<any> | null]
      | null;
    resource: ODataResource<T> | null;
  }[] = [];
  _attributes: Map<string, ODataModelAttribute<any>> = new Map<string, ODataModelAttribute<any>>();
  _annots!: ODataEntityAnnotations<T>;
  get _annotations(): ODataEntityAnnotations<T> {
    return this._annots;
  }
  set _annotations(annots: ODataEntityAnnotations<T>) {
    const previous = this._annots;
    this._annots = annots;
    if (previous !== undefined && !previous.isEqualTo(annots)) this._touch();
  }
  _state: ODataModelState = ODataModelState.Detached;
  _meta: ODataModelOptions<T>;
  // Events
  events$: ODataModelEventEmitter<T>;

  constructor(
    data: Partial<T> | { [name: string]: any } = {},
    {
      parent,
      resource,
      annots,
      reset = false,
    }: {
      parent?:
        | [ODataModel<any> | ODataCollection<any, ODataModel<any>>, ODataModelField<any> | null]
        | null;
      resource?:
        | ODataEntityResource<T>
        | ODataNavigationPropertyResource<T>
        | ODataPropertyResource<T>
        | ODataSingletonResource<T>;
      annots?: ODataEntityAnnotations<T>;
      reset?: boolean;
    } = {},
  ) {
    super();
    const Klass = this.constructor as typeof ODataModel;
    if (Klass.meta === undefined) throw new Error(`Model: Can't create model without metadata`);
    this._meta = Klass.meta;
    this.events$ = new ODataModelEventEmitter<T>({ model: this });
    this._meta.bind(this, { parent, resource, annots });

    // Client Id
    (<any>this)[this._meta.cid] =
      (<any>data)[this._meta.cid] ||
      Strings.uniqueId({
        prefix: `${Klass.meta.structuredType.name.toLowerCase()}-`,
      });

    if (!reset)
      data = Objects.merge(this.defaults(), data as { [name: string]: any }) as Partial<T>;

    this.assign(data, { reset });
    this._revision = 0;
  }

  public static factory<T>(
    data: Partial<T> | { [name: string]: any } = {},
    {
      parent,
      resource,
      annots,
      reset = false,
    }: {
      parent?:
        | [ODataModel<any> | ODataCollection<any, ODataModel<any>>, ODataModelField<any> | null]
        | null;
      resource?:
        | ODataEntityResource<T>
        | ODataNavigationPropertyResource<T>
        | ODataPropertyResource<T>
        | ODataSingletonResource<T>;
      annots?: ODataEntityAnnotations<T>;
      reset?: boolean;
    } = {},
  ) {
    return this.meta.modelFactory<T>(this, data, { parent, resource, annots, reset });
  }

  //#region Resources
  resource():
    | ODataEntityResource<T>
    | ODataNavigationPropertyResource<T>
    | ODataPropertyResource<T>
    | ODataSingletonResource<T>
    | null {
    return ODataModelOptions.resource<T>(this) as
      | ODataEntityResource<T>
      | ODataNavigationPropertyResource<T>
      | ODataPropertyResource<T>
      | ODataSingletonResource<T>
      | null;
  }

  pushResource(
    resource:
      | ODataEntityResource<T>
      | ODataNavigationPropertyResource<T>
      | ODataPropertyResource<T>
      | ODataSingletonResource<T>
      | null,
  ) {
    // Push current parent and resource
    this._resources.push({ parent: this._parent, resource: this._resource });
    // Replace parent and resource
    this._parent = null;
    this._resource = resource;
  }

  popResource() {
    // Pop parent and resource
    const pop = this._resources.pop();
    if (pop !== undefined) {
      const current = { parent: this._parent, resource: this._resource };
      this._parent = pop.parent;
      this._resource = pop.resource;
      return current;
    }
    return undefined;
  }

  navigationProperty<N>(name: keyof T | string): ODataNavigationPropertyResource<N> {
    const field = this._meta.findField<N>(name);
    if (!field || !field.navigation)
      throw Error(`navigationProperty: Can't find navigation property ${name as string}`);

    const resource = this.resource();
    if (!(resource instanceof ODataEntityResource) || !resource.hasKey())
      throw Error("navigationProperty: Can't get navigation without ODataEntityResource with key");

    return field.resourceFactory<T, N>(resource) as ODataNavigationPropertyResource<N>;
  }

  property<N>(name: string): ODataPropertyResource<N> {
    const field = this._meta.findField<N>(name);
    if (!field || field.navigation) throw Error(`property: Can't find property ${name}`);

    const resource = this.resource();
    if (!(resource instanceof ODataEntityResource) || !resource.hasKey())
      throw Error("property: Can't get property without ODataEntityResource with key");

    return field.resourceFactory<T, N>(resource) as ODataPropertyResource<N>;
  }

  attach(
    resource:
      | ODataEntityResource<T>
      | ODataNavigationPropertyResource<T>
      | ODataPropertyResource<T>
      | ODataSingletonResource<T>,
  ) {
    this._meta.attach(this, resource);
  }
  //#endregion

  schema() {
    return this._meta.structuredType;
  }

  annots() {
    this._track();
    return this._annotations;
  }

  /**
   * The revision of the data of the model.
   * It starts at 0 and grows every time a value of the model, or of a nested model or
   * collection, changes: by assignment, reset, fetch or save. Two reads that return the
   * same revision mean that the data did not change in between.
   * Only compare revisions of the same instance; the step between revisions is not meaningful.
   * This method is reactive.
   * @returns The current revision
   */
  revision(): number {
    this._track();
    return this._revision;
  }

  /**
   * Whether the model has requests in progress: fetch, save, destroy, functions or actions.
   * A request starts when its observable is subscribed. This method is reactive.
   * @returns true while there are requests in progress
   */
  loading(): boolean {
    return this._pending() > 0;
  }

  key({
    field_mapping = false,
    resolve = true,
  }: { field_mapping?: boolean; resolve?: boolean } = {}):
    | EntityKey<T>
    | { [name: string]: any }
    | undefined {
    return this._meta.resolveKey(this, { field_mapping, resolve });
  }

  isOpenModel() {
    return this._meta.isOpenType();
  }

  isParentOf(child: ODataModel<any> | ODataCollection<any, ODataModel<any>>): boolean {
    return child !== this && ODataModelOptions.chain(child).some((p) => p[0] === this);
  }

  referential(
    attr: ODataModelAttribute<any> | ODataModelField<any>,
    { field_mapping = false, resolve = true }: { field_mapping?: boolean; resolve?: boolean } = {},
  ): { [name: string]: any } | null | undefined {
    return this._meta.resolveReferential(this, attr, {
      field_mapping,
      resolve,
    });
  }

  referenced(
    attr: ODataModelAttribute<any> | ODataModelField<any>,
    { field_mapping = false, resolve = true }: { field_mapping?: boolean; resolve?: boolean } = {},
  ): { [name: string]: any } | null | undefined {
    return this._meta.resolveReferenced(this, attr, {
      field_mapping,
      resolve,
    });
  }

  // Validation
  _errors?: { [name: string]: any };
  validate({
    method,
    navigation = false,
  }: {
    method: 'create' | 'update' | 'modify';
    navigation?: boolean;
  }) {
    return this._meta.validate(this, { method, navigation });
  }

  isValid({
    method,
    navigation = false,
  }: {
    method: 'create' | 'update' | 'modify';
    navigation?: boolean;
  }): boolean {
    this._errors = this.validate({ method, navigation });
    if (this._errors !== undefined)
      this.events$.trigger(ODataModelEventType.Invalid, {
        value: this._errors,
        options: { method },
      });
    return this._errors === undefined;
  }

  defaults() {
    return this._meta.defaults() || {};
  }

  toEntity({
    client_id = false,
    include_navigation = false,
    include_concurrency = false,
    include_computed = false,
    include_key = true,
    include_id = false,
    include_non_field = false,
    changes_only = false,
    field_mapping = false,
    chain = [],
  }: {
    client_id?: boolean;
    include_navigation?: boolean;
    include_concurrency?: boolean;
    include_computed?: boolean;
    include_key?: boolean;
    include_id?: boolean;
    include_non_field?: boolean;
    changes_only?: boolean;
    field_mapping?: boolean;
    chain?: (ODataModel<any> | ODataCollection<any, ODataModel<any>>)[];
  } = {}): T | { [name: string]: any } {
    return this._meta.toEntity(this, {
      client_id,
      include_navigation,
      include_concurrency,
      include_computed,
      include_key,
      include_id,
      include_non_field,
      changes_only,
      field_mapping,
      chain,
    });
  }

  toJson() {
    return this.toEntity(INCLUDE_DEEP);
  }

  @Untracked()
  set(path: keyof T | string | string[], value: any, { type }: { type?: EdmType | string } = {}) {
    const pathArray = (Types.isArray(path) ? path : (path as string).match(/([^[.\]])+/g)) as any[];
    if (pathArray.length === 0) return undefined;
    if (pathArray.length > 1) {
      const model = (<any>this)[pathArray[0]];
      return model.set(pathArray.slice(1), value, {});
    }
    if (pathArray.length === 1) {
      return this._meta.set(this, pathArray[0], value, { type });
    }
  }

  get(path: keyof T | string | string[]): any {
    const pathArray = (Types.isArray(path) ? path : (path as string).match(/([^[.\]])+/g)) as any[];
    if (pathArray.length === 0) return undefined;
    const value = this._meta.get<any>(this, pathArray[0]);
    if (pathArray.length > 1 && (value instanceof ODataModel || value instanceof ODataCollection)) {
      return value.get(pathArray.slice(1));
    }
    return value;
  }

  has(path: keyof T | string | string[]): boolean {
    const pathArray = (Types.isArray(path) ? path : (path as string).match(/([^[.\]])+/g)) as any[];
    if (pathArray.length === 0) return false;
    const value = this._meta.get<any>(this, pathArray[0]);
    if (pathArray.length > 1 && (value instanceof ODataModel || value instanceof ODataCollection)) {
      return value.has(pathArray.slice(1));
    }
    return value !== undefined;
  }

  /**
   * Discard the local changes, those of complex values included. The entities of the navigation
   * properties keep their own changes unless `include_navigation` is true.
   * @param path Reset only the value in the path, also if it is a navigation property
   * @param silent If true, do not trigger events
   * @param include_navigation If true, reset the entities of the navigation properties too
   * @param visited Used internally to stop at cycles
   */
  @Untracked()
  reset({
    path,
    silent = false,
    include_navigation = false,
    visited = new Set(),
  }: {
    path?: keyof T | string | string[];
    silent?: boolean;
    include_navigation?: boolean;
    visited?: Set<ODataModel<any> | ODataCollection<any, ODataModel<any>>>;
  } = {}) {
    const pathArray: string[] = (
      path === undefined ? [] : Types.isArray(path) ? path : (path as string).match(/([^[.\]])+/g)
    ) as any[];
    const name = pathArray[0];
    const value = name !== undefined ? (<any>this)[name] : undefined;
    if (
      pathArray.length > 1 &&
      (ODataModelOptions.isModel(value) || ODataModelOptions.isCollection(value))
    ) {
      value.reset({ path: pathArray.slice(1), silent, include_navigation, visited });
    } else {
      this._meta.reset(this, { name: pathArray[0], silent, include_navigation, visited });
    }
  }

  @Untracked()
  clear({ silent = false }: { silent?: boolean } = {}) {
    const changed = this._attributes.size > 0;
    this._attributes.clear();
    if (changed) this._touch(true);
    if (!silent) {
      this.events$.trigger(ODataModelEventType.Update);
    }
  }

  assign(
    entity: Partial<T> | { [name: string]: any },
    {
      add = true,
      merge = true,
      remove = true,
      reset = false,
      reparent = false,
      silent = false,
    }: {
      add?: boolean;
      merge?: boolean;
      remove?: boolean;
      reset?: boolean;
      reparent?: boolean;
      silent?: boolean;
    } = {},
  ) {
    return this._meta.assign(this, entity, {
      add,
      merge,
      remove,
      reset,
      silent,
      reparent,
    }) as this;
  }

  /**
   * Create a copy of the model.
   * The copy is a new instance outside the model pool, with every attribute unchanged
   * and holding the current value of this model.
   * @param deep If true, nested models and collections are cloned too.
   * Otherwise (the default) the copy shares them with this model.
   * @returns The cloned model
   */
  clone<M extends ODataModel<T>>({ deep = false }: { deep?: boolean } = {}): M {
    return this._meta.clone(this, { deep }) as unknown as M;
  }

  private _request<T, R>(obs$: Observable<T>, mapCallback: (response: T) => R): Observable<R> {
    this.events$.trigger(ODataModelEventType.Request, {
      options: { observable: obs$ },
    });
    return defer(() => {
      untracked(() => this._pending.update((count) => count + 1));
      return obs$.pipe(
        map((response) => untracked(() => mapCallback(response))),
        finalize(() => {
          untracked(() => this._pending.update((count) => count - 1));
          this.events$.trigger(ODataModelEventType.Sync);
        }),
      );
    });
  }

  @Untracked()
  fetch({
    ...options
  }: ODataOptions & {
    options?: ODataOptions;
  } = {}): Observable<this> {
    const resource = this.resource();
    if (!resource) return throwError(() => new Error('fetch: Resource is null'));

    let obs$: Observable<ODataEntity<T>>;
    if (resource instanceof ODataEntityResource) {
      obs$ = resource.fetch(options);
    } else if (resource instanceof ODataNavigationPropertyResource) {
      obs$ = resource.fetch({ responseType: 'entity', ...options });
    } else {
      obs$ = (resource as ODataPropertyResource<T>).fetch({
        responseType: 'entity',
        ...options,
      });
    }
    return this._request(obs$, ({ entity, annots }) => {
      this._annotations = annots;
      return this.assign(entity ?? {}, { reset: true });
    });
  }

  @Untracked()
  save({
    method,
    navigation = false,
    validate = true,
    ...options
  }: ODataOptions & {
    method?: 'create' | 'update' | 'modify';
    navigation?: boolean;
    validate?: boolean;
    options?: ODataOptions;
  } = {}): Observable<this> {
    const resource = this.resource();
    if (!resource) return throwError(() => new Error('save: Resource is null'));
    if (
      !(
        resource instanceof ODataEntityResource ||
        resource instanceof ODataNavigationPropertyResource
      )
    )
      return throwError(
        () =>
          new Error(
            'save: Resource type ODataEntityResource/ODataNavigationPropertyResource needed',
          ),
      );

    // Resolve method and resource key
    if (method === undefined && this.isCompoundKey())
      return throwError(
        () => new Error('save: Composite key require a specific method, use create/update/modify'),
      );
    method = method || (!resource.hasKey() ? 'create' : 'update');
    if (
      resource instanceof ODataEntityResource &&
      (method === 'update' || method === 'modify') &&
      !resource.hasKey()
    )
      return throwError(() => new Error('save: Update/Patch require entity key'));
    if (resource instanceof ODataNavigationPropertyResource || method === 'create')
      resource.clearKey();

    if (validate && !this.isValid({ method, navigation })) {
      return throwError(() => new Error('save: Validation errors'));
    }
    const _entity = this.toEntity({
      changes_only: method === 'modify',
      field_mapping: true,
      include_concurrency: true,
      include_navigation: navigation,
    });
    const obs$ =
      method === 'create'
        ? resource.create(_entity as T, options)
        : method === 'modify'
          ? resource.modify(_entity as T, {
              etag: this.annots().etag,
              ...options,
            })
          : resource.update(_entity as T, {
              etag: this.annots().etag,
              ...options,
            });
    return this._request(obs$, ({ entity, annots }) => {
      this._annotations = annots;
      return this.assign(entity ?? (_entity as { [name: string]: any }), {
        reset: true,
      });
    });
  }

  @Untracked()
  destroy({
    ...options
  }: ODataOptions & {
    options?: ODataOptions;
  } = {}) {
    const resource = this.resource();
    if (!resource) return throwError(() => new Error('destroy: Resource is null'));

    if (
      !(
        resource instanceof ODataEntityResource ||
        resource instanceof ODataNavigationPropertyResource
      )
    )
      return throwError(
        () =>
          new Error(
            'destroy: Resource type ODataEntityResource/ODataNavigationPropertyResource needed',
          ),
      );
    if (!resource.hasKey())
      return throwError(() => new Error("destroy: Can't destroy model without key"));

    const obs$ = resource.destroy({ etag: this.annots().etag, ...options });
    return this._request(obs$, (resp) => {
      this.events$.trigger(ODataModelEventType.Destroy);
      return resp;
    });
  }

  /**
   * Create an execution context for change the internal query of a resource
   * @param ctx Function to execute
   */
  @Untracked()
  query(ctx: (q: ODataQueryOptionsHandler<T>, s?: ODataStructuredType<T>) => void): this {
    const resource = this.resource();
    return resource ? (this._meta.query(this, resource, ctx) as this) : this;
  }

  /**
   * Perform a check on the internal state of the model and return true if the model is changed.
   * @param include_navigation Check in navigation properties
   * @param visited Used internally to stop at cycles
   * @returns true if the model has changed, false otherwise
   */
  isModified({
    include_navigation = false,
    visited = new Set(),
  }: {
    include_navigation?: boolean;
    visited?: Set<ODataModel<any> | ODataCollection<any, ODataModel<any>>>;
  } = {}): boolean {
    return this._meta.isModified(this, { include_navigation, visited });
  }

  encode<E>(name: keyof T, options?: ParserOptions) {
    const value = (<any>this)[name];
    if (value === undefined) return undefined;
    const field = this._meta.findField<E>(name);
    return field ? field.encode(value, options) : value;
  }

  isNew() {
    return !this._meta.isNew(this);
  }

  isCompoundKey() {
    return this.schema().isCompoundKey();
  }

  withResource<R>(resource: any, ctx: (model: this) => R): R {
    return this._meta.withResource(this, resource, ctx);
  }

  /**
   * Create an execution context for a given function, where the model is bound to its entity endpoint
   * @param ctx Context function
   * @returns The result of the context
   */
  asEntity<R>(ctx: (model: this) => R): R {
    return this._meta.asEntity(this, ctx);
  }

  //#region Callables
  protected callFunction<P, R>(
    name: string,
    params: P | null,
    responseType: 'property',
    options?: ODataFunctionOptions<R>,
  ): Observable<R>;
  protected callFunction<P, R>(
    name: string,
    params: P | null,
    responseType: 'model',
    options?: ODataFunctionOptions<R>,
  ): Observable<ODataModel<R>>;
  protected callFunction<P, R>(
    name: string,
    params: P | null,
    responseType: 'collection',
    options?: ODataFunctionOptions<R>,
  ): Observable<ODataCollection<R, ODataModel<R>>>;
  protected callFunction<P, R>(
    name: string,
    params: P | null,
    responseType: 'none',
    options?: ODataFunctionOptions<R>,
  ): Observable<null>;
  protected callFunction<P, R>(
    name: string,
    params: P | null,
    responseType: 'blob',
    options?: ODataFunctionOptions<R>,
  ): Observable<Blob>;
  protected callFunction<P, R>(
    name: string,
    params: P | null,
    responseType: 'arraybuffer',
    options?: ODataFunctionOptions<R>,
  ): Observable<ArrayBuffer>;
  @Untracked()
  protected callFunction<P, R>(
    name: string,
    params: P | null,
    responseType: 'property' | 'model' | 'collection' | 'none' | 'blob' | 'arraybuffer',
    options: ODataFunctionOptions<R> = {},
  ): Observable<any> {
    const resource = this.resource();
    if (!(resource instanceof ODataEntityResource) || !resource.hasKey())
      return throwError(
        () => new Error("callFunction: Can't call function without ODataEntityResource with key"),
      );

    let func = resource.function<P, R>(name);
    if (options.query !== undefined) func = func.query(options.query);
    switch (responseType) {
      case 'property':
        return this._request(func.callProperty(params, options), (resp) => resp);
      case 'model':
        return this._request(func.callModel(params, options), (resp) => resp);
      case 'collection':
        return this._request(func.callCollection(params, options), (resp) => resp);
      case 'blob':
        return this._request(func.callBlob(params, options), (resp) => resp);
      case 'arraybuffer':
        return this._request(func.callArraybuffer(params, options), (resp) => resp);
      default:
        return this._request(func.call(params, { responseType, ...options }), (resp) => resp);
    }
  }

  protected callAction<P, R>(
    name: string,
    params: P | null,
    responseType: 'model',
    options?: ODataActionOptions<R>,
  ): Observable<ODataModel<R>>;
  protected callAction<P, R>(
    name: string,
    params: P | null,
    responseType: 'collection',
    options?: ODataActionOptions<R>,
  ): Observable<ODataCollection<R, ODataModel<R>>>;
  protected callAction<P, R>(
    name: string,
    params: P | null,
    responseType: 'property',
    options?: ODataActionOptions<R>,
  ): Observable<R>;
  protected callAction<P, R>(
    name: string,
    params: P | null,
    responseType: 'none',
    options?: ODataActionOptions<R>,
  ): Observable<null>;
  protected callAction<P, R>(
    name: string,
    params: P | null,
    responseType: 'blob',
    options?: ODataActionOptions<R>,
  ): Observable<Blob>;
  protected callAction<P, R>(
    name: string,
    params: P | null,
    responseType: 'arraybuffer',
    options?: ODataActionOptions<R>,
  ): Observable<ArrayBuffer>;
  @Untracked()
  protected callAction<P, R>(
    name: string,
    params: P | null,
    responseType: 'property' | 'model' | 'collection' | 'none' | 'blob' | 'arraybuffer',
    options: ODataActionOptions<R> = {},
  ): Observable<any> {
    const resource = this.resource();
    if (!(resource instanceof ODataEntityResource) || !resource.hasKey())
      return throwError(
        () => new Error("callAction: Can't call action without ODataEntityResource with key"),
      );

    let action = resource.action<P, R>(name);
    if (options.query !== undefined) action = action.query(options.query);
    switch (responseType) {
      case 'property':
        return this._request(action.callProperty(params, options), (resp) => resp);
      case 'model':
        return this._request(action.callModel(params, options), (resp) => resp);
      case 'collection':
        return this._request(action.callCollection(params, options), (resp) => resp);
      case 'blob':
        return this._request(action.callBlob(params, options), (resp) => resp);
      case 'arraybuffer':
        return this._request(action.callArraybuffer(params, options), (resp) => resp);
      default:
        return this._request(action.call(params, { responseType, ...options }), (resp) => resp);
    }
  }
  //#endregion

  // Cast
  cast<S>(type: string, ModelType?: typeof ODataModel<S>): ODataModel<S> & ModelInterface<S>;
  cast<S, M extends ODataModel<S>>(type: string, ModelType?: typeof ODataModel<S>): M;
  cast<S>(type: string, ModelType?: typeof ODataModel<S>) {
    const resource = this.resource();
    if (!(resource instanceof ODataEntityResource))
      throw new Error(`cast: Can't cast to derived model without ODataEntityResource`);

    return resource.cast<S>(type).asModel(this.toEntity(INCLUDE_DEEP) as { [name: string]: any }, {
      annots: this.annots() as any,
      ModelType,
    });
  }

  @Untracked()
  fetchNavigationProperty<S>(
    name: keyof T | string,
    responseType: 'model' | 'collection',
    options: ODataQueryableOptions<S> = {},
  ): Observable<ODataModel<S> | ODataCollection<S, ODataModel<S>> | null> {
    let nav = this.navigationProperty<S>(name) as ODataNavigationPropertyResource<S>;
    if (options.query !== undefined) nav = nav.query(options.query);
    switch (responseType) {
      case 'model':
        return nav.fetchModel(options);
      case 'collection':
        return nav.fetchCollection(options);
    }
  }

  @Untracked()
  fetchAttribute<P>(
    name: keyof T,
    options: ODataQueryableOptions<P> = {},
  ): Observable<P | ODataModel<P> | ODataCollection<P, ODataModel<P>> | null> {
    const field = this._meta.findField<P>(name);
    if (!field) throw Error(`fetchAttribute: Can't find attribute ${name as string}`);

    if (field.isStructuredType() && field.collection) {
      let collection = field.collectionFactory<P>({ parent: this });
      if (options.query !== undefined) collection = collection.query(options.query);
      return this._request(collection.fetch(options), () => {
        this.assign({ [field.field]: collection }, { reset: true });
        return collection;
      });
    } else if (field.isStructuredType()) {
      let model = field.modelFactory<P>({ parent: this });
      if (options.query !== undefined) model = model.query(options.query);
      return this._request(model.fetch(options), () => {
        this.assign({ [field.field]: model }, { reset: true });
        return model;
      });
    } else {
      let prop = field.resourceFactory<T, P>(this.resource()!) as ODataPropertyResource<P>;
      if (options.query !== undefined) prop = prop.query(options.query);
      return this._request(prop.fetchProperty(options), (resp) => {
        this.assign({ [field.field]: resp }, { reset: true });
        return resp;
      });
    }
  }

  /*
  getAttribute<P>(
    name: keyof T,
  ): (P extends (infer U)[] ? ODataCollection<U, ODataModel<U> & ModelInterface<U>> :
      P extends ArrayBufferLike ? ArrayBuffer :
      P extends Date ? Date :
      P extends object ? ODataModel<P> & ModelInterface<P> : P ) | null;
  getAttribute<M extends ODataModel<keyof T>>(
    name: keyof T,
  ): M | null;
  getAttribute<C extends ODataCollection<keyof T, ODataModel<keyof T>>>(
    name: keyof T,
  ): C | null;
  getAttribute<P>(
    name: keyof T,
  ) {
  */
  getAttribute<P>(
    name: keyof T | string,
  ): P | ODataModel<P> | ODataCollection<P, ODataModel<P>> | null {
    const field = this._meta.findField<P>(name);
    if (!field) throw Error(`getAttribute: Can't find attribute ${name as string}`);

    const value = untracked(() => {
      let model = this._meta.get(this, field) as
        | P
        | ODataModel<P>
        | ODataCollection<P, ODataModel<P>>
        | null;
      if (field.isStructuredType() && model === undefined) {
        if (field.collection) {
          model = field.collectionFactory({ parent: this });
        } else {
          const ref = field.navigation ? (this.referenced(field) as P) : undefined;
          model = ref === null ? null : field.modelFactory({
                  parent: this,
                  value: ref,
                  // The key is known, not a change; without it the model is new and has defaults
                  reset: ref !== undefined,
                });
        }
        // The entity was made from the foreign key, which can be a local change
        this._meta.set(this, field, model, { reset: true, referential: false });
      }
      return model;
    });
    this._track();
    return value;
  }

  @Untracked()
  setAttribute<N>(
    name: keyof T,
    model: ODataModel<N> | ODataCollection<N, ODataModel<N>> | null,
    options?: ODataOptions,
  ): Observable<this> {
    return this.setReference<N>(name, model, options);
  }

  @Untracked()
  setReference<N>(
    name: keyof T | string,
    model: ODataModel<N> | ODataCollection<N, ODataModel<N>> | null,
    options?: ODataOptions,
  ): Observable<this> {
    const reference = (
      this.navigationProperty<N>(name) as ODataNavigationPropertyResource<N>
    ).reference();

    const etag = this.annots().etag;
    let obs$ = NEVER as Observable<any>;
    if (model instanceof ODataModel) {
      obs$ = reference.set(model.asEntity((e) => e.resource()) as ODataEntityResource<N>, {
        etag,
        ...options,
      });
    } else if (model instanceof ODataCollection) {
      obs$ = forkJoin(
        model
          .models()
          .map((m) =>
            reference.add(m.asEntity((e) => e.resource()) as ODataEntityResource<N>, options),
          ),
      );
    } else if (model === null) {
      obs$ = reference.unset({ etag, ...options });
    }
    // The response has no content: hold the given value, already saved in the server
    const { field, referentials } = this._meta.field<N>(name);
    // Without entity there is no foreign key, unless it is part of the key of this model
    const foreignKey = Object.fromEntries(
      referentials
        .filter(
          ({ property }) => this._meta.findField(property, { reset: true })?.isKey() === false,
        )
        .map(({ property }) => [property, null]),
    );
    return this._request(obs$, () =>
      model instanceof ODataCollection
        ? // References are added to the ones that exist
          this.assign({ [field]: model.models() }, { reset: true, remove: false })
        : this.assign({ [field]: model, ...(model === null && foreignKey) }, { reset: true }),
    );
  }

  //#region Model Identity
  get [Symbol.toStringTag]() {
    return 'Model';
  }
  equals(other: ODataModel<T>): boolean {
    if (this === other) return true;
    if (typeof this !== typeof other) return false;
    const meta = this._meta;
    const thisCid = (<any>this)[meta.cid];
    const otherCid = (<any>other)[meta.cid];
    if (thisCid !== undefined && otherCid !== undefined && Types.isEqual(thisCid, otherCid))
      return true;
    if (meta.isEntityType()) {
      const thisKey = this.key();
      const otherKey = other.key();
      if (thisKey !== undefined && otherKey !== undefined && Types.isEqual(thisKey, otherKey))
        return true;
    } else if (meta.isComplexType()) {
      const thisJson = this.toJson();
      const otherJson = other.toJson();
      if (Types.isEqual(thisJson, otherJson)) return true;
    }
    return false;
  }
  //#endregion

  //#region Collection Tools
  collection() {
    return this._parent !== null && ODataModelOptions.isCollection(this._parent[0])
      ? (this._parent[0] as ODataCollection<T, ODataModel<T>>)
      : undefined;
  }

  next(): ODataModel<T> | undefined {
    return this.collection()?.next(this);
  }

  prev(): ODataModel<T> | undefined {
    return this.collection()?.prev(this);
  }
  //#endregion
}
