import { Observable, Subscription } from 'rxjs';
import { finalize } from 'rxjs/operators';
import {
  CID_FIELD_NAME,
  DEFAULT_VERSION,
  EVENT_SPLITTER,
} from '../constants';
import { ODataHelper } from '../helper';
import {
  EntityKey,
  ODataQueryOptions,
  ODataQueryOptionsHandler,
  ODataResource,
  ODataSingletonResource,
} from '../resources';
import {
  ODataEntityResource,
  ODataEntitySetResource,
  ODataNavigationPropertyResource,
  ODataPropertyResource,
} from '../resources';
import type {
  ODataEntitySet,
  ODataStructuredType,
  ODataStructuredTypeFieldParser,
} from '../schema';
import { EdmType, JsonSchemaOptions, ParserOptions } from '../types';
import { Objects, Types } from '../utils';
import { ODataCollection } from './collection';
import { ODataModel } from './model';
import { EventEmitter, untracked } from '@angular/core';
import { Untracked } from './reactive';
import { ODataEntitiesAnnotations, ODataEntityAnnotations } from '../annotations';

export enum ODataModelEventType {
  Change = 'change',
  Reset = 'reset',
  Update = 'update',
  Sort = 'sort',
  Destroy = 'destroy',
  Add = 'add',
  Remove = 'remove',
  Invalid = 'invalid',
  Request = 'request',
  Sync = 'sync',
  Attach = 'attach',
}

export class ODataModelEvent<T> {
  type: ODataModelEventType | string;
  value?: any;
  previous?: any;
  options?: any;

  constructor(
    type: ODataModelEventType | string,
    {
      model,
      collection,
      previous,
      value,
      attr,
      options,
      bubbles,
      chain,
    }: {
      model?: ODataModel<T>;
      collection?: ODataCollection<T, ODataModel<T>>;
      attr?: ODataModelAttribute<any> | number;
      previous?: any;
      value?: any;
      options?: any;
      bubbles?: boolean;
      chain?: [
        ODataModel<any> | ODataCollection<any, ODataModel<any>>,
        ODataModelAttribute<any> | number | null,
      ][];
    } = {},
  ) {
    this.type = type;
    this.model = model;
    this.collection = collection;
    this.previous = previous;
    this.value = value;
    this.options = options;
    this.chain = chain ?? [
      [
        (this.model || this.collection) as ODataModel<any> | ODataCollection<any, ODataModel<any>>,
        attr || null,
      ],
    ];
    this.bubbles = bubbles ?? BUBBLES.indexOf(this.type) !== -1;
  }

  chain: [
    ODataModel<any> | ODataCollection<any, ODataModel<any>>,
    ODataModelAttribute<any> | number | null,
  ][];

  push(
    model: ODataModel<any> | ODataCollection<any, ODataModel<any>>,
    attr: ODataModelAttribute<any> | number,
  ) {
    return new ODataModelEvent<any>(this.type, {
      model: this.model ?? (model instanceof ODataModel ? model : undefined),
      collection:
        this.collection ??
        (model instanceof ODataCollection
          ? (model as ODataCollection<any, ODataModel<any>>)
          : undefined),
      previous: this.previous,
      value: this.value,
      options: {
        ...this.options,
        index: attr instanceof ODataModelAttribute ? attr.name : attr,
      },
      bubbles: this.bubbles,
      chain: [[model, attr], ...this.chain],
    });
  }

  bubbles: boolean;
  stopPropagation() {
    this.bubbles = false;
  }

  visited(model: ODataModel<any> | ODataCollection<any, ODataModel<any>>) {
    return this.chain.some((c) => c[0] === model) && this.chain[this.chain.length - 1][0] !== model;
  }

  canContinueWith(self: ODataModel<T> | ODataCollection<T, ODataModel<T>>) {
    return this.bubbles && !this.visited(self);
  }

  get path() {
    return this.chain
      .map(([, attr], index) =>
        typeof attr === 'number'
          ? `[${attr}]`
          : attr instanceof ODataModelAttribute
            ? index === 0
              ? attr.name
              : `.${attr.name}`
            : '',
      )
      .join('');
  }

  //Reference to the model which the event was dispatched
  model?: ODataModel<T>;
  //Identifies the current model for the event
  get currentModel(): ODataModel<any> | undefined {
    const link = this.chain.find((c) => ODataModelOptions.isModel(c[0]));
    return link !== undefined ? (link[0] as ODataModel<any>) : undefined;
  }

  //Reference to the collection which the event was dispatched
  collection?: ODataCollection<T, ODataModel<T>>;
  //Identifies the current collection for the event
  get currentCollection(): ODataCollection<any, ODataModel<any>> | undefined {
    const link = this.chain.find((c) => ODataModelOptions.isCollection(c[0]));
    return link !== undefined ? (link[0] as ODataCollection<any, ODataModel<any>>) : undefined;
  }
}

export class ODataModelEventEmitter<T> extends EventEmitter<ODataModelEvent<T>> {
  model?: ODataModel<T>;
  collection?: ODataCollection<T, ODataModel<T>>;

  constructor({
    model,
    collection,
  }: {
    model?: ODataModel<T>;
    collection?: ODataCollection<T, ODataModel<T>>;
  } = {}) {
    super();
    this.model = model;
    this.collection = collection;
  }

  trigger(
    type: ODataModelEventType | string,
    {
      collection,
      previous,
      value,
      attr,
      options,
      bubbles,
    }: {
      collection?: ODataCollection<T, ODataModel<T>>;
      attr?: ODataModelAttribute<any> | number;
      previous?: any;
      value?: any;
      options?: any;
      bubbles?: boolean;
    } = {},
  ) {
    const _trigger = (name: string) =>
      this.emit(
        new ODataModelEvent(name, {
          model: this.model,
          collection: collection ?? this.collection,
          previous,
          value,
          attr,
          options,
          bubbles,
        }),
      );
    if (type && EVENT_SPLITTER.test(type)) {
      for (const name of type.split(EVENT_SPLITTER)) {
        _trigger(name);
      }
    } else {
      _trigger(type);
    }
  }
}

export const BUBBLES: (ODataModelEventType | string)[] = [
  ODataModelEventType.Change,
  ODataModelEventType.Reset,
  ODataModelEventType.Update,
  ODataModelEventType.Destroy,
  ODataModelEventType.Add,
  ODataModelEventType.Remove,
];

export const INCLUDE_SHALLOW = {
  include_concurrency: true,
  include_computed: true,
  include_key: true,
  include_id: false,
};

export const INCLUDE_DEEP = {
  include_navigation: true,
  include_non_field: true,
  ...INCLUDE_SHALLOW,
};

export enum ODataModelState {
  Added,
  Deleted,
  Modified,
  Unchanged,
  Detached
}

export type ModelInterface<T> = {
  [P in keyof T]: T[P] extends (infer U)[]
    ? ODataCollection<U, ODataModel<U> & ModelInterface<U>>
    : T[P] extends object
      ? ODataModel<T[P]> & ModelInterface<T[P]>
      : T[P];
};

export type ModelOptions = {
  cid?: string;
  fields: Map<string, ModelFieldOptions>;
};

