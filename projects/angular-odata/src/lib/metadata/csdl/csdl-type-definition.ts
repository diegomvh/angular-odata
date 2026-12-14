import { CsdlAnnotable, CsdlAnnotation } from './csdl-annotation';
import type { CsdlSchema } from './csdl-schema';
import type { ODataTypeDefinitionConfig } from '../../types';

export class CsdlTypeDefinition extends CsdlAnnotable {
  public Name: string;
  public UnderlyingType: string;
  /** @deprecated Use UnderlyingType. */
  get UnderlayingType(): string {
    return this.UnderlyingType;
  }
  set UnderlayingType(value: string) {
    this.UnderlyingType = value;
  }
  public MaxLength?: number;
  public Precision?: number;
  public Scale?: number | 'variable';
  public Unicode?: boolean;
  public SRID?: string;

  constructor(
    private schema: CsdlSchema,
    {
      Name,
      UnderlayingType,
      UnderlyingType,
      MaxLength,
      Precision,
      Scale,
      Unicode,
      SRID,
      Annotation,
    }: {
      Name: string;
      UnderlayingType?: string;
      UnderlyingType?: string;
      MaxLength?: number;
      Precision?: number;
      Scale?: number | 'variable';
      Unicode?: boolean;
      SRID?: string;
      Annotation?: CsdlAnnotation[];
    },
  ) {
    super({ Annotation });
    this.Name = Name;
    const underlyingType = UnderlyingType ?? UnderlayingType;
    if (!underlyingType) throw new Error(`Type definition ${Name} requires UnderlyingType`);
    this.UnderlyingType = underlyingType;
    this.MaxLength = MaxLength;
    this.Precision = Precision;
    this.Scale = Scale;
    this.Unicode = Unicode;
    this.SRID = SRID;
  }

  override toJson() {
    const json: { [key: string]: any } = {
      ...super.toJson(),
      Name: this.Name,
      UnderlyingType: this.UnderlyingType,
    };
    if (this.MaxLength !== undefined) {
      json['MaxLength'] = this.MaxLength;
    }
    if (this.Precision !== undefined) {
      json['Precision'] = this.Precision;
    }
    if (this.Scale !== undefined) {
      json['Scale'] = this.Scale;
    }
    if (this.Unicode !== undefined) {
      json['Unicode'] = this.Unicode;
    }
    if (this.SRID !== undefined) {
      json['SRID'] = this.SRID;
    }
    return json;
  }

  /** Converts the definition and its facets to runtime schema configuration. */
  override toConfig(base?: Partial<ODataTypeDefinitionConfig>): ODataTypeDefinitionConfig {
    return {
      ...super.toConfig(),
      name: this.Name,
      underlyingType: this.UnderlyingType,
      ...(this.MaxLength !== undefined ? { maxLength: this.MaxLength } : {}),
      ...(this.Precision !== undefined ? { precision: this.Precision } : {}),
      ...(this.Scale !== undefined ? { scale: this.Scale } : {}),
      ...(this.Unicode !== undefined ? { unicode: this.Unicode } : {}),
      ...(this.SRID !== undefined ? { srid: this.SRID } : {}),
      ...base,
    };
  }
}
