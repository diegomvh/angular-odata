import {
  ODataCallableConfig,
  NONE_PARSER,
  ParserOptions,
  ODataParameterConfig,
  Parser,
} from '../../types';
import { ODataEnumTypeParser } from './enum-type';
import { ODataStructuredTypeParser } from './structured-type';
import { raw } from '../../resources/query';

export class ODataParameterParser<T> {
  name: string;
  type: string;
  private parser: Parser<T>;
  collection?: boolean;
  nullable?: boolean;
  parserOptions?: ParserOptions;

  constructor(name: string, parameter: ODataParameterConfig) {
    this.name = name;
    this.type = parameter.type;
    this.parser = NONE_PARSER;
    this.nullable = parameter.nullable;
    this.collection = parameter.collection;
  }

  serialize(value: T, options?: ParserOptions): any {
    const parserOptions = { ...this.parserOptions, ...options };
    return this.mapValue(value, (v) => this.parser.serialize(v, parserOptions), null);
  }

  //Encode
  encode(value: any, options?: ParserOptions): any {
    const parserOptions = { ...this.parserOptions, ...options };
    return this.mapValue(value, (v) => this.parser.encode(v, parserOptions), raw('null'));
  }

  private mapValue(value: any, parse: (value: any) => any, nullValue: any): any {
    if (value === null && this.collection) {
      throw new Error(`Collection parameter '${this.name}' cannot be null`);
    }
    const parseElement = (element: any) => {
      if (element !== null) return parse(element);
      if (this.nullable === false) {
        throw new Error(
          `Parameter '${this.name}' does not allow null${this.collection ? ' elements' : ''}`,
        );
      }
      return nullValue;
    };
    return Array.isArray(value) ? value.map(parseElement) : parseElement(value);
  }

  configure({
    options,
    parserForType,
  }: {
    options: ParserOptions;
    parserForType: (type: string) => Parser<any>;
  }) {
    this.parserOptions = options;
    this.parser = parserForType(this.type);
  }

  isEdmType() {
    return this.type.startsWith('Edm.');
  }

  isEnumType() {
    return this.parser instanceof ODataEnumTypeParser;
  }

  enumType() {
    if (!this.isEnumType()) throw new Error('Field are not EnumType');
    return this.parser as ODataEnumTypeParser<T>;
  }

  isStructuredType() {
    return this.parser instanceof ODataStructuredTypeParser;
  }

  structuredType() {
    if (!this.isStructuredType()) throw new Error('Field are not StrucuturedType');
    return this.parser as ODataStructuredTypeParser<T>;
  }

  field<F>(name: string) {
    if (this.isStructuredType())
      return (this.parser as ODataStructuredTypeParser<T>).field<F>(name as keyof T);
    throw new Error(`The field ${this.name} is not related to a StructuredType`);
  }
}

export class ODataCallableParser<R> implements Parser<R> {
  name: string;
  namespace: string;
  alias?: string;
  bound: boolean;
  return?: { type: string; collection?: boolean };
  parser: Parser<any>;
  parameters: ODataParameterParser<any>[];
  parserOptions?: ParserOptions;

  constructor(config: ODataCallableConfig, namespace: string, alias?: string) {
    this.name = config.name;
    this.namespace = namespace;
    this.alias = alias;
    this.bound = config.bound ?? false;
    this.return = config.return;
    this.parser = NONE_PARSER;
    this.parameters = Object.entries(config.parameters || []).map(
      ([name, p]) => new ODataParameterParser(name, p as ODataParameterConfig),
    );
  }

  isTypeOf(type: string) {
    var names = [`${this.namespace}.${this.name}`];
    if (this.alias) names.push(`${this.alias}.${this.name}`);
    return names.indexOf(type) !== -1;
  }

  // Deserialize
  deserialize(value: any, options?: ParserOptions): R {
    const parserOptions = { ...this.parserOptions, ...options };
    return this.parser.deserialize(value, parserOptions);
  }

  // Serialize
  serialize(params: any, options?: ParserOptions): any {
    const parserOptions = { ...this.parserOptions, ...options };
    const parameters = this.parameters
      .filter((p) => p !== this.binding())
      .filter((p) => p.name in params && params[p.name] !== undefined);
    return parameters.reduce(
      (acc, p) => ({
        ...acc,
        [p.name]: p.serialize(params[p.name], parserOptions),
      }),
      {},
    );
  }

  //Encode
  encode(params: any, options?: ParserOptions): any {
    const parserOptions = { ...this.parserOptions, ...options };
    const parameters = this.parameters
      .filter((p) => p !== this.binding())
      .filter((p) => p.name in params && params[p.name] !== undefined);
    return parameters.reduce(
      (acc, p) => ({
        ...acc,
        [p.name]: p.encode(params[p.name], parserOptions),
      }),
      {},
    );
  }

  configure({
    options,
    parserForType,
  }: {
    options: ParserOptions;
    parserForType: (type: string) => Parser<any>;
  }) {
    this.parserOptions = options;
    if (this.return) this.parser = parserForType(this.return.type) ?? NONE_PARSER;
    this.parameters.forEach((p) => p.configure({ options, parserForType }));
  }

  binding() {
    return this.bound ? this.parameters[0] : undefined;
  }

  returnType() {
    return this.return?.type;
  }
}