export type ModelFieldOptions = {
  field?: string;
  parser?: ODataStructuredTypeFieldParser<any>;
  default?: any;
  required?: boolean;
  concurrency?: boolean;
  maxLength?: number;
  minLength?: number;
  min?: number;
  max?: number;
  pattern?: RegExp;
};

export function Model({ cid = CID_FIELD_NAME }: { cid?: string } = {}) {
  return <T extends { new (...args: any[]): {} }>(constructor: T) => {
    const Klass = <any>constructor;
    if (!Klass.hasOwnProperty('options'))
      Klass.options = {
        fields: new Map<string, ModelFieldOptions>(),
      } as ModelOptions;
    Klass.options.cid = cid;
    return constructor;
  };
}

export function ModelField({ name, ...options }: { name?: string } & ModelFieldOptions = {}) {
  return (target: any, key: string): void => {
    const Klass = target.constructor;
    if (!Klass.hasOwnProperty('options'))
      Klass.options = {
        fields: new Map<string, ModelFieldOptions>(),
      } as ModelOptions;
    options.field = name ?? key;
    Klass.options.fields.set(key, options);
  };
}

export type ODataModelFieldOptions<F> = ModelFieldOptions & {
  name: string;
  field: string;
  parser: ODataStructuredTypeFieldParser<F>;
};

export class ODataModelField<F> {
  name: string;
  field: string;
  parser: ODataStructuredTypeFieldParser<F>;
  options: ODataModelOptions<any>;
  default?: any;
  minLength?: number;
  min?: number;
  max?: number;
  pattern?: RegExp;
  parserOptions?: ParserOptions;

  constructor(
    options: ODataModelOptions<any>,
    { name, field, parser, ...opts }: ODataModelFieldOptions<F>,
  ) {
    this.options = options;
    this.name = name;
    this.field = field;
    this.parser = parser;
    this.default = opts.default || parser.default;
    this.minLength = opts.minLength;
    this.min = opts.min;
    this.max = opts.max;
    this.pattern = opts.pattern;
  }

  get type() {
    return this.parser.type;
  }

  get navigation() {
    return this.parser.navigation;
  }

  get collection() {
    return this.parser.collection;
  }

  annotatedValue<T>(term: string | RegExp) {
    return this.parser.annotatedValue<T>(term);
  }

  configure({ options }: { options: ParserOptions }) {
    this.parserOptions = options;
    if (this.default !== undefined) this.default = this.deserialize(this.default, options);
  }

  isKey() {
    return this.parser.isKey();
  }

  isComputed() {
    return this.parser.isComputed();
  }

  isOptimisticConcurrency() {
    return this.parser.isOptimisticConcurrency();
  }

  hasReferentials() {
    return this.parser.hasReferentials();
  }

  get referentials() {
    return this.parser.referentials;
  }

  isStructuredType() {
    return this.parser.isStructuredType();
  }

  structuredType() {
    const structuredType = this.options.api.findStructuredType<F>(this.type);
    //Throw error if not found
    if (!structuredType) throw new Error(`Could not find structured type for ${this.parser.type}`);
    return structuredType;
  }

  isEnumType() {
    return this.parser.isEnumType();
  }

  isEdmType() {
    return this.parser.isEdmType();
  }

  enumType() {
    const enumType = this.options.api.findEnumType<F>(this.type);
    //Throw error if not found
    if (!enumType) throw new Error(`Could not find enum type for ${this.parser.type}`);
    return enumType;
  }

  validate(
    value: any,
    {
      method,
      navigation = false,
    }: {
      method: 'create' | 'update' | 'modify';
      navigation?: boolean;
    },
  ) {
    if (ODataModelOptions.isModel(value)) {
      return !value.isValid({ method, navigation }) ? value._errors : undefined;
    } else if (ODataModelOptions.isCollection(value)) {
      return value.models().some((m: ODataModel<any>) => !m.isValid({ method, navigation }))
        ? value.models().map((m: ODataModel<any>) => m._errors)
        : undefined;
    } else {
      const errors = this.parser?.validate(value, { method, navigation }) ?? [];
      if (
        this.minLength !== undefined &&
        typeof value === 'string' &&
        value.length < this.minLength
      ) {
        if (errors.indexOf('minlength') === -1) errors.push(`minlength`);
      }
      if (this.min !== undefined && typeof value === 'number' && value < this.min) {
        if (errors.indexOf('min') === -1) errors.push(`min`);
      }
      if (this.max !== undefined && typeof value === 'number' && value > this.max) {
        if (errors.indexOf('max') === -1) errors.push(`max`);
      }
      if (this.pattern !== undefined && typeof value === 'string' && !this.pattern.test(value)) {
        if (errors.indexOf('pattern') === -1) errors.push(`pattern`);
      }
      return !Types.isEmpty(errors) ? errors : undefined;
    }
  }

  defaults(): any {
    const meta = this.isStructuredType() ? this.options.api.optionsForType(this.type) : undefined;
    const defaultValue = meta !== undefined ? meta.defaults() : this.default;
    return defaultValue !== undefined && this.collection ? [defaultValue] : defaultValue; 
  }

  deserialize(value: any, options?: ParserOptions): F | F[] {
    const parserOptions = options ?? this.parserOptions;
    return this.parser.deserialize(value, parserOptions);
  }

  serialize(value: F, options?: ParserOptions): any {
    const parserOptions = options ?? this.parserOptions;
    return this.parser.serialize(value, parserOptions);
  }

  encode(value: F, options?: ParserOptions): any {
    const parserOptions = options ?? this.parserOptions;
    return this.parser.encode(value, parserOptions);
  }

  resourceFactory<T, F>(
    base: ODataResource<T>,
  ): ODataNavigationPropertyResource<F> | ODataPropertyResource<F> {
    if (
      !(
        base instanceof ODataEntityResource ||
        base instanceof ODataNavigationPropertyResource ||
        base instanceof ODataPropertyResource
      )
    )
      throw new Error("Can't build resource for non compatible base type");
    return this.navigation
      ? (base as ODataEntityResource<T>).navigationProperty<F>(this.parser.name)
      : (base as ODataEntityResource<T>).property<F>(this.parser.name);
  }

  annotationsFactory<T, F>(
    base: ODataEntityAnnotations<T>,
  ): ODataEntityAnnotations<F> | ODataEntitiesAnnotations<F> {
    return this.parser.collection
      ? base.property(this.parser.name as keyof T, 'collection')
      : base.property(this.parser.name as keyof T, 'single');
  }

  modelFactory<F>({
    parent,
    value,
    reset,
  }: {
    parent: ODataModel<any>;
    value?: Partial<F> | { [name: string]: any };
    reset?: boolean;
  }): ODataModel<F> {
    // Model
    const annots = this.annotationsFactory(parent.annots()) as ODataEntityAnnotations<F>;
    let Model = this.options.api.modelForType(this.type);
    if (Model === undefined) throw Error(`No Model type for ${this.name}`);
    if (value !== undefined) {
      annots.update(value);
    }

    if (annots?.type !== undefined && Model.meta !== null) {
      const meta = Model.meta.findChildOptions((o) =>
        o.isTypeOf(annots.type as string),
      )?.structuredType;
      if (meta !== undefined && meta.model !== undefined)
        // Change to child model
        Model = meta.model;
    }

    return Model.factory((value || {}) as Partial<F> | { [name: string]: any }, {
      annots,
      reset,
      parent: [parent, this],
    }) as ODataModel<F>;
  }

