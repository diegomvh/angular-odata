import { strings } from '@angular-devkit/core';
import { getRandomName } from '../../random';
import { Import } from './import';
import { url, Source } from '@angular-devkit/schematics';
import { Schema as ApiGenSchema } from '../schema';
import {
  CsdlCallable,
  CsdlFunction,
  CsdlParameter,
} from '../../metadata/parser/csdl/csdl-function-action';
import { makeRelativePath, toTypescriptType } from '../utils';
import { ODataMetadata } from '../../metadata/metadata';
import { Package } from './package';
import { Export } from './export';
import { OPTIONARL_PARAMETER } from '../../metadata/parser/csdl/csdl-annotation';

export class Callable {
  private typescriptType(type: string): string {
    return toTypescriptType(this.pkg.underlyingType(type));
  }

  private isPrimitive(type: string): boolean {
    return this.pkg.underlyingType(type).startsWith('Edm.');
  }
  callables: CsdlCallable[] = [];
  /** Name of the `FunctionImport` / `ActionImport` exposing an unbound callable. */
  importName?: string;
  constructor(
    protected pkg: Package,
    protected callable: CsdlCallable,
    private nullableByDefault: boolean,
  ) {
    this.callables.push(callable);
  }

  addOverload(callable: CsdlCallable) {
    this.callables.push(callable);
  }

  /** Checks the operation name and binding type before merging overload parameters. */
  isOverloadOf(callable: CsdlCallable): boolean {
    const binding = this.bindingParameter();
    const other = callable.bindingParameter();
    return (
      this.name() === callable.Name &&
      this.isBound() === Boolean(callable.IsBound) &&
      binding?.Type === other?.Type &&
      Boolean(binding?.Collection) === Boolean(other?.Collection)
    );
  }

  name() {
    return this.callable.Name;
  }

  isBound() {
    return this.callable.IsBound ?? false;
  }

  /** Exposes an unbound callable through the entity container import with the given name. */
  setImportName(name: string) {
    this.importName = name;
  }

  importTypes() {
    const imports: string[] = [];
    for (let c of this.callables) {
      if (c.ReturnType && !c.ReturnType.Type.startsWith('Edm.')) {
        imports.push(c.ReturnType.Type);
      }
      if (c.bindingParameter() && !c.bindingParameter()!.Type.startsWith('Edm.')) {
        imports.push(c.bindingParameter()!.Type);
      }
      for (let p of c.Parameter ?? []) {
        if (!p.Type.startsWith('Edm.')) {
          imports.push(p.Type);
        }
      }
    }
    return imports;
  }

  bindingParameter() {
    return this.callable.bindingParameter();
  }

  parameters() {
    const parameters = this.callables.reduce((acc: CsdlParameter[], c: CsdlCallable) => {
      for (let param of (c.Parameter ?? []).filter((p) => p !== c.bindingParameter())) {
        if (acc.some((p) => p.Name === param.Name)) continue;
        acc.push(param);
      }
      return acc;
    }, [] as CsdlParameter[]);
    const names = parameters.map((p) => p.Name);
    const binding = this.bindingParameter();
    const inAllCallables = names.filter(
      (n) =>
        this.callables.every((c) =>
          (c.Parameter ?? []).some((p) => p !== c.bindingParameter() && p.Name === n),
        ),
    );
    const required = parameters.filter(
      (p) => inAllCallables.includes(p.Name) && !p.hasAnnotation(OPTIONARL_PARAMETER),
    );
    const optional = parameters.filter(
      (p) => !inAllCallables.includes(p.Name) || p.hasAnnotation(OPTIONARL_PARAMETER),
    );
    return {
      binding,
      required,
      optional,
    };
  }

  private parameterType(param: CsdlParameter): string {
    const type = this.typescriptType(param.Type);
    const nullable = this.nullableByDefault && (param.Nullable ?? true);
    if (param.Collection) return nullable ? `(${type} | null)[]` : `${type}[]`;
    return nullable ? `${type} | null` : type;
  }

  private parameterVariants(parameters: CsdlParameter[]): string[][] {
    // Legacy mode keeps the single merged signature built from the first declaration of each name.
    if (!this.nullableByDefault) return [parameters.map((p) => this.parameterType(p))];
    const variants = this.callables.map((callable) =>
      parameters.map((param) => {
        const actual = (callable.Parameter ?? []).find(
          (p) => p !== callable.bindingParameter() && p.Name === param.Name,
        );
        // A missing overload parameter remains omittable, but cannot take another overload's value.
        return actual ? this.parameterType(actual) : 'never';
      }),
    );
    return variants.filter(
      (variant, index) =>
        variants.findIndex((other) => other.join('\0') === variant.join('\0')) === index,
    );
  }

