import { describe, expect, it } from 'vitest';
import { ODataMetadataParser } from './index';
import { Package } from '../../apigen/angular/package';

const edmx = 'http://docs.oasis-open.org/odata/ns/edmx';
const edm = 'http://docs.oasis-open.org/odata/ns/edm';

function xml(prefix: string, edmPrefix: string): string {
  const x = prefix ? `${prefix}:` : '';
  const e = edmPrefix ? `${edmPrefix}:` : '';
  return `<${x}Edmx xmlns${prefix ? `:${prefix}` : ''}="${edmx}" Version="4.0">
    <${x}Reference Uri="core.xml"><${x}Include Namespace="Core" Alias="C"/></${x}Reference>
    <${x}DataServices>
      <${e}Schema xmlns${edmPrefix ? `:${edmPrefix}` : ''}="${edm}" Namespace="Test" Alias="T">
        <${e}TypeDefinition Name="Label" UnderlyingType="Edm.String" MaxLength="12"/>
        <${e}EntityType Name="Person"><${e}Property Name="Name" Type="T.Label"/></${e}EntityType>
        <${e}Function Name="Echo" IsBound="true">
          <${e}Parameter Name="person" Type="Test.Person"/>
          <${e}Parameter Name="bindingParameter" Type="T.Label"/>
          <${e}ReturnType Type="Test.Label"/>
        </${e}Function>
        <${e}Function Name="Echo" IsBound="true">
          <${e}Parameter Name="source" Type="Test.Person"/>
          <${e}Parameter Name="bindingParameter" Type="T.Label"/>
          <${e}Parameter Name="extra" Type="Edm.Int32"/>
          <${e}ReturnType Type="Test.Label"/>
        </${e}Function>
      </${e}Schema>
    </${x}DataServices>
  </${x}Edmx>`;
}

describe('ODataMetadataParser', () => {
  for (const [prefix, edmPrefix] of [
    ['mx', 'm'],
    ['', ''],
  ]) {
    it(`should parse namespaces and generate primitive type-definition signatures (${prefix})`, () => {
      const metadata = new ODataMetadataParser(xml(prefix, edmPrefix)).metadata();
      expect(metadata.References[0].Include?.[0].Alias).toBe('C');
      expect(metadata.Schemas[0].TypeDefinition?.[0].UnderlyingType).toBe('Edm.String');
      expect(metadata.Schemas[0].Function?.[0].bindingParameter()?.Name).toBe('person');
      const pkg = new Package(
        {
          name: 'Test',
          metadata: '',
          project: '',
          path: '',
          models: true,
          barrel: true,
          staticMetadata: true,
        },
        metadata,
      );
      pkg.resolveImports();
      expect(pkg.entities[0].properties()[0].baseType()).toBe('string');
      expect(pkg.models[0].variables([])['fields'][0].baseType()).toBe('string');
      const callable = pkg.functions[0];
      expect(callable.parameters().required.map((p) => p.Name)).toEqual(['bindingParameter']);
      expect(callable.parameters().optional.map((p) => p.Name)).toEqual(['extra']);
      expect(callable.callableMethod([])).toContain('bindingParameter: string');
      expect(callable.callableMethod([])).toContain("'property'");
      expect(callable.callableMethod([])).toContain('as Observable<string>');
      expect(JSON.stringify(metadata.toJson())).toContain('"UnderlyingType":"Edm.String"');
    });
  }
});