  collectionFactory<F>({
    parent,
    value,
    reset,
  }: {
    parent: ODataModel<any>;
    value?: Partial<F>[] | { [name: string]: any }[];
    reset?: boolean;
  }): ODataCollection<F, ODataModel<F>> {
    // Collection Factory
    const annots = this.annotationsFactory(parent.annots()) as ODataEntitiesAnnotations<F>;
    const Collection = this.options.api.collectionForType(this.type);
    if (Collection === undefined) throw Error(`No Collection type for ${this.name}`);
    return Collection.factory((value || []) as Partial<F>[] | { [name: string]: any }[], {
      annots: annots,
      reset,
      parent: [parent, this],
    }) as ODataCollection<F, ODataModel<F>>;
  }
}

export class ODataModelAttribute<T> {
  private state: ODataModelState = ODataModelState.Unchanged;
  private value?: T | ODataModel<T> | ODataCollection<T, ODataModel<T>> | null;
  private change?: T | ODataModel<T> | ODataCollection<T, ODataModel<T>> | null;
  private subscription?: Subscription;
  private seen?: { value: ODataModel<T> | ODataCollection<T, ODataModel<T>>; revision: number };
  events$ = new ODataModelEventEmitter<T>();

  constructor(
    private _model: ODataModel<any>,
    private _field: ODataModelField<T>,
  ) {}

  get type() {
    return this._field.type;
  }

  get navigation() {
    return this._field.navigation;
  }

  isComputed() {
    return this._field.isComputed();
  }
  isOptimisticConcurrency() {
    return this._field.isOptimisticConcurrency();
  }

  get referentials() {
    return this._field.referentials;
  }

  get options() {
    return this._field.options;
  }

  get name() {
    return this._field.name;
  }

  get field() {
    return this._field;
  }

  get fieldName() {
    return this._field.field;
  }

  isStructuredType() {
    return this._field.isStructuredType();
  }

  get(): T | ODataModel<T> | ODataCollection<T, ODataModel<T>> | null | undefined {
    return this.state === ODataModelState.Unchanged ? this.value : this.change;
  }

  set(
    value: T | ODataModel<T> | ODataCollection<T, ODataModel<T>> | null | undefined,
    reset: boolean = false,
    reparent: boolean = false,
  ) {
    const current = this.get();
    const state = this.state;

    if (ODataModelOptions.isModel(current) || ODataModelOptions.isCollection(current))
      this.unlink(
        current as ODataModel<T> | ODataCollection<T, ODataModel<T>>,
        //this.value !== current
      );

    const modified =
      ODataModelOptions.isModel(current) && ODataModelOptions.isModel(value)
        ? !(current as ODataModel<T>).equals(value as ODataModel<T>)
        : ODataModelOptions.isCollection(current) && ODataModelOptions.isCollection(value)
          ? !(current as ODataCollection<T, ODataModel<T>>).equals(
              value as ODataCollection<T, ODataModel<T>>,
            )
          : !Types.isEqual(current, value);
    if (reset) {
      this.value = value;
      this.state = ODataModelState.Unchanged;
    } else if (Types.isEqual(value, this.value)) {
      this.state = ODataModelState.Unchanged;
    } else if (modified) {
      this.change = value;
      this.state = current !== undefined ? ODataModelState.Modified : ODataModelState.Added;
    }
    if (ODataModelOptions.isModel(value) || ODataModelOptions.isCollection(value)) {
      this.link(value as ODataModel<T> | ODataCollection<T, ODataModel<T>>, reparent);
    }
    // A nested value can be replaced by another instance of the same entity
    const replaced =
      this.get() !== current &&
      (ODataModelOptions.isModel(current) || ODataModelOptions.isCollection(current));
    if (modified || replaced || this.state !== state) this._model._touch();
    return modified;
  }

  /**
   * Record the revision of the nested model or collection held by the attribute.
   * @returns true if the same nested value changed its revision since the last record
   */
  syncRevision(): boolean {
    const value = this.get();
    if (!(ODataModelOptions.isModel(value) || ODataModelOptions.isCollection(value))) {
      this.seen = undefined;
      return false;
    }
    const nested = value as ODataModel<T> | ODataCollection<T, ODataModel<T>>;
    const revision = nested.revision();
    const changed = this.seen?.value === nested && this.seen.revision !== revision;
    this.seen = { value: nested, revision };
    return changed;
  }

  isModified({
    include_navigation = false,
    visited = new Set(),
  }: {
    include_navigation?: boolean;
    visited?: Set<ODataModel<any> | ODataCollection<any, ODataModel<any>>>;
  } = {}): boolean {
    const current = this.get();
    return (
      this.state !== ODataModelState.Unchanged ||
      ((ODataModelOptions.isModel(current) || ODataModelOptions.isCollection(current)) &&
        (current as ODataModel<T> | ODataCollection<T, ODataModel<T>>).isModified({
          include_navigation,
          visited,
        }))
    );
  }

  /**
   * Go back to the original value. Complex values are part of the entity and discard their own
   * changes too; the entities of a navigation property keep theirs by default.
   * @param silent If true, the nested values do not trigger events
   * @param include_navigation If true, reset the entities of a navigation property too
   * @param include_value If true, reset the value of a navigation property, but not the
   * navigation properties inside it
   * @param visited Models and collections already reset, to stop at cycles
   * @returns true if something was reverted
   */
  reset({
    silent = false,
    include_navigation = false,
    include_value = include_navigation,
    visited = new Set(),
  }: {
    silent?: boolean;
    include_navigation?: boolean;
    include_value?: boolean;
    visited?: Set<ODataModel<any> | ODataCollection<any, ODataModel<any>>>;
  } = {}): boolean {
    const current = this.get();
    if (ODataModelOptions.isModel(current) || ODataModelOptions.isCollection(current))
      this.unlink(current as ODataModel<T> | ODataCollection<T, ODataModel<T>>);
    let reverted = false;
    if (this.state !== ODataModelState.Unchanged) {
      this.state = ODataModelState.Unchanged;
      this._model._touch();
      reverted = true;
    }
    if (ODataModelOptions.isModel(this.value) || ODataModelOptions.isCollection(this.value)) {
      const value = this.value as ODataModel<T> | ODataCollection<T, ODataModel<T>>;
      if (!this.navigation || include_value) {
        const revision = value.revision();
        value.reset({ silent, include_navigation, visited });
        if (value.revision() !== revision) reverted = true;
      }
      this.link(value);
    }
    this.syncRevision();
    return reverted;
  }

  private link(
    value: ODataModel<T> | ODataCollection<T, ODataModel<T>>,
    reparent: boolean = false,
  ) {
    this.subscription = value.events$.subscribe((e) => this.events$.emit(e));
    if (reparent) {
      value._parent = [this._model, this._field];
    }
  }

  private unlink(
    value: ODataModel<T> | ODataCollection<T, ODataModel<T>>,
    reparent: boolean = false,
  ) {
    this.subscription?.unsubscribe();
    this.subscription = undefined;
    if (reparent) {
      value._parent = null;
    }
  }
}