  private parameterObjectType(parameters: CsdlParameter[], optional: CsdlParameter[]): string {
    if (parameters.length === 0) return 'null';
    return this.parameterVariants(parameters)
      .map(
        (types) =>
          `{${parameters.map((p, i) => `${p.Name}${optional.includes(p) ? '?' : ''}: ${types[i]}`).join(', ')}}`,
      )
      .join(' | ');
  }

  private methodArguments(
    parameters: CsdlParameter[],
    optional: CsdlParameter[],
    prefix: string[],
    optionsType: string,
  ): string {
    const variants = this.parameterVariants(parameters);
    if (variants.length === 1) {
      return [
        ...prefix,
        ...parameters.map(
          (p, i) => `${p.Name}${optional.includes(p) ? '?' : ''}: ${variants[0][i]}`,
        ),
        `options?: ${optionsType}`,
      ].join(', ');
    }
    const names = [
      ...prefix.map((p) => p.split(':')[0]),
      ...parameters.map((p) => p.Name),
      'options',
    ];
    const tuples = variants.map((types) =>
      [
        ...prefix,
        ...parameters.map(
          (p, i) => `${p.Name}${optional.includes(p) ? '?' : ''}: ${types[i]}`,
        ),
        `options?: ${optionsType}`,
      ].join(', '),
    );
    return `...[${names.join(', ')}]: ${tuples.map((tuple) => `[${tuple}]`).join(' | ')}`;
  }

  /** Non-primitive parameter types referenced by the generated signatures. */
  parameterImportTypes(): string[] {
    const { required, optional } = this.parameters();
    const params = this.nullableByDefault
      ? this.callables.flatMap((c) => (c.Parameter ?? []).filter((p) => p !== c.bindingParameter()))
      : [...required, ...optional];
    return params.map((p) => p.Type).filter((t) => !t.startsWith('Edm.'));
  }

  returnType() {
    return this.callable.ReturnType;
  }

  fullName() {
    return this.callable.fullName();
  }

  resourceFunction(imports: Import[]) {
    const isFunction = this.callable instanceof CsdlFunction;
    const methodName = strings.camelize(this.callable.Name);
    const { binding, required, optional } = this.parameters();
    const parameters = [...required, ...optional];
    const bindingType = binding !== undefined ? this.typescriptType(binding.Type) : '';
    const returnType = this.returnType();
    const retType = returnType === undefined ? 'null' : this.typescriptType(returnType.Type);
    const bindingMethod = !binding?.Collection ? 'entity' : 'entities';
    const baseMethod = isFunction ? 'function' : 'action';
    const keyed = binding !== undefined && !binding.Collection;
    const keyParameter = keyed ? `key: EntityKey<${bindingType}>` : '';
    const key = keyed ? `key` : '';
    const parametersType = this.parameterObjectType(parameters, optional);
    if (binding === undefined) {
      // Unbound callables are addressed by their entity container import name.
      return `public ${methodName}() {
    return this.api.${baseMethod}<${parametersType}, ${retType}>('${this.importName ?? this.callable.Name}');
  }`;
    }
    return `public ${methodName}(${keyParameter}) {
    return this.${bindingMethod}(${key}).${baseMethod}<${parametersType}, ${retType}>('${this.fullName()}');
  }`;
  }

