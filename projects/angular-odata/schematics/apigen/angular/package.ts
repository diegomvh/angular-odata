import { Base, Callable, Index, Metadata } from './base';
import { Schema as ApiGenSchema } from '../schema';
import { Module } from './module';
import { ApiConfig } from './api-config';
import { ODataMetadata } from '../../metadata/metadata';
import { Enum } from './enum';
import { Entity } from './entity';
import { Model } from './model';
import { Collection } from './collection';
import { Service } from './service';
import { CsdlAction, CsdlFunction } from '../../metadata/parser/csdl/csdl-function-action';
import { CsdlEnumType } from '../../metadata/parser/csdl/csdl-enum-type';
import { CsdlComplexType, CsdlEntityType } from '../../metadata/parser/csdl/csdl-structured-type';
import { CsdlEntitySet } from '../../metadata/parser/csdl/csdl-entity-set';

export class Package {
  metadata: Metadata;
  module: Module;
  config: ApiConfig;
  index?: Index;
  enums: Enum[] = [];
  entities: Entity[] = [];
  services: Service[] = [];
  models: Model[] = [];
  collections: Collection[] = [];
  functions: Callable[] = [];
  actions: Callable[] = [];

  /** Resolves a CSDL type definition to its primitive type for generated signatures. */
  underlyingType(type: string): string {
    for (const schema of this.metadata.schemas()) {
      const definition = schema.TypeDefinition?.find(
        (definition) =>
          type === `${schema.Namespace}.${definition.Name}` ||
          (schema.Alias !== undefined && type === `${schema.Alias}.${definition.Name}`),
      );
      if (definition) {
        if (!definition.UnderlyingType.startsWith('Edm.')) {
          throw new Error(`Type definition ${type} must have an EDM underlying type`);
        }
        return definition.UnderlyingType;
      }
    }
    return type;
  }

