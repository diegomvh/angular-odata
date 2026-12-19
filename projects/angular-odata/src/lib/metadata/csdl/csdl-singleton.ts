import { CsdlAnnotable } from './csdl-annotation';
import type { CsdlEntityContainer } from './csdl-entity-container';
import { CsdlNavigationPropertyBinding } from './csdl-navigation-property-binding';
import type { ODataSingletonConfig } from '../../types';

export class CsdlSingleton extends CsdlAnnotable {
  Name: string;
  Type: string;
  NavigationPropertyBindings?: CsdlNavigationPropertyBinding[];

  constructor(
    private container: CsdlEntityContainer,
    {
      Name,
      Type,
      NavigationPropertyBindings,
      Annotation,
    }: {
      Name: string;
      Type: string;
      NavigationPropertyBindings?: any[];
      Annotation?: any[];
    },
  ) {
    super({ Annotation });
    this.Name = Name;
    this.Type = Type;
    this.NavigationPropertyBindings = NavigationPropertyBindings?.map(
      (n) => new CsdlNavigationPropertyBinding(n),
    );
  }

  override toJson() {
    const json: { [key: string]: any } = {
      ...super.toJson(),
      Name: this.Name,
      Type: this.Type,
    };
    if (
      Array.isArray(this.NavigationPropertyBindings) &&
      this.NavigationPropertyBindings.length > 0
    ) {
      json['NavigationPropertyBindings'] = this.NavigationPropertyBindings.map((n) => n.toJson());
    }
    return json;
  }

  override toConfig(): ODataSingletonConfig {
    return {
      ...super.toConfig(),
      name: this.Name,
      type: this.Type,
      service: {},
    } as ODataSingletonConfig;
  }

  name() {
    return `${this.Name}`;
  }

  namespace() {
    return `${this.container.namespace()}`;
  }

  fullName() {
    return `${this.container.namespace()}.${this.Name}`;
  }
}
