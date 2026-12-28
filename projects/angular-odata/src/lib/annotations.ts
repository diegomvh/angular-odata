import type { ODataContext, ODataVersionHelper } from './helper';

import type { ODataMetadataType } from './types';
import { Types } from './utils/types';

export abstract class ODataAnnotations<T> {
  constructor(
    public helper: ODataVersionHelper,
    protected annotations: Map<string, any> = new Map<string, any>(),
    protected context?: ODataContext,
  ) {}

  attributes(data: { [name: string]: any }, metadata: ODataMetadataType): Partial<T> {
    return this.helper.attributes(data, metadata) as Partial<T>;
  }

  /**
   * Add the annotations found in the data.
   * @param data The data with the annotations
   * @returns true if any annotation changed
   */
  update(data: { [name: string]: any }): boolean {
    const current = this.annotations;
    const updates = [...this.helper.annotations(data)];
    this.annotations = new Map<string, any>([...current, ...updates]);
    return updates.some(([name, value]) => !Types.isEqual(current.get(name), value));
  }

  /**
   * Compare the content of the annotations.
   * @param other The annotations to compare with
   * @returns true if both have the same annotations and context
   */
  isEqualTo(other: ODataAnnotations<any>): boolean {
    return (
      this === other ||
      (this.entitySet === other.entitySet &&
        this.type === other.type &&
        this.annotations.size === other.annotations.size &&
        [...this.annotations].every(
          ([name, value]) =>
            other.annotations.has(name) && Types.isEqual(value, other.annotations.get(name)),
        ))
    );
  }

  get entitySet() {
    return this.context?.entitySet;
  }

  get type() {
    return this.helper.type(this.annotations) || this.context?.type;
  }

  // Method
  abstract union(other: ODataAnnotations<any>): ODataAnnotations<any>;
  abstract clone(): ODataAnnotations<any>;
  abstract data(data: { [name: string]: any }): { [name: string]: any };
}

export class ODataPropertyAnnotations<T> extends ODataAnnotations<T> {
  union(other: ODataPropertyAnnotations<any>): ODataPropertyAnnotations<any> {
    return new ODataPropertyAnnotations<any>(
      this.helper,
      new Map<string, any>([...this.annotations, ...other.annotations]),
      Object.assign({}, this.context, other.context),
    );
  }

  clone(): ODataPropertyAnnotations<any> {
    return new ODataPropertyAnnotations<any>(this.helper, new Map(this.annotations), this.context);
  }

  data(data: { [name: string]: any }) {
    return this.helper.property(data);
  }
}

export class ODataEntityAnnotations<T> extends ODataAnnotations<T> {
  union(other: ODataEntityAnnotations<any>): ODataEntityAnnotations<any> {
    return new ODataEntityAnnotations<any>(
      this.helper,
      new Map<string, any>([...this.annotations, ...other.annotations]),
      Object.assign({}, this.context, other.context),
    );
  }

  clone(): ODataEntityAnnotations<any> {
    return new ODataEntityAnnotations<any>(this.helper, new Map(this.annotations), this.context);
  }

  data(data: { [name: string]: any }) {
    return this.helper.entity(data);
  }

  get id() {
    return this.helper.id(this.annotations);
  }

  get etag() {
    return this.helper.etag(this.annotations);
  }

  get mediaEtag() {
    return this.helper.mediaEtag(this.annotations);
  }

  get metadataEtag() {
    return this.helper.metadataEtag(this.annotations);
  }

  get readLink() {
    return this.helper.readLink(this.annotations);
  }

  get editLink() {
    return this.helper.editLink(this.annotations);
  }

  get mediaReadLink() {
    return this.helper.mediaReadLink(this.annotations);
  }

  get mediaEditLink() {
    return this.helper.mediaEditLink(this.annotations);
  }

  get mediaContentType() {
    return this.helper.mediaContentType(this.annotations);
  }

  private _properties?: Map<keyof T, Map<string, any>>;
  get properties() {
    if (this._properties === undefined) {
      this._properties = this.helper.properties<T>(this.annotations);
    }
    return this._properties;
  }

  property<F>(name: keyof T, type: 'collection'): ODataEntitiesAnnotations<F>;
  property<F>(name: keyof T, type: 'single'): ODataEntityAnnotations<F>;
  property<F>(
    name: keyof T,
    type: 'single' | 'collection',
  ): ODataEntityAnnotations<F> | ODataEntitiesAnnotations<F> {
    const props = this.properties.get(name);
    return type === 'collection'
      ? new ODataEntitiesAnnotations<F>(this.helper, props)
      : new ODataEntityAnnotations<F>(this.helper, props);
  }

  private _functions?: { [name: string]: any };
  get functions() {
    if (this._functions === undefined) {
      this._functions = this.helper.functions(this.annotations);
    }
    return this._functions;
  }

  function(name: string) {
    return this.functions[name];
  }
}

export class ODataEntitiesAnnotations<T> extends ODataAnnotations<T> {
  union(other: ODataEntitiesAnnotations<any>): ODataEntitiesAnnotations<any> {
    return new ODataEntitiesAnnotations<any>(
      this.helper,
      new Map<string, any>([...this.annotations, ...other.annotations]),
      Object.assign({}, this.context, other.context),
    );
  }

  clone(): ODataEntitiesAnnotations<any> {
    return new ODataEntitiesAnnotations<any>(this.helper, new Map(this.annotations), this.context);
  }

  /**
   * Copy of the annotations without the next link.
   * @returns The annotations without the next link
   */
  withoutNextLink(): ODataEntitiesAnnotations<T> {
    const annotations = new Map(this.annotations);
    annotations.delete(this.helper.ODATA_NEXTLINK);
    return new ODataEntitiesAnnotations<T>(this.helper, annotations, this.context);
  }

  data(data: { [name: string]: any }) {
    return this.helper.entities(data);
  }

  get readLink() {
    return this.helper.readLink(this.annotations);
  }

  get count() {
    return this.helper.count(this.annotations);
  }

  get nextLink() {
    return this.helper.nextLink(this.annotations);
  }

  get deltaLink() {
    return this.helper.deltaLink(this.annotations);
  }

  get top() {
    let match = (this.nextLink ?? '').match(/[?&](?:\$|%24)top=(\d+)/i);
    return match !== null ? Number(match[1]) : undefined;
  }

  get skip() {
    let match = (this.nextLink ?? '').match(/[?&](?:\$|%24)skip=(\d+)/i);
    return match !== null ? Number(match[1]) : undefined;
  }

  get skiptoken() {
    const nextLink = this.helper.nextLink(this.annotations);
    let match = (nextLink ?? '').match(/[?&](?:\$|%24)skiptoken=([^&#]*)/i);
    if (match === null) return undefined;
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }

  private _functions?: { [name: string]: any };
  get functions() {
    if (this._functions === undefined) {
      this._functions = this.helper.functions(this.annotations);
    }
    return this._functions;
  }

  function(name: string) {
    return this.functions[name];
  }

  entity(): ODataEntityAnnotations<T> {
    return new ODataEntityAnnotations<T>(this.helper, this.annotations);
  }
}