  callableFunction(imports: Import[]) {
    const isFunction = this.callable instanceof CsdlFunction;
    const { binding, required, optional } = this.parameters();
    const parameters = [...required, ...optional];
    const returnType = this.returnType();

    const methodResourceName = strings.camelize(this.callable.Name);
    const methodName = strings.classify(this.callable.Name);
    const responseType =
      returnType === undefined
        ? 'none'
        : this.isPrimitive(returnType.Type)
          ? 'property'
        : returnType?.Collection
          ? 'entities'
            : 'entity';
    const retType = returnType === undefined ? 'null' : this.typescriptType(returnType.Type);

    const bindingType = binding !== undefined ? this.typescriptType(binding.Type) : '';
    const baseMethod = isFunction ? 'callFunction' : 'callAction';
    const types = this.parameterObjectType(parameters, optional);
    const parametersCall =
      parameters.length === 0
        ? 'null'
        : `{${parameters.map((p) => p.Name).join(', ')}}${this.parameterVariants(parameters).length > 1 ? ` as ${types}` : ''}`;

    // Method arguments
    const keyed = binding !== undefined && !binding.Collection;
    const optionsType =
      returnType !== undefined && this.isPrimitive(returnType.Type)
        ? isFunction
          ? 'ODataOptions & {alias?: boolean}'
          : 'ODataOptions'
        : isFunction
          ? `ODataFunctionOptions<${retType}>`
          : `ODataActionOptions<${retType}>`;
    const args = this.methodArguments(
      parameters,
      optional,
      keyed ? [`key: EntityKey<${bindingType}>`] : [],
      optionsType,
    );

    // Key parameter
    const key = keyed ? `key` : '';

    // Render
    return `public call${methodName}(${args}) {
    return this.${baseMethod}(${parametersCall}, this.${methodResourceName}(${key}), '${responseType}', options);
  }`;
  }

  callableMethod(imports: Import[]) {
    const isFunction = this.callable instanceof CsdlFunction;
    const { required, optional } = this.parameters();
    const parameters = [...required, ...optional];
    const returnType = this.returnType();
    const callableNamespaceQualifiedName = this.callable.IsBound
      ? this.callable.fullName()
      : this.callable.Name;

    const pkg = this.getPackage();
    const returnEnumType = returnType === undefined ? undefined : pkg.findEnum(returnType.Type);
    const returnEntityType = returnType === undefined ? undefined : pkg.findEntity(returnType.Type);
    const returnCollection =
      returnType === undefined ? undefined : pkg.findCollection(returnType.Type);
    const returnModel = returnType === undefined ? undefined : pkg.findModel(returnType.Type);

    const methodName = strings.camelize(this.callable.Name);
    const responseType =
      returnType === undefined
        ? 'none'
        : this.isPrimitive(returnType.Type)
          ? 'property'
        : returnType?.Collection
          ? 'collection'
            : 'model';
    const retType = returnType === undefined ? 'null' : this.typescriptType(returnType.Type);
    const callableReturnType =
      returnType === undefined
        ? ``
        : this.isPrimitive(returnType.Type)
          ? ` as Observable<${retType}>`
          : returnEnumType !== undefined
            ? ` as Observable<${returnEnumType!.importedName(imports)}>`
            : returnType?.Collection
              ? ` as Observable<${returnCollection!.importedName(imports)}<${returnEntityType!.importedName(imports)}, ${returnModel!.importedName(imports)}<${returnEntityType!.importedName(imports)}>>>`
              : ` as Observable<${returnModel!.importedName(imports)}<${returnEntityType!.importedName(imports)}>>`;

    const baseMethod = isFunction ? 'callFunction' : 'callAction';
    const types = this.parameterObjectType(parameters, optional);
    const parametersCall =
      parameters.length === 0
        ? 'null'
        : `{${parameters.map((p) => p.Name).join(', ')}}${this.parameterVariants(parameters).length > 1 ? ` as ${types}` : ''}`;
    const optionsType =
      returnType !== undefined && this.isPrimitive(returnType.Type)
        ? isFunction
          ? 'ODataOptions & {alias?: boolean}'
          : 'ODataOptions'
        : isFunction
          ? `ODataFunctionOptions<${retType}>`
          : `ODataActionOptions<${retType}>`;
    const fargs = this.methodArguments(parameters, optional, [], optionsType);

    // Render
    return `public ${methodName}(${fargs}) {
    return this.${baseMethod}<${types}, ${retType}>('${callableNamespaceQualifiedName}', ${parametersCall}, '${responseType}', options)${callableReturnType};
  }`;
  }

  public getPackage() {
    return this.pkg;
  }
}

export abstract class Base {
  constructor(
    protected pkg: Package,
    protected options: ApiGenSchema,
  ) {}

  public abstract name(): string;
  public abstract fileName(): string;
  public abstract fullName(): string;
  public abstract directory(): string;

  public abstract importTypes(): string[];
  public abstract template(): Source;
  public abstract variables(imports: Import[]): { [name: string]: any };

  public path(): string {
    const directory = this.directory();
    const filename = this.fileName();
    return directory !== '' ? directory + `/${filename}` : filename;
  }

