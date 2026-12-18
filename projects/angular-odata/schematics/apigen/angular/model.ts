import { strings } from '@angular-devkit/core';
import { Base } from './base';
import { CsdlComplexType, CsdlEntityType } from '../../metadata/parser/csdl/csdl-structured-type';
import { url, Source } from '@angular-devkit/schematics';
import { Schema as ApiGenSchema } from '../schema';
import {
  CsdlNavigationProperty,
  CsdlProperty,
} from '../../metadata/parser/csdl/csdl-structural-property';
import { toTypescriptType } from '../utils';
import { Entity } from './entity';
import { Package } from './package';
import { CsdlNavigationPropertyBinding } from '../../metadata/parser/csdl/csdl-navigation-property-binding';
import { Import } from './import';

export class ModelField {
  constructor(
    protected model: Model,
    protected edmType: CsdlProperty | CsdlNavigationProperty,
    protected nullableByDefault: boolean,
  ) {}

  name() {
    const required = !(
      this.edmType instanceof CsdlNavigationProperty ||
      this.edmType.isNullable(this.nullableByDefault)
    );
    const name = this.edmType.Name;
    return name + (!required ? '?' : '');
  }

  baseType(imports: Import[] = []) {
    const pkg = this.model.getPackage();
    const enumType = pkg.findEnum(this.edmType.Type);
    const entityType = pkg.findEntity(this.edmType.Type);
    let type = 'any';
    if (enumType !== undefined) {
      type = enumType.importedName(imports)!;
      type += this.edmType.Collection ? '[]' : '';
      if (!this.edmType.Collection && enumType.isFlags() && !enumType.hasValue(0)) {
        type += ' | 0';
      }
    } else if (entityType !== undefined) {
      if (this.edmType.Collection) {
        const collection = pkg.findCollection(this.edmType.Type);
        const model = pkg.findModel(this.edmType.Type);
        type = `${collection!.importedName(imports)}<${entityType!.importedName(imports)}, ${model!.importedName(imports)}<${entityType!.importedName(imports)}>>`;
      } else {
        const model = pkg.findModel(this.edmType.Type);
        type = `${model!.importedName(imports)}<${entityType!.importedName(imports)}>`;
      }
    } else {
      type = toTypescriptType(pkg.underlyingType(this.edmType.Type));
      type += this.edmType.Collection ? '[]' : '';
    }
    return type;
  }

  type(imports: Import[] = []) {
    const type = this.baseType(imports);
    return this.edmType.isNullable(this.nullableByDefault) ? `${type} | null` : type;
  }

  resource(imports: Import[]) {
    const pkg = this.model.getPackage();
    const resourceName = `$$${this.edmType.Name}`;
    if (this.edmType instanceof CsdlNavigationProperty) {
      const entity = pkg.findEntity(this.edmType.Type);
      return `  public ${resourceName}() {
    return this.navigationProperty<${entity?.importedName(imports)}>('${this.edmType.Name}');
  }
`;
    } else {
      return `  public ${resourceName}() {
    return this.property<${this.type(imports)}>('${this.edmType.Name}');
  }
`;
    }
  }

  getter(imports: Import[]) {
    const pkg = this.model.getPackage();
    const getterName = `$${this.edmType.Name}`;
    if (this.edmType instanceof CsdlNavigationProperty) {
      const entity = pkg.findEntity(this.edmType.Type);
      return `  public ${getterName}() {
    return this.getAttribute<${entity?.importedName(imports)}>('${this.edmType.Name}') as ${this.type(imports)};
  }
`;
    } else {
      return `  public ${getterName}() {
    return this.getAttribute<${this.type(imports)}>('${this.edmType.Name}') as ${this.type(imports)};
  }
`;
    }
  }