export type ODataModelEntry<T, M extends ODataModel<T>> = {
  state: ODataModelState;
  model: M;
  key?: EntityKey<T> | { [name: string]: any };
  subscription?: Subscription;
  revision?: number;
  // Place of a deleted entry among the unchanged ones, to restore it
  position?: number;
};

export class ODataModelOptions<T> {
  pool: Map<string, ODataModel<any>> = new Map<string, ODataModel<any>>();
  name: string;
  cid: string;
  base?: string;
  private _fields: ODataModelField<any>[] = [];
  structuredType: ODataStructuredType<T>;
  entitySet?: ODataEntitySet;
  // Hierarchy
  parent?: ODataModelOptions<any>;
  children: ODataModelOptions<any>[] = [];
  events$ = new ODataModelEventEmitter<T>();

  constructor({
    config,
    structuredType,
  }: {
    config: ModelOptions;
    structuredType: ODataStructuredType<T>;
  }) {
    this.name = structuredType.name;
    this.base = structuredType.base;
    this.structuredType = structuredType;
    this.cid = config?.cid ?? CID_FIELD_NAME;
    config.fields.forEach((value, key) => this.addField<any>(key, value));
  }

  modelFactory<T>(
    Model: typeof ODataModel<T>,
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
    if (!(this.structuredType.isEntityType() && this.structuredType.isSimpleKey()))
      return new Model(data, { parent, resource, annots, reset }) as ODataModel<T>;
    let key = this.resolveKey(data);
    if (key !== undefined) {
      const model = this.pool.get(key.toString()) as ODataModel<T> | undefined;
      if (model !== undefined) {
        model.assign(data, { reset, reparent: true });
        if (parent !== undefined) model._parent = parent;
        if (resource !== undefined) model.attach(resource);
        if (annots !== undefined) model._annotations = annots;
        return model;
      }
    }

    const model = new Model(data, { parent, resource, annots, reset }) as ODataModel<T>;
    if (key !== undefined) this.pool.set(key.toString(), model);
    return model;
  }

  collectionFactory<T>(
    Collection: typeof ODataCollection<T, ODataModel<T>>,
    entities: Partial<T>[] | { [name: string]: any }[] = [],
    {
      parent,
      resource,
      annots,
      model,
      reset = false,
    }: {
      parent?: [ODataModel<any>, ODataModelField<any>] | null;
      resource?:
        | ODataEntitySetResource<T>
        | ODataNavigationPropertyResource<T>
        | ODataPropertyResource<T>;
      annots?: ODataEntitiesAnnotations<T>;
      model?: typeof ODataModel;
      reset?: boolean;
    } = {},
  ) {
    return new Collection(entities, { parent, resource, annots, reset, model });
  }

  get api() {
    return this.structuredType.api;
  }

  type({ alias = false }: { alias?: boolean } = {}) {
    return this.structuredType.type({ alias });
  }

  isOpenType() {
    return this.structuredType.isOpenType();
  }

  isEntityType() {
    return this.structuredType.isEntityType();
  }

  isComplexType() {
    return this.structuredType.isComplexType();
  }

  isTypeOf(type: string) {
    return this.structuredType.type() === type;
  }

  toJsonSchema(options?: JsonSchemaOptions<T>) {
    return this.structuredType.toJsonSchema(options);
  }

  isModelFor(entity: T | { [name: string]: any }) {
    // Resolve By Type
    const type = this.api.options.helper.type(entity as { [name: string]: any });
    if (type && this.isTypeOf(type)) return true;
    // Resolve By fields
    const keys = Object.keys(entity as { [name: string]: any });
    const names = this.fields({
      include_navigation: true,
      include_parents: true,
    }).map((f) => f.name);
    return keys.every((key) => names.includes(key));
  }

  findChildOptions(
    predicate: (options: ODataModelOptions<any>) => boolean,
  ): ODataModelOptions<any> | undefined {
    if (predicate(this)) return this;
    let match: ODataModelOptions<any> | undefined;
    for (const ch of this.children) {
      match = ch.findChildOptions(predicate);
      if (match !== undefined) break;
    }
    return match;
  }

  configure({ options }: { options: ParserOptions }) {
    if (this.base !== undefined) {
      this.parent = this.api.optionsForType(this.base) as ODataModelOptions<any>;
      if (this.parent !== undefined) this.parent.children.push(this);
    }
    this.entitySet = this.api.findEntitySetForEntityType(this.type());
    this._fields.forEach((field) => field.configure({ options, }));
  }

  fields({
    include_navigation,
    include_parents,
  }: {
    include_parents: boolean;
    include_navigation: boolean;
  }): ODataModelField<any>[] {
    return [
      ...(include_parents && this.parent !== undefined
        ? this.parent.fields({ include_navigation, include_parents })
        : []),
      ...this._fields.filter((field) => include_navigation || !field.navigation),
    ];
  }

  field<F>(name: keyof T | string) {
    const field = this.findField<F>(name);
    //Throw error if not found
    if (!field) throw new Error(`No field with name ${name as string}`);
    return field as ODataModelField<F>;
  }

  findField<F>(
    name: keyof T | string,
    { reset }: { reset?: boolean } = {},
  ): ODataModelField<F> | undefined {
    return this.fields({
      include_parents: true,
      include_navigation: true,
    }).find(
      (modelField: ODataModelField<F>) =>
        (reset && modelField.field === name) || modelField.name === name,
    ) as ODataModelField<F> | undefined;
  }

  addField<F>(name: string, options: ModelFieldOptions) {
    const { field, parser, ...opts } = options;
    if (field === undefined || name === undefined)
      throw new Error('Model Properties need name and field');
    const fieldParser = parser ?? this.structuredType.field<F>(field as keyof T);
    if (fieldParser === undefined) throw new Error(`No parser for ${field} with name = ${name}`);
    const modelField = new ODataModelField<F>(this, {
      name,
      field,
      parser: fieldParser,
      ...opts,
    });
    this._fields.push(modelField);
    return modelField;
  }

  tsToEdm: Record<string, EdmType> = {
    string: EdmType.String,
    number: EdmType.Int32,
    bigint: EdmType.Int64,
    boolean: EdmType.Boolean,
  };
  private modelFieldFactory<F>(self: ODataModel<T>, name: string, type: EdmType | string) {
    const structuredFieldParser = this.structuredType.addField<F>(name, {
      type,
    });
    structuredFieldParser.configure({
      parserForType: (type: EdmType | string) => this.api.parserForType(type),
      options: this.api.options,
    });
    const modelField = this.addField<F>(name, {
      field: name,
      parser: structuredFieldParser,
    });
    modelField.configure({
      options: this.api.options
    });
    Object.defineProperty(self, modelField.name, {
      configurable: true,
      get: () => this.get(self, modelField as ODataModelField<any>),
      set: (value: any) => this.set(self, modelField as ODataModelField<any>, value),
    });
    return modelField;
  }

  attach(
    self: ODataModel<T>,
    resource:
      | ODataEntityResource<T>
      | ODataNavigationPropertyResource<T>
      | ODataPropertyResource<T>
      | ODataSingletonResource<T>,
  ) {
    if (
      self._resource !== null &&
      resource.outgoingType() !== self._resource.outgoingType() &&
      !self._resource.isSubtypeOf(resource)
    )
      throw new Error(
        `Can't attach ${resource.outgoingType()} to ${self._resource.outgoingType()}`,
      );

    const current = self._resource;
    if (current === null || !current.isEqualTo(resource)) {
      self._resource = resource;
      self.events$.trigger(ODataModelEventType.Attach, {
        previous: current,
        value: resource,
      });
    }
  }