  public imports(): Import[] {
    const groups = this.dependencies
      .filter((a) => a[2].path() != this.path())
      .reduce(
        (acc, i) => {
          const path = makeRelativePath(this.directory(), i[2].path());
          if (acc[path] === undefined) {
            acc[path] = [];
          }
          acc[path].push(i);
          return acc;
        },
        {} as { [path: string]: [string, string, Base][] },
      );
    const imports = Object.entries(groups).map(([path, items]) => {
      const names = items.reduce((acc, i) => [...acc, i[0]], [] as string[]);
      const aliases = items.reduce((acc, i) => [...acc, i[1]], [] as string[]);
      return new Import(names, aliases, items[0][2].path(), path);
    });
    return imports;
  }

  public exports(): Export[] {
    return [];
  }

  public importedName(imports: Import[]): string {
    const imp = imports.find((i) => i.absPath === this.path());
    if (imp !== undefined) {
      const index = imp.names.findIndex((n) => n === this.name());
      if (index !== -1) {
        return imp.aliases[index];
      }
    }
    return this.name();
  }

  protected dependencies: [string, string, Base][] = [];
  public addDependency(renderable: Base) {
    if (this.dependencies.every((d) => d[2] != renderable)) {
      const name = renderable.name()!;
      let alias = name;
      while (this.dependencies.some((d) => d[1] === alias)) {
        alias = getRandomName({ suffix: name });
      }
      this.dependencies.push([name, alias, renderable]);
    }
  }

  public addDependencies(renderables: Base[]) {
    renderables.forEach((r) => this.addDependency(r));
  }

  protected callables: Callable[] = [];
  public addCallable(callable: Callable) {
    this.callables.push(callable);
  }

  public addCallables(callables: Callable[]) {
    callables.forEach((r) => this.addCallable(r));
  }

  public getPackage() {
    return this.pkg;
  }
}

export class Index extends Base {
  constructor(pkg: Package, options: ApiGenSchema) {
    super(pkg, options);
  }
  public override template(): Source {
    return url('./files/index');
  }
  public override variables(imports: Import[]): { [name: string]: any } {
    return { ...this.options };
  }
  public override name() {
    return '';
  }
  public override fileName() {
    return 'index';
  }
  public override directory() {
    return '';
  }
  public override fullName() {
    return this.name();
  }
  public override importTypes(): string[] {
    return [];
  }

  override imports(): Import[] {
    return [];
  }

  override exports(): Export[] {
    const groups = this.dependencies
      .filter((a) => a[2].path() != this.path())
      .reduce(
        (acc, i) => {
          const path = makeRelativePath(this.directory(), i[2].path());
          if (acc[path] === undefined) {
            acc[path] = [];
          }
          acc[path].push(i);
          return acc;
        },
        {} as { [path: string]: [string, string, Base][] },
      );
    const exports = Object.entries(groups).map(([path, items]) => {
      const names = items.reduce((acc, i) => { 
        const name = (path.endsWith('entity') || path.endsWith('complex')) ? `type ${i[0]}` : i[0];
        return [...acc, name];
      }, [] as string[]);
      const aliases = items.reduce((acc, i) => [...acc, i[1]], [] as string[]);
      return new Export(names, aliases, items[0][2].path(), path);
    });
    return exports;
  }
}

export class Metadata extends Base {
  /** Returns schemas used by the package's type resolver. */
  schemas() {
    return this.meta.Schemas;
  }
  constructor(
    pkg: Package,
    options: ApiGenSchema,
    private meta: ODataMetadata,
  ) {
    super(pkg, options);
  }
  public override template(): Source {
    return url('./files/metadata');
  }
  public override variables(imports: Import[]): { [name: string]: any } {
    return { content: JSON.stringify(this.meta.toJson(), null, 2) };
  }
  public override name() {
    return '';
  }
  public override fileName() {
    return 'metadata';
  }
  public override directory() {
    return '';
  }
  public override fullName() {
    return this.name();
  }
  public override importTypes(): string[] {
    return [];
  }

  findEnumType(fullName: string) {
    return this.meta.findEnumType(fullName);
  }

  findEntityType(fullName: string) {
    return this.meta.findEntityType(fullName);
  }

  findComplexType(fullName: string) {
    return this.meta.findComplexType(fullName);
  }

  findEntitySet(fullName: string) {
    return this.meta.findEntitySet(fullName);
  }
}
