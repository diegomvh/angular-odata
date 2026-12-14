import type { ODataCallableConfig, ODataParameterConfig, ODataReturnConfig } from '../../types';
import { CsdlAnnotable } from './csdl-annotation';
import type { CsdlEntityContainer } from './csdl-entity-container';
import type { CsdlSchema } from './csdl-schema';

/** @deprecated Use bindingParameter() to identify the first parameter of a bound operation. */
export const BINDING_PARAMETER_NAME: string = 'bindingParameter';

export class CsdlCallable {
  Name: string;
  ReturnType?: CsdlReturnType;
  IsBound?: boolean;
  EntitySetPath?: string;
  Parameter?: CsdlParameter[];

  constructor(
    private schema: CsdlSchema,
    {
      Name,
      ReturnType,
      IsBound,
      EntitySetPath,
      Parameter,
    }: {
      Name: string;
      ReturnType?: any;
      IsBound?: boolean;
      EntitySetPath?: string;
      Parameter?: any[];
    },
  ) {
    this.Name = Name;
    this.ReturnType = ReturnType ? new CsdlReturnType(ReturnType) : undefined;
    this.IsBound = IsBound;
    this.EntitySetPath = EntitySetPath;
    this.Parameter = Parameter?.map((p) => new CsdlParameter(p));
  }

  toJson() {
    const json: { [key: string]: any } = {
      Name: this.Name,
    };
    if (this.ReturnType !== undefined) {
      json['ReturnType'] = this.ReturnType.toJson();
    }
    if (this.IsBound !== undefined) {
      json['IsBound'] = this.IsBound;
    }
    if (this.EntitySetPath !== undefined) {
      json['EntitySetPath'] = this.EntitySetPath;
    }
    if (Array.isArray(this.Parameter) && this.Parameter.length > 0) {
      json['Parameter'] = this.Parameter.map((p) => p.toJson());
    }
    return json;
  }

  name() {
    return `${this.Name}`;
  }
  /** Returns the first parameter of a bound operation. */
  bindingParameter() {
    return this.IsBound ? this.Parameter?.[0] : undefined;
  }
  namespace() {
    return `${this.schema.Namespace}`;
  }
  fullName() {
    return `${this.namespace()}.${this.Name}`;
  }
}
export class CsdlFunction extends CsdlCallable {
  IsComposable?: boolean;

  constructor(
    schema: CsdlSchema,
    {
      Name,
      ReturnType,
      IsBound,
      EntitySetPath,
      IsComposable,
      Parameter,
    }: {
      Name: string;
      ReturnType: any;
      IsBound?: boolean;
      EntitySetPath?: string;
      IsComposable?: boolean;
      Parameter?: any[];
    },
  ) {
    super(schema, { Name, ReturnType, IsBound, EntitySetPath, Parameter });
    this.IsComposable = IsComposable;
  }

  override toJson() {
    return {
      ...super.toJson(),
      IsComposable: this.IsComposable,
    };
  }

  toConfig(base?: Partial<ODataCallableConfig>): ODataCallableConfig {
    return {
      name: this.Name,
      entitySetPath: this.EntitySetPath,
      bound: this.IsBound,
      composable: this.IsComposable,
      parameters: this.Parameter?.reduce((acc, p) => ({...acc, [p.Name]: p.toConfig()}), {} as { [name: string]: ODataParameterConfig }),
      return: this.ReturnType?.toConfig(),
    } as ODataCallableConfig;
  }
}

export class CsdlAction extends CsdlCallable {
  constructor(
    schema: CsdlSchema,
    {
      Name,
      ReturnType,
      IsBound,
      EntitySetPath,
      Parameter,
    }: {
      Name: string;
      ReturnType?: any;
      IsBound?: boolean;
      EntitySetPath?: string;
      Parameter?: any[];
    },
  ) {
    super(schema, { Name, ReturnType, IsBound, EntitySetPath, Parameter });
  }

  override toJson() {
    return {
      ...super.toJson(),
    };
  }

  toConfig(base?: Partial<ODataCallableConfig>) {
    return {
      name: this.Name,
      entitySetPath: this.EntitySetPath,
      bound: this.IsBound,
      parameters: this.Parameter?.reduce((acc, p) => ({...acc, [p.Name]: p.toConfig()}), {} as { [name: string]: ODataParameterConfig }),
      return: this.ReturnType?.toConfig(),
    } as ODataCallableConfig;
  }
}

export class CsdlFunctionImport {
  Name: string;
  Function: string;
  EntitySet?: string;
  IncludeInServiceDocument?: boolean;

  constructor(
    private container: CsdlEntityContainer,
    {
      Name,
      Function,
      EntitySet,
      IncludeInServiceDocument,
    }: {
      Name: string;
      /** Qualified name of the imported function, as the CSDL `Function` attribute. */
      Function: string;
      EntitySet?: string;
      IncludeInServiceDocument?: boolean;
    },
  ) {
    this.Name = Name;
    this.Function = Function;
    this.EntitySet = EntitySet;
    this.IncludeInServiceDocument = IncludeInServiceDocument;
  }