  //# region Resource
  static chain(
    child: ODataModel<any> | ODataCollection<any, ODataModel<any>>,
  ): [ODataModel<any> | ODataCollection<any, ODataModel<any>>, ODataModelField<any> | null][] {
    const chain = [] as any[];
    let tuple:
      | [ODataModel<any> | ODataCollection<any, ODataModel<any>>, ODataModelField<any> | null]
      | null = [child, null];
    while (tuple !== null) {
      const parent = tuple as [
        ODataModel<any> | ODataCollection<any, ODataModel<any>>,
        ODataModelField<any> | null,
      ];
      if (chain.some((p) => p[0] === parent[0])) break;
      chain.splice(0, 0, parent);
      tuple = tuple[0]._parent;
    }
    return chain;
  }

  static resource<T>(
    child: ODataModel<T> | ODataCollection<T, ODataModel<T>>,
  ): ODataResource<T> | null {
    let resource: ODataResource<any> | null = null;
    let prevField: ODataModelField<any> | null = null;
    for (const [model, field] of ODataModelOptions.chain(child)) {
      resource = resource ?? (model._resource?.clone() as ODataResource<T>);
      // Break if no resource
      if (resource === null) break;
      // Resolve Key
      if (
        (prevField === null || prevField.collection) &&
        ODataModelOptions.isModel(model) &&
        (model as ODataModel<any>)._meta.isEntityType()
      ) {
        const key = (model as ODataModel<any>).key({ field_mapping: true }) as EntityKey<any>;
        if (key !== undefined) {
          resource =
            resource instanceof ODataEntitySetResource
              ? resource.entity(key)
              : (resource as ODataEntityResource<T>).key(key);
        }
      }
      if (field !== null) {
        // Resolve Structured Type Cast
        const resourceType = resource.structuredType();
        const fieldType = field.options.structuredType;
        if (
          resourceType !== undefined &&
          fieldType !== undefined &&
          fieldType !== resourceType &&
          fieldType.isSubtypeOf(resourceType)
        ) {
          resource = resource.cast<any>(fieldType.type());
        }
        // Build Resource from field
        resource = field.resourceFactory<any, any>(resource);
      } else if (model._resource !== null) {
        // Apply parameters from model._resource to new resource
        model._resource.query((qs) => resource?.query((qd) => qd.restore(qs.store())));
      }
      prevField = field;
    }
    return resource;
  }

  collectionResourceFactory(
    query?: ODataQueryOptions<T>,
  ):
    | ODataEntitySetResource<T>
    | ODataNavigationPropertyResource<T>
    | ODataPropertyResource<T>
    | null {
    if (this.entitySet === undefined) return null;
    return ODataEntitySetResource.factory<T>(this.api, {
      path: this.entitySet.name,
      type: this.entitySet.entityType,
      query,
    });
  }

  modelResourceFactory(
    query?: ODataQueryOptions<T>,
  ):
    | ODataEntityResource<T>
    | ODataNavigationPropertyResource<T>
    | ODataPropertyResource<T>
    | ODataSingletonResource<T>
    | null {
    const resource = this.collectionResourceFactory(query);
    if (resource instanceof ODataEntitySetResource) return resource.entity();
    return resource as
      | ODataEntityResource<T>
      | ODataNavigationPropertyResource<T>
      | ODataPropertyResource<T>
      | ODataSingletonResource<T>
      | null;
  }
  //#endregion

  bind(
    self: ODataModel<T>,
    {
      parent,
      resource,
      annots,
    }: {
      parent?:
        | [ODataModel<any> | ODataCollection<any, ODataModel<any>>, ODataModelField<any> | null]
        | null;
      resource?: ODataResource<T> | null;
      annots?: ODataEntityAnnotations<T>;
    } = {},
  ) {
    // Events
    self.events$.subscribe((e) => this.events$.emit(e));

    // Parent
    if (parent !== undefined) {
      self._parent = parent;
    }

    // Resource
    if (self._parent === null && resource === undefined) resource = this.modelResourceFactory();
    if (resource) {
      this.attach(
        self,
        resource as
          | ODataEntityResource<T>
          | ODataPropertyResource<T>
          | ODataNavigationPropertyResource<T>
          | ODataSingletonResource<T>,
      );
    }

    // Annotations
    self._annotations = annots ?? new ODataEntityAnnotations(ODataHelper[DEFAULT_VERSION]);

    // Fields
    this.fields({
      include_navigation: true,
      include_parents: true,
    }).forEach((field) => {
      Object.defineProperty(self, field.name, {
        configurable: true,
        get: () => this.get(self, field as ODataModelField<any>),
        set: (value: any) => this.set(self, field as ODataModelField<any>, value),
      });
    });
  }

  query(
    self: ODataModel<T>,
    resource:
      | ODataEntityResource<T>
      | ODataPropertyResource<T>
      | ODataNavigationPropertyResource<T>
      | ODataSingletonResource<T>,
    func: (q: ODataQueryOptionsHandler<T>, s?: ODataStructuredType<T>) => void,
  ) {
    resource.query(func);
    this.attach(self, resource);
    return self;
  }

  resolveKey(
    value: ODataModel<T> | T | { [name: string]: any },
    {
      field_mapping = false,
      resolve = true,
      single = true,
    }: { field_mapping?: boolean; resolve?: boolean; single?: boolean } = {},
  ): EntityKey<T> | { [name: string]: any } | undefined {
    const keyTypes = this.structuredType.keys({ include_parents: true });
    const key = new Map<string, any>();
    for (const kt of keyTypes) {
      let v = value as any;
      let options = this as ODataModelOptions<any> | undefined;
      let field: ODataModelField<any> | undefined;
      for (const name of kt.name.split('/')) {
        if (options === undefined) break;
        field = options
          .fields({ include_navigation: false, include_parents: true })
          .find((field: ODataModelField<any>) => field.field === name);
        if (field !== undefined) {
          v = Types.isPlainObject(v) || ODataModelOptions.isModel(v) ? v[field.name] : v;
          options = field.isStructuredType() ? this.api.optionsForType(field.type) : undefined;
        }
      }
      if (field === undefined) return undefined;
      let name = field_mapping ? field.field : field.name;
      if (kt.alias !== undefined) name = kt.alias;
      key.set(name, v);
    }
    if (key.size === 0) return undefined;
    return resolve ? Objects.resolveKey(key, { single }) : Object.fromEntries(key);
  }

  resolveReferential(
    value: ODataModel<T> | T | { [name: string]: any } | null,
    attr: ODataModelAttribute<any> | ODataModelField<any>,
    {
      field_mapping = false,
      resolve = true,
      single = false,
    }: { field_mapping?: boolean; resolve?: boolean; single?: boolean } = {},
  ): { [name: string]: any } | null | undefined {
    const referential = new Map<string, any>();
    for (const ref of attr.referentials) {
      const from = this.fields({
        include_navigation: false,
        include_parents: true,
      }).find((p: any) => p.field === ref.referencedProperty);
      const to = attr.options
        .fields({ include_navigation: false, include_parents: true })
        .find((field: ODataModelField<any>) => field.field === ref.property);
      if (from !== undefined && to !== undefined) {
        const name = field_mapping ? to.field : to.name;
        referential.set(name, value && (value as any)[from.name]);
      }
    }
    if (referential.size === 0) return undefined;
    if (referential.size === 1 && Array.from(referential.values())[0] === null) return null;
    return resolve ? Objects.resolveKey(referential, { single }) : Object.fromEntries(referential);
  }