  setter(imports: Import[]) {
    const pkg = this.model.getPackage();
    const setterName = `${this.edmType.Name}$$`;
    if (this.edmType instanceof CsdlNavigationProperty) {
      const entity = pkg.findEntity(this.edmType.Type);
      return `  public ${setterName}(model: ${this.baseType(imports)} | null, options?: ODataOptions) {
    return this.setReference<${entity?.importedName(imports)}>('${this.edmType.Name}', model, options);
  }
`;
    } else {
      return ``;
    }
  }

  fetch(imports: Import[]) {
    const pkg = this.model.getPackage();
    const fetchName = `${this.edmType.Name}$`;
    if (this.edmType instanceof CsdlNavigationProperty) {
      const entity = pkg.findEntity(this.edmType.Type);
      return `  public ${fetchName}(options?: ODataQueryableOptions<${entity?.importedName(imports)}>) {
    return this.fetchAttribute<${entity?.importedName(imports)}>('${this.edmType.Name}', options) as Observable<${this.type(imports)}>;
  }
`;
    } else {
      return `  public ${fetchName}(options?: ODataQueryableOptions<${this.type(imports)}>) {
    return this.fetchAttribute<${this.type(imports)}>('${this.edmType.Name}', options) as Observable<${this.type(imports)}>;
  }
`;
    }
  }

  isGeoSpatial(): boolean {
    const type = this.model.getPackage().underlyingType(this.edmType.Type);
    return (
      type.startsWith('Edm.Geography') || type.startsWith('Edm.Geometry')
    );
  }

  isDuration(): boolean {
    return this.model.getPackage().underlyingType(this.edmType.Type) === 'Edm.Duration';
  }
}

export class Model extends Base {
  constructor(
    pkg: Package,
    options: ApiGenSchema,
    protected edmType: CsdlEntityType | CsdlComplexType,
    protected entity: Entity,
  ) {
    super(pkg, options);
  }

  public entityType() {
    return this.edmType.fullName();
  }

  public override template(): Source {
    return url('./files/model');
  }
  public override variables(imports: Import[]): { [name: string]: any } {
    return {
      type: this.name() + 'Model',
      baseType: this.edmType.BaseType ? this.edmType.BaseType + 'Model' : null,
      entity: this.entity,
      fields: this.fields(),
      hasGeoFields: this.hasGeoFields(),
      hasDurationFields: this.hasDurationFields(),
      geoFields: this.geoFields(),
      callables: this.callables ?? [],
      navigations: this.navitations(imports),
    };
  }
  public override name() {
    return strings.classify(this.edmType.name()) + 'Model';
  }
  public override fileName() {
    return strings.dasherize(this.edmType.name()) + '.model';
  }
  public override directory() {
    return this.edmType.namespace().replace(/\./g, '/');
  }
  public override fullName() {
    return this.edmType.fullName() + 'Model';
  }
  public override importTypes(): string[] {
    const pkg = this.getPackage();
    const imports = [this.entity.fullName()];
    if (this.edmType.BaseType) {
      imports.push(this.edmType.BaseType);
      imports.push(this.edmType.BaseType + 'Model');
    }
    for (let prop of this.edmType?.Property ?? []) {
      if (!prop.Type.startsWith('Edm.')) {
        imports.push(prop.Type);
        imports.push(prop.Type + 'Model');
        if (prop.Collection) {
          imports.push(prop.Type + 'Collection');
        }
      }
    }
    for (let prop of this.edmType?.NavigationProperty ?? []) {
      if (!prop.Type.startsWith('Edm.')) {
        imports.push(prop.Type);
        imports.push(prop.Type + 'Model');
        if (prop.Collection) {
          imports.push(prop.Type + 'Collection');
        }
      }
    }
    for (let callable of this.callables ?? []) {
      for (let type of callable.importTypes()) {
        if (!type.startsWith('Edm.')) {
          imports.push(type);
          imports.push(type + 'Model');
          imports.push(type + 'Collection');
        }
      }
    }
    const service = pkg.findEntitySet(this.edmType.fullName());
    if (service) {
      imports.push(...(service.NavigationPropertyBinding ?? []).map((b) => b.entityType()));
      imports.push(
        ...(service.NavigationPropertyBinding ?? [])
          .map((b) => b.resolvePropertyType((fullName: string) => pkg.findEntityType(fullName)))
          .filter((e) => e)
          .map((e) => e!.fullName()),
      );
      imports.push(
        ...(service.NavigationPropertyBinding ?? [])
          .map((b) =>
            b.resolveNavigationPropertyType((fullName: string) => pkg.findEntityType(fullName)),
          )
          .filter((e) => e)
          .map((e) => e!.Type),
      );
    }
    return imports;
  }