  toJson() {
    return {
      Name: this.Name,
      Function: this.Function,
      EntitySet: this.EntitySet,
      IncludeInServiceDocument: this.IncludeInServiceDocument,
    };
  }
}

export class CsdlActionImport {
  Name: string;
  Action: string;
  EntitySet?: string;

  constructor(
    private container: CsdlEntityContainer,
    {
      Name,
      Action,
      EntitySet,
    }: {
      Name: string;
      /** Qualified name of the imported action, as the CSDL `Action` attribute. */
      Action: string;
      EntitySet?: string;
    },
  ) {
    this.Name = Name;
    this.Action = Action;
    this.EntitySet = EntitySet;
  }

  toJson() {
    return {
      Name: this.Name,
      Action: this.Action,
      EntitySet: this.EntitySet,
    };
  }
}

export class CsdlParameter extends CsdlAnnotable {
  Name: string;
  Type: string;
  Collection: boolean;
  Nullable?: boolean;
  MaxLength?: number;
  Precision?: number;
  Scale?: number;
  SRID?: string;

  constructor({
    Name,
    Type,
    Nullable,
    MaxLength,
    Precision,
    Scale,
    SRID,
    Annotation,
  }: {
    Name: string;
    Type: string;
    Nullable?: boolean;
    MaxLength?: number;
    Precision?: number;
    Scale?: number;
    SRID?: string;
    Annotation?: any[];
  }) {
    super({ Annotation });
    this.Name = Name;
    this.Collection = Type.startsWith('Collection(');
    this.Type = this.Collection ? Type.substring(11, Type.length - 1) : Type;
    this.Nullable = Nullable;
    this.MaxLength = MaxLength;
    this.Precision = Precision;
    this.Scale = Scale;
    this.SRID = SRID;
  }

  override toJson() {
    const json: {[key: string]: any} = {
      ...super.toJson(),
      Name: this.Name,
      Type: this.Collection ? `Collection(${this.Type})` : this.Type
    };
    if (this.Nullable !== undefined) {
      json['Nullable'] = this.Nullable;
    }
    if (this.MaxLength !== undefined) {
      json['MaxLength'] = this.MaxLength;
    }
    if (this.Precision !== undefined) {
      json['Precision'] = this.Precision;
    }
    if (this.Scale !== undefined) {
      json['Scale'] = this.Scale;
    }
    if (this.SRID !== undefined) {
      json['SRID'] = this.SRID;
    }
    return json;
  }

  override toConfig() {
    const config = {
      ...super.toConfig(),
      name: this.Name,
      type: this.Type,
      collection: this.Collection,
    } as ODataParameterConfig;
    if (this.Nullable !== undefined) {
      config.nullable = this.Nullable;
    }
    if (this.MaxLength !== undefined) {
      config.maxLength = this.MaxLength;
    }
    if (this.Precision !== undefined) {
      config.precision = this.Precision;
    }
    if (this.Scale !== undefined) {
      config.scale = this.Scale;
    }
    if (this.SRID !== undefined) {
      config.srid = this.SRID;
    }
    return config;
  }
}

export class CsdlReturnType {
  Type: string;
  Collection: boolean;
  Nullable?: boolean;
  MaxLength?: number;
  Precision?: number;
  Scale?: number;
  SRID?: string;

  constructor({
    Type,
    Nullable,
    MaxLength,
    Precision,
    Scale,
    SRID,
  }: {
    Type: string;
    Nullable?: boolean;
    MaxLength?: number;
    Precision?: number;
    Scale?: number;
    SRID?: string;
  }) {
    this.Collection = Type.startsWith('Collection(');
    this.Type = this.Collection ? Type.substring(11, Type.length - 1) : Type;
    this.Nullable = Nullable;
    this.MaxLength = MaxLength;
    this.Precision = Precision;
    this.Scale = Scale;
    this.SRID = SRID;
  }

  toJson() {
    const json: {[key: string]: any} = {
      Type: this.Collection ? `Collection(${this.Type})` : this.Type
    };
    if (this.Nullable !== undefined) {
      json['Nullable'] = this.Nullable;
    }
    if (this.MaxLength !== undefined) {
      json['MaxLength'] = this.MaxLength;
    }
    if (this.Precision !== undefined) {
      json['Precision'] = this.Precision;
    }
    if (this.Scale !== undefined) {
      json['Scale'] = this.Scale;
    }
    if (this.SRID !== undefined) {
      json['SRID'] = this.SRID;
    }
    return json;
  }

  toConfig() {
    const config = {
      type: this.Type,
      collection: this.Collection
    } as ODataReturnConfig;
    if (this.Nullable !== undefined) {
      config.nullable = this.Nullable;
    }
    if (this.MaxLength !== undefined) {
      config.maxLength = this.MaxLength;
    }
    if (this.Precision !== undefined) {
      config.precision = this.Precision;
    }
    if (this.Scale !== undefined) {
      config.scale = this.Scale;
    }
    if (this.SRID !== undefined) {
      config.srid = this.SRID;
    }
    return config;
  }
}