  resolveReferenced(
    value: ODataModel<T> | T | { [name: string]: any } | null,
    attr: ODataModelAttribute<any> | ODataModelField<any>,
    {
      field_mapping = false,
      resolve = true,
      single = false,
    }: { field_mapping?: boolean; resolve?: boolean; single?: boolean } = {},
  ): { [name: string]: any } | null | undefined {
    const referenced = new Map<string, any>();
    for (const ref of attr.referentials) {
      const from = this.fields({
        include_navigation: false,
        include_parents: true,
      }).find((field: ODataModelField<any>) => field.field === ref.property);
      const meta = attr.isStructuredType() ? this.api.optionsForType(attr.type) : undefined;
      const to = meta
        ?.fields({ include_navigation: false, include_parents: true })
        .find((field: ODataModelField<any>) => field.field === ref.referencedProperty);
      if (from !== undefined && to !== undefined) {
        const name = field_mapping ? to.field : to.name;
        referenced.set(name, value && (value as any)[from.name]);
      }
    }
    if (referenced.size === 0) return undefined;
    if (referenced.size === 1 && Array.from(referenced.values())[0] === null) return null;
    return resolve ? Objects.resolveKey(referenced, { single }) : Object.fromEntries(referenced);
  }

  validate(
    self: ODataModel<T>,
    {
      method,
      navigation = false,
    }: {
      method: 'create' | 'update' | 'modify';
      navigation?: boolean;
    },
  ): { [name: string]: string[] } | undefined {
    const errors = this.fields({
      include_parents: true,
      include_navigation: navigation,
    }).reduce((acc, field) => {
      const value = this.get(self, field.name);
      const errs = field.validate(value, { method });
      return errs !== undefined ? Object.assign(acc, { [field.name]: errs }) : acc;
    }, {});
    return !Types.isEmpty(errors) ? errors : undefined;
  }

  defaults(): T | { [name: string]: any } | undefined {
    const defs = this.fields({
      include_navigation: false,
      include_parents: true,
    }).reduce((acc, field) => {
      const value = field.defaults();
      return value !== undefined ? Object.assign(acc, { [field.name]: value }) : acc;
    }, {});
    return !Types.isEmpty(defs) ? defs : undefined;
  }

  isModified(
    self: ODataModel<T>,
    {
      include_navigation = false,
      visited = new Set(),
    }: {
      include_navigation?: boolean;
      visited?: Set<ODataModel<any> | ODataCollection<any, ODataModel<any>>>;
    } = {},
  ): boolean {
    // Already being checked by the caller
    if (visited.has(self)) return false;
    visited.add(self);
    self._track();
    return [...self._attributes.values()]
      .filter((attr) => !attr.navigation || include_navigation)
      .some((attr) => attr.isModified({ include_navigation, visited }));
  }

  isNew(self: ODataModel<T>) {
    return this.resolveKey(self) !== undefined;
  }

  withResource<R, M extends ODataModel<T>>(
    self: M,
    resource:
      | ODataEntityResource<T>
      | ODataPropertyResource<T>
      | ODataNavigationPropertyResource<T>
      | ODataSingletonResource<T>
      | null,
    ctx: (model: M) => R,
  ): R {
    // Push
    self.pushResource(resource);
    // Execute function
    const result = ctx(self);
    if (result instanceof Observable) {
      return (result as any).pipe(
        finalize(() => {
          // Pop
          self.popResource();
        }),
      );
    } else {
      // Pop
      self.popResource();
      return result;
    }
  }

  asEntity<R, M extends ODataModel<T>>(self: M, ctx: (model: M) => R): R {
    // Clone query from resource
    const query = untracked(() => self.resource()?.cloneQuery<T>());
    // Build new resource
    const resource = this.modelResourceFactory(query);
    return this.withResource(self, resource, ctx);
  }

  toEntity(
    self: ODataModel<T>,
    {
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
    } = {},
  ): T | { [name: string]: any } {
    self._track();
    let entity: any = [...self._attributes.values()]
      .filter(
        // Chain
        (attr) => chain.every((c) => c !== attr.get()),
      )
      .filter(
        // Changes only
        (attr) => !changes_only || (changes_only && attr.isModified({ include_navigation })),
      )
      .filter(
        (attr) =>
          // Navigation
          (include_navigation && attr.navigation && attr.get() !== null) || !attr.navigation,
      )
      .reduce((acc, attr) => {
        const name = field_mapping ? attr.fieldName : attr.name;
        let value: any = attr.get();
        const computed = attr.isComputed();
        const navigation = attr.navigation;
        const concurrency = attr.isOptimisticConcurrency();
        if (ODataModelOptions.isModel(value)) {
          value = (value as ODataModel<any>).toEntity({
            client_id,
            include_navigation,
            include_concurrency,
            include_computed,
            include_non_field,
            field_mapping,
            changes_only: changes_only && !!navigation,
            include_key: include_key && !!navigation,
            include_id: include_id && !!navigation,
            chain: [self, ...chain],
          });
        } else if (ODataModelOptions.isCollection(value)) {
          value = (value as ODataCollection<any, ODataModel<any>>).toEntities({
            client_id,
            include_navigation,
            include_concurrency,
            include_computed,
            include_non_field,
            field_mapping,
            changes_only: changes_only && !!navigation,
            include_key: include_key && !!navigation,
            include_id: include_id && !!navigation,
            chain: [self, ...chain],
          });
        }
        if (include_concurrency && concurrency) {
          return Object.assign(acc, { [name]: value });
        } else if (include_computed && computed) {
          return Object.assign(acc, { [name]: value });
        } else if (changes_only && attr.isModified()) {
          return Object.assign(acc, { [name]: value });
        } else if (!changes_only && !concurrency && !computed) {
          return Object.assign(acc, { [name]: value });
        }
        return acc;
      }, {});

    if (include_non_field) {
      const names = Object.keys(entity);
      // Attributes from object (attributes for object)
      const nonFieldAttrs = Object.entries(self)
        .filter(([k]) => names.indexOf(k) === -1 && !k.startsWith('_') && !k.endsWith('$'))
        .reduce((acc, [k, v]) => Object.assign(acc, { [k]: v }), {});
      entity = { ...entity, ...nonFieldAttrs };
    }

    // Add client_id
    if (client_id) {
      (<any>entity)[this.cid] = (<any>self)[this.cid];
    }

    // Add key
    if (include_key) {
      entity = {
        ...entity,
        ...(this.resolveKey(self, { field_mapping, resolve: false }) as {}),
      };
    }

    // Add id
    if (include_id) {
      self.asEntity((e) => {
        const resource = e.resource();
        if (resource) entity[this.api.options.helper.ODATA_ID] = `${resource.clearQuery()}`;
      });
    }

    // Add type
    if (
      self._parent !== null &&
      ((ODataModelOptions.isModel(self._parent[0]) &&
        self._parent[1] !== null &&
        this.api.optionsForType(self._parent[1].type) !== self._meta) ||
        (ODataModelOptions.isCollection(self._parent[0]) &&
          (self._parent[0] as ODataCollection<any, ODataModel<any>>)._model.meta !== self._meta))
    ) {
      entity[this.api.options.helper.ODATA_TYPE] = `#${this.structuredType.type()}`;
    }

    return entity as T | { [name: string]: any };
  }