  constructor(
    protected options: ApiGenSchema,
    meta: ODataMetadata,
  ) {
    this.metadata = new Metadata(this, options, meta);
    this.module = new Module(this, options);
    this.config = new ApiConfig(this, options);
    if (options.barrel) {
      this.index = new Index(this, options);
    }
    if (this.index !== undefined) {
      this.index.addDependency(this.module);
      this.index.addDependency(this.config);
    }

    for (let s of meta.Schemas) {
      const namespace = s.Namespace;
      // Enum
      for (const enumType of s.EnumType ?? []) {
        const enu = new Enum(this, options, enumType);
        this.enums.push(enu);
        if (this.index !== undefined) {
          this.index.addDependency(enu);
        }
      }
      // Entity
      for (let entityType of s.EntityType ?? []) {
        const entity = new Entity(this, options, entityType);
        this.entities.push(entity);
        if (this.index !== undefined) {
          this.index.addDependency(entity);
        }
        if (options.models) {
          const model = new Model(this, options, entityType, entity);
          if (this.index !== undefined) {
            this.index.addDependency(model);
          }
          this.models.push(model);
          const collection = new Collection(this, options, entityType, entity, model);
          if (this.index !== undefined) {
            this.index.addDependency(collection);
          }
          this.collections.push(collection);
        }
      }
      // Complex
      for (let complexType of s.ComplexType ?? []) {
        const entity = new Entity(this, options, complexType);
        if (this.index !== undefined) {
          this.index.addDependency(entity);
        }
        this.entities.push(entity);
        if (options.models) {
          const model = new Model(this, options, complexType, entity);
          if (this.index !== undefined) {
            this.index.addDependency(model);
          }
          this.models.push(model);
          const collection = new Collection(this, options, complexType, entity, model);
          if (this.index !== undefined) {
            this.index.addDependency(collection);
          }
          this.collections.push(collection);
        }
      }
      // Container
      for (let entityContainer of s.EntityContainer ?? []) {
        const service = new Service(this, options, entityContainer);
        this.module.addService(service);
        if (this.index !== undefined) {
          this.index.addDependency(service);
        }
        this.services.push(service);
        for (let entitySet of entityContainer.EntitySet ?? []) {
          const service = new Service(this, options, entitySet);
          const model = this.models.find((m) => m.entityType() === service.entityType());
          if (model !== undefined) {
            service.setModel(model);
          }
          const collection = this.collections.find((c) => c.entityType() === service.entityType());
          if (collection !== undefined) {
            service.setCollection(collection);
          }
          this.module.addService(service);
          if (this.index !== undefined) {
            this.index.addDependency(service);
          }
          this.services.push(service);
        }
        for (let singleton of entityContainer.Singleton ?? []) {
          const service = new Service(this, options, singleton);
          this.module.addService(service);
          if (this.index !== undefined) {
            this.index.addDependency(service);
          }
          this.services.push(service);
        }
      }
    }

    this.functions = meta.functions().reduce((callables: Callable[], f: CsdlFunction) => {
      const callable = callables.find((c) => c.isOverloadOf(f));
      if (callable !== undefined) {
        callable.addOverload(f);
      } else {
        callables.push(new Callable(this, f, options.nullableByDefault ?? false));
      }
      return callables;
    }, [] as Callable[]);
    this.actions = meta.actions().reduce((callables: Callable[], a: CsdlAction) => {
      const callable = callables.find((c) => c.isOverloadOf(a));
      if (callable !== undefined) {
        callable.addOverload(a);
      } else {
        callables.push(new Callable(this, a, options.nullableByDefault ?? false));
      }
      return callables;
    }, [] as Callable[]);

    this.services.forEach((s: Service) => {
      s.addCallables(
        this.functions.filter((f) => f.isBound() && f.bindingParameter()?.Type === s.entityType()),
      );
      s.addCallables(
        this.actions.filter((f) => f.isBound() && f.bindingParameter()?.Type === s.entityType()),
      );
      // Unbound functions and actions are callable through the entity container's imports.
      for (const { name, target } of s.callableImports()) {
        const callable = [...this.functions, ...this.actions].find(
          (c) => !c.isBound() && c.fullName() === target,
        );
        if (callable !== undefined) {
          callable.setImportName(name);
          s.addCallable(callable);
        }
      }
    });
    this.models.forEach((m: Model) => {
      m.addCallables(
        this.functions.filter(
          (f) =>
            f.isBound() &&
            f.bindingParameter()?.Type === m.entityType() &&
            !f.bindingParameter()?.Collection,
        ),
      );
      m.addCallables(
        this.actions.filter(
          (f) =>
            f.isBound() &&
            f.bindingParameter()?.Type === m.entityType() &&
            !f.bindingParameter()?.Collection,
        ),
      );
    });
    this.collections.forEach((c: Collection) => {
      c.addCallables(
        this.functions.filter(
          (f) =>
            f.isBound() &&
            f.bindingParameter()?.Type === c.entityType() &&
            f.bindingParameter()?.Collection,
        ),
      );
      c.addCallables(
        this.actions.filter(
          (f) =>
            f.isBound() &&
            f.bindingParameter()?.Type === c.entityType() &&
            f.bindingParameter()?.Collection,
        ),
      );
    });
  }

  resolveImports() {
    const sources = this.sources();
    for (let s of sources) {
      for (let t of s.importTypes()) {
        s.addDependencies(sources.filter((s) => s.fullName() === t));
      }
    }
  }

  sources(): Base[] {
    const sources: Base[] = [
      ...this.enums,
      ...this.entities,
      ...this.models,
      ...this.collections,
      ...this.services,
      this.module,
      this.config,
    ];
    if (this.index) {
      sources.push(this.index);
    }
    if (this.options.staticMetadata) {
      sources.push(this.metadata);
    }
    return sources;
  }

  findEnum(fullName: string): Enum | undefined {
    return this.enums.find((e) => e.fullName() === fullName);
  }

  findEnumType(fullName: string): CsdlEnumType | undefined {
    return this.metadata.findEnumType(fullName);
  }

  findEntity(fullName: string): Entity | undefined {
    return this.entities.find((e) => e.fullName() === fullName);
  }

  findEntityType(fullName: string): CsdlEntityType | undefined {
    return this.metadata.findEntityType(fullName);
  }

  findEntitySet(fullName: string): CsdlEntitySet | undefined {
    return this.metadata.findEntitySet(fullName);
  }

  findComplexType(fullName: string): CsdlComplexType | undefined {
    return this.metadata.findComplexType(fullName);
  }

  findModel(fullName: string): Model | undefined {
    return this.models.find((m) => m.entityType() === fullName);
  }

  findCollection(fullName: string): Collection | undefined {
    return this.collections.find((c) => c.entityType() === fullName);
  }
}