  public navitations(imports: Import[]): string[] {
    const pkg = this.getPackage();
    const service = pkg.findEntitySet(this.edmType.fullName());
    if (service) {
      const navigations: string[] = [];
      let properties: CsdlNavigationProperty[] = [];
      let entity: CsdlEntityType | CsdlComplexType | undefined = this.edmType;
      while (entity) {
        properties = [...properties, ...(this.edmType.NavigationProperty ?? [])];
        if (!entity.BaseType) {
          break;
        }
        entity = this.getPackage().findEntityType(entity.BaseType);
      }
      let bindings = service.NavigationPropertyBinding?.filter((binding) =>
        properties.every((p) => {
          const nav = binding.resolveNavigationPropertyType((fullName: string) =>
            pkg.findEntityType(fullName),
          );
          return p.Name !== nav?.Name;
        }),
      );
      return this.renderNavigationPropertyBindings(bindings, imports);
    }
    return [];
  }

  renderNavigationPropertyBindings(
    bindings: CsdlNavigationPropertyBinding[] | undefined,
    imports: Import[],
  ): string[] {
    const pkg = this.getPackage();
    let result: string[] = [];
    let casts: string[] = [];
    for (let binding of bindings ?? []) {
      const nav = binding.resolveNavigationPropertyType((fullName: string) =>
        pkg.findEntityType(fullName),
      );
      const isCollection = nav ? nav.Collection : false;
      const navEntity = nav ? pkg.findEntityType(nav.Type) : undefined;
      const bindingEntity = pkg.findEntityType(binding.entityType());
      const propertyEntity = binding.resolvePropertyType((fullName: string) =>
        pkg.findEntityType(fullName),
      );

      const entity = pkg.findEntity(navEntity?.fullName() || '');
      if (propertyEntity && bindingEntity && false) {
      } else {
        const returnType = isCollection
          ? `ODataCollection<${entity?.importedName(imports)}, ODataModel<${entity?.importedName(imports)}>>`
          : `ODataModel<${entity?.importedName(imports)}>`;
        var responseType = isCollection ? 'collection' : 'model';
        var methodName =
          `as${propertyEntity?.Name}` +
          nav?.Name.substring(0, 1).toUpperCase() +
          nav?.Name.substring(1);
        var castEntity = pkg.findEntity(propertyEntity?.fullName() || '');

        // Navigation
        result.push(`public ${methodName}(options?: ODataQueryableOptions<${entity?.importedName(imports)}>) {
    return this.fetchNavigationProperty<${entity?.importedName(imports)}>('${binding.Path}', '${responseType}', options) as Observable<${returnType}>;
  }`);
      }
    }
    return result;
  }
  public fields(): ModelField[] {
    const nullableByDefault = this.options.nullableByDefault ?? false;
    return [
      ...(this.edmType.Property ?? []).map((p) => new ModelField(this, p, nullableByDefault)),
      ...(this.edmType.NavigationProperty ?? []).map(
        (p) => new ModelField(this, p, nullableByDefault),
      ),
    ];
  }
  public geoFields(): ModelField[] {
    return this.fields().filter((p) => p.isGeoSpatial());
  }
  public hasGeoFields(): boolean {
    return this.geoFields().length > 0;
  }

  public durationFields() {
    return this.fields().filter((p) => p.isDuration());
  }

  public hasDurationFields(): boolean {
    return this.fields().filter((p) => p.isDuration()).length > 0;
  }
}