  @Untracked()
  reset(
    self: ODataModel<T>,
    {
      name,
      silent = false,
      include_navigation = false,
      visited = new Set(),
    }: {
      name?: string;
      silent?: boolean;
      include_navigation?: boolean;
      visited?: Set<ODataModel<any> | ODataCollection<any, ODataModel<any>>>;
    } = {},
  ) {
    if (visited.has(self)) return;
    const nested = visited.size > 0;
    visited.add(self);
    let reverted = false;
    let changes: string[] = [];
    if (name !== undefined) {
      // Reset value
      const attribute = self._attributes.get(name);
      // Naming a navigation property is asking to reset it
      if (attribute?.reset({ silent, include_navigation, include_value: true, visited })) {
        changes = [name];
        reverted = true;
      }
      // A reference goes back with its foreign key
      if (attribute?.navigation) {
        this.foreignKey(attribute.field).forEach((field) => {
          if (self._attributes.get(field.name)?.reset({ silent })) {
            changes.push(field.name);
            reverted = true;
          }
        });
      }
    } else {
      // reset all
      changes = [...self._attributes.keys()];
      self._attributes.forEach((attr, key) => {
        if (attr.reset({ silent, include_navigation, visited })) {
          reverted = true;
          changes.push(key);
          self._touch(true);
        }
      });
    }
    if (name !== undefined && changes.length > 0) self._touch(true);
    // The models reached from another one only report real changes
    if (!silent && changes.length > 0 && (reverted || !nested)) {
      self.events$.trigger(ODataModelEventType.Reset, { options: { changes } });
    }
  }

  /**
   * Create a clean copy of the given model.
   * The copy never goes through the model pool, every attribute is unchanged
   * and holds the current value of the original.
   * @param self The model to clone
   * @param deep If true, nested models and collections are cloned too; otherwise they are shared
   * @returns The cloned model
   */
  @Untracked()
  clone<M extends ODataModel<T>>(self: M, { deep = false }: { deep?: boolean } = {}): M {
    const Model = self.constructor as typeof ODataModel;
    const clone = new Model({}, {
      parent: self._parent,
      resource: self._resource?.clone() as ODataEntityResource<T> | undefined,
      annots: self.annots().clone(),
      reset: true,
    }) as M;

    // Attributes
    self._attributes.forEach((attr) => {
      const value = attr.get();
      if (value === undefined) return;
      const nested = ODataModelOptions.isModel(value) || ODataModelOptions.isCollection(value);
      const copy = !nested
        ? Objects.clone(value)
        : !deep
          ? value
          : ODataModelOptions.isModel(value)
            ? (value as ODataModel<any>).clone({ deep })
            : (value as ODataCollection<any, ODataModel<any>>).clone({ deep });
      this.set(clone, attr.field, copy, { reset: true, silent: true, reparent: nested && deep });
    });

    // Non field attributes
    Object.entries(self)
      .filter(([k]) => !self._attributes.has(k) && !k.startsWith('_') && !k.endsWith('$'))
      .forEach(([k, v]) => ((<any>clone)[k] = Objects.clone(v)));

    clone._state = ODataModelState.Unchanged;
    clone._revision = 0;
    return clone;
  }

  @Untracked()
  assign(
    self: ODataModel<T>,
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
    const changes: string[] = [];

    // Update annotations
    if (self.annots().update(entity)) self._touch();
    // Update attributes
    const attrs = self.annots().attributes(entity, 'full');
    Object.entries(attrs)
      .filter(([, value]) => value !== undefined) // Filter undefined
      .forEach(([key, value]) => {
        const field = this.findField(key, { reset });

        // The client id is never a dynamic property of an open type
        if (field !== undefined || (this.isOpenType() && key !== this.cid)) {
          // Delegated to private setter
          if (
            this.set(self, field ?? key, value, {
              add,
              merge,
              remove,
              reset,
              reparent,
              silent,
              // A foreign key given with a null entity wins
              referential: !(
                value === null &&
                field !== undefined &&
                this.foreignKey(field).some((f) => (attrs as any)[reset ? f.field : f.name] != null)
              ),
            })
          ) {
            changes.push(field?.name ?? key);
          }
        } else {
          // Basic assignment
          const current = (<any>self)[key];
          (<any>self)[key] = value;
          if (current !== value) {
            changes.push(key);
            // The client id is identity, not data
            if (key !== this.cid) self._touch(true);
          }
        }
      });

    if (!silent && changes.length > 0) {
      self.events$.trigger(reset ? ODataModelEventType.Reset : ODataModelEventType.Update, {
        options: { changes },
      });
    }
    if (reset)
      self._state = ODataModelState.Unchanged;
    return self;
  }

  static isModel(obj: any) {
    return Types.rawType(obj) === 'Model';
  }

  static isCollection(obj: any) {
    return Types.rawType(obj) === 'Collection';
  }

  get<F>(
    self: ODataModel<T>,
    field: ODataModelField<F> | string,
  ): F | ODataModel<F> | ODataCollection<F, ODataModel<F>> | null | undefined {
    const attr = self._attributes.get(field instanceof ODataModelField ? field.name : field);
    if (attr !== undefined) {
      const value = attr.get();
      if ((attr.navigation && value === null) || ODataModelOptions.isModel(value)) {
        // Reading can write the reference: never as part of the caller's reactive context
        untracked(() => this._syncReference(self, attr, value));
      }
      // After the synchronization, so the caller does not depend on an outdated version
      self._track();
      return attr.get();
    }
    self._track();
    if (typeof field === 'string' && !field.startsWith('_') && !field.endsWith('$')) {
      return (self as any)[field];
    }
    return undefined;
  }

  /**
   * Keep a nested model in line with the referential constraints of the model that holds it.
   * The nested model can be shared: when the foreign key is the key of another entity, the
   * model is replaced and never changed into the other one.
   */
  private _syncReference<F>(self: ODataModel<T>, attr: ODataModelAttribute<any>, value: any) {
    const referenced = this.resolveReferenced(self, attr, {
      resolve: false,
    });
    if (referenced === undefined) return;
    // The change of the reference is as local as the change of the foreign key
    const local = this.foreignKey(attr.field).some((f) =>
      self._attributes.get(f.name)?.isModified(),
    );
    if (referenced === null) {
      if (value !== null) attr.set(null, !local);
      return;
    }
    // Without foreign key there is nothing to keep in line
    if (Object.values(referenced).some((v) => v === undefined || v === null)) return;
    if (value === null && !local) {
      // Known by the server, but not loaded
      attr.set(undefined, true);
    } else if (value === null || this._isAnother(value, referenced)) {
      attr.set(
        attr.field.modelFactory<F>({ parent: self, value: referenced, reset: true }),
        !local,
      );
    } else {
      (value as ODataModel<F>).assign(referenced as Partial<F>, {
        silent: true,
      });
    }
  }

  /** The fields that hold the key of the entity referenced by a navigation property. */
  foreignKey(field: ODataModelField<any>): ODataModelField<any>[] {
    const fields = this.fields({ include_navigation: false, include_parents: true });
    return field.referentials
      .map((ref) => fields.find((f) => f.field === ref.property))
      .filter((f) => f !== undefined);
  }

  /**
   * Whether the data belongs to an entity other than the model: both have a key and it differs.
   * @param model The model
   * @param data The data to compare with
   * @param reset If true, the data has the names of the server
   */
  private _isAnother(
    model: ODataModel<any>,
    data: { [name: string]: any },
    { reset = false }: { reset?: boolean } = {},
  ): boolean {
    const meta = model._meta;
    if (!meta.isEntityType()) return false;
    if (reset) {
      data = Object.fromEntries(
        Object.entries(data).map(([name, value]) => [
          meta.findField(name, { reset })?.name ?? name,
          value,
        ]),
      );
    }
    const key = meta.resolveKey(model);
    const other = meta.resolveKey(data);
    return key !== undefined && other !== undefined && !Types.isEqual(key, other);
  }

  @Untracked()
  set<F>(
    self: ODataModel<T>,
    field: ODataModelField<F> | string,
    value:
      | F
      | F[]
      | { [name: string]: any }
      | { [name: string]: any }[]
      | ODataModel<F>
      | ODataCollection<F, ODataModel<F>>
      | null,
    {
      add,
      merge,
      remove,
      reset,
      reparent,
      silent,
      type,
      referential = true,
    }: {
      add?: boolean;
      merge?: boolean;
      remove?: boolean;
      reset?: boolean;
      reparent?: boolean;
      silent?: boolean;
      type?: EdmType | string;
      // If false, leave the foreign key of the entity as it is
      referential?: boolean;
    } = {},
  ): boolean {
    let modelField = field instanceof ODataModelField ? field : this.findField<F>(field);
    if (modelField === undefined && this.isOpenType() && typeof field === 'string') {
      type = type ?? this.tsToEdm[typeof value] ?? EdmType.String;
      modelField = this.modelFieldFactory<F>(self, field, type);
    }
    if (modelField === undefined) throw new Error(`No field with name ${field as string}`);

    let modified = false;
    let changed: boolean | undefined = undefined;
    let attr = self._attributes.get(modelField.name);

    // Ensures that the attribute exists
    if (attr === undefined) {
      attr = new ODataModelAttribute(self, modelField);
      this._link(self, attr);
      self._attributes.set(modelField.name, attr);
    }

    const current = attr.get();

    if (modelField.isStructuredType()) {
      if (value === null) {
        // New value is null
        modified = attr.set(value as null, reset, reparent);
        // With reset the server gives the foreign key
        if (referential && !reset) {
          this.foreignKey(modelField)
            .filter((f) => !f.isKey() && (self._attributes.get(f.name)?.get() ?? null) !== null)
            .forEach((f) => this.set(self, f, null, { silent }));
        }
      } else if (ODataModelOptions.isCollection(current)) {
        // Current is collection
        const currentCollection = current as ODataCollection<F, ODataModel<F>>;
        if (ODataModelOptions.isCollection(value)) {
          // New value is collection
          modified = attr.set(value as ODataCollection<F, ODataModel<F>>, reset, reparent);
        } else if (Types.isArray(value)) {
          // New value is array
          currentCollection._annotations = modelField.annotationsFactory(
            self.annots(),
          ) as ODataEntitiesAnnotations<F>;
          changed = false;
          // The current value becomes the original one, also if it was a local change
          if (reset) attr.set(currentCollection, true, reparent);
          currentCollection.assign(value as Partial<T>[] | { [name: string]: any }[], {
            add,
            merge,
            remove,
            reset,
            reparent,
            silent,
          });
          modified = currentCollection.isModified();
        }
      } else if (ODataModelOptions.isModel(current)) {
        // Current is model
        const currentModel = current as ODataModel<F>;
        if (ODataModelOptions.isModel(value)) {
          // New value is model
          modified = attr.set(value as ODataModel<F>, reset, reparent);
        } else if (
          Types.isPlainObject(value) &&
          this._isAnother(currentModel, value as { [name: string]: any }, { reset })
        ) {
          // The data of another entity: the current one can be in use somewhere else
          modified = attr.set(
            modelField.modelFactory<F>({ parent: self, value: value as Partial<F>, reset }),
            reset,
            reparent,
          );
        } else if (Types.isPlainObject(value)) {
          currentModel._annotations = modelField.annotationsFactory(
            self.annots(),
          ) as ODataEntityAnnotations<F>;
          changed = false;
          if (reset) attr.set(currentModel, true, reparent);
          currentModel.assign(value as F | { [name: string]: any }, {
            add,
            merge,
            remove,
            reset,
            reparent,
            silent,
          });
          modified = currentModel.isModified();
        }
      } else {
        // Current is null or undefined
        // create new model/collection for given value
        modified = attr.set(
          ODataModelOptions.isCollection(value) || ODataModelOptions.isModel(value)
            ? (value as ODataModel<F> | ODataCollection<F, ODataModel<F>>)
            : modelField.collection
              ? modelField.collectionFactory<F>({
                  parent: self,
                  value: value as F[] | { [name: string]: any }[],
                  reset: reset,
                })
              : modelField.modelFactory<F>({
                  parent: self,
                  value: value,
                  reset: reset,
                }),
          reset,
          reparent,
        );
      }

      // Resolve referentials
      if (!ODataModelOptions.isCollection(attr.get())) {
        const meta = modelField.isStructuredType()
          ? this.api.optionsForType<F>(modelField.type)
          : undefined;
        const ref = meta?.resolveReferential(attr.get(), attr, {
          resolve: false,
        });
        if (ref !== null && ref !== undefined && reset) {
          // The foreign key comes with the entity: it is not a local change.
          // Without the key of the entity there is nothing to say about the foreign key.
          if (referential)
            Object.entries(ref)
              .filter(([, key]) => key !== undefined)
              .forEach(([name, key]) => this.set(self, name, key, { reset, silent }));
        } else if (ref !== null && ref !== undefined) {
          Object.assign(self, ref);
        }
      }
    } else {
      modified = attr.set(value, reset, reparent);
    }

    // Assignments on nested values are reported by their revision, the rest by the value
    if (attr.syncRevision() || (changed ?? modified)) self._touch(true);

    if (!silent && modified) {
      self.events$.trigger(ODataModelEventType.Change, {
        attr,
        value,
        previous: current,
        options: { key: modelField.isKey() },
      });
    }

    return modified;
  }

  private _link<F>(self: ODataModel<T>, attr: ODataModelAttribute<F>) {
    attr.events$.subscribe((event: ODataModelEvent<any>) => {
      if (event.canContinueWith(self)) {
        if (attr.syncRevision()) self._touch(true);
        if (event.model === attr.get()) {
          if (event.type === ODataModelEventType.Change && attr.navigation && event.options?.key) {
            const ref = (attr.get() as ODataModel<any>).referential(attr);
            if (ref !== null && ref !== undefined) {
              Object.assign(self, ref);
            }
          }
        }

        self.events$.emit(event.push(self, attr));
      }
    });
  }
}
